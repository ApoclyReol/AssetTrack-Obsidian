import type { DatabaseSync } from "node:sqlite";
import type {
  AnnualFixedAsset,
  CurrentAsset,
  MonthOverview
} from "../types/month";
import type {
  AnalysisTrendRow,
  IncomeComparison,
  SpendingComparison,
  AnnualCostAudit,
  AnnualOverview,
  LedgerReportData,
  MonthlyCalculation,
  RecurringExpenseSummary
} from "../types/analysis";
import type {
  CashAccountBalance,
  CategoryDefinition,
  InvestmentAccountAnalysis,
  InvestmentAccountBalance,
  AttributeOption,
  AttributeGroup,
  TagDefinition
} from "../types/configuration";
import type {
  Transaction
} from "../types/transactions";
import {
  buildAnnualRows,
  calculateMonthly,
  categoryHasAttribute,
  explainReconciliation,
  LEGACY_CATEGORY_ALIASES,
  TAXONOMY_ATTRIBUTE_KEYS,
  previousMonths,
  type ExtendedAnnualRow
} from "../domain/calculator";
import { normalizeProductKey } from "../domain/rules";
import {
  isMonth,
  monthEnd,
  previousMonth,
  shiftMonth
} from "../domain/dates";
import {
  createMonthReadWindow,
  MONTHLY_ANALYSIS_MONTHS,
  sampleMonths
} from "../domain/readWindows";
import { roundHalfEven, sum } from "../domain/money";
import { transactionWindowPredicate } from "./readWindowSql";
import type { AnalysisRuntimeSettings } from "../types/settings";
import { RepositoryValidationError, type Row, rows, text, fixedAssetFromRow, transactionFromRow } from "./repositoryPrimitives";

export interface AnalysisReadContext {
  reconciliationTolerance: number;
  getMonths(db: DatabaseSync): string[];
  savedMonths(db: DatabaseSync): string[];
  categoryDefinitions(db: DatabaseSync): CategoryDefinition[];
  attributeGroups?(db: DatabaseSync): AttributeGroup[];
  attributeOptions?(db: DatabaseSync): AttributeOption[];
  tagDefinitions?(db: DatabaseSync): TagDefinition[];
  cashAccounts(db: DatabaseSync, month: string): CashAccountBalance[];
  investmentAccounts(db: DatabaseSync, month: string): InvestmentAccountBalance[];
}

export class AnalysisReadModel {
  constructor(private readonly context: AnalysisReadContext) {}

  updateRuntimeSettings(settings: AnalysisRuntimeSettings): void {
    this.context.reconciliationTolerance = settings.reconciliationTolerance;
  }

  ledgerReport(db: DatabaseSync, period: string): LedgerReportData {
    const annual = /^\d{4}$/.test(period);
    if (!annual && !isMonth(period)) {
      throw new RepositoryValidationError({ code: "month.invalid", params: { month: period } });
    }
    const startMonth = annual ? `${period}-01` : period;
    const endMonth = annual ? `${period}-12` : period;
    const recordedMonths = this.context.savedMonths(db)
      .filter((month) => month >= startMonth && month <= endMonth);
    const bounds = transactionWindowPredicate(createMonthReadWindow("analysis", startMonth, endMonth));
    const transactions = rows(db.prepare(`
      SELECT t.id,t.transaction_date,t.type,t.category_key,COALESCE(d.name,t.category) AS category,
             t.counterparty,t.product,t.amount,t.unified_product_name
      FROM month_status m JOIN transactions t ON t.month=m.month
      LEFT JOIN category_definitions d ON d.category_key=t.category_key
      WHERE m.status IN ('saved','locked')
        AND ${bounds.sql}
        AND t.type IN ('收入','支出','代付')
      ORDER BY t.transaction_date DESC,t.id DESC
    `).all(...bounds.parameters)).map(transactionFromRow);
    return { recordedMonths, transactions };
  }

  private transactionsByMonth(
    db: DatabaseSync,
    months: string[],
    knownTransactions: Map<string, Transaction[]> = new Map()
  ): Map<string, Transaction[]> {
    const orderedMonths = [...new Set(months)].sort();
    const grouped = new Map<string, Transaction[]>(orderedMonths.map((month) => {
      const known = knownTransactions.get(month);
      return [month, known ? [...known] : []];
    }));
    const missingMonths = orderedMonths.filter((month) => !knownTransactions.has(month));
    if (!missingMonths.length) return grouped;
    const placeholders = missingMonths.map(() => "?").join(",");
    for (const row of rows(db.prepare(
      `SELECT id,month,transaction_date,type,category_key,category,counterparty,
              product,source,account_key,amount,
              COALESCE((SELECT json_group_array(tag_key) FROM transaction_tags tt WHERE tt.transaction_id=transactions.id),'[]') AS tag_keys
       FROM transactions WHERE month IN (${placeholders}) ORDER BY month,id`
    ).all(...missingMonths))) {
      const month = text(row.month);
      grouped.get(month)?.push(transactionFromRow(row));
    }
    return grouped;
  }

  private dimensionSummary(
    transactions: Transaction[],
    categories: CategoryDefinition[],
    groups: AttributeGroup[],
    options: AttributeOption[],
    tags: TagDefinition[]
  ): Pick<NonNullable<MonthOverview["attribute_summary"]>, never> & {
    attributes: NonNullable<MonthOverview["attribute_summary"]>;
    tags: NonNullable<MonthOverview["tag_summary"]>;
  } {
    const categoryByKey = new Map(categories.map((row) => [row.category_key, row]));
    const optionByKey = new Map(options.map((row) => [row.attribute_key, row]));
    const groupByKey = new Map(groups.map((row) => [row.group_key, row]));
    const tagByKey = new Map(tags.map((row) => [row.tag_key, row]));
    const amountForAnalysis = (row: Transaction): number =>
      row.type === "代付" ? -Number(row.amount || 0) : Number(row.amount || 0);
    const attributes = new Map<string, { group_key: string; group: string; attribute_key: string; attribute: string; amount: number; transaction_count: number }>();
    const tagValues = new Map<string, { tag_key: string; tag: string; amount: number; transaction_count: number; categories: Map<string, number> }>();
    transactions
      // The three structure views describe spending.  Income and investment
      // rows can still carry tags and are persisted normally, but they do not
      // enter the spending structure totals.
      .filter((row) => row.type === "支出" || row.type === "代付")
      .forEach((row) => {
        const amount = amountForAnalysis(row);
        const category = categoryByKey.get(row.category_key ?? "") ?? categories.find((item) => item.name === row.category);
        (category?.attribute_keys ?? []).forEach((attributeKey) => {
          const option = optionByKey.get(attributeKey);
          if (!option) return;
          const group = groupByKey.get(option.group_key);
          const key = `${option.group_key}\u0000${attributeKey}`;
          const current = attributes.get(key) ?? {
            group_key: option.group_key,
            group: group?.name ?? option.group_key,
            attribute_key: attributeKey,
            attribute: option.name,
            amount: 0,
            transaction_count: 0
          };
          current.amount += amount;
          current.transaction_count += 1;
          attributes.set(key, current);
        });
        (row.tag_keys ?? []).forEach((tagKey) => {
          const tag = tagByKey.get(tagKey);
          if (!tag) return;
          const current = tagValues.get(tagKey) ?? {
            tag_key: tagKey,
            tag: tag.name,
            amount: 0,
            transaction_count: 0,
            categories: new Map<string, number>()
          };
          current.amount += amount;
          current.transaction_count += 1;
          if (category?.name) {
            current.categories.set(category.name, (current.categories.get(category.name) ?? 0) + amount);
          }
          tagValues.set(tagKey, current);
        });
      });
    return {
      attributes: [...attributes.values()]
        .map((row) => ({ ...row, amount: roundHalfEven(row.amount) }))
        .sort((left, right) => left.group.localeCompare(right.group) || left.attribute.localeCompare(right.attribute)),
      tags: [...tagValues.values()]
        .map((row) => ({
          tag_key: row.tag_key,
          tag: row.tag,
          amount: roundHalfEven(row.amount),
          transaction_count: row.transaction_count,
          categories: [...row.categories]
            .map(([category, amount]) => ({ category, amount: roundHalfEven(amount) }))
            .sort((left, right) => Math.abs(right.amount) - Math.abs(left.amount))
        }))
        .sort((left, right) => Math.abs(right.amount) - Math.abs(left.amount))
    };
  }

  private spendingDimensions(
    db: DatabaseSync,
    transactions: Transaction[],
    categories: CategoryDefinition[],
    monthly = calculateMonthly(transactions, categories)
  ): SpendingComparison["current"] {
    const { attributes, tags } = this.dimensionSummary(
      transactions, categories, this.context.attributeGroups?.(db) ?? [],
      this.context.attributeOptions?.(db) ?? [], this.context.tagDefinitions?.(db) ?? []
    );
    const category = Object.entries(monthly.category_summary)
      .map(([key, amount]) => ({ key, label: key, amount }));
    const uncategorized = roundHalfEven(monthly.total_expense - sum(category.map((row) => row.amount)));
    if (uncategorized) category.push({ key: "", label: "", amount: uncategorized });
    return {
      category,
      attribute: attributes.map((row) => ({
        key: row.attribute_key, label: `${row.group} · ${row.attribute}`, amount: row.amount
      })),
      tag: tags.map((row) => ({ key: row.tag_key, label: row.tag, amount: row.amount }))
    };
  }

  private incomeCategories(transactions: Transaction[], categories: CategoryDefinition[]): IncomeComparison["current"] {
    const categoryNames = new Map(categories.map((row) => [row.category_key, row.name]));
    const amounts = new Map<string, number>();
    for (const row of transactions) {
      if (row.type !== "收入") continue;
      const label = (row.category_key && categoryNames.get(row.category_key))
        || (LEGACY_CATEGORY_ALIASES[row.category] ?? row.category);
      amounts.set(label, (amounts.get(label) ?? 0) + row.amount);
    }
    return [...amounts].map(([label, amount]) => ({ key: label, label, amount: roundHalfEven(amount) }));
  }

  private quarterlyTrend(db: DatabaseSync, months: string[]): AnalysisTrendRow[] {
    const monthly = new Map(rows(db.prepare(`
      SELECT month,
        SUM(CASE WHEN type='收入' THEN amount ELSE 0 END) AS income,
        SUM(CASE WHEN type='支出' THEN amount WHEN type='代付' THEN -amount ELSE 0 END) AS expense
      FROM transactions GROUP BY month
    `).all()).map((row) => [text(row.month), row]));
    const quarters = new Map<string, AnalysisTrendRow>();
    for (const month of months) {
      const period = `${month.slice(0, 4)} Q${Math.ceil(Number(month.slice(5)) / 3)}`;
      const quarter = quarters.get(period) ?? { period, total_income: 0, total_expense: 0, savings_rate: null };
      quarter.total_income += Number(monthly.get(month)?.income ?? 0);
      quarter.total_expense += Number(monthly.get(month)?.expense ?? 0);
      quarters.set(period, quarter);
    }
    return [...quarters.values()].map((quarter) => ({
      ...quarter,
      total_income: roundHalfEven(quarter.total_income),
      total_expense: roundHalfEven(quarter.total_expense),
      savings_rate: quarter.total_income > 0
        ? roundHalfEven((quarter.total_income - quarter.total_expense) / quarter.total_income * 100, 1)
        : null
    }));
  }

  private monthlyByMonth(
    db: DatabaseSync,
    categories: CategoryDefinition[],
    months: string[],
    knownTransactions: Map<string, Transaction[]> = new Map()
  ): Map<string, MonthlyCalculation> {
    const orderedMonths = [...new Set(months)].sort();
    if (!orderedMonths.length) return new Map();
    const grouped = this.transactionsByMonth(db, orderedMonths, knownTransactions);
    return new Map([...orderedMonths].map((month) => [
      month,
      calculateMonthly(grouped.get(month) ?? [], categories)
    ]));
  }

  private activeDebtByMonth(
    db: DatabaseSync,
    months: string[]
  ): Map<string, number> {
    const orderedMonths = [...new Set(months)].sort();
    if (!orderedMonths.length) return new Map();
    const netDebt = db.prepare(`SELECT coalesce(sum(
      CASE WHEN d.is_paid=1 AND d.paid_date<= ? THEN 0 ELSE d.amount
        - sign(d.amount) * coalesce((SELECT sum(p.amount) FROM debt_repayments p
          WHERE p.debt_id=d.id AND p.date<= ?),0) END),0) AS total
      FROM debt_manager d WHERE d.start_date<= ?`);
    return new Map(orderedMonths.map((month) => {
      const end = monthEnd(month);
      return [month, roundHalfEven(Number(netDebt.get(end, end, end)?.total ?? 0))];
    }));
  }

  private annualRows(
    db: DatabaseSync,
    months: string[],
    categories = this.context.categoryDefinitions(db),
    knownTransactions: Map<string, Transaction[]> = new Map()
  ): ExtendedAnnualRow[] {
    const orderedMonths = [...new Set(months)].sort();
    if (!orderedMonths.length) return [];
    const placeholders = orderedMonths.map(() => "?").join(",");
    const monthly = this.monthlyByMonth(db, categories, orderedMonths, knownTransactions);
    const debts = this.activeDebtByMonth(db, orderedMonths);
    const cash = new Map(rows(db.prepare(`
      SELECT month,SUM(balance) AS total
      FROM cash_account_balances WHERE month IN (${placeholders}) GROUP BY month
    `).all(...orderedMonths)).map((row) => [text(row.month), Number(row.total ?? 0)]));
    const investments = new Map(rows(db.prepare(`
      SELECT month,SUM(principal) AS principal,SUM(market_value) AS market_value,
             SUM(cash_balance) AS cash_balance
      FROM investment_account_balances WHERE month IN (${placeholders}) GROUP BY month
    `).all(...orderedMonths)).map((row) => [text(row.month), row]));
    return buildAnnualRows(orderedMonths.map((month) => {
      const investment = investments.get(month);
      return {
        month,
        cash: cash.get(month) ?? 0,
        debt: debts.get(month) ?? 0,
        principal: Number(investment?.principal ?? 0),
        market_value: Number(investment?.market_value ?? 0),
        investment_cash: Number(investment?.cash_balance ?? 0),
        monthly: monthly.get(month)
          ?? calculateMonthly([], categories)
      };
    }));
  }

  private anomalyRows(
    month: string,
    current: Transaction[],
    history: Array<Transaction & { month: string }>,
    categories: CategoryDefinition[]
  ): MonthOverview["anomalies"] {
    const categoryByKey = new Map(categories.map((row) => [row.category_key, row]));
    const categoryByName = new Map(categories.map((row) => [row.name, row]));
    const categoryName = (row: Transaction): string => {
      const definition = row.category_key
        ? categoryByKey.get(row.category_key)
        : categoryByName.get(row.category);
      return definition?.name ?? row.category;
    };
    const currentExpense = current.filter((row) => row.type === "支出");
    const currentByCategory = new Map<string, number>();
    currentExpense.forEach((row) => {
      const category = categoryName(row);
      currentByCategory.set(
        category,
        (currentByCategory.get(category) ?? 0) + row.amount
      );
    });
    const periodic = new Set(categories.filter(
      (row) => row.transaction_type === "支出"
        && categoryHasAttribute(row, TAXONOMY_ATTRIBUTE_KEYS.recurring)
    ).map((row) => row.name));
    const bigTicketCategories = new Set(categories.filter(
      (row) => row.transaction_type === "支出"
        && categoryHasAttribute(row, TAXONOMY_ATTRIBUTE_KEYS.bigTicket)
    ).map((row) => row.name));
    const categoryChanges: Array<Record<string, string | number>> = [];
    const missingPeriodic: Array<Record<string, string | number>> = [];
    for (const window of [1, 3]) {
      const months = previousMonths(month, window);
      const selected = history.filter(
        (row) => row.type === "支出" && months.includes(row.month)
      );
      if (!selected.length) continue;
      const monthCategory = new Map<string, Map<string, number>>();
      months.forEach((value) => monthCategory.set(value, new Map()));
      selected.forEach((row) => {
        const values = monthCategory.get(row.month)!;
        const category = categoryName(row);
        values.set(category, (values.get(category) ?? 0) + row.amount);
      });
      const allCategories = new Set(currentByCategory.keys());
      monthCategory.forEach((values) => values.forEach((_amount, category) => allCategories.add(category)));
      const label = window === 1 ? "较上月" : `较近${window}月均值`;
      for (const category of [...allCategories].sort()) {
        const currentAmount = currentByCategory.get(category) ?? 0;
        const average = sum(months.map(
          (value) => monthCategory.get(value)?.get(category) ?? 0
        )) / window;
        const delta = currentAmount - average;
        const appeared = months.filter(
          (value) => (monthCategory.get(value)?.get(category) ?? 0) > 0
        ).length;
        if (
          periodic.has(category) && currentAmount <= 0
          && appeared >= (window === 1 ? 1 : 2) && average > 0
        ) {
          missingPeriodic.push({
            "对比口径": label,
            "分类": category,
            "历史出现月数": appeared,
            "历史基准": roundHalfEven(average),
            "判断": "周期项本月未出现，建议确认是否漏记或已取消"
          });
        }
        const threshold = Math.max(100, average * 0.3);
        if (
          bigTicketCategories.has(category)
          || Math.abs(delta) < threshold
        ) {
          continue;
        }
        categoryChanges.push({
          "对比口径": label,
          "分类": category,
          "本月金额": roundHalfEven(currentAmount),
          "历史基准": roundHalfEven(average),
          "触发阈值": roundHalfEven(threshold),
          "增减方向": delta > 0 ? "增加" : delta < 0 ? "减少" : "持平",
          "增减金额": roundHalfEven(delta),
          "增减比例": average <= 0 && currentAmount > 0
            ? "新增"
            : average > 0 ? `${roundHalfEven(delta / average * 100, 1).toFixed(1)}%` : "0.0%"
        });
      }
    }
    categoryChanges.sort((left, right) =>
      String(left["对比口径"]).localeCompare(String(right["对比口径"]))
      || Math.abs(Number(right["增减金额"])) - Math.abs(Number(left["增减金额"]))
    );
    const historyProducts = new Set(history.map((row) => normalizeProductKey(row.product)));
    const products = new Map<string, { product: string; category: string; amount: number }>();
    currentExpense.forEach((row) => {
      const productKey = normalizeProductKey(row.product);
      const existing = products.get(productKey) ?? {
        product: row.product,
        category: categoryName(row),
        amount: 0
      };
      existing.amount += row.amount;
      products.set(productKey, existing);
    });
    const newBig = [...products]
      .filter(([productKey, value]) =>
        productKey
        && !historyProducts.has(productKey)
        && bigTicketCategories.has(value.category)
      )
      .map(([, value]) => ({
        "商品": value.product,
        "分类": value.category,
        "金额": roundHalfEven(value.amount),
        "判断": "过去 12 个月未出现的大额商品"
      }))
      .sort((left, right) => right["金额"] - left["金额"]);
    return {
      category_changes: categoryChanges,
      new_big_items: newBig,
      missing_periodic: missingPeriodic
    };
  }

  monthOverview(
    db: DatabaseSync,
    month: string,
    transactions: Transaction[],
    categories: CategoryDefinition[]
  ): MonthOverview {
    return this.monthOverviewInternal(db, month, transactions, categories, false);
  }

  draftMonthOverview(
    db: DatabaseSync,
    month: string,
    transactions: Transaction[],
    categories: CategoryDefinition[]
  ): MonthOverview {
    return this.monthOverviewInternal(db, month, transactions, categories, true);
  }

  private monthOverviewInternal(
    db: DatabaseSync,
    month: string,
    transactions: Transaction[],
    categories: CategoryDefinition[],
    includeDraftMonth: boolean
  ): MonthOverview {
    const savedMonths = this.context.savedMonths(db);
    const currentIsSaved = savedMonths.includes(month);
    if (!currentIsSaved && !includeDraftMonth) return { available: false };
    const windowFrom = shiftMonth(month, -(MONTHLY_ANALYSIS_MONTHS - 1));
    const analysisMonths = savedMonths
      .filter((candidate) => candidate >= windowFrom && candidate <= month);
    if (includeDraftMonth && !analysisMonths.includes(month)) analysisMonths.push(month);
    analysisMonths.sort();
    const transactionRows = this.transactionsByMonth(
      db,
      analysisMonths,
      new Map([[month, transactions]])
    );
    const allRows = this.annualRows(db, analysisMonths, categories, transactionRows);
    const rowIndex = allRows.findIndex((row) => row.month === month);
    if (rowIndex < 0) return { available: false };
    const row = allRows[rowIndex];
    const monthly = calculateMonthly(
      transactions,
      categories
    );
    const cashAccounts = this.context.cashAccounts(db, month);
    const cashTotal = sum(cashAccounts.map((account) => account.balance));
    const investments = this.context.investmentAccounts(db, month);
    const principal = sum(investments.map((account) => account.principal));
    const marketValue = sum(investments.map((account) => account.market_value));
    const investmentCash = sum(investments.map((account) => account.cash_balance));
    const position = marketValue + investmentCash;
    const aggregateDeposit = monthly.total_deposit;
    const aggregateWithdraw = monthly.total_withdraw;
    const flowAdjustedPosition = position - aggregateDeposit + aggregateWithdraw;
    const flowAdjustedPrincipal = principal - aggregateDeposit + aggregateWithdraw;
    const previousValue = previousMonth(month);
    const previous = rowIndex > 0
      && previousValue !== null
      && savedMonths.includes(previousValue)
      && allRows[rowIndex - 1]?.month === previousValue
      ? allRows[rowIndex - 1]
      : null;
    const previousTransactions = previousValue && savedMonths.includes(previousValue)
      ? transactionRows.get(previousValue) ?? []
      : [];
    const previousMonthly = calculateMonthly(
      previousTransactions,
      categories
    );
    const savedAssetBalances = (candidate: string, table: "cash_account_balances" | "investment_account_balances") =>
      Boolean(db.prepare(`SELECT 1 FROM month_status WHERE month=? AND asset_balances_saved=1
        UNION ALL SELECT 1 FROM ${table} WHERE month=? LIMIT 1`).get(candidate, candidate));
    const previousPosition = previousValue && savedMonths.includes(previousValue)
      && savedAssetBalances(month, "investment_account_balances")
      && savedAssetBalances(previousValue, "investment_account_balances")
      ? sum(this.context.investmentAccounts(db, previousValue).map((account) => account.market_value + account.cash_balance))
      : null;
    const investmentAccounts: InvestmentAccountAnalysis[] = investments.map((account) => ({
      account_key: account.account_key,
      name: account.name ?? account.account_key,
      principal: account.principal,
      market_value: account.market_value,
      cash_balance: account.cash_balance,
      position: roundHalfEven(account.market_value + account.cash_balance)
    }));
    const priorCashSaved = Boolean(previous && previousValue && savedAssetBalances(previousValue, "cash_account_balances"));
    const comparableCash = priorCashSaved && savedAssetBalances(month, "cash_account_balances");
    const comparison = [...new Set([
      ...Object.keys(monthly.category_summary),
      ...Object.keys(previousMonthly.category_summary)
    ])].filter((category) => {
      const definition = categories.find((candidate) => candidate.name === category);
      return !categoryHasAttribute(definition, TAXONOMY_ATTRIBUTE_KEYS.bigTicket);
    }).sort().map((category) => ({
      category,
      current: monthly.category_summary[category] ?? 0,
      previous: previousMonthly.category_summary[category] ?? 0,
      delta: roundHalfEven(
        (monthly.category_summary[category] ?? 0)
        - (previousMonthly.category_summary[category] ?? 0)
      )
    }));
    const necessary = monthly.structure.necessary;
    const controlled = monthly.structure.controlled;
    const structureTotal = necessary + controlled;
    const surplus = row.total_income - row.total_expense;
    const dimensions = this.dimensionSummary(
      transactions.filter((transaction) => transaction.type === "支出" || transaction.type === "代付"),
      categories,
      this.context.attributeGroups?.(db) ?? [],
      this.context.attributeOptions?.(db) ?? [],
      this.context.tagDefinitions?.(db) ?? []
    );
    const previousMonths = previousValue && savedMonths.includes(previousValue) ? [previousValue] : [];
    return {
      available: true,
      analysis_window: createMonthReadWindow("analysis", windowFrom, month),
      spending_comparison: {
        current: this.spendingDimensions(db, transactions, categories, monthly),
        previous: previousMonths.length ? this.spendingDimensions(db, previousTransactions, categories, previousMonthly) : null,
        previousMonths
      },
      income_comparison: {
        current: this.incomeCategories(transactions, categories),
        previous: previousMonths.length ? this.incomeCategories(previousTransactions, categories) : null,
        previousMonths
      },
      metrics: {
        asset_delta: row.asset_delta,
        total_income: row.total_income,
        total_expense: row.total_expense,
        surplus: roundHalfEven(surplus),
        savings_rate: row.total_income > 0
          ? roundHalfEven(surplus / row.total_income * 100) : null,
        cost_assets: row.cost_assets,
        market_net_assets: row.market_net_assets,
        total_assets: row.total_assets
      },
      cash_accounts: cashAccounts.map((account) => ({
        account: account.account ?? account.name ?? "",
        balance: account.balance,
        share_percent: (account as CashAccountBalance & { share_percent: number }).share_percent
      })),
      cash_total: cashTotal,
      investment: {
        principal,
        market_value: marketValue,
        cash_balance: investmentCash,
        position: roundHalfEven(position),
        profit: roundHalfEven(flowAdjustedPosition - flowAdjustedPrincipal),
        roi_percent: flowAdjustedPrincipal > 0
          ? roundHalfEven((flowAdjustedPosition - flowAdjustedPrincipal) / flowAdjustedPrincipal * 100, 1) : 0,
        comparison: {
          available: previousPosition !== null,
          previous_position: previousPosition,
          amount_delta: previousPosition === null
            ? null
            : roundHalfEven(flowAdjustedPosition - previousPosition),
          percent_delta: previousPosition === null || previousPosition === 0
            ? null
            : roundHalfEven(
              (flowAdjustedPosition - previousPosition) / previousPosition * 100,
              1
            )
        }
      },
      investment_accounts: investmentAccounts,
      reconciliation: {
        available: comparableCash && row.theoretical_expense !== null,
        actual: {
          all_out: monthly.all_out,
          daifu: monthly.total_daifu,
          net_expense: monthly.total_expense
        },
        theoretical: {
          previous_cash: priorCashSaved ? previous?.cash ?? null : null,
          income: row.total_income,
          debt_change: row.debt_change,
          cash: row.cash,
          deposit: row.total_deposit,
          withdraw: row.total_withdraw,
          net_expense: row.theoretical_expense
        },
        discrepancy: comparableCash ? row.discrepancy : null,
        explanation: explainReconciliation(
          comparableCash ? row.discrepancy : null,
          this.context.reconciliationTolerance
        )
      },
      anomalies: this.anomalyRows(
        month,
        transactions,
        [...transactionRows.entries()]
          .filter(([candidate]) => candidate < month)
          .flatMap(([candidate, rowsForMonth]) =>
            rowsForMonth.map((row) => ({ ...row, month: candidate }))
          ),
        categories
      ),
      structure: {
        necessary,
        controlled,
        controlled_percent: structureTotal > 0
          ? roundHalfEven(controlled / structureTotal * 100, 1) : 0,
        leverage: necessary > 0 ? roundHalfEven(controlled / necessary) : 0,
        periodic: monthly.structure.periodic,
        daily: monthly.structure.daily,
        occasional: monthly.structure.occasional,
        necessary_categories: categories.filter(
          (category) => category.transaction_type === "支出"
            && categoryHasAttribute(category, TAXONOMY_ATTRIBUTE_KEYS.necessary)
        ).map((category) => category.name),
        controlled_categories: categories.filter(
          (category) => category.transaction_type === "支出"
            && categoryHasAttribute(category, TAXONOMY_ATTRIBUTE_KEYS.controlled)
        ).map((category) => category.name)
      },
      category_summary: Object.entries(monthly.category_summary)
        .filter(([, amount]) => amount !== 0)
        .sort((left, right) => right[1] - left[1])
        .map(([category, amount]) => ({ category, amount })),
      income_transactions: transactions.filter((transaction) => transaction.type === "收入")
        .map((transaction) => ({
          id: transaction.id ?? null,
          transaction_date: transaction.transaction_date,
          product: transaction.product,
          counterparty: transaction.counterparty ?? "",
          category: transaction.category,
          amount: transaction.amount
        }))
        .sort((left, right) => right.transaction_date.localeCompare(left.transaction_date)),
      category_comparison: {
        available: previousTransactions.length > 0,
        previous_month: previousValue,
        rows: comparison
      },
      big_tickets: monthly.big_tickets
      ,attribute_summary: dimensions.attributes
      ,tag_summary: dimensions.tags
    };
  }

  private annualCostAudit(
    db: DatabaseSync,
    year: string,
    annualRows: ExtendedAnnualRow[],
    categories: CategoryDefinition[],
    transactionsByMonth: Map<string, Transaction[]>
  ): AnnualCostAudit {
    const metadata = new Map(categories.map((row) => [row.name, row]));
    const metadataByKey = new Map(categories.map((row) => [row.category_key, row]));
    const categoryName = (row: Transaction): string => {
      const rawCategory = row.category ?? "";
      const legacyCategory = LEGACY_CATEGORY_ALIASES[rawCategory] ?? rawCategory;
      const definition = row.category_key
        ? metadataByKey.get(row.category_key)
        : metadata.get(legacyCategory);
      return definition?.name ?? legacyCategory;
    };
    const expenses = [...transactionsByMonth.entries()]
      .filter(([month]) => month.startsWith(year))
      .flatMap(([month, transactions]) => transactions
        .filter((row) => row.type === "支出" || row.type === "代付")
        .map((row) => ({
          month,
          type: row.type,
          category_key: row.category_key,
          category: categoryName(row),
          product: row.product,
          amount: row.type === "代付" ? -row.amount : row.amount
        })));
    const yearTransactions = [...transactionsByMonth.entries()]
      .filter(([month]) => month.startsWith(year))
      .flatMap(([, rowsForMonth]) => rowsForMonth);
    const dimensions = this.dimensionSummary(
      yearTransactions.filter((row) => row.type === "支出" || row.type === "代付"),
      categories,
      this.context.attributeGroups?.(db) ?? [],
      this.context.attributeOptions?.(db) ?? [],
      this.context.tagDefinitions?.(db) ?? []
    );
    const attributeGroups = this.context.attributeGroups?.(db) ?? [];
    const attributeOptions = this.context.attributeOptions?.(db) ?? [];
    const tagDefinitions = this.context.tagDefinitions?.(db) ?? [];
    const tagTrend = new Map<string, Map<string, number>>();
    const attributeMonths = new Map<string, Set<string>>();
    for (const [month, monthTransactions] of transactionsByMonth) {
      if (!month.startsWith(year)) continue;
      const monthDimensions = this.dimensionSummary(
        monthTransactions.filter((row) => row.type === "支出" || row.type === "代付"),
        categories,
        attributeGroups,
        attributeOptions,
        tagDefinitions
      );
      monthDimensions.attributes.forEach((row) => {
        const months = attributeMonths.get(row.attribute_key) ?? new Set<string>();
        months.add(month);
        attributeMonths.set(row.attribute_key, months);
      });
      monthDimensions.tags.forEach((row) => {
        const values = tagTrend.get(row.tag_key) ?? new Map<string, number>();
        values.set(month, row.amount);
        tagTrend.set(row.tag_key, values);
      });
    }
    const monthsCount = Math.max(1, new Set(annualRows.map((row) => row.month)).size);
    const total = sum(expenses.map((row) => row.amount));
    const byCategory = new Map<string, number>();
    const categoryMonths = new Map<string, Set<string>>();
    const byPattern = new Map<string, number>();
    expenses.forEach((row) => {
      const category = row.category;
      if (!category) return;
      const amount = row.amount;
      byCategory.set(category, (byCategory.get(category) ?? 0) + amount);
      const months = categoryMonths.get(category) ?? new Set<string>();
      months.add(row.month);
      categoryMonths.set(category, months);
      const definition = row.category_key
        ? metadataByKey.get(row.category_key)
        : metadata.get(category);
      const pattern = categoryHasAttribute(definition, TAXONOMY_ATTRIBUTE_KEYS.recurring)
        ? "周期"
        : categoryHasAttribute(definition, TAXONOMY_ATTRIBUTE_KEYS.daily)
          ? "日常"
          : categoryHasAttribute(definition, TAXONOMY_ATTRIBUTE_KEYS.occasional)
            ? "偶尔"
            : "未设置";
      byPattern.set(pattern, (byPattern.get(pattern) ?? 0) + amount);
    });
    const categoryDefinition = (row: typeof expenses[number]): CategoryDefinition | undefined =>
      row.category_key ? metadataByKey.get(row.category_key) : metadata.get(row.category);
    const necessaryTotal = sum(expenses.filter(
      (row) => categoryHasAttribute(categoryDefinition(row), TAXONOMY_ATTRIBUTE_KEYS.necessary)
    ).map((row) => row.amount));
    const controlledTotal = sum(expenses.filter(
      (row) => categoryHasAttribute(categoryDefinition(row), TAXONOMY_ATTRIBUTE_KEYS.controlled)
    ).map((row) => row.amount));
    const productSummary = (category: string, divisor: number) => {
      const grouped = new Map<string, number>();
      expenses.filter((row) => row.type === "支出" && row.category === category).forEach((row) => {
        const product = row.product;
        grouped.set(product, (grouped.get(product) ?? 0) + row.amount);
      });
      return [...grouped].sort((left, right) => right[1] - left[1]).slice(0, 10)
        .map(([product, amount]) => ({
          product,
          total: roundHalfEven(amount),
          monthly_average: roundHalfEven(amount / divisor)
        }));
    };
    const latestAssets = annualRows.at(-1)?.total_assets ?? 0;
    const average = total / monthsCount;
    return {
      months_count: monthsCount,
      total_expense: total,
      necessary_total: necessaryTotal,
      controlled_total: controlledTotal,
      controlled_percent: total > 0
        ? roundHalfEven(controlledTotal / total * 100, 1) : 0,
      asset_support_months: average > 0
        ? roundHalfEven(latestAssets / average, 1) : null,
      categories: [...byCategory].sort((left, right) => right[1] - left[1])
        .map(([category, amount]) => ({
          category,
          necessity: categoryHasAttribute(metadata.get(category), TAXONOMY_ATTRIBUTE_KEYS.necessary)
            ? "必要"
            : categoryHasAttribute(metadata.get(category), TAXONOMY_ATTRIBUTE_KEYS.controlled)
              ? "可控" : "不适用",
          pattern: categoryHasAttribute(metadata.get(category), TAXONOMY_ATTRIBUTE_KEYS.recurring)
            ? "周期"
            : categoryHasAttribute(metadata.get(category), TAXONOMY_ATTRIBUTE_KEYS.daily)
              ? "日常"
              : categoryHasAttribute(metadata.get(category), TAXONOMY_ATTRIBUTE_KEYS.occasional)
                ? "偶尔" : "不适用",
          total: roundHalfEven(amount),
          monthly_average: roundHalfEven(amount / monthsCount),
          share_percent: total > 0 ? roundHalfEven(amount / total * 100, 1) : 0,
          months: [...(categoryMonths.get(category) ?? new Set<string>())].sort()
        })),
      patterns: ["周期", "日常", "偶尔"].filter((pattern) => byPattern.has(pattern))
        .map((pattern) => {
          const amount = byPattern.get(pattern) ?? 0;
          return {
            pattern,
            total: roundHalfEven(amount),
            monthly_average: roundHalfEven(amount / monthsCount),
            share_percent: total > 0 ? roundHalfEven(amount / total * 100, 1) : 0
          };
        }),
      big_tickets: expenses.filter((row) => {
        const definition = categoryDefinition(row);
        return row.type === "支出"
          && categoryHasAttribute(definition, TAXONOMY_ATTRIBUTE_KEYS.bigTicket);
      }).map((row) => ({
        month: row.month,
        product: row.product,
        category: row.category,
        amount: roundHalfEven(row.amount)
      })).sort((left, right) => right.amount - left.amount),
      subscriptions: productSummary("订阅服务", 12),
      daily_essentials: productSummary("日常必需", monthsCount),
      attributes: dimensions.attributes.map((row) => ({
        group_key: row.group_key,
        group: row.group,
        attribute_key: row.attribute_key,
        attribute: row.attribute,
        total: row.amount,
        transaction_count: row.transaction_count,
        share_percent: total > 0 ? roundHalfEven(row.amount / total * 100, 1) : 0,
        months: [...(attributeMonths.get(row.attribute_key) ?? new Set<string>())].sort()
      })),
      tags: dimensions.tags.map((row) => ({
        tag_key: row.tag_key,
        tag: row.tag,
        total: row.amount,
        transaction_count: row.transaction_count,
        categories: row.categories,
        trend: [...(tagTrend.get(row.tag_key) ?? new Map<string, number>())]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([month, amount]) => ({ month, amount: roundHalfEven(amount) })),
        months: [...(tagTrend.get(row.tag_key)?.keys() ?? [])].sort(),
        share_percent: total > 0 ? roundHalfEven(row.amount / total * 100, 1) : 0
      }))
    };
  }

  annual(db: DatabaseSync, year: string): AnnualOverview {
    if (!/^\d{4}$/.test(year)) {
      throw new RepositoryValidationError({ code: "analysis.year_invalid", params: { year } });
    }
    const availableMonths = this.context.savedMonths(db).sort();
    const annualMonths = availableMonths.filter((month) => month.startsWith(year));
    if (!annualMonths.length) {
      return {
        year,
        months: [],
        rows: [],
        metrics: {
          total_income: 0,
          total_expense: 0,
          savings: 0,
          savings_rate: 0
        },
        latest: null,
        rolling_rows: [],
        recurring_expenses: [],
        fixed_assets: [],
        all_trend_rows: [],
        cost_audit: {
          months_count: 1,
          total_expense: 0,
          necessary_total: 0,
          controlled_total: 0,
          controlled_percent: 0,
          asset_support_months: null,
          categories: [],
          patterns: [],
          big_tickets: [],
          subscriptions: [],
          daily_essentials: []
        }
      };
    }
    const latestMonth = annualMonths.at(-1)!;
    const rollingMonths = availableMonths.filter((month) => month <= latestMonth).slice(-12);
    const previousYear = String(Number(year) - 1).padStart(4, "0");
    const previousMonths = availableMonths.filter((month) =>
      month.startsWith(previousYear) && month.slice(5) <= latestMonth.slice(5)
    );
    const trendMonths = sampleMonths(availableMonths);
    const requiredMonths = new Set<string>([
      ...annualMonths,
      ...rollingMonths,
      ...trendMonths,
      ...previousMonths
    ]);
    const baseline = previousMonth(annualMonths[0]);
    if (baseline && availableMonths.includes(baseline)) requiredMonths.add(baseline);
    const categories = this.context.categoryDefinitions(db);
    const requiredMonthList = [...requiredMonths];
    const transactionsByMonth = this.transactionsByMonth(db, requiredMonthList);
    const full = this.annualRows(
      db,
      requiredMonthList,
      categories,
      transactionsByMonth
    );
    const currentTransactions = annualMonths.flatMap((month) => transactionsByMonth.get(month) ?? []);
    const previousTransactions = previousMonths.flatMap((month) => transactionsByMonth.get(month) ?? []);
    const annualRows = full.filter((row) => row.month.startsWith(year));
    const annual = annualRows;
    const totalIncome = sum(annual.map((row) => row.total_income));
    const totalExpense = sum(annual.map((row) => row.total_expense));
    const savings = roundHalfEven(totalIncome - totalExpense);
    const latest = annual.at(-1)!;
    const rollingRows = full.filter(
      (row) => rollingMonths.includes(row.month)
    );
    const annualFixedAssets = new Map<string, AnnualFixedAsset>();
    const fixedAssetMonths = annualMonths;
    const fixedAssetPlaceholders = fixedAssetMonths.map(() => "?").join(",");
    for (const row of rows(db.prepare(`
      WITH disposals AS (
        SELECT asset_key, MIN(month) AS first_disposed_month
        FROM fixed_assets WHERE status IN ('已出售', '已报废') GROUP BY asset_key
      )
      SELECT fixed_assets.*, disposals.first_disposed_month
      FROM fixed_assets LEFT JOIN disposals USING (asset_key)
      WHERE month IN (${fixedAssetPlaceholders})
      ORDER BY month DESC, id DESC
    `).all(...fixedAssetMonths))) {
      const assetKey = text(row.asset_key);
      if (!annualFixedAssets.has(assetKey)) {
        annualFixedAssets.set(assetKey, {
          ...fixedAssetFromRow(row),
          last_seen_month: text(row.month),
          first_disposed_month: text(row.first_disposed_month) || undefined
        });
      }
    }
    return {
      year,
      months: annualRows.map((row) => row.month),
      spending_comparison: {
        current: this.spendingDimensions(db, currentTransactions, categories),
        previous: previousMonths.length
          ? this.spendingDimensions(db, previousTransactions, categories)
          : null,
        previousMonths
      },
      income_comparison: {
        current: this.incomeCategories(currentTransactions, categories),
        previous: previousMonths.length ? this.incomeCategories(previousTransactions, categories) : null,
        previousMonths
      },
      quarterly_trend: this.quarterlyTrend(db, availableMonths),
      history_months: [availableMonths[0], availableMonths.at(-1)!],
      rows: annualRows,
      metrics: {
        total_income: totalIncome,
        total_expense: totalExpense,
        savings,
        savings_rate: totalIncome > 0
          ? roundHalfEven(savings / totalIncome * 100, 1) : null
      },
      latest,
      rolling_rows: rollingRows,
      attribute_expense_months: rollingMonths,
      attribute_expenses: (this.context.attributeOptions?.(db) ?? []).filter((option) => option.is_active).map((option) => ({
        attribute_key: option.attribute_key,
        group: (this.context.attributeGroups?.(db) ?? []).find((group) => group.group_key === option.group_key)?.name ?? "",
        attribute: option.name,
        rows: this.recurringExpenses(latest.month, rollingMonths, categories, transactionsByMonth, option.attribute_key)
      })),
      recurring_expenses: this.recurringExpenses(
        latest.month,
        rollingMonths,
        categories,
        transactionsByMonth
      ),
      fixed_assets: [...annualFixedAssets.values()].sort((left, right) =>
        left.asset_name.localeCompare(right.asset_name)
        || left.last_seen_month.localeCompare(right.last_seen_month)
      ),
      all_trend_rows: full.filter((row) => trendMonths.includes(row.month)),
      cost_audit: this.annualCostAudit(
        db,
        year,
        annual,
        categories,
        transactionsByMonth
      )
    };
  }

  currentAsset(db: DatabaseSync): CurrentAsset {
    const latest = this.context.savedMonths(db).at(-1);
    if (!latest) {
      return {
        month: null,
        cost_assets: 0,
        market_net_assets: 0,
        total_assets: 0,
        fixed_assets: []
      };
    }
    const cash = Number((db.prepare(`
      SELECT COALESCE(SUM(balance),0) AS total
      FROM cash_account_balances WHERE month=?
    `).get(latest) as Row).total ?? 0);
    const investment = db.prepare(`
      SELECT COALESCE(SUM(principal),0) AS principal,
             COALESCE(SUM(market_value),0) AS market_value,
             COALESCE(SUM(cash_balance),0) AS cash_balance
      FROM investment_account_balances WHERE month=?
    `).get(latest) as Row;
    const principal = Number(investment.principal ?? 0);
    const marketValue = Number(investment.market_value ?? 0);
    const investmentCash = Number(investment.cash_balance ?? 0);
    const debt = this.activeDebtByMonth(db, [latest]).get(latest) ?? 0;
    const costAssets = roundHalfEven(cash - debt + principal);
    const marketNetAssets = roundHalfEven(cash - debt + marketValue + investmentCash);
    return {
      month: latest,
      cash: roundHalfEven(cash),
      debt,
      principal: roundHalfEven(principal),
      market_value: roundHalfEven(marketValue),
      investment_cash: roundHalfEven(investmentCash),
      cost_assets: costAssets,
      market_net_assets: marketNetAssets,
      total_assets: costAssets,
      fixed_assets: rows(db.prepare(`
        SELECT * FROM fixed_assets
        WHERE month=? AND status IN ('在用','闲置') ORDER BY id
      `).all(latest)).map(fixedAssetFromRow),
      fixed_assets_note: "固定资产记录不计入总资产"
    };
  }

  private recurringExpenses(
    latestMonth: string,
    selectedMonths: string[],
    categories: CategoryDefinition[],
    transactionsByMonth: Map<string, Transaction[]>,
    attributeKey: string = TAXONOMY_ATTRIBUTE_KEYS.recurring
  ): RecurringExpenseSummary[] {
    const selected = new Set(selectedMonths.filter((month) => month <= latestMonth));
    if (!selected.size) return [];
    const periodicCategories = new Map(
      categories
        .filter((category) => categoryHasAttribute(category, attributeKey))
        .map((category) => [category.category_key, category.name])
    );
    const result = new Map<string, {
      category: string;
      months: Set<string>;
      count: number;
      total: number;
      latestAmount: number;
      lastDate: string;
    }>();
    [...transactionsByMonth.entries()]
      .filter(([month]) => selected.has(month))
      .flatMap(([month, transactions]) => transactions
        .filter((transaction) =>
          transaction.type === "支出"
          && periodicCategories.has(transaction.category_key ?? "")
        )
        .map((transaction) => ({ month, transaction })))
      .sort((left, right) =>
        left.transaction.transaction_date.localeCompare(right.transaction.transaction_date)
        || left.month.localeCompare(right.month)
      )
      .forEach(({ month, transaction }) => {
        const product = transaction.product;
        const category = periodicCategories.get(transaction.category_key ?? "")
          ?? transaction.category;
        const current = result.get(product) ?? {
          category,
          months: new Set<string>(),
          count: 0,
          total: 0,
          latestAmount: 0,
          lastDate: ""
        };
        current.months.add(month);
        current.count += 1;
        current.total += transaction.amount;
        const date = transaction.transaction_date || `${month}-01`;
        if (date >= current.lastDate) {
          current.lastDate = date;
          current.latestAmount = transaction.amount;
          current.category = category;
        }
        result.set(product, current);
      });
    return [...result].map(([product, row]) => ({
      product,
      category: row.category,
      months_count: row.months.size,
      transaction_count: row.count,
      total: roundHalfEven(row.total),
      average_amount: roundHalfEven(row.total / row.count),
      latest_amount: roundHalfEven(row.latestAmount),
      last_date: row.lastDate
    })).sort((left, right) => right.total - left.total);
  }
}
