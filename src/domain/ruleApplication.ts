import { randomUUID } from "node:crypto";
import { RuleMatcher, type RuleRow } from "./rules";
import { rewriteRuleFields } from "./ruleRewrites";
import type {
  OperationAuditRecord,
  OperationAuditChange
} from "../types/operations";
import type { Transaction } from "../types/transactions";

function transactionKey(row: Transaction, index = 0): string {
  return row.id !== undefined
    ? `id:${row.id}`
    : `client:${row.client_id ?? `row-${index}`}`;
}

function operationFields(row: Transaction): Record<string, unknown> {
  return {
    transaction_date: row.transaction_date,
    type: row.type,
    account_key: row.account_key ?? null,
    counterparty: row.counterparty ?? "",
    product: row.product,
    unified_product_name: row.unified_product_name ?? null,
    source: row.source ?? "",
    category_key: row.category_key ?? null,
    category: row.category,
    amount: row.amount,
    tag_keys: [...new Set(row.tag_keys ?? [])].sort()
  };
}

function auditChange(
  row: Transaction,
  after: Transaction,
  month: string,
  status: OperationAuditChange["status"],
  reason?: string,
  ruleIds?: number[],
  index = 0
): OperationAuditChange {
  return {
    transaction_id: typeof row.id === "number" ? row.id : null,
    transaction_key: transactionKey(row, index),
    month,
    before: operationFields(row),
    after: operationFields(after),
    status,
    reason,
    rule_ids: ruleIds
  };
}

export interface RuleApplicationPlan {
  audit: OperationAuditRecord;
  rows: Transaction[];
}

/** Resolve saved rules against canonical rows inside the write transaction. */
export function buildRuleApplication(
  rows: Transaction[],
  options: { month: string; expected_revision: number; rules_revision: number; source_page: string },
  rules: RuleRow[]
): RuleApplicationPlan {
  const matcher = new RuleMatcher(rules);
  const changes: OperationAuditChange[] = [];
  const nextRows = rows.map((row, index) => {
    const resolution = matcher.resolve(row);
    if (resolution.status === "conflict") {
      changes.push(auditChange(row, row, options.month, "failure", resolution.reason, resolution.rule_ids, index));
      return { ...row };
    }
    const next = resolution.status === "matched"
      ? {
          ...row,
          ...(resolution.unified_product_name === undefined
            ? rewriteRuleFields(resolution, row)
            : { unified_product_name: resolution.unified_product_name }),
          category_key: resolution.category_key ?? null,
          category: resolution.category ?? ""
        }
      : { ...row };
    const changed = JSON.stringify(operationFields(row)) !== JSON.stringify(operationFields(next));
    changes.push(auditChange(
      row,
      next,
      options.month,
      changed ? "change" : "skip",
      changed ? undefined : "规则结果与当前值相同",
      [...new Set([...resolution.rule_ids, ...(resolution.covered_rule_ids ?? [])])],
      index
    ));
    return next;
  });
  const audit: OperationAuditRecord = {
    operation_id: randomUUID(),
    operation_type: "apply-rules",
    source_page: options.source_page,
    business_tab: "all",
    total_count: changes.length,
    change_count: changes.filter((change) => change.status === "change").length,
    skipped_count: changes.filter((change) => change.status === "skip").length,
    failure_count: changes.filter((change) => change.status === "failure").length,
    changes,
    rule_ids: [...new Set(changes.flatMap((change) => change.rule_ids ?? []))],
    metadata: {
      expected_revision: options.expected_revision,
      rules_revision: options.rules_revision
    }
  };
  return { audit, rows: nextRows };
}
