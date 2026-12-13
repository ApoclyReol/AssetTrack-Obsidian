export type OperationKind =
  | "apply-rules"
  | "create-rule"
  | "save-categories"
  | "save-rules"
  | "remove-taxonomy"
  | "history-category-backfill"
  | "history-product-rename"
  | "history-counterparty-rename"
  | "history-project-rename";

export interface OperationAuditContext {
  source_page: string;
  business_tab?: OperationBusinessTab;
  actor?: string;
  operation_id?: string;
  operation_type?: OperationKind;
  selection?: string[];
  metadata?: Record<string, unknown>;
}

export interface OperationAuditChange {
  transaction_id: number | null;
  transaction_key?: string;
  month: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  status: "change" | "skip" | "failure";
  reason?: string;
  rule_ids?: number[];
}

export interface OperationAuditRecord {
  operation_id: string;
  actor?: string;
  operation_type: OperationKind;
  source_page: string;
  business_tab?: OperationBusinessTab;
  total_count: number;
  change_count: number;
  skipped_count: number;
  failure_count: number;
  changes: OperationAuditChange[];
  rule_ids?: number[];
  metadata?: Record<string, unknown>;
}

export interface OperationLogSummary {
  operation_id: string;
  created_at: string;
  actor: string;
  operation_type: string;
  source_page: string;
  business_tab: string | null;
  total_count: number;
  success_count: number;
  skipped_count: number;
  failure_count: number;
}

export type TransactionBusinessTab = "outgoing" | "incoming" | "investment";
export type OperationBusinessTab = TransactionBusinessTab | "all";
