import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { projectGroupingLabel } from "../domain/transactionLabels";
import { ruleProjectNameKey } from "../domain/rules";
import type { OperationAuditRecord } from "../types/operations";
import type {
  ProjectRenamePreview, ProjectRenameQuery, ProjectRenameRequest, ProjectRenameResult, ProjectRuleReference
} from "../types/projectRename";
import { contentRevision, RepositoryValidationError, RevisionConflictError, rows, text } from "./repositoryPrimitives";

function planProjectRename(db: DatabaseSync, query: ProjectRenameQuery) {
  const source = query.source_project.trim();
  const target = query.target_project.trim();
  const sourceKey = ruleProjectNameKey(source);
  const targetKey = ruleProjectNameKey(target);
  if (!sourceKey || !targetKey || !projectGroupingLabel(target)) throw new RepositoryValidationError({ code: "project.name_required" });
  const transactionRows = rows(db.prepare(`
    SELECT t.id, t.month, t.unified_product_name, m.status, m.revision
    FROM transactions t LEFT JOIN month_status m ON m.month=t.month
    WHERE t.type IN ('支出','收入','代付') AND t.unified_product_name IS NOT NULL
      AND t.unified_product_name <> '' ORDER BY t.id
  `).all());
  const sourceRows = transactionRows.filter(row => ruleProjectNameKey(row.unified_product_name) === sourceKey);
  if (!sourceRows.length) throw new RepositoryValidationError({ code: "project.not_found" });
  const targetRows = sourceKey === targetKey ? []
    : transactionRows.filter(row => ruleProjectNameKey(row.unified_product_name) === targetKey);
  const affectedRows = sourceRows.filter(row => row.unified_product_name !== target);
  const monthMap = new Map<string, { month: string; count: number; writable: boolean }>();
  for (const row of affectedRows) {
    const name = text(row.month);
    const month = monthMap.get(name) ?? { month: name, count: 0, writable: row.status === "saved" };
    month.count++;
    monthMap.set(name, month);
  }
  const allRules = rows(db.prepare(`
    SELECT r.id, r.keyword, r.transaction_type, r.unified_product_name, r.category_key,
           r.min_minor, r.max_minor, c.name AS category
    FROM auto_rules r JOIN category_definitions c ON c.category_key=r.category_key
    WHERE r.unified_product_name <> '' ORDER BY r.id
  `).all());
  const rulesForSource = allRules.filter(rule => ruleProjectNameKey(rule.unified_product_name) === sourceKey);
  const rulesForTarget = sourceKey === targetKey ? []
    : allRules.filter(rule => ruleProjectNameKey(rule.unified_product_name) === targetKey);
  const changedRules = rulesForSource.filter(rule => rule.unified_product_name !== target);
  const toReference = (rule: typeof allRules[number]): ProjectRuleReference => ({
    id: Number(rule.id), keyword: text(rule.keyword), transaction_type: text(rule.transaction_type),
    category: text(rule.category), category_key: text(rule.category_key)
  });
  const typeCategories = new Map<string, Set<string>>();
  for (const rule of [...rulesForSource, ...rulesForTarget]) {
    const type = text(rule.transaction_type);
    const categories = typeCategories.get(type) ?? new Set<string>();
    categories.add(text(rule.category_key));
    typeCategories.set(type, categories);
  }
  // The project alias matcher keys by type and name. Do not introduce or
  // carry ambiguities into a new alias when the user asks to update rules.
  const ruleConflictTypes = sourceKey === targetKey ? [] : [...typeCategories]
    .filter(([type, categories]) => categories.size > 1 && rulesForSource.some(rule => rule.transaction_type === type))
    .map(([type]) => type);
  const preview: ProjectRenamePreview = {
    source_project: source,
    target_project: target,
    mode: targetRows.length || rulesForTarget.length ? "merge" : "rename",
    revision: contentRevision([source, target, sourceRows, targetRows, rulesForSource, rulesForTarget]),
    transaction_count: affectedRows.length,
    target_transaction_count: targetRows.length,
    months: [...monthMap.values()].sort((a, b) => a.month.localeCompare(b.month)),
    source_rules: changedRules.map(toReference),
    target_rules: rulesForTarget.map(toReference),
    rule_conflict_types: ruleConflictTypes
  };
  return { preview, affectedRows, changedRules };
}

export function previewProjectRename(db: DatabaseSync, query: ProjectRenameQuery): ProjectRenamePreview {
  return planProjectRename(db, query).preview;
}

export function applyProjectRename(
  db: DatabaseSync,
  request: ProjectRenameRequest,
  bumpMonth: (month: string) => void,
  writeAudit: (record: OperationAuditRecord) => void
): ProjectRenameResult {
  const { preview, affectedRows, changedRules } = planProjectRename(db, request);
  if (preview.revision !== request.expected_revision || preview.mode !== request.mode) {
    throw new RevisionConflictError(request.expected_revision, preview.revision);
  }
  const blocked = preview.months.filter(month => !month.writable).map(month => month.month);
  if (blocked.length) throw new RepositoryValidationError({ code: "project.month_not_writable", params: { months: blocked.join("、") } });
  if (request.update_rules && preview.rule_conflict_types.length) {
    throw new RepositoryValidationError({ code: "project.rule_alias_conflict", params: { types: preview.rule_conflict_types.join("、") } });
  }
  if (!affectedRows.length && (!request.update_rules || !changedRules.length)) {
    throw new RepositoryValidationError({ code: "project.no_changes" });
  }
  const transactionUpdate = db.prepare("UPDATE transactions SET unified_product_name=? WHERE id=?");
  const ruleUpdate = db.prepare("UPDATE auto_rules SET unified_product_name=? WHERE id=?");
  for (const row of affectedRows) transactionUpdate.run(preview.target_project, Number(row.id));
  for (const { month } of preview.months) bumpMonth(month);
  const rules = request.update_rules ? changedRules : [];
  for (const rule of rules) ruleUpdate.run(preview.target_project, Number(rule.id));
  writeAudit({
    operation_id: randomUUID(),
    operation_type: "history-project-rename",
    source_page: "配置/商品总览/按项目",
    total_count: affectedRows.length + rules.length,
    change_count: affectedRows.length + rules.length,
    skipped_count: 0,
    failure_count: 0,
    rule_ids: rules.map(rule => Number(rule.id)),
    changes: [
      ...affectedRows.map(row => ({
        transaction_id: Number(row.id), transaction_key: `id:${row.id}`, month: text(row.month),
        before: { unified_product_name: row.unified_product_name },
        after: { unified_product_name: preview.target_project }, status: "change" as const
      })),
      ...rules.map(rule => ({
        transaction_id: null, transaction_key: `rule:${rule.id}`, month: "",
        before: { unified_product_name: rule.unified_product_name },
        after: { unified_product_name: preview.target_project }, status: "change" as const
      }))
    ],
    metadata: { source_project: preview.source_project, target_project: preview.target_project, mode: preview.mode }
  });
  return { updated_count: affectedRows.length, updated_rule_count: rules.length };
}
