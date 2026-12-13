import type { DatabaseSync } from "node:sqlite";
import { keywordRenameImpact } from "../domain/keywords";
import { readRuleAmountFields } from "../domain/ruleAmounts";
import { findRuleConflicts, RuleMatcher, type RuleRow } from "../domain/rules";
import type { HistoryRuleRenameImpact } from "../types/history";
import { contentRevision, RepositoryValidationError, RevisionConflictError, text, transactionFromRow, type Row } from "./repositoryPrimitives";
import { storedRuleRows } from "./storedRules";

export function historyRuleRenameImpact(
  db: DatabaseSync,
  selected: Row[],
  field: "product" | "counterparty",
  target: string
): HistoryRuleRenameImpact {
  const names = new Map<string, Set<string>>();
  for (const row of selected) {
    const type = text(row.type);
    if (!names.has(type)) names.set(type, new Set());
    names.get(type)!.add(text(row[field]));
  }
  const stored = storedRuleRows(db);
  const rules = stored.map((rule) => ({
    id: Number(rule.id),
    transaction_type: text(rule.transaction_type),
    category_key: text(rule.category_key),
    category: text(rule.category),
    category_active: Boolean(rule.category_active),
    rewrite_product: text(rule.rewrite_product),
    keyword: text(rule.keyword),
    ...readRuleAmountFields(rule)
  } satisfies RuleRow));
  const affected: HistoryRuleRenameImpact["affected"] = [];
  const replacements = new Map<number, string>();
  for (const rule of rules) {
    const candidate = keywordRenameImpact(rule.keyword, field, [...(names.get(rule.transaction_type) ?? [])], target);
    if (!candidate) continue;
    affected.push({ ...candidate, id: rule.id, transaction_type: rule.transaction_type,
      category: rule.category, keyword: rule.keyword });
    if (candidate.replacement !== null) replacements.set(rule.id, candidate.replacement);
  }
  const proposed = rules.map(rule => ({ ...rule, keyword: replacements.get(rule.id) ?? rule.keyword }));
  const byId = new Map(proposed.map(rule => [rule.id, rule.keyword]));
  const conflicts: HistoryRuleRenameImpact["conflicts"] = replacements.size ? findRuleConflicts(proposed)
    .filter(conflict => conflict.rule_ids.some(id => replacements.has(id)))
    .map(conflict => ({ kind: conflict.kind,
      rules: conflict.rule_ids.map(id => ({ id, keyword: byId.get(id) ?? "" })) })) : [];
  if (replacements.size && !conflicts.length) {
    // Equal-priority keyword rules can collide in actual usage even when their
    // written expressions are not identical (e.g. scoped vs. unscoped).
    const matcher = new RuleMatcher(proposed);
    const seen = new Set<string>();
    for (const row of selected) {
      const match = matcher.resolve(transactionFromRow({ ...row, [field]: target }));
      if (match.status !== "conflict" || !match.rule_ids.some(id => replacements.has(id))) continue;
      const ids = [...match.rule_ids].sort((a, b) => a - b);
      const key = ids.join(",");
      if (seen.has(key)) continue;
      seen.add(key);
      conflicts.push({ kind: "match-tie", rules: ids.map(id => ({ id, keyword: byId.get(id) ?? "" })) });
    }
  }
  return { revision: contentRevision(stored), affected, conflicts };
}

/** Runs inside the same transaction as the selected historical rows and log. */
export function syncHistoryRenameRules(
  db: DatabaseSync,
  impact: HistoryRuleRenameImpact,
  request?: { expected_revision: number }
): number {
  if (!request) return 0;
  if (request.expected_revision !== impact.revision) {
    throw new RevisionConflictError(request.expected_revision, impact.revision);
  }
  if (impact.conflicts.length) throw new RepositoryValidationError({ code: "history.rename_rule_conflict" });
  const update = db.prepare("UPDATE auto_rules SET keyword=? WHERE id=? AND keyword=?");
  let changed = 0;
  for (const rule of impact.affected) {
    if (rule.replacement === null) continue;
    if (Number(update.run(rule.replacement, rule.id, rule.keyword).changes) !== 1) {
      throw new RepositoryValidationError({ code: "history.update_count_mismatch", params: { field: "rule" } });
    }
    changed++;
  }
  return changed;
}
