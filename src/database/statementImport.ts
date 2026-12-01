import type { DatabaseSync } from "node:sqlite";
import { normalizeRuleKey, ruleCategoryType } from "../domain/rules";
import type { StatementResult, StatementRow } from "../types/statement";
import { DEBT_TYPES, type DebtMovementType } from "../types/statement";
import { AssetTrackError } from "../application/errors";
import { storedRuleMatcher } from "./storedRules";
import { text } from "./repositoryPrimitives";

export interface StatementImportInput {
  filename: string;
  digest: string;
  content: string;
  rows: StatementRow[];
  allowExisting: boolean;
}

function statementError(code: string, message: string): never {
  throw new AssetTrackError({ code, message, status: 422 });
}

function cents(amount: number): number {
  return Math.round(amount * 100);
}

function applyDebtRow(db: DatabaseSync, entry: StatementRow, importId: number): void {
  if (!entry.counterparty) statementError("statement.debt_party", `第 ${entry.row} 行借款需要填写交易对方。`);
  if (entry.type === "借入" || entry.type === "借出") {
    db.prepare(`INSERT INTO debt_manager(description,counterparty,amount,start_date,import_id,source_row)
      VALUES (?,?,?,?,?,?)`).run(entry.product, entry.counterparty, entry.type === "借入" ? entry.amount : -entry.amount,
      entry.date, importId, entry.row);
    return;
  }
  const open = db.prepare(`SELECT d.id,d.counterparty,d.description,abs(d.amount) AS principal,
    coalesce((SELECT sum(p.amount) FROM debt_repayments p WHERE p.debt_id=d.id),0) AS repaid
    FROM debt_manager d WHERE d.start_date<=? AND d.is_paid=0 AND d.amount ${entry.type === "偿还" ? ">" : "<"} 0`)
    .all(entry.date)
    .filter((debt) => normalizeRuleKey(debt.counterparty) === normalizeRuleKey(entry.counterparty)
      && cents(Number(debt.principal)) - cents(Number(debt.repaid)) >= cents(entry.amount));
  const exact = entry.product ? open.filter((debt) => normalizeRuleKey(debt.description) === normalizeRuleKey(entry.product)) : [];
  const candidates = exact.length ? exact : open;
  if (candidates.length !== 1) statementError("statement.debt_match",
    `第 ${entry.row} 行${entry.type}无法唯一匹配未结借款。请核对交易对方、借款说明和金额。`);
  db.prepare("INSERT INTO debt_repayments(debt_id,date,amount,import_id,source_row) VALUES (?,?,?,?,?)")
    .run(Number(candidates[0].id), entry.date, entry.amount, importId, entry.row);
}

export function writeStatement(db: DatabaseSync, month: string, input: StatementImportInput): Omit<StatementResult, "workspace"> {
  const result: Omit<StatementResult, "workspace"> = {
    month, duplicate: false, rows: input.rows.length, summary: {}, unclassified: 0, warnings: []
  };
  const duplicate = db.prepare("SELECT id FROM statement_imports WHERE month=? AND digest=?").get(month, input.digest);
  if (duplicate) return { ...result, duplicate: true };
  const hasEntries = db.prepare(`SELECT 1 FROM transactions WHERE month=?
    UNION ALL SELECT 1 FROM debt_manager WHERE substr(start_date,1,7)=?
    UNION ALL SELECT 1 FROM debt_repayments WHERE substr(date,1,7)=? LIMIT 1`).get(month, month, month);
  if (hasEntries && !input.allowExisting) statementError("statement.existing_month", "本月已有流水。请确认这是未入账的补充账单后再导入。");
  if (hasEntries) {
    const previousTransaction = db.prepare(`SELECT 1 FROM transactions WHERE month=? AND transaction_date=? AND type=?
      AND amount=? AND product=? AND counterparty=? LIMIT 1`);
    const previousLoan = db.prepare(`SELECT 1 FROM debt_manager WHERE start_date=? AND amount=?
      AND description=? AND counterparty=? LIMIT 1`);
    const previousRepayment = db.prepare(`SELECT 1 FROM debt_repayments p JOIN debt_manager d ON d.id=p.debt_id
      WHERE p.date=? AND p.amount=? AND sign(d.amount)=? AND d.description=? AND d.counterparty=? LIMIT 1`);
    const manualLoan = db.prepare(`SELECT description,counterparty FROM debt_manager
      WHERE start_date=? AND amount=? AND import_id IS NULL`);
    const manualRepayment = db.prepare(`SELECT d.counterparty FROM debt_repayments p JOIN debt_manager d ON d.id=p.debt_id
      WHERE p.date=? AND p.amount=? AND sign(d.amount)=? AND p.import_id IS NULL`);
    const duplicateRows = input.rows.filter((entry) => {
      const sameParty = (row: { counterparty?: unknown }) =>
        normalizeRuleKey(row.counterparty) === normalizeRuleKey(entry.counterparty);
      if (entry.type === "借入" || entry.type === "借出") {
        const amount = entry.type === "借入" ? entry.amount : -entry.amount;
        return previousLoan.get(entry.date, amount, entry.product, entry.counterparty)
          || manualLoan.all(entry.date, amount).some(row => sameParty(row) && (
            !entry.product || !row.description || normalizeRuleKey(row.description) === normalizeRuleKey(entry.product)
          ));
      }
      if (entry.type === "偿还" || entry.type === "收回") {
        const direction = entry.type === "偿还" ? 1 : -1;
        return previousRepayment.get(entry.date, entry.amount, direction, entry.product, entry.counterparty)
          || manualRepayment.all(entry.date, entry.amount, direction).some(sameParty);
      }
      return previousTransaction.get(month, entry.date, entry.type, entry.amount, entry.product, entry.counterparty);
    });
    if (duplicateRows.length) statementError("statement.row_overlap",
      `账单第 ${duplicateRows.map((row) => row.row).join("、")} 行疑似已经入账。请核对后提交只含新增流水的文件。`);
  }

  const categories = new Map(db.prepare("SELECT category_key,name,transaction_type FROM category_definitions WHERE is_active=1").all()
    .map(row => [JSON.stringify([row.transaction_type, row.name]), row]));
  const missingCategories = input.rows.filter(entry => entry.category
    && !categories.has(JSON.stringify([ruleCategoryType(entry.type), entry.category])));
  if (missingCategories.length) statementError("statement.category",
    missingCategories.map(entry => `第 ${entry.row} 行的分类「${entry.category}」未在配置中启用，或不适用于「${entry.type}」。`).join("\n"));

  const importId = Number(db.prepare("INSERT INTO statement_imports(month,filename,digest,content,row_count) VALUES (?,?,?,?,?)")
    .run(month, input.filename, input.digest, input.content, input.rows.length).lastInsertRowid);
  const tags = new Map(db.prepare("SELECT tag_key,name FROM tags WHERE is_active=1").all().map((row) => [text(row.name), text(row.tag_key)]));
  const matcher = storedRuleMatcher(db);
  const insert = db.prepare(`INSERT INTO transactions(month,transaction_date,type,category_key,category,
    counterparty,product,amount,source,unified_product_name,import_id,source_row) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insertTag = db.prepare("INSERT INTO transaction_tags(transaction_id,tag_key) VALUES (?,?)");
  for (const entry of [...input.rows].sort((left, right) => left.date.localeCompare(right.date) || left.row - right.row)) {
    const previous = result.summary[entry.type] ?? { rows: 0, amount: 0 };
    result.summary[entry.type] = { rows: previous.rows + 1, amount: (cents(previous.amount) + cents(entry.amount)) / 100 };
    if (DEBT_TYPES.includes(entry.type as DebtMovementType)) {
      applyDebtRow(db, entry, importId);
      continue;
    }
    const categoryType = ruleCategoryType(entry.type);
    const given = categories.get(JSON.stringify([categoryType, entry.category]));
    const matched = categoryType ? matcher.resolve({ transaction_date: entry.date, type: entry.type,
      amount: entry.amount, product: entry.product, counterparty: entry.counterparty, category: "",
      unified_product_name: entry.project }) : null;
    const useMatch = !given && matched?.status === "matched";
    const ruleProject = matched?.status === "matched" && (useMatch || text(given?.category_key) === matched.category_key)
      ? matched.unified_product_name ?? null : null;
    const categoryKey = text(given?.category_key) || (useMatch ? text(matched.category_key) : "");
    const category = text(given?.name) || (useMatch ? text(matched.category) : "");
    if (categoryType && !categoryKey) result.unclassified++;
    if (!given && matched?.status === "conflict") {
      const ids = matched.rule_ids.map(id => `#${id}`).join("、");
      result.warnings.push(matched.project_alias
        ? `第 ${entry.row} 行${matched.reason}（规则 ${ids}）`
        : `第 ${entry.row} 行匹配规则 ${ids} 冲突`);
    }
    const id = Number(insert.run(month, entry.date, entry.type, categoryKey || null, category, entry.counterparty,
      entry.product, entry.amount, `${input.filename} #${entry.row}`, entry.project || ruleProject, importId, entry.row).lastInsertRowid);
    for (const name of new Set(entry.tags)) {
      const key = tags.get(name);
      if (key) insertTag.run(id, key);
      else result.warnings.push(`第 ${entry.row} 行未知标签：${name}`);
    }
  }
  return result;
}
