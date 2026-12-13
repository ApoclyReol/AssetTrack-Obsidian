import { randomUUID } from "node:crypto";
import { inheritMonthAssetAccounts, monthAssetAccountKeys, storeMonthAssetAccounts } from "./monthAssetAccounts";
import type { DatabaseSync } from "node:sqlite";
import type {
  CashAccountBalance,
  InvestmentAccountBalance
} from "../types/configuration";
import type {
  DebtRecord,
  FixedAsset,
  MonthDeletionPreview,
  MonthSectionSaveRequest
} from "../types/month";
import type {
  Transaction, TransactionEdit, TransactionProjectEdit
} from "../types/transactions";
import { transactionTab } from "../domain/transactionTabs";
import { ruleCategoryType } from "../domain/rules";
import { projectGroupingLabel, transactionProjectKey } from "../domain/transactionLabels";
import { finiteNumber, positiveAmountCents } from "../domain/money";
import {
  isMonth,
  localMonth,
  localTimestamp,
  monthEnd,
  nextMonth,
  normalizeDate,
  previousMonth
} from "../domain/dates";
import { validateTransactions } from "../domain/validators";
import type { ValidationIssue } from "../domain/validators";
import { RepositoryValidationError, RevisionConflictError, contentRevision, rows, text, transactionFromRow, debtFromRow, normalizeAsset, boolean, type Row } from "./repositoryPrimitives";
import type { MonthWriteDependencies } from "./repositoryWriteContext";
import { storedRuleMatcher } from "./storedRules";

export class MonthWriteRepository {
  constructor(private readonly context: MonthWriteDependencies) {}

  createMonth(db: DatabaseSync, month: string): void {
    if (!isMonth(month)) throw new RepositoryValidationError({ code: "month.invalid", params: { month } });
    if (this.context.monthStatus(db, month)) return;
    const max = nextMonth(localMonth());
    if (month > max) throw new RepositoryValidationError({ code: "month.creation_limit", params: { max } });
    const draft = db.prepare(
      "SELECT month FROM month_status WHERE status='draft' LIMIT 1"
    ).get() as Row | undefined;
    if (draft) {
      throw new RepositoryValidationError({
        code: "month.draft_exists",
        params: { month: text(draft.month) }
      });
    }
    db.prepare(`
      INSERT INTO month_status
        (month,status,fixed_assets_initialized,updated_at,revision)
      VALUES (?, 'draft', 0, ?, 0)
    `).run(month, localTimestamp());
    inheritMonthAssetAccounts(db, month);
  }

  private monthDebtDeletionImpact(db: DatabaseSync, month: string) {
    const args = [month, month];
    const belongsToMonth = (alias: string, date: string) =>
      `(substr(${alias}.${date},1,7)=? OR ${alias}.import_id IN (SELECT id FROM statement_imports WHERE month=?))`;
    // Use the business date for manually entered rows, and retain the statement
    // ownership check for imported rows (including older statement data).
    const loans = db.prepare(`SELECT d.* FROM debt_manager d
      WHERE ${belongsToMonth("d", "start_date")} ORDER BY d.id`).all(...args);
    const repayments = db.prepare(`SELECT p.*, substr(d.start_date,1,7) AS loan_month
      FROM debt_repayments p JOIN debt_manager d ON p.debt_id=d.id
      WHERE ${belongsToMonth("p", "date")} ORDER BY p.id`).all(...args);
    const originMovements = db.prepare(`SELECT p.*, s.month AS statement_month FROM debt_repayments p
      JOIN debt_manager d ON p.debt_id=d.id LEFT JOIN statement_imports s ON p.import_id=s.id
      WHERE ${belongsToMonth("d", "start_date")} ORDER BY p.id`).all(...args);
    const legacySettlements = db.prepare(`SELECT * FROM debt_manager WHERE is_paid=1 AND substr(paid_date,1,7)=?
      ORDER BY id`).all(month);
    const removedLoans = new Set(loans.map(loan => Number(loan.id)));
    const keptLegacy = legacySettlements.filter(loan => !removedLoans.has(Number(loan.id)));
    const dependentMonths = new Set<string>();
    const checkDependency = (value: string) => {
      if (value && value !== month) dependentMonths.add(value);
    };
    for (const movement of originMovements) {
      checkDependency(text(movement.date).slice(0, 7));
      checkDependency(text(movement.statement_month));
    }
    for (const loan of loans) {
      if (boolean(loan.is_paid)) checkDependency(text(loan.paid_date).slice(0, 7));
    }
    const affectedLoans = new Set([
      ...repayments.filter(payment => !removedLoans.has(Number(payment.debt_id))).map(payment => Number(payment.debt_id)),
      ...keptLegacy.map(loan => Number(loan.id))
    ]);
    return { loans, repayments, keptLegacy, dependentMonths: [...dependentMonths].sort(),
      affectedLoans: affectedLoans.size,
      revision: contentRevision([loans, repayments, originMovements, keptLegacy]) };
  }

  previewMonthDeletion(db: DatabaseSync, month: string): MonthDeletionPreview {
    if (!isMonth(month)) throw new RepositoryValidationError({ code: "month.invalid", params: { month } });
    const status = this.context.monthStatus(db, month);
    const impact = this.monthDebtDeletionImpact(db, month);
    return { revision: Number(status?.revision ?? 0), debt_impact_revision: impact.revision,
      loans: impact.loans.length, repayments: impact.repayments.length, affected_loans: impact.affectedLoans,
      legacy_settlements: impact.keptLegacy.length, dependent_months: impact.dependentMonths,
      locked: status?.status === "locked" };
  }

  deleteMonth(
    db: DatabaseSync,
    month: string,
    expectedRevision: number,
    expectedDebtImpact?: number
  ): Record<string, number> {
    if (!isMonth(month)) throw new RepositoryValidationError({ code: "month.invalid", params: { month } });
    if (this.context.monthStatus(db, month)?.status === "locked") {
      throw new RepositoryValidationError({ code: "month.locked", params: { month } });
    }
    this.context.checkMonthRevision(db, month, expectedRevision);
    const debtImpact = this.monthDebtDeletionImpact(db, month);
    if (debtImpact.dependentMonths.length) {
      throw new RepositoryValidationError({ code: "month.debt_dependency",
        params: { months: debtImpact.dependentMonths.join("、") } });
    }
    if (expectedDebtImpact !== undefined && expectedDebtImpact !== debtImpact.revision) {
      throw new RevisionConflictError(expectedDebtImpact, debtImpact.revision);
    }
    let exists = Boolean(this.context.monthStatus(db, month));
    const deleted: Record<string, number> = {};
    for (const table of [
      "transactions",
      "cash_account_balances",
      "investment_account_balances",
      "fixed_assets"
    ]) {
      const present = db.prepare(`SELECT 1 FROM ${table} WHERE month=? LIMIT 1`).get(month);
      exists ||= Boolean(present);
      const result = db.prepare(`DELETE FROM ${table} WHERE month=?`).run(month);
      deleted[table] = Number(result.changes);
    }
    if (!exists) throw new RepositoryValidationError({ code: "month.not_found", params: { month } });
    const eraseRepayment = db.prepare("DELETE FROM debt_repayments WHERE id=?");
    const eraseLoan = db.prepare("DELETE FROM debt_manager WHERE id=?");
    const clearLegacy = db.prepare("UPDATE debt_manager SET is_paid=0, paid_date=NULL WHERE id=?");
    for (const repayment of debtImpact.repayments) eraseRepayment.run(Number(repayment.id));
    for (const loan of debtImpact.keptLegacy) clearLegacy.run(Number(loan.id));
    for (const loan of debtImpact.loans) eraseLoan.run(Number(loan.id));
    deleted.debt_repayments = debtImpact.repayments.length;
    deleted.debt_manager = debtImpact.loans.length;
    deleted.legacy_settlements = debtImpact.keptLegacy.length;
    deleted.statement_imports = Number(db.prepare("DELETE FROM statement_imports WHERE month=?").run(month).changes);
    deleted.month_status = Number(
      db.prepare("DELETE FROM month_status WHERE month=?").run(month).changes
    );
    return deleted;
  }

  ensureFixedAssetsInherited(db: DatabaseSync, month: string): number {
    if (!isMonth(month)) return 0;
    const current = this.context.monthStatus(db, month);
    if (Number(current?.fixed_assets_initialized ?? 0) || current?.status === "locked") return 0;
    const existing = db.prepare(
      "SELECT 1 FROM fixed_assets WHERE month=? LIMIT 1"
    ).get(month);
    let inherited = 0;
    if (!existing) {
      const previous = previousMonth(month);
      if (previous) {
        const source = rows(db.prepare(`
          SELECT * FROM fixed_assets
          WHERE month=? AND status IN ('在用','闲置') ORDER BY id
        `).all(previous));
        const insert = db.prepare(`
          INSERT OR IGNORE INTO fixed_assets
            (month,asset_key,asset_name,category,purchase_date,
             purchase_price,status,note)
          VALUES (?,?,?,?,?,?,?,?)
        `);
        source.forEach((row) => {
          insert.run(
            month, text(row.asset_key), text(row.asset_name), text(row.category),
            text(row.purchase_date) || null, Number(row.purchase_price ?? 0),
            text(row.status) || "在用", text(row.note)
          );
        });
        inherited = source.length;
      }
    }
    db.prepare(`
      INSERT INTO month_status
        (month,status,fixed_assets_initialized,updated_at,revision)
      VALUES (?,?,1,?,0)
      ON CONFLICT(month) DO UPDATE SET
        fixed_assets_initialized=1,updated_at=excluded.updated_at
    `).run(month, text(current?.status) || "draft", localTimestamp());
    return inherited;
  }

  private normalizedTransactions(
    db: DatabaseSync,
    month: string,
    input: Transaction[],
    preserveInvestmentCounterparty = false
  ): { rows: Transaction[]; issues: ValidationIssue[] } {
    const categories = this.context.categoryDefinitions(db);
    const tagDefinitions = new Map(rows(db.prepare(
      "SELECT tag_key,is_active FROM tags"
    ).all()).map((row) => [text(row.tag_key), boolean(row.is_active)] as const));
    const existingTagPairs = new Set(rows(db.prepare(`
      SELECT tt.transaction_id,tt.tag_key
      FROM transaction_tags tt
      JOIN transactions t ON t.id=tt.transaction_id
      WHERE t.month=?
    `).all(month)).map((row) => `${Number(row.transaction_id)}\u0000${text(row.tag_key)}`));
    const byKey = new Map(categories.map((row) => [row.category_key, row]));
    const byName = new Map(categories.map((row) => [row.name, row]));
    const accounts = this.accountDefinitions(db);
    const issues = validateTransactions(input, month, categories);
    const normalized = input.map((row, index) => {
      const type = text(row.type);
      let definition = byKey.get(text(row.category_key)) ?? byName.get(text(row.category));
      if (["加仓", "提现"].includes(type)) definition = undefined;
      let transactionDate: string;
      try {
        transactionDate = normalizeDate(row.transaction_date, month);
      } catch {
        transactionDate = `${month}-01`;
      }
      let amount: number;
      try {
        amount = finiteNumber(row.amount);
      } catch {
        amount = 0;
      }
      const rawAccountKey = text(row.account_key);
      const accountKey = ["加仓", "提现"].includes(type)
        ? rawAccountKey || null
        : null;
      if (["加仓", "提现"].includes(type)
        && accountKey && accounts.get(accountKey) !== "investment") {
        issues.push({
          severity: "错误",
          blocking: true,
          row_index: index,
          type,
          product: text(row.product) || "(空商品)",
          field: "账户",
          issue: "加仓或提现必须选择有效的理财账户",
          suggestion: "选择一个理财账户后再保存"
        });
      }
      const tagKeys = [...new Set((row.tag_keys ?? [])
        .map((tagKey) => text(tagKey))
        .filter(Boolean))];
      tagKeys.forEach((tagKey) => {
        if (!tagDefinitions.has(tagKey)) {
          issues.push({
            severity: "错误",
            blocking: true,
            row_index: index,
            type,
            product: text(row.product) || "(空商品)",
            field: "标签",
            issue: `标签不存在：${tagKey}`,
            suggestion: "从标签管理中选择有效标签"
          });
          return;
        }
        const existingPair = typeof row.id === "number"
          && existingTagPairs.has(`${row.id}\u0000${tagKey}`);
        if (tagDefinitions.get(tagKey) === true || existingPair) return;
        issues.push({
          severity: "错误",
          blocking: true,
          row_index: index,
          type,
          product: text(row.product) || "(空商品)",
          field: "标签",
          issue: `标签已停用：${tagKey}`,
          suggestion: "移除该标签，或先在标签管理中重新启用"
        });
      });
      return {
        ...row,
        transaction_date: transactionDate,
        type,
        account_key: accountKey,
        counterparty: !preserveInvestmentCounterparty && ["加仓", "提现"].includes(type) ? type : text(row.counterparty),
        product: text(row.product),
        source: text(row.source),
        amount,
        tag_keys: tagKeys,
        category_key: definition?.category_key ?? null,
        category: definition?.name ?? ""
      };
    });
    return { rows: normalized, issues };
  }

  validateTransactionRows(
    db: DatabaseSync,
    month: string,
    input: Transaction[]
  ): ValidationIssue[] {
    return this.normalizedTransactions(db, month, input).issues;
  }

  private saveTransactionRows(
    db: DatabaseSync,
    month: string,
    input: Transaction[],
    single = false
  ): void {
    const normalized = this.normalizedTransactions(db, month, input, single);
    if (normalized.issues.some((issue) => issue.blocking)) {
      throw new RepositoryValidationError({ code: "transaction.validation_failed", issues: normalized.issues });
    }
    const existing = new Set(rows(db.prepare(
      "SELECT id FROM transactions WHERE month=?"
    ).all(month)).map((row) => Number(row.id)));
    const submitted = new Set<number>();
    const insert = db.prepare(`
      INSERT INTO transactions
        (month,transaction_date,type,category_key,category,counterparty,product,source,account_key,amount,unified_product_name,import_id,source_row)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
    `);
    const update = db.prepare(`
      UPDATE transactions SET
        transaction_date=?,type=?,category_key=?,category=?,counterparty=?,product=?,source=?,account_key=?,amount=?,unified_product_name=?
      WHERE id=? AND month=?
    `);
    const deleteTags = db.prepare("DELETE FROM transaction_tags WHERE transaction_id=?");
    const insertTag = db.prepare("INSERT INTO transaction_tags(transaction_id,tag_key) VALUES (?,?)");
    for (const row of normalized.rows) {
      const values = [
        row.transaction_date, row.type, row.category_key ?? null,
        row.category, row.counterparty ?? "", row.product, row.source ?? "", row.account_key ?? null, row.amount, row.unified_product_name || null
      ] as const;
      if (row.id === undefined) {
        row.id = Number(insert.run(month, ...values, row.import_id ?? null, row.source_row ?? null).lastInsertRowid);
      } else {
        const id = Number(row.id);
        if (!existing.has(id) || submitted.has(id)) {
          throw new RepositoryValidationError({ code: "transaction.id_invalid" });
        }
        submitted.add(id);
        update.run(...values, id, month);
      }
      const transactionId = Number(row.id);
      deleteTags.run(transactionId);
      (row.tag_keys ?? []).forEach((tagKey) => insertTag.run(transactionId, tagKey));
    }
    if (!single) {
      const remove = db.prepare("DELETE FROM transactions WHERE id=?");
      for (const id of existing) if (!submitted.has(id)) remove.run(id);
    }
  }

  editTransaction(db: DatabaseSync, month: string, edit: TransactionEdit): void {
    if (edit.action === "edit-project") {
      this.editTransactionProject(db, month, edit);
      return;
    }
    if (edit.action === "delete") {
      const result = db.prepare("DELETE FROM transactions WHERE id=? AND month=?").run(edit.id, month);
      if (!result.changes) throw new RepositoryValidationError({ code: "transaction.id_invalid" });
      return;
    }
    const { row } = edit;
    const original = row.id === undefined ? undefined
      : db.prepare("SELECT * FROM transactions WHERE id=? AND month=?").get(row.id, month);
    if (row.id !== undefined && (!original || original.type !== row.type)) {
      throw new RepositoryValidationError({ code: "transaction.id_invalid" });
    }
    if (!transactionTab(row.type) || positiveAmountCents(row.amount) === null) {
      throw new RepositoryValidationError({ code: "transaction.single_invalid" });
    }
    if (normalizeDate(row.transaction_date) !== row.transaction_date || row.transaction_date.slice(0, 7) !== month) {
      throw new RepositoryValidationError({ code: "transaction.single_date" });
    }
    const existingProject = text(original?.unified_product_name);
    const changedMatchFields = !original || text(original.category_key) !== text(row.category_key)
      || text(original.product) !== row.product.trim() || text(original.counterparty) !== text(row.counterparty)
      || Number(original.amount) !== row.amount;
    const match = !existingProject && changedMatchFields && row.category_key ? storedRuleMatcher(db).resolve(row) : null;
    const unifiedName = existingProject || (match?.status === "matched" && match.category_key === row.category_key
      ? match.unified_product_name : null);
    this.saveTransactionRows(db, month, [{
      ...row,
      source: text(original?.source),
      account_key: text(original?.account_key) || null,
      import_id: null,
      source_row: null,
      unified_product_name: unifiedName
    }], true);
  }

  private editTransactionProject(db: DatabaseSync, month: string, edit: TransactionProjectEdit): void {
    const transactions = rows(db.prepare("SELECT * FROM transactions WHERE month=? ORDER BY id").all(month)).map(transactionFromRow);
    const anchor = transactions.find(row => row.id === edit.id);
    if (!anchor || !transactionTab(anchor.type)) throw new RepositoryValidationError({ code: "transaction.id_invalid" });
    const key = transactionProjectKey(anchor, 0);
    const members = transactions.filter((row, index) => transactionProjectKey(row, index) === key);
    const value = edit.value.trim();
    if (edit.field === "project") {
      if (!projectGroupingLabel(value)) throw new RepositoryValidationError({ code: "transaction.project_name_required" });
      const rename = db.prepare("UPDATE transactions SET unified_product_name=? WHERE month=? AND id=?");
      for (const row of members) rename.run(value, month, row.id!);
      return;
    }
    const type = ruleCategoryType(anchor.type);
    const category = value ? this.context.categoryDefinitions(db).find(item => item.category_key === value
      && item.is_active && item.transaction_type === type) : undefined;
    if (!type || value && !category) throw new RepositoryValidationError({ code: "transaction.project_category_invalid" });
    const update = db.prepare("UPDATE transactions SET category_key=?, category=? WHERE month=? AND id=?");
    for (const row of members) update.run(category?.category_key ?? null, category?.name ?? "", month, row.id!);
  }

  saveMonth(
    db: DatabaseSync,
    month: string,
    expectedRevision: number,
    cashAccounts: CashAccountBalance[],
    investmentAccounts: InvestmentAccountBalance[],
    transactions: Transaction[],
    fixedAssets: FixedAsset[],
    debts?: {
      expected_revision: number;
      rows: DebtRecord[];
    },
    replaceAccountList = false
  ): number {
    if (this.context.monthStatus(db, month)?.status === "locked") {
      throw new RepositoryValidationError({ code: "month.locked", params: { month } });
    }
    const current = this.context.checkMonthRevision(db, month, expectedRevision);
    if (debts) this.saveMonthDebtRows(db, month, debts.expected_revision, debts.rows);
    const accountKeys = this.saveAccountBalances(db, month, cashAccounts, investmentAccounts, replaceAccountList);
    this.saveTransactionRows(db, month, transactions);
    this.saveFixedAssets(db, month, fixedAssets);
    const revision = this.context.touchMonth(db, month, current, 1);
    storeMonthAssetAccounts(db, month, accountKeys);
    return revision;
  }

  saveMonthSection(db: DatabaseSync, month: string, payload: MonthSectionSaveRequest): number {
    if (this.context.monthStatus(db, month)?.status === "locked") {
      throw new RepositoryValidationError({ code: "month.locked", params: { month } });
    }
    const current = this.context.checkMonthRevision(db, month, payload.expected_revision);
    let accountKeys: string[] | undefined;
    switch (payload.section) {
      case "assets":
        accountKeys = this.saveAccountBalances(db, month, payload.cash_accounts, payload.investment_accounts,
          payload.replace_account_list === true);
        break;
      case "transactions":
        this.saveTransactionRows(db, month, payload.transactions);
        break;
      case "debts":
        this.saveMonthDebtRows(db, month, payload.debt_revision, payload.debts);
        break;
      case "fixed_assets":
        this.saveFixedAssets(db, month, payload.fixed_assets);
        break;
      default: {
        const section = (payload as { section?: unknown }).section;
        const sectionText = typeof section === "string" || typeof section === "number"
          ? String(section)
          : "";
        throw new RepositoryValidationError({
          code: "month.section_invalid",
          params: { section: sectionText }
        });
      }
    }
    const revision = this.context.touchMonth(db, month, current, 1);
    if (accountKeys) storeMonthAssetAccounts(db, month, accountKeys);
    return revision;
  }

  private accountDefinitions(db: DatabaseSync): Map<string, string> {
    return new Map(rows(db.prepare(
      `SELECT account_key,account_type
       FROM account_definitions
       ORDER BY account_type,is_active DESC,sort_order,account_key`
    ).all()).map((row) => [text(row.account_key), text(row.account_type)]));
  }

  private saveAccountBalances(
    db: DatabaseSync,
    month: string,
    cashAccounts: CashAccountBalance[],
    investmentAccounts: InvestmentAccountBalance[],
    replaceAccountList: boolean
  ): string[] {
    const definitions = this.accountDefinitions(db);
    const roster = db.prepare("SELECT value FROM json_each(?)").all(monthAssetAccountKeys(db, month));
    const requiredCash = replaceAccountList ? [] : roster.filter(({ value }) => definitions.get(text(value)) === "cash");
    const requiredInvestment = replaceAccountList ? [] : roster.filter(({ value }) => definitions.get(text(value)) === "investment");
    const matchName = db.prepare("SELECT account_key FROM account_definitions WHERE account_type=? AND name=?");
    const insertDefinition = db.prepare(`INSERT INTO account_definitions(account_key,name,account_type,is_active,sort_order)
      VALUES (?,?,?,0,(SELECT COALESCE(MAX(sort_order),-1)+1 FROM account_definitions))`);
    const resolveKey = (key: string, name: string | undefined, type: "cash" | "investment"): string => {
      if (!replaceAccountList || name === undefined) return key;
      const trimmed = text(name);
      if (!trimmed) throw new RepositoryValidationError({ code: "account.definition_invalid" });
      const existing = matchName.get(type, trimmed);
      if (existing) return text(existing.account_key);
      const created = randomUUID();
      insertDefinition.run(created, trimmed, type);
      definitions.set(created, type);
      return created;
    };
    db.prepare("DELETE FROM cash_account_balances WHERE month=?").run(month);
    const seenCash = new Set<string>();
    const cashInsert = db.prepare(
      "INSERT INTO cash_account_balances(month,account_key,balance) VALUES (?,?,?)"
    );
    cashAccounts.forEach((row) => {
      const key = resolveKey(text(row.account_key), row.account ?? row.name, "cash");
      if (definitions.get(key) !== "cash" || seenCash.has(key)) {
        throw new RepositoryValidationError({ code: "account.cash_invalid" });
      }
      seenCash.add(key);
      cashInsert.run(month, key, finiteNumber(row.balance, { nonNegative: true }));
    });
    const missingCash = requiredCash.map(({ value }) => text(value)).filter((key) => !seenCash.has(key));
    if (missingCash.length) {
      throw new RepositoryValidationError({
        code: "account.cash_missing",
        params: { account_keys: missingCash }
      });
    }
    db.prepare("DELETE FROM investment_account_balances WHERE month=?").run(month);
    const seenInvestment = new Set<string>();
    const investmentInsert = db.prepare(`
      INSERT INTO investment_account_balances
        (month,account_key,principal,market_value,cash_balance)
      VALUES (?,?,?,?,?)
    `);
    investmentAccounts.forEach((row) => {
      const key = resolveKey(text(row.account_key), row.name, "investment");
      if (definitions.get(key) !== "investment" || seenInvestment.has(key)) {
        throw new RepositoryValidationError({ code: "account.investment_invalid" });
      }
      seenInvestment.add(key);
      investmentInsert.run(
        month, key,
        finiteNumber(row.principal, { nonNegative: true }),
        finiteNumber(row.market_value, { nonNegative: true }),
        finiteNumber(row.cash_balance, { nonNegative: true })
      );
    });
    const missingInvestment = requiredInvestment.map(({ value }) => text(value)).filter((key) => !seenInvestment.has(key));
    if (missingInvestment.length) {
      throw new RepositoryValidationError({
        code: "account.investment_missing",
        params: { account_keys: missingInvestment }
      });
    }
    return [...seenCash, ...seenInvestment];
  }

  private saveFixedAssets(
    db: DatabaseSync,
    month: string,
    fixedAssets: FixedAsset[]
  ): void {
    const existingAssets = new Map(rows(db.prepare(
      "SELECT id,asset_key FROM fixed_assets WHERE month=?"
    ).all(month)).map((row) => [text(row.asset_key), Number(row.id)]));
    const existingById = new Map(rows(db.prepare(
      "SELECT id,asset_key FROM fixed_assets WHERE month=?"
    ).all(month)).map((row) => [Number(row.id), text(row.asset_key)]));
    const submittedAssets = new Set<string>();
    const insertAsset = db.prepare(`
      INSERT INTO fixed_assets
        (month,asset_key,asset_name,category,purchase_date,purchase_price,status,note)
      VALUES (?,?,?,?,?,?,?,?)
    `);
    const updateAsset = db.prepare(`
      UPDATE fixed_assets SET
        asset_name=?,category=?,purchase_date=?,purchase_price=?,status=?,note=?
      WHERE id=? AND month=?
    `);
    fixedAssets.forEach((source, index) => {
      const sourceId = source.id === undefined || source.id === null
        ? null : Number(source.id);
      const existingKey = sourceId === null ? undefined : existingById.get(sourceId);
      if (sourceId !== null && !existingKey) {
        throw new RepositoryValidationError({ code: "fixed_asset.id_invalid" });
      }
      const row = normalizeAsset(
        existingKey && !text(source.asset_key)
          ? { ...source, asset_key: existingKey }
          : source,
        index
      );
      if (sourceId !== null && row.asset_key !== existingKey) {
        throw new RepositoryValidationError({ code: "fixed_asset.identity_conflict" });
      }
      if (submittedAssets.has(row.asset_key)) {
        throw new RepositoryValidationError({ code: "fixed_asset.key_duplicate" });
      }
      submittedAssets.add(row.asset_key);
      const id = existingAssets.get(row.asset_key);
      const values = [
        row.asset_name, row.category, row.purchase_date ?? null,
        row.purchase_price, row.status, row.note
      ] as const;
      if (id) updateAsset.run(...values, id, month);
      else insertAsset.run(month, row.asset_key, ...values);
    });
    const deleteAsset = db.prepare("DELETE FROM fixed_assets WHERE id=?");
    for (const [key, id] of existingAssets) {
      if (!submittedAssets.has(key)) deleteAsset.run(id);
    }
  }

  private debtRowsForMonth(
    db: DatabaseSync,
    month: string,
    viewState: boolean
  ): DebtRecord[] {
    if (!isMonth(month)) throw new RepositoryValidationError({ code: "month.invalid", params: { month } });
    const start = `${month}-01`;
    const end = monthEnd(month);
    return rows(db.prepare(`
      SELECT * FROM debt_manager
      WHERE start_date<=?
        AND (
          is_paid=0
          OR paid_date>?
          OR (
            paid_date>=?
            AND paid_date<=?
          )
          OR (
            start_date>=?
            AND start_date<=?
          )
        )
      ORDER BY
        CASE
          WHEN is_paid=0 OR paid_date>? THEN 0
          ELSE 1
        END,
        start_date DESC,
        id
    `).all(end, end, start, end, start, end, end)).map((row) => {
      const debt = debtFromRow(row);
      return viewState
        ? {
            ...debt,
            is_paid: Boolean(debt.is_paid && debt.paid_date && debt.paid_date <= end)
          }
        : debt;
    });
  }

  private saveMonthDebtRows(
    db: DatabaseSync,
    month: string,
    expectedRevision: number,
    input: DebtRecord[]
  ): void {
    const current = this.context.monthDebts(db, month);
    if (current.revision !== expectedRevision) {
      throw new RevisionConflictError(expectedRevision, current.revision);
    }
    const end = monthEnd(month);
    const currentFacts = new Map(
      this.debtRowsForMonth(db, month, false)
        .filter((row) => row.id !== undefined)
        .map((row) => [Number(row.id), row])
    );
    const submitted = new Set<number>();
    const insert = db.prepare(`
      INSERT INTO debt_manager
        (description,counterparty,amount,start_date,is_paid,paid_date)
      VALUES (?,?,?,?,?,?)
    `);
    const update = db.prepare(`
      UPDATE debt_manager SET
        description=?,counterparty=?,amount=?,start_date=?,is_paid=?,paid_date=?
      WHERE id=?
    `);
    for (const row of input) {
      const id = row.id === undefined || row.id === null ? null : Number(row.id);
      const source = id === null ? null : currentFacts.get(id);
      if (id !== null) {
        if (!source || submitted.has(id)) throw new RepositoryValidationError({ code: "debt.id_invalid" });
        submitted.add(id);
      }
      const startsThisMonth = source ? source.start_date.slice(0, 7) === month : true;
      const nextPaidInThisMonth = boolean(row.is_paid);
      const description = startsThisMonth ? text(row.description) : source?.description ?? "";
      const counterparty = startsThisMonth ? text(row.counterparty) : source?.counterparty ?? "";
      const amount = startsThisMonth
        ? finiteNumber(row.amount, { label: "借款金额" })
        : source?.amount ?? 0;
      const sourcePaidInFuture = Boolean(
        source?.is_paid && source.paid_date && source.paid_date > end
      );
      if (source && sourcePaidInFuture && (
        nextPaidInThisMonth
        || description !== source.description
        || counterparty !== source.counterparty
        || amount !== source.amount
      )) {
        throw new RepositoryValidationError({
          code: "debt.future_locked",
          params: { paid_date: source.paid_date ?? "" }
        });
      }
      const sourcePaidInThisMonth = Boolean(
        source?.is_paid && source.paid_date && source.paid_date <= end
      );
      const paidDate = nextPaidInThisMonth
        ? sourcePaidInThisMonth ? source?.paid_date ?? end : end
        : source?.is_paid && source.paid_date && source.paid_date > end
          ? source.paid_date
          : null;
      const values = [
        description,
        counterparty,
        amount,
        source?.start_date ?? `${month}-01`,
        paidDate !== null ? 1 : 0,
        paidDate
      ] as const;
      if (id === null) insert.run(...values);
      else update.run(...values, id);
    }
    const remove = db.prepare("DELETE FROM debt_manager WHERE id=?");
    for (const row of currentFacts.values()) {
      if (row.id === undefined || submitted.has(Number(row.id))) continue;
      if (row.start_date.slice(0, 7) === month) {
        if (row.is_paid && row.paid_date && row.paid_date > end) {
          throw new RepositoryValidationError({
            code: "debt.future_locked",
            params: { paid_date: row.paid_date }
          });
        }
        remove.run(Number(row.id));
      }
    }
  }

  saveDebts(db: DatabaseSync, expectedRevision: number, input: Row[]): void {
    const current = this.context.debts(db);
    if (current.revision !== expectedRevision) {
      throw new RevisionConflictError(expectedRevision, current.revision);
    }
    const existingRows = rows(db.prepare("SELECT * FROM debt_manager").all())
      .map(debtFromRow);
    const existing = new Map(existingRows.flatMap((row) =>
      row.id === undefined ? [] : [[Number(row.id), row] as const]
    ));
    const submitted = new Set<number>();
    const currentEnd = monthEnd(localMonth());
    const isFutureLocked = (row: DebtRecord): boolean => Boolean(
      row.is_paid && row.paid_date && row.paid_date > currentEnd
    );
    const insert = db.prepare(`
      INSERT INTO debt_manager
        (description,counterparty,amount,start_date,is_paid,paid_date)
      VALUES (?,?,?,?,?,?)
    `);
    const update = db.prepare(`
      UPDATE debt_manager SET
        description=?,counterparty=?,amount=?,start_date=?,is_paid=?,paid_date=?
      WHERE id=?
    `);
    for (const row of input) {
      let startDate: string;
      let paidDate: string | null = null;
      try {
        startDate = normalizeDate(row.start_date);
      } catch {
        throw new RepositoryValidationError({ code: "debt.start_date_invalid" });
      }
      if (text(row.paid_date)) {
        try { paidDate = normalizeDate(row.paid_date); } catch {
          throw new RepositoryValidationError({ code: "debt.paid_date_invalid" });
        }
      }
      const isPaid = boolean(row.is_paid);
      if (isPaid && !paidDate) throw new RepositoryValidationError({ code: "debt.paid_date_required" });
      if (!isPaid && paidDate) throw new RepositoryValidationError({ code: "debt.paid_date_unexpected" });
      if (paidDate && paidDate < startDate) {
        throw new RepositoryValidationError({ code: "debt.paid_date_before_start" });
      }
      const id = row.id === undefined || row.id === null ? null : Number(row.id);
      const source = id === null ? null : existing.get(id);
      if (id !== null && (!source || submitted.has(id))) {
        throw new RepositoryValidationError({ code: "debt.id_invalid" });
      }
      if (source && isFutureLocked(source) && (
        text(source.description) !== text(row.description)
        || text(source.counterparty) !== text(row.counterparty)
        || source.amount !== finiteNumber(row.amount)
        || source.start_date !== startDate
        || source.is_paid !== isPaid
        || (source.paid_date ?? null) !== paidDate
      )) {
        throw new RepositoryValidationError({
          code: "debt.future_locked",
          params: { paid_date: source.paid_date ?? "" }
        });
      }
      const values = [
        text(row.description), text(row.counterparty), finiteNumber(row.amount),
        startDate, isPaid ? 1 : 0, paidDate
      ] as const;
      if (id === null) {
        insert.run(...values);
      } else {
        submitted.add(id);
        update.run(...values, id);
      }
    }
    const remove = db.prepare("DELETE FROM debt_manager WHERE id=?");
    for (const [id, row] of existing) {
      if (submitted.has(id)) continue;
      if (isFutureLocked(row)) {
        throw new RepositoryValidationError({
          code: "debt.future_locked",
          params: { paid_date: row.paid_date ?? "" }
        });
      }
      remove.run(id);
    }
  }
}
