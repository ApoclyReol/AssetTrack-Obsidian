import { compileKeyword, composeKeyword } from "../../domain/keywords";
import { ruleProjectNameKey } from "../../domain/rules";
import type { SavedRule } from "../../types/rules";

type RuleEntry = { row: SavedRule; originalIndex: number };

export function matchingRuleKeyword(rule: SavedRule): string {
  return rule.keyword || composeKeyword(rule.product, rule.counterparty ?? "");
}

export function projectTargets(rules: readonly SavedRule[]) {
  const targets = new Map<SavedRule["transaction_type"], Map<string, SavedRule>>();
  for (const rule of rules) {
    const category = rule.category_key || rule.category;
    if (rule.category_active === false || !category) continue;
    const byCategory = targets.get(rule.transaction_type) ?? new Map<string, SavedRule>();
    byCategory.set(category, rule);
    targets.set(rule.transaction_type, byCategory);
  }
  return targets;
}

export function groupMatchingRules(rules: readonly SavedRule[]) {
  const groups = new Map<string, { project: string; label: string; entries: RuleEntry[] }>();
  const ungrouped: RuleEntry[] = [];
  rules.forEach((row, originalIndex) => {
    const project = row.rewrite_product?.trim();
    const entry = { row, originalIndex };
    if (!project) {
      ungrouped.push(entry);
      return;
    }
    const key = `project:${ruleProjectNameKey(project)}`;
    const group = groups.get(key) ?? { project, label: project, entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  });

  const targets = new Map([...groups].map(([key, group]) => [key, projectTargets(group.entries.map(entry => entry.row))]));
  for (const entry of ungrouped) {
    const { row, originalIndex } = entry;
    const label = matchingRuleKeyword(row);
    const expression = compileKeyword(label);
    const word = "branches" in expression && expression.branches.length === 1 && expression.branches[0].length === 1
      ? expression.branches[0][0] : undefined;
    if (word && !word.scope && !word.exclude && row.category_active !== false) {
      const key = `project:${ruleProjectNameKey(word.value)}`;
      const categories = targets.get(key)?.get(row.transaction_type);
      const group = groups.get(key);
      if (group && categories?.size === 1 && categories.has(row.category_key || row.category)) {
        group.entries.push(entry);
        continue;
      }
    }
    groups.set(`rule:${row.id ?? `draft-${originalIndex}`}`, { project: "", label, entries: [entry] });
  }
  return groups;
}
