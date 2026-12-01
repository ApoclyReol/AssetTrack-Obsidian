import { compileKeyword, composeKeyword } from "../domain/keywords";
import { storedRuleRows } from "./storedRules";
import { readRuleRewriteMode } from "../domain/ruleRewrites";
import { readRuleAmountFields } from "../domain/ruleAmounts";
import type { DatabaseSync } from "node:sqlite";
import type {
  CategoryDefinition
} from "../types/configuration";
import type {
  RuleConflictGroup,
  RuleImpactPreview,
  RuleTransactionType,
  SavedRule
} from "../types/rules";
import type {
  Transaction
} from "../types/transactions";
import {
  applyRulesWithIssues,
  detectRewriteChains,
  findRuleConflicts,
  ruleConditionKey,
  rulePriority,
  matchesRuleAmount,
  normalizeProductKey,
  normalizeRuleDefinition,
  RuleMatcher,
  ruleCategoryType,
  ruleMatchLevel,
  RULE_TYPES,
  type RuleRow
} from "../domain/rules";
import { roundHalfEven } from "../domain/money";
import { recentMonthReadWindow, SYSTEM_CHECK_MONTHS } from "../domain/readWindows";
import { buildRuleReport } from "./ruleReporting";
import { transactionWindowPredicate } from "./readWindowSql";
import type { ReadWindow } from "../types/readWindows";
import {
  contentRevision,
  RepositoryValidationError,
  rows,
  text,
  transactionFromRow,
  type Row
} from "./repositoryPrimitives";

export interface RuleReportReadContext {
  categoryDefinitions(db: DatabaseSync): CategoryDefinition[];
  categories(db: DatabaseSync): { revision: number; rows: CategoryDefinition[] };
  savedMonths(db: DatabaseSync): string[];
  getRevision(month: string, db: DatabaseSync): number;
}

function optionalNumber(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function optionalNumberArray(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value
    .map((item) => Number(item))
    .filter((item) => Number.isFinite(item));
}

export class RuleReportReadModel {
  constructor(private readonly context: RuleReportReadContext) {}

  rules(
    db: DatabaseSync,
    window: ReadWindow | null = this.defaultWindow(db),
    knownTransactions?: Row[]
  ): { revision: number; rows: Row[] } {
    const raw = storedRuleRows(db);
    const windowPredicate = window ? transactionWindowPredicate(window) : null;
    const transactions = knownTransactions ?? (window && windowPredicate ? rows(db.prepare(`
      SELECT t.month,t.transaction_date,t.type,t.counterparty,t.product,t.amount,t.unified_product_name FROM transactions t
      JOIN month_status m ON m.month=t.month AND m.status IN ('saved','locked')
      WHERE t.type IN ('支出','收入','代付')
        AND ${windowPredicate.sql}
    `).all(...windowPredicate.parameters)) : []);
    return buildRuleReport(raw, transactions);
  }

  normalizedRuleRows(
    db: DatabaseSync,
    window: ReadWindow | null = this.defaultWindow(db),
    knownTransactions?: Row[]
  ): {
    data: ReturnType<RuleReportReadModel["rules"]>;
    rows: RuleRow[];
    matcher: RuleMatcher;
    statusById: Map<number, string>;
  } {
    const data = this.rules(db, window, knownTransactions);
    const ruleRows = data.rows.map((row) => ({
      id: Number(row.id),
      keyword: text(row.keyword),
      ...readRuleAmountFields(row),
      transaction_type: text(row.transaction_type),
      match_scope: text(row.match_scope) as RuleRow["match_scope"],
      counterparty: text(row.counterparty),
      product: text(row.product),
      category_key: text(row.category_key),
      category: text(row.category),
      category_active: row.category_active === undefined ? undefined : Boolean(row.category_active),
      rewrite_merchant: text(row.rewrite_merchant),
      rewrite_empty_mode: readRuleRewriteMode(row.rewrite_empty_mode),
      rewrite_product: text(row.rewrite_product)
    } satisfies RuleRow));
    return {
      data,
      rows: ruleRows,
      matcher: new RuleMatcher(ruleRows),
      statusById: new Map(data.rows.map((row) => [Number(row.id), text(row.rule_status)]))
    };
  }

  rulesPreview(
    db: DatabaseSync,
    month: string,
    input: Transaction[]
  ): {
    base_revision: number;
    rules_revision: number;
    proposed_rows: Transaction[];
    issues: Array<Record<string, unknown>>;
  } {
    const ruleReport = this.rules(db);
    const resolvedRules = ruleReport.rows.map((row) => ({
      id: Number(row.id),
      keyword: text(row.keyword),
      ...readRuleAmountFields(row),
      transaction_type: text(row.transaction_type),
      counterparty: text(row.counterparty),
      product: text(row.product),
      category_key: text(row.category_key),
      category: text(row.category),
      category_active: row.category_active === undefined ? undefined : Boolean(row.category_active),
      match_scope: text(row.match_scope) as RuleRow["match_scope"],
      rewrite_merchant: text(row.rewrite_merchant),
      rewrite_empty_mode: readRuleRewriteMode(row.rewrite_empty_mode),
      rewrite_product: text(row.rewrite_product)
    }));
    const result = applyRulesWithIssues(input, resolvedRules);
    return {
      base_revision: this.context.getRevision(month, db),
      rules_revision: ruleReport.revision,
      proposed_rows: result.proposed_rows,
      issues: result.issues.map((issue) => ({ ...issue }))
    };
  }

  ruleImpactPreview(db: DatabaseSync, rule: RuleRow): RuleImpactPreview {
    const window = this.defaultWindow(db);
    const ruleData = this.normalizedRuleRows(db, window, []);
    const categories = this.context.categoryDefinitions(db);
    const category = categories.find((item) => item.category_key === text(rule.category_key));
    const keyword = rule.keyword || composeKeyword(
      rule.match_scope === "merchant" ? "" : rule.product ?? "",
      rule.match_scope === "product" ? "" : rule.counterparty ?? ""
    );
    const normalized = normalizeRuleDefinition({
      ...rule,
      keyword,
      category_key: category?.category_key ?? rule.category_key,
      category: category?.name ?? rule.category
    });
    if (!normalized.value) {
      throw new RepositoryValidationError({
        code: "rule.impact_invalid",
        params: { issues: normalized.issues }
      });
    }
    if (!category) {
      throw new RepositoryValidationError({ code: "rule.impact_category_missing" });
    }
    if (category.transaction_type !== ruleCategoryType(normalized.value.transaction_type)) {
      throw new RepositoryValidationError({ code: "rule.impact_category_type_mismatch" });
    }
    if (!category.is_active) {
      throw new RepositoryValidationError({ code: "rule.impact_category_inactive" });
    }
    const candidate = normalized.value;
    const expression = compileKeyword(keyword);
    const candidateId = Number(candidate.id);
    const candidateSet = [
      ...ruleData.rows.filter((current) => Number(current.id) !== candidateId),
      candidate
    ];
    const conflicts = findRuleConflicts(candidateSet);
    if (conflicts.length) {
      const conflict = conflicts[0];
      throw new RepositoryValidationError({
        code: "rule.impact_conflict",
        params: { description: conflict.description, rule_ids: conflict.rule_ids, conflict_kind: conflict.kind,
          overlap_min_minor: conflict.overlap_min_minor, overlap_max_minor: conflict.overlap_max_minor, rule_rows: conflict.rule_rows }
      });
    }
    const chains = detectRewriteChains(candidateSet).filter((chain) => chain.category_conflict);
    if (chains.length) {
      const chain = chains[0];
      throw new RepositoryValidationError({
        code: "rule.impact_rewrite_chain",
        params: { reason: chain.reason, rule_id: chain.rule_id ?? null,
          rule_ids: [chain.rule_id, ...chain.target_rule_ids].filter((id) => id != null),
          rule_rows: [chain.rule_row, ...(chain.target_rule_rows ?? [])] }
      });
    }
    const conditionKey = ruleConditionKey(candidate);
    if (!conditionKey) {
      return {
        transaction_count: 0,
        months: [],
        category_counts: [],
        existing_rule_ids: [],
        higher_priority_rule_count: 0
      };
    }
    const historyWindow = window ? transactionWindowPredicate(window) : null;
    const historyRows = window && historyWindow ? rows(db.prepare(`
      SELECT t.month,t.type,t.counterparty,t.product,t.amount,t.category_key,t.category,t.unified_product_name
      FROM transactions t
      JOIN month_status m ON m.month=t.month AND m.status IN ('saved','locked')
      WHERE t.type IN ('支出','收入','代付') AND ${historyWindow.sql}
      ORDER BY t.month,t.id
    `).all(...historyWindow.parameters)) : [];
    const categoryDefinitions = this.context.categoryDefinitions(db);
    const categoryByKey = new Map(categoryDefinitions.map((item) => [item.category_key, item]));
    const categoryByName = new Map(categoryDefinitions.map((item) => [item.name, item]));
    const categoryName = (row: Row): string => {
      const rawCategory = text(row.category);
      const definition = text(row.category_key)
        ? categoryByKey.get(text(row.category_key))
        : categoryByName.get(rawCategory);
      return definition?.name ?? rawCategory;
    };
    const affected = historyRows.filter((row) => "score" in expression && text(row.type) === candidate.transaction_type
      && expression.score({ product: text(row.product), counterparty: text(row.counterparty),
        unified_product_name: text(row.unified_product_name) }) !== null
      && matchesRuleAmount(candidate, row.amount));
    const counts = new Map<string, { category_key: string | null; category: string; occurrences: number }>();
    affected.forEach((row) => {
      const key = text(row.category_key) || "__uncategorized__";
      const current = counts.get(key) ?? {
        category_key: text(row.category_key) || null,
        category: categoryName(row) || "未分类",
        occurrences: 0
      };
      current.occurrences += 1;
      counts.set(key, current);
    });
    const higherPriority = affected.filter((row) => {
      const transaction = { type: text(row.type), counterparty: text(row.counterparty),
        product: text(row.product), amount: Number(row.amount), unified_product_name: text(row.unified_product_name) };
      const priority = rulePriority(candidate, transaction);
      return ruleData.matcher.matchingRules(transaction).some(rule => rulePriority(rule, transaction) > priority);
    }).length;
    return {
      transaction_count: affected.length,
      months: [...new Set(affected.map((row) => text(row.month)))].sort(),
      category_counts: [...counts.values()].map((row) => row),
      existing_rule_ids: ruleData.rows
        .filter((candidate) => Number(candidate.id) !== candidateId)
        .filter((candidate) => ruleConditionKey(candidate) === conditionKey)
        .map((candidate) => Number(candidate.id))
        .filter((id) => Number.isFinite(id) && id > 0),
      higher_priority_rule_count: higherPriority
    };
  }

  ruleConflictGroups(
    db: DatabaseSync,
    history: Row[],
    providedRuleData?: ReturnType<RuleReportReadModel["normalizedRuleRows"]>
  ): RuleConflictGroup[] {
    const ruleData = providedRuleData ?? this.normalizedRuleRows(db, this.defaultWindow(db));
    const savedRules = this.rawRuleDefinitions(ruleData.data.rows);
    const savedById = new Map(savedRules.map((rule) => [Number(rule.id), rule]));
    const groups: RuleConflictGroup[] = [];
    for (const conflict of findRuleConflicts(ruleData.rows)) {
      const component = conflict.rule_ids
        .filter((id) => Number.isFinite(id) && id > 0)
        .sort((left, right) => left - right);
      const componentRules = component
        .map((id) => savedById.get(id))
        .filter((rule): rule is SavedRule => Boolean(rule));
      const componentRuleIds = new Set(component);
      const affected = history.filter((row) => ruleData.matcher.matchingRules(
        transactionFromRow(row)
      ).some((rule) => componentRuleIds.has(Number(rule.id))));
      groups.push({
        conflict_key: `${conflict.kind}:${component.join(",")}`,
        kind: conflict.kind,
        rule_ids: component,
        rules: componentRules,
        affected_transaction_count: affected.length,
        affected_months: [...new Set(affected.map((row) => text(row.month)))].sort(),
        description: conflict.description
      });
    }
    for (const chain of detectRewriteChains(ruleData.rows).filter((item) => item.category_conflict)) {
      if (chain.rule_id === null) continue;
      const component = [chain.rule_id, ...chain.target_rule_ids]
        .filter((id, index, values) => values.indexOf(id) === index)
        .sort((left, right) => left - right);
      const componentRuleIds = new Set(component);
      const affected = history.filter((row) => ruleData.matcher.matchingRules(
        transactionFromRow(row)
      ).some((rule) => componentRuleIds.has(Number(rule.id))));
      groups.push({
        conflict_key: `rewrite-chain:${component.join(",")}`,
        kind: "rewrite-chain",
        rule_ids: component,
        rules: component.map((id) => savedById.get(id)).filter((rule): rule is SavedRule => Boolean(rule)),
        affected_transaction_count: affected.length,
        affected_months: [...new Set(affected.map((row) => text(row.month)))].sort(),
        description: chain.reason
      });
    }
    return groups.sort((left, right) =>
      left.kind.localeCompare(right.kind)
      || right.affected_transaction_count - left.affected_transaction_count
      || left.conflict_key.localeCompare(right.conflict_key)
    );
  }

  rawRuleDefinitions(rawRows: Row[]): SavedRule[] {
    return rawRows.map((row) => {
      const ruleStatus = text(row.rule_status);
      const matchLevel = text(row.match_level);
      const savedRule: SavedRule = {
        id: Number(row.id),
        keyword: text(row.keyword),
        ...readRuleAmountFields(row),
        transaction_type: text(row.transaction_type) as RuleTransactionType,
        match_scope: text(row.match_scope) as "product" | "merchant" | "merchant_product",
        counterparty: text(row.match_scope) === "product" ? "" : text(row.counterparty),
        product: text(row.product),
        category_key: text(row.category_key),
        category: text(row.category),
        category_active: row.category_active === undefined ? undefined : Boolean(row.category_active),
        rewrite_merchant: text(row.rewrite_merchant),
        rewrite_empty_mode: readRuleRewriteMode(row.rewrite_empty_mode),
      rewrite_product: text(row.rewrite_product),
        rule_status: ["正常", "重复", "冲突"].includes(ruleStatus)
          ? ruleStatus as SavedRule["rule_status"]
          : undefined,
        duplicate_rule_ids: optionalNumberArray(row.duplicate_rule_ids),
        conflict_rule_ids: optionalNumberArray(row.conflict_rule_ids),
        occurrences: optionalNumber(row.occurrences),
        months_count: optionalNumber(row.months_count),
        last_month: row.last_month === undefined ? undefined : text(row.last_month),
        last_used_date: row.last_used_date === undefined ? undefined : text(row.last_used_date),
        match_level: ["product", "merchant", "merchant_product"].includes(matchLevel)
          ? matchLevel as SavedRule["match_level"]
          : undefined
      };
      return savedRule;
    });
  }

  ruleWorkspaceShell(db: DatabaseSync) {
    const categoryData = this.context.categories(db);
    const rawRules = storedRuleRows(db);
    const revisionRows = rawRules.map(({ category_active: _categoryActive, ...row }) => row);
    return {
      categories_revision: categoryData.revision,
      rules_revision: contentRevision(revisionRows),
      categories: categoryData.rows,
      rules: this.rawRuleDefinitions(rawRules)
    };
  }

  ruleCandidates(
    db: DatabaseSync,
    month: string,
    draftRows: Transaction[],
    minOccurrences = 2
  ) {
    const requestedThreshold = Number(minOccurrences);
    const threshold = Number.isFinite(requestedThreshold)
      ? Math.max(1, Math.min(10_000, Math.trunc(requestedThreshold)))
      : 2;
    const scope = this.defaultWindow(db);
    const ruleData = this.rules(db, null);
    const historicalWindow = scope ? transactionWindowPredicate(scope) : null;
    const historicalRows = scope && historicalWindow ? rows(db.prepare(`
        SELECT t.month,t.type,t.category_key,t.category,t.product FROM transactions t
      JOIN month_status m ON m.month=t.month AND m.status IN ('saved','locked')
        WHERE t.month<>? AND ${historicalWindow.sql}
          AND t.type IN ('支出','收入','代付')
          AND TRIM(COALESCE(t.product,''))<>''
      `).all(month, ...historicalWindow.parameters)) : [];
    const combined = [
      ...historicalRows,
      ...draftRows.filter(
        (row) =>
          RULE_TYPES.has(row.type as RuleTransactionType)
          && text(row.product)
      ).map((row) => ({ month, ...row }))
    ];
    const grouped = new Map<string, Row[]>();
    combined.forEach((row) => {
      const key = [
        text(row.type),
        normalizeProductKey(row.product)
      ].join("\u0000");
      const group = grouped.get(key) ?? [];
      group.push(row);
      grouped.set(key, group);
    });
    const metadata = this.context.categoryDefinitions(db);
    const metadataByKey = new Map(metadata.map((row) => [row.category_key, row]));
    const metadataByName = new Map(metadata.map((row) => [row.name, row]));
    const categoryName = (row: Row): string => {
      const rawCategory = text(row.category);
      const definition = text(row.category_key)
        ? metadataByKey.get(text(row.category_key))
        : metadataByName.get(rawCategory);
      return definition?.name ?? rawCategory;
    };
    const result: Array<{
      transaction_type: RuleTransactionType;
      product: string;
      variants: string[];
      category: string;
      category_confidence: number;
      has_category_conflict: boolean;
      occurrences: number;
      months_count: number;
      last_month: string;
    }> = [];
    for (const [key, group] of grouped) {
      if (group.length < threshold) continue;
      const type = key.split("\u0000", 1)[0] as RuleTransactionType;
      const representative = group[0];
      if (ruleData.rows.some((rule) =>
        text(rule.transaction_type) === type
        && ruleMatchLevel(rule) === "product"
        && normalizeProductKey(rule.product)
          === normalizeProductKey(representative.product)
      )) {
        continue;
      }
      const variants = this.frequency(group.map((row) => text(row.product)));
      const categoryValues = group.map(categoryName).filter(
        (category) => metadataByName.get(category)?.transaction_type === ruleCategoryType(type)
      );
      const categories = this.frequency(categoryValues);
      const category = categories[0]?.[0] ?? "";
      result.push({
        transaction_type: type,
        product: variants[0]?.[0] ?? "",
        variants: variants.map(([value]) => value).filter(Boolean),
        category,
        category_confidence: category
          ? roundHalfEven((categories[0]?.[1] ?? 0) / group.length, 4)
          : 0,
        has_category_conflict: categories.length > 1,
        occurrences: group.length,
        months_count: new Set(group.map((row) => text(row.month) || month)).size,
        last_month: group.map((row) => text(row.month) || month).sort().at(-1)!
      });
    }
    result.sort((left, right) =>
      right.occurrences - left.occurrences
      || left.transaction_type.localeCompare(right.transaction_type)
      || left.product.localeCompare(right.product)
    );
    return {
      month,
      rules_revision: ruleData.revision,
      min_occurrences: threshold,
      rows: result
    };
  }

  private frequency(values: string[]): Array<[string, number]> {
    const counts = new Map<string, { count: number; first: number }>();
    values.forEach((value, index) => {
      const existing = counts.get(value) ?? { count: 0, first: index };
      existing.count += 1;
      counts.set(value, existing);
    });
    return [...counts].sort((left, right) =>
      right[1].count - left[1].count || left[1].first - right[1].first
    ).map(([value, stats]) => [value, stats.count]);
  }

  private defaultWindow(db: DatabaseSync): ReadWindow | null {
    return recentMonthReadWindow(
      "system-check",
      this.context.savedMonths(db).sort().at(-1),
      SYSTEM_CHECK_MONTHS
    );
  }
}
