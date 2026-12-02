import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { CATEGORY_COLORS } from "../domain/categoryColors";
import { scalarText } from "../domain/text";
import { AssetTrackError } from "../application/errors";
import { composeKeyword, convertLegacyKeyword } from "../domain/keywords";

export const SCHEMA9_VERSION = 9;
export const SCHEMA10_VERSION = 10;
export const SCHEMA11_VERSION = 11;
export const PREVIOUS_SCHEMA_VERSION = SCHEMA9_VERSION;
export const SCHEMA12_VERSION = 12;
export const SCHEMA13_VERSION = 13;
export const SCHEMA16_VERSION = 16;
export const SCHEMA17_VERSION = 17;
export const SCHEMA18_VERSION = 18;
export const CURRENT_SCHEMA_VERSION = 19;
// Unpublished local builds used these numbers before the release was consolidated.
const DEVELOPMENT_RANGE_SCHEMA_VERSION = 14;
const DEVELOPMENT_REWRITE_SCHEMA_VERSION = 15;
export const BACKUP_FORMAT_VERSION = 14;

const LEGACY_CATEGORY_COLUMNS = ["necessity", "pattern", "is_big_ticket"] as const;

const REWRITE_MODE_COLUMN = "rewrite_empty_mode TEXT NOT NULL DEFAULT 'preserve' CHECK(rewrite_empty_mode IN ('preserve','clear'))";

const RANGE_COLUMN_NAMES = [
  "match_amount_min_minor", "match_amount_max_minor", "match_amount_min_exclusive",
  "match_amount_max_exclusive", "match_amount_min_key", "match_amount_max_key"
];
const ALL_AMOUNT_COLUMN_NAMES = ["match_amount_minor", "match_amount_key", ...RANGE_COLUMN_NAMES];
const POST_SCHEMA11_COLUMNS = [...ALL_AMOUNT_COLUMN_NAMES, "rewrite_empty_mode"];
const AMOUNT_MIN_SQL = "CASE WHEN match_amount_minor IS NOT NULL THEN match_amount_minor ELSE COALESCE(match_amount_min_minor,0)+match_amount_min_exclusive END";
const AMOUNT_MAX_SQL = "CASE WHEN match_amount_minor IS NOT NULL THEN match_amount_minor WHEN match_amount_max_minor IS NULL THEN -1 ELSE match_amount_max_minor-match_amount_max_exclusive END";
const AMOUNT_RANGE_CHECK = `
  (match_amount_minor IS NULL OR (match_amount_min_minor IS NULL AND match_amount_max_minor IS NULL AND match_amount_min_exclusive=0 AND match_amount_max_exclusive=0))
  AND (match_amount_min_minor IS NOT NULL OR match_amount_min_exclusive=0)
  AND (match_amount_max_minor IS NOT NULL OR match_amount_max_exclusive=0)
  AND (${AMOUNT_MIN_SQL}) BETWEEN 0 AND 9007199254740991
  AND (match_amount_max_minor IS NULL OR (${AMOUNT_MIN_SQL})<=(${AMOUNT_MAX_SQL}))`;
const RANGE_COLUMNS_SQL = [
  "match_amount_min_minor INTEGER CHECK(match_amount_min_minor IS NULL OR (typeof(match_amount_min_minor)='integer' AND match_amount_min_minor BETWEEN 0 AND 9007199254740991))",
  "match_amount_max_minor INTEGER CHECK(match_amount_max_minor IS NULL OR (typeof(match_amount_max_minor)='integer' AND match_amount_max_minor BETWEEN 0 AND 9007199254740991))",
  "match_amount_min_exclusive INTEGER NOT NULL DEFAULT 0 CHECK(match_amount_min_exclusive IN (0,1))",
  `match_amount_max_exclusive INTEGER NOT NULL DEFAULT 0 CHECK(match_amount_max_exclusive IN (0,1)) CHECK(${AMOUNT_RANGE_CHECK})`,
  `match_amount_min_key INTEGER GENERATED ALWAYS AS (${AMOUNT_MIN_SQL}) VIRTUAL`,
  `match_amount_max_key INTEGER GENERATED ALWAYS AS (${AMOUNT_MAX_SQL}) VIRTUAL`
];

const NORMALIZE_MATCH_KEY_FUNCTION = "asset_track_normalize_match_key";

export type SchemaMigrationIssueCode =
  | "legacy_schema_invalid"
  | "ambiguous_rule_scope"
  | "duplicate_rule"
  | "invalid_category_reference"
  | "invalid_rule_type"
  | "ambiguous_investment_account";

export interface SchemaMigrationIssue {
  code: SchemaMigrationIssueCode;
  message: string;
  rule_ids: number[];
  transaction_type?: string;
  match_scope?: string;
  counterparty_key?: string;
  product_key?: string;
}

export interface SchemaMigrationReport {
  from_version: number;
  to_version: number;
  category_count: number;
  rule_count: number;
  preserved_row_counts: Record<string, number>;
  issues: SchemaMigrationIssue[];
  protection_backup_path?: string;
}

const MIGRATION_PRESERVED_TABLES = [
  "category_definitions",
  "account_definitions",
  "transactions",
  "cash_account_balances",
  "investment_account_balances",
  "fixed_assets",
  "debt_manager",
  "month_status",
  "auto_rules",
  "operation_logs"
] as const;

function migrationRowCounts(db: DatabaseSync): Record<string, number> {
  const tables = new Set(tableNames(db));
  return Object.fromEntries(MIGRATION_PRESERVED_TABLES.map((table) => [
    table,
    tables.has(table)
      ? Number((db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count)
      : 0
  ]));
}

function statementMigrationCounts(db: DatabaseSync): Record<string, number> {
  const existing = new Set(tableNames(db));
  const tables = [...MIGRATION_PRESERVED_TABLES, "attribute_groups", "attribute_options", "category_attributes",
    "tags", "transaction_tags", "statement_imports", "debt_repayments"];
  return Object.fromEntries(tables.filter((table) => table !== "auto_rules" && existing.has(table))
    .map((table) => [table, Number((db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count)]));
}

function validateStatementMigration(db: DatabaseSync, previousCounts: Record<string, number>): void {
  const targetCounts = statementMigrationCounts(db);
  const mismatch = Object.keys(previousCounts).find((table) => targetCounts[table] !== previousCounts[table]);
  const foreignKeyViolations = db.prepare("PRAGMA foreign_key_check").all().length;
  const integrity = (db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check;
  if (mismatch || foreignKeyViolations || integrity !== "ok") {
    throw new AssetTrackError({
      code: "database.migration_validation_failed", status: 422,
      params: { rowCountMismatch: mismatch ?? "", foreignKeyViolations, integrity }
    });
  }
}

export class SchemaMigrationError extends AssetTrackError {
  constructor(public readonly report: SchemaMigrationReport) {
    const details = report.issues.map((issue) => issue.message).join("；");
    super({
      code: "database.migration_blocked",
      status: 422,
      message: `schema ${report.from_version}→${report.to_version} 迁移已阻止：${details}`,
      params: {
        fromVersion: report.from_version,
        toVersion: report.to_version,
        issueCodes: report.issues.map((issue) => issue.code),
        details
      }
    });
    this.name = "SchemaMigrationError";
  }
}

/**
 * Keep this boundary identical to the rule matcher normalization without
 * making the database depend on the rule domain implementation.
 */
export function normalizeMatchKey(value: unknown): string {
  return scalarText(value)
    .trim()
    .toLocaleLowerCase("zh-CN")
    .replace(/\s+/g, " ")
    .replace(/[|｜]+/g, "|");
}

export function registerSchemaFunctions(db: DatabaseSync): void {
  db.function(
    NORMALIZE_MATCH_KEY_FUNCTION,
    { deterministic: true },
    (value) => normalizeMatchKey(value)
  );
}

const LEGACY_CATEGORY_METADATA = {
  "居住固定": { type: "支出", necessity: "必要", pattern: "周期" },
  "订阅服务": { type: "支出", necessity: "必要", pattern: "周期" },
  "餐饮基础": { type: "支出", necessity: "必要", pattern: "日常" },
  "餐饮改善": { type: "支出", necessity: "可控", pattern: "日常" },
  "交通通勤": { type: "支出", necessity: "必要", pattern: "日常" },
  "日常必需": { type: "支出", necessity: "必要", pattern: "日常" },
  "生活品质": { type: "支出", necessity: "可控", pattern: "偶尔" },
  "大件大额": { type: "支出", necessity: "可控", pattern: "偶尔", is_big_ticket: true },
  "社交娱乐": { type: "支出", necessity: "可控", pattern: "偶尔" },
  "学习发展": { type: "支出", necessity: "必要", pattern: "偶尔" },
  "其他支出": { type: "支出", necessity: "可控", pattern: "偶尔" },
  "工资收入": { type: "收入", necessity: "-", pattern: "-" },
  "奖金利息": { type: "收入", necessity: "-", pattern: "-" },
  "临时收入": { type: "收入", necessity: "-", pattern: "-" },
  "异常/未分类": { type: "支出", necessity: "-", pattern: "-" }
} as const;

const CATEGORY_TRANSACTION_TYPES: Record<string, "支出" | "收入"> = {
  "居住固定": "支出", "订阅服务": "支出", "餐饮基础": "支出", "餐饮改善": "支出",
  "交通通勤": "支出", "日常必需": "支出", "生活品质": "支出", "大件大额": "支出",
  "社交娱乐": "支出", "学习发展": "支出", "其他支出": "支出", "工资收入": "收入",
  "奖金利息": "收入", "临时收入": "收入", "异常/未分类": "支出"
};

const DEFAULT_CATEGORY_ATTRIBUTES: Record<string, string[]> = {
  "居住固定": ["attr-necessity-required", "attr-pattern-recurring"],
  "订阅服务": ["attr-necessity-required", "attr-pattern-recurring"],
  "餐饮基础": ["attr-necessity-required", "attr-pattern-daily"],
  "餐饮改善": ["attr-necessity-controlled", "attr-pattern-daily"],
  "交通通勤": ["attr-necessity-required", "attr-pattern-daily"],
  "日常必需": ["attr-necessity-required", "attr-pattern-daily"],
  "生活品质": ["attr-necessity-controlled", "attr-pattern-occasional"],
  "大件大额": ["attr-necessity-controlled", "attr-pattern-occasional", "attr-scale-large"],
  "社交娱乐": ["attr-necessity-controlled", "attr-pattern-occasional"],
  "学习发展": ["attr-necessity-required", "attr-pattern-occasional"],
  "其他支出": ["attr-necessity-controlled", "attr-pattern-occasional"],
  "工资收入": ["attr-necessity-not-applicable", "attr-pattern-not-applicable"],
  "奖金利息": ["attr-necessity-not-applicable", "attr-pattern-not-applicable"],
  "临时收入": ["attr-necessity-not-applicable", "attr-pattern-not-applicable"],
  "异常/未分类": ["attr-necessity-not-applicable", "attr-pattern-not-applicable"]
};

const SCHEMA13_TABLES = [
  "transactions",
  "category_definitions",
  "account_definitions",
  "cash_account_balances",
  "investment_account_balances",
  "fixed_assets",
  "debt_manager",
  "auto_rules",
  "month_status",
  "operation_logs",
  "attribute_groups",
  "attribute_options",
  "category_attributes",
  "tags",
  "transaction_tags"
] as const;

export const REQUIRED_TABLES = [...SCHEMA13_TABLES, "statement_imports", "debt_repayments"] as const;

/** Tables present before the taxonomy migration. */
const PRE_SCHEMA12_TABLES = [
  "transactions",
  "category_definitions",
  "account_definitions",
  "cash_account_balances",
  "investment_account_balances",
  "fixed_assets",
  "debt_manager",
  "auto_rules",
  "month_status",
  "operation_logs"
] as const;

const SCHEMA13_COLUMNS: Record<
  typeof SCHEMA13_TABLES[number],
  readonly string[]
> = {
  category_definitions: [
    "category_key",
    "name",
    "description",
    "transaction_type",
    "necessity",
    "pattern",
    "is_big_ticket",
    "color",
    "is_active",
    "sort_order"
  ],
  account_definitions: [
    "account_key",
    "name",
    "account_type",
    "is_active",
    "sort_order"
  ],
  transactions: [
    "id",
    "month",
    "transaction_date",
    "type",
    "category_key",
    "category",
    "counterparty",
    "product",
    "source",
    "account_key",
    "amount"
  ],
  cash_account_balances: ["month", "account_key", "balance"],
  investment_account_balances: [
    "month",
    "account_key",
    "principal",
    "market_value",
    "cash_balance"
  ],
  fixed_assets: [
    "id",
    "month",
    "asset_key",
    "asset_name",
    "category",
    "purchase_date",
    "purchase_price",
    "status",
    "note"
  ],
  debt_manager: [
    "id",
    "description",
    "counterparty",
    "amount",
    "start_date",
    "is_paid",
    "paid_date"
  ],
  auto_rules: [
    "id",
    "transaction_type",
    "match_scope",
    "counterparty",
    "product",
    "match_counterparty_key",
    "match_product_key",
    "match_amount_minor",
    "match_amount_key",
    ...RANGE_COLUMN_NAMES,
    "rewrite_merchant",
    "rewrite_product",
    "rewrite_empty_mode",
    "category_key",
    "category"
  ],
  month_status: [
    "month",
    "status",
    "locked_at",
    "updated_at",
    "fixed_assets_initialized",
    "revision"
  ],
  operation_logs: [
    "id",
    "operation_id",
    "created_at",
    "actor",
    "operation_type",
    "source_page",
    "business_tab",
    "selection_json",
    "total_count",
    "success_count",
    "skipped_count",
    "failure_count",
    "details_json"
  ],
  attribute_groups: ["group_key", "name", "selection_mode", "is_active", "sort_order"],
  attribute_options: ["attribute_key", "group_key", "name", "is_active", "sort_order"],
  category_attributes: ["category_key", "attribute_key"],
  tags: ["tag_key", "name", "description", "color", "is_active", "sort_order"],
  transaction_tags: ["transaction_id", "tag_key"]
};

export const REQUIRED_COLUMNS: Record<(typeof REQUIRED_TABLES)[number], readonly string[]> = {
  ...SCHEMA13_COLUMNS,
  category_definitions: SCHEMA13_COLUMNS.category_definitions.filter(
    (column) => !LEGACY_CATEGORY_COLUMNS.includes(column as typeof LEGACY_CATEGORY_COLUMNS[number])
  ),
  month_status: [...SCHEMA13_COLUMNS.month_status, "asset_account_keys", "asset_balances_saved"],
  transactions: [...SCHEMA13_COLUMNS.transactions, "unified_product_name", "import_id", "source_row"],
  debt_manager: [...SCHEMA13_COLUMNS.debt_manager, "import_id", "source_row"],
  auto_rules: ["id", "transaction_type", "keyword", "category_key", "unified_product_name", "min_minor", "max_minor"],
  statement_imports: ["id", "month", "filename", "digest", "content", "row_count"],
  debt_repayments: ["id", "debt_id", "date", "amount", "import_id", "source_row"]
};

const SCHEMA18_REQUIRED_COLUMNS: Record<(typeof REQUIRED_TABLES)[number], readonly string[]> = {
  ...REQUIRED_COLUMNS,
  category_definitions: SCHEMA13_COLUMNS.category_definitions
};

export const DISALLOWED_COLUMNS: Partial<Record<(typeof REQUIRED_TABLES)[number], readonly string[]>> = {
  category_definitions: LEGACY_CATEGORY_COLUMNS
};

export const REQUIRED_INDEXES = [
  "idx_transactions_month",
  "idx_transactions_type",
  "idx_transactions_category_key",
  "idx_transactions_account",
  "idx_transactions_month_date",
  "idx_cash_balances_month",
  "idx_investment_balances_month",
  "idx_fixed_assets_month",
  "idx_debt_start",
  "idx_debt_paid",
  "idx_auto_rules_match",
  "idx_operation_logs_created"
  ,"idx_attribute_options_group"
  ,"idx_category_attributes_attribute"
  ,"idx_transaction_tags_tag"
  ,"idx_transaction_tags_transaction"
] as const;

export interface RequiredIndexDefinition {
  name: string;
  table: typeof REQUIRED_TABLES[number];
  columns: readonly string[];
  unique: boolean;
}

export const REQUIRED_INDEX_DEFINITIONS: readonly RequiredIndexDefinition[] = [
  { name: "idx_transactions_month", table: "transactions", columns: ["month"], unique: false },
  { name: "idx_transactions_type", table: "transactions", columns: ["type"], unique: false },
  { name: "idx_transactions_category_key", table: "transactions", columns: ["category_key"], unique: false },
  {
    name: "idx_transactions_account",
    table: "transactions",
    columns: ["account_key", "type", "month"],
    unique: false
  },
  {
    name: "idx_transactions_month_date",
    table: "transactions",
    columns: ["month", "transaction_date", "id"],
    unique: false
  },
  { name: "idx_cash_balances_month", table: "cash_account_balances", columns: ["month"], unique: false },
  {
    name: "idx_investment_balances_month",
    table: "investment_account_balances",
    columns: ["month"],
    unique: false
  },
  { name: "idx_fixed_assets_month", table: "fixed_assets", columns: ["month"], unique: false },
  { name: "idx_debt_start", table: "debt_manager", columns: ["start_date"], unique: false },
  { name: "idx_debt_paid", table: "debt_manager", columns: ["is_paid"], unique: false },
  {
    name: "idx_auto_rules_match",
    table: "auto_rules",
    columns: [
      "transaction_type",
      "keyword", "min_minor", "max_minor", "category_key"
    ],
    unique: true
  },
  {
    name: "idx_operation_logs_created",
    table: "operation_logs",
    columns: ["created_at", "id"],
    unique: false
  },
  { name: "idx_attribute_options_group", table: "attribute_options", columns: ["group_key", "sort_order"], unique: false },
  { name: "idx_category_attributes_attribute", table: "category_attributes", columns: ["attribute_key"], unique: false },
  { name: "idx_transaction_tags_tag", table: "transaction_tags", columns: ["tag_key"], unique: false },
  { name: "idx_transaction_tags_transaction", table: "transaction_tags", columns: ["transaction_id"], unique: false }
] as const;

export const REQUIRED_GENERATED_COLUMNS: Record<string, readonly string[]> = {};

export interface RequiredForeignKey {
  table: typeof REQUIRED_TABLES[number];
  from: string;
  targetTable: typeof REQUIRED_TABLES[number];
  targetColumn: string;
  onDelete?: string;
  onUpdate?: string;
}

export const REQUIRED_FOREIGN_KEYS: readonly RequiredForeignKey[] = [
  {
    table: "transactions",
    from: "category_key",
    targetTable: "category_definitions",
    targetColumn: "category_key"
  },
  {
    table: "transactions",
    from: "account_key",
    targetTable: "account_definitions",
    targetColumn: "account_key"
  },
  {
    table: "cash_account_balances",
    from: "account_key",
    targetTable: "account_definitions",
    targetColumn: "account_key"
  },
  {
    table: "investment_account_balances",
    from: "account_key",
    targetTable: "account_definitions",
    targetColumn: "account_key"
  },
  {
    table: "auto_rules",
    from: "category_key",
    targetTable: "category_definitions",
    targetColumn: "category_key"
  },
  {
    table: "attribute_options",
    from: "group_key",
    targetTable: "attribute_groups",
    targetColumn: "group_key"
  },
  {
    table: "category_attributes",
    from: "category_key",
    targetTable: "category_definitions",
    targetColumn: "category_key",
    onDelete: "CASCADE"
  },
  {
    table: "category_attributes",
    from: "attribute_key",
    targetTable: "attribute_options",
    targetColumn: "attribute_key",
    onDelete: "CASCADE"
  },
  {
    table: "transaction_tags",
    from: "transaction_id",
    targetTable: "transactions",
    targetColumn: "id",
    onDelete: "CASCADE"
  },
  {
    table: "transaction_tags",
    from: "tag_key",
    targetTable: "tags",
    targetColumn: "tag_key",
    onDelete: "RESTRICT"
  },
  { table: "transactions", from: "import_id", targetTable: "statement_imports", targetColumn: "id" },
  { table: "debt_manager", from: "import_id", targetTable: "statement_imports", targetColumn: "id" },
  { table: "debt_repayments", from: "debt_id", targetTable: "debt_manager", targetColumn: "id", onDelete: "CASCADE" },
  { table: "debt_repayments", from: "import_id", targetTable: "statement_imports", targetColumn: "id" }
];

export interface RequiredUniqueConstraint {
  table: typeof REQUIRED_TABLES[number];
  columns: readonly string[];
}

/**
 * These are table constraints, rather than merely equivalent application
 * checks.  They keep a damaged or hand-edited SQLite file from being treated
 * as a canonical database just because the expected columns and indexes are
 * still present.
 */
export const REQUIRED_PRIMARY_KEYS: readonly RequiredUniqueConstraint[] = [
  { table: "category_definitions", columns: ["category_key"] },
  { table: "account_definitions", columns: ["account_key"] },
  { table: "transactions", columns: ["id"] },
  { table: "cash_account_balances", columns: ["month", "account_key"] },
  { table: "investment_account_balances", columns: ["month", "account_key"] },
  { table: "fixed_assets", columns: ["id"] },
  { table: "debt_manager", columns: ["id"] },
  { table: "auto_rules", columns: ["id"] },
  { table: "statement_imports", columns: ["id"] },
  { table: "debt_repayments", columns: ["id"] },
  { table: "month_status", columns: ["month"] },
  { table: "operation_logs", columns: ["id"] }
  ,{ table: "attribute_groups", columns: ["group_key"] }
  ,{ table: "attribute_options", columns: ["attribute_key"] }
  ,{ table: "category_attributes", columns: ["category_key", "attribute_key"] }
  ,{ table: "tags", columns: ["tag_key"] }
  ,{ table: "transaction_tags", columns: ["transaction_id", "tag_key"] }
] as const;

export const REQUIRED_UNIQUE_CONSTRAINTS: readonly RequiredUniqueConstraint[] = [
  { table: "category_definitions", columns: ["name"] },
  { table: "account_definitions", columns: ["account_type", "name"] },
  { table: "fixed_assets", columns: ["month", "asset_key"] },
  { table: "statement_imports", columns: ["month", "digest"] },
  { table: "operation_logs", columns: ["operation_id"] }
  ,{ table: "attribute_groups", columns: ["name"] }
  ,{ table: "attribute_options", columns: ["group_key", "name"] }
  ,{ table: "tags", columns: ["name"] }
] as const;

export interface RequiredCheckConstraint {
  table: typeof REQUIRED_TABLES[number];
  expression: string;
}

export const REQUIRED_CHECK_CONSTRAINTS: readonly RequiredCheckConstraint[] = [
  {
    table: "category_definitions",
    expression: "CHECK(transaction_type IN ('支出','收入'))"
  },
  {
    table: "account_definitions",
    expression: "CHECK(account_type IN ('cash','investment'))"
  },
  {
    table: "transactions",
    expression: "CHECK(type IN ('支出','收入','代付','加仓','提现'))"
  },
  {
    table: "auto_rules",
    expression: "CHECK(transaction_type IN ('支出','收入','代付'))"
  },
  { table: "auto_rules", expression: "CHECK(length(keyword)>0)" },
  { table: "auto_rules", expression: "CHECK(min_minor>=0 AND max_minor>=min_minor)" },
  { table: "debt_repayments", expression: "CHECK(amount>0)" },
  {
    table: "attribute_groups",
    expression: "CHECK(selection_mode IN ('single'))"
  }
] as const;

export function categoryKey(name: string): string {
  return `cat-${createHash("sha256").update(name, "utf8").digest("hex").slice(0, 16)}`;
}

export function categoryColor(order: number): string {
  return CATEGORY_COLORS[Math.max(0, Math.trunc(order)) % CATEGORY_COLORS.length];
}

function tableNames(db: DatabaseSync): string[] {
  return (db.prepare(
    "SELECT name FROM sqlite_master "
    + "WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  ).all() as Array<{ name: string }>).map((row) => row.name);
}

function tableColumns(db: DatabaseSync, table: string): string[] {
  return (db.prepare(`PRAGMA table_xinfo("${table}")`).all() as Array<{ name: string }>)
    .map((row) => row.name);
}

function legacySchemaIssues(db: DatabaseSync): SchemaMigrationIssue[] {
  const legacyColumns: Record<string, readonly string[]> = {
    category_definitions: SCHEMA13_COLUMNS.category_definitions.filter(
      (column) => column !== "description"
    ),
    account_definitions: SCHEMA13_COLUMNS.account_definitions,
    transactions: SCHEMA13_COLUMNS.transactions.filter(
      (column) => column !== "source" && column !== "account_key"
    ),
    cash_account_balances: SCHEMA13_COLUMNS.cash_account_balances,
    investment_account_balances: SCHEMA13_COLUMNS.investment_account_balances,
    fixed_assets: SCHEMA13_COLUMNS.fixed_assets,
    debt_manager: SCHEMA13_COLUMNS.debt_manager,
    auto_rules: [
      "id",
      "transaction_type",
      "counterparty",
      "product",
      "category_key",
      "category"
    ],
    month_status: SCHEMA13_COLUMNS.month_status
  };
  const tables = tableNames(db);
  const issues: SchemaMigrationIssue[] = [];
  const missingTables = PRE_SCHEMA12_TABLES.filter(
    (table) => table !== "operation_logs" && !tables.includes(table)
  );
  const missingColumns = Object.entries(legacyColumns).flatMap(([table, columns]) => {
    if (!tables.includes(table)) return [];
    const actual = tableColumns(db, table);
    const missing = columns.filter((column) => !POST_SCHEMA11_COLUMNS.includes(column) && !actual.includes(column));
    return missing.length ? [`${table}(${missing.join(",")})`] : [];
  });
  if (missingTables.length || missingColumns.length) {
    issues.push({
      code: "legacy_schema_invalid",
      message: `schema ${PREVIOUS_SCHEMA_VERSION} 结构不完整：缺少表=${missingTables.join(",") || "无"}，缺少字段=${missingColumns.join(";") || "无"}`,
      rule_ids: []
    });
  }
  return issues;
}

/**
 * Read-only gates used by the settings and startup loaders. Older schema
 * files must pass their table/column checks before the writable migration is
 * attempted; rule-level issues are deliberately left for the migration
 * transaction so the user receives the complete migration report.
 */
export function canMigrateSchema9(db: DatabaseSync): boolean {
  const version = Number(
    (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version
  );
  return version === SCHEMA9_VERSION && legacySchemaIssues(db).length === 0;
}

function schema10Issues(db: DatabaseSync): SchemaMigrationIssue[] {
  const tables = tableNames(db);
  const issues: SchemaMigrationIssue[] = [];
  const missingTables = PRE_SCHEMA12_TABLES.filter((table) => !tables.includes(table));
  const missingColumns = Object.entries(SCHEMA13_COLUMNS).flatMap(([table, columns]) => {
    if (!tables.includes(table)) return [];
    const actual = tableColumns(db, table);
    const missing = columns.filter((column) => !POST_SCHEMA11_COLUMNS.includes(column) && !actual.includes(column));
    return missing.length ? [`${table}(${missing.join(",")})`] : [];
  });
  if (missingTables.length || missingColumns.length) {
    issues.push({
      code: "legacy_schema_invalid",
      message: `schema ${SCHEMA10_VERSION} 结构不完整：缺少表=${missingTables.join(",") || "无"}，缺少字段=${missingColumns.join(";") || "无"}`,
      rule_ids: []
    });
  }
  return issues;
}

export function canMigrateSchema10(db: DatabaseSync): boolean {
  const version = Number(
    (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version
  );
  return version === SCHEMA10_VERSION && schema10Issues(db).length === 0;
}

function schema11Issues(db: DatabaseSync): SchemaMigrationIssue[] {
  const tables = tableNames(db);
  const missingTables = PRE_SCHEMA12_TABLES.filter((table) => !tables.includes(table));
  const missingColumns = PRE_SCHEMA12_TABLES.flatMap((table) => {
    const actual = tableColumns(db, table);
    const required = SCHEMA13_COLUMNS[table];
    const missing = required.filter((column) => !POST_SCHEMA11_COLUMNS.includes(column) && !actual.includes(column));
    return missing.length ? [`${table}(${missing.join(",")})`] : [];
  });
  if (missingTables.length || missingColumns.length) {
    return [{
      code: "legacy_schema_invalid",
      message: `schema ${SCHEMA11_VERSION} 结构不完整：缺少表=${missingTables.join(",") || "无"}，缺少字段=${missingColumns.join(";") || "无"}`,
      rule_ids: []
    }];
  }
  return [];
}

export function canMigrateSchema11(db: DatabaseSync): boolean {
  const version = Number(
    (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version
  );
  return version === SCHEMA11_VERSION && schema11Issues(db).length === 0;
}

function hasPreviousColumns(db: DatabaseSync, excluded: readonly string[]): boolean {
  const tables = new Set(tableNames(db));
  return SCHEMA13_TABLES.every((table) => tables.has(table)
    && SCHEMA13_COLUMNS[table].filter((column) => !excluded.includes(column)).every((column) => tableColumns(db, table).includes(column)));
}

function hasPreviousRuleLayout(db: DatabaseSync, excluded: readonly string[]): boolean {
  const actual = tableColumns(db, "auto_rules");
  return excluded.every((column) => !actual.includes(column)) && hasPreviousColumns(db, excluded);
}

export function canMigrateSchema(db: DatabaseSync): boolean {
  const version = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  return canMigrateSchema9(db) || canMigrateSchema10(db) || canMigrateSchema11(db)
    || (version === SCHEMA12_VERSION && hasPreviousRuleLayout(db, POST_SCHEMA11_COLUMNS))
    || (version === SCHEMA13_VERSION && (hasPreviousColumns(db, []) || hasPreviousRuleLayout(db, [...RANGE_COLUMN_NAMES, "rewrite_empty_mode"])))
    || ((version === SCHEMA16_VERSION || version === SCHEMA17_VERSION)
      && !tableColumns(db, "month_status").includes("asset_account_keys")
      && REQUIRED_TABLES.every((table) => {
        const columns = tableColumns(db, table);
        return SCHEMA18_REQUIRED_COLUMNS[table].every((column) => ["asset_account_keys", "asset_balances_saved"].includes(column) || columns.includes(column));
      }))
    || (version === SCHEMA18_VERSION && REQUIRED_TABLES.every((table) =>
      SCHEMA18_REQUIRED_COLUMNS[table].every((column) => tableColumns(db, table).includes(column))
    ))
    || (version === DEVELOPMENT_RANGE_SCHEMA_VERSION && hasPreviousRuleLayout(db, ["rewrite_empty_mode"]))
    || (version === DEVELOPMENT_REWRITE_SCHEMA_VERSION && hasPreviousColumns(db, []));
}

interface LegacyRuleRow {
  id: number;
  transaction_type: string;
  counterparty: string;
  product: string;
  category_key: string;
  category: string;
}

interface Schema10RuleRow extends LegacyRuleRow {
  match_scope: string;
  rewrite_merchant: string;
  rewrite_product: string;
}

function legacyRuleRow(row: Record<string, unknown>): LegacyRuleRow {
  return {
    id: Number(row.id),
    transaction_type: scalarText(row.transaction_type),
    counterparty: scalarText(row.counterparty),
    product: scalarText(row.product),
    category_key: scalarText(row.category_key),
    category: scalarText(row.category)
  };
}

function schema10RuleRow(row: Record<string, unknown>): Schema10RuleRow {
  return {
    ...legacyRuleRow(row),
    match_scope: scalarText(row.match_scope),
    rewrite_merchant: scalarText(row.rewrite_merchant),
    rewrite_product: scalarText(row.rewrite_product)
  };
}

interface MigratedRuleFields {
  id: number;
  transaction_type: string;
  match_scope: "product" | "merchant" | "merchant_product" | null;
  counterparty: string;
  product: string;
  counterparty_key: string;
  product_key: string;
  category_key: string;
  category: string;
}

function inferRuleFields(row: LegacyRuleRow): MigratedRuleFields {
  const counterparty = String(row.counterparty ?? "");
  const product = String(row.product ?? "");
  const counterpartyKey = normalizeMatchKey(counterparty);
  const productKey = normalizeMatchKey(product);
  const match_scope = counterpartyKey && productKey
    ? "merchant_product"
    : counterpartyKey
      ? "merchant"
      : productKey
        ? "product"
        : null;
  return {
    id: Number(row.id),
    transaction_type: String(row.transaction_type ?? ""),
    match_scope,
    counterparty,
    product,
    counterparty_key: counterpartyKey,
    product_key: productKey,
    category_key: String(row.category_key ?? ""),
    category: String(row.category ?? "")
  };
}

function migrationRuleIssues(
  db: DatabaseSync,
  rows: LegacyRuleRow[]
): SchemaMigrationIssue[] {
  const issues: SchemaMigrationIssue[] = [];
  const categories = new Map(
    (db.prepare(
      "SELECT category_key, transaction_type, is_active FROM category_definitions"
    ).all() as Array<{ category_key: string; transaction_type: string; is_active: number }>)
      .map((row) => [String(row.category_key), {
        transaction_type: String(row.transaction_type),
        is_active: Number(row.is_active) === 1
      }] as const)
  );
  const byCondition = new Map<string, MigratedRuleFields[]>();
  for (const row of rows) {
    const fields = inferRuleFields(row);
    if (!fields.match_scope) {
      issues.push({
        code: "ambiguous_rule_scope",
        message: `规则 ${fields.id} 无法判定匹配范围：商品和交易对手均为空或仅含空白`,
        rule_ids: [fields.id]
      });
      continue;
    }
    const category = categories.get(fields.category_key);
    if (!category || category.transaction_type !== fields.transaction_type || !category.is_active) {
      issues.push({
        code: "invalid_category_reference",
        message: `规则 ${fields.id} 的分类引用无效或已停用：category_key=${fields.category_key || "空"}`,
        rule_ids: [fields.id]
      });
    }
    const conditionKey = [
      fields.transaction_type,
      fields.match_scope,
      fields.counterparty_key,
      fields.product_key
    ].join("\u0000");
    const group = byCondition.get(conditionKey) ?? [];
    group.push(fields);
    byCondition.set(conditionKey, group);
  }
  for (const group of byCondition.values()) {
    if (group.length < 2) continue;
    const first = group[0];
    issues.push({
      code: "duplicate_rule",
      message: `规则 ${group.map((row) => row.id).join("、")} 在同一收支类型、匹配范围和规范化条件下重复`,
      rule_ids: group.map((row) => row.id),
      transaction_type: first.transaction_type,
      match_scope: first.match_scope ?? undefined,
      counterparty_key: first.counterparty_key,
      product_key: first.product_key
    });
  }
  return issues;
}

function migrationCategoryType(transactionType: string): "支出" | "收入" | "" {
  if (transactionType === "代付") return "支出";
  if (transactionType === "支出" || transactionType === "收入") return transactionType;
  return "";
}

function schema10RuleIssues(
  db: DatabaseSync,
  rows: Schema10RuleRow[]
): SchemaMigrationIssue[] {
  const issues: SchemaMigrationIssue[] = [];
  const categories = new Map(
    (db.prepare(
      "SELECT category_key, transaction_type, is_active FROM category_definitions"
    ).all() as Array<{ category_key: string; transaction_type: string; is_active: number }>)
      .map((row) => [String(row.category_key), {
        transaction_type: String(row.transaction_type),
        is_active: Number(row.is_active) === 1
      }] as const)
  );
  const byCondition = new Map<string, Schema10RuleRow[]>();
  for (const row of rows) {
    const transactionType = String(row.transaction_type ?? "");
    const categoryType = migrationCategoryType(transactionType);
    if (!categoryType) {
      issues.push({
        code: "invalid_rule_type",
        message: `规则 ${row.id} 的收支类型无效：${transactionType || "空"}`,
        rule_ids: [Number(row.id)]
      });
      continue;
    }
    const category = categories.get(String(row.category_key ?? ""));
    if (!category || category.transaction_type !== categoryType || !category.is_active) {
      issues.push({
        code: "invalid_category_reference",
        message: `规则 ${row.id} 的分类引用无效、已停用或与规则类型不匹配：category_key=${row.category_key || "空"}`,
        rule_ids: [Number(row.id)]
      });
    }
    const matchScope = String(row.match_scope ?? "");
    if (!["product", "merchant", "merchant_product"].includes(matchScope)) {
      issues.push({
        code: "ambiguous_rule_scope",
        message: `规则 ${row.id} 的匹配范围无效：${matchScope || "空"}`,
        rule_ids: [Number(row.id)]
      });
      continue;
    }
    const counterpartyKey = matchScope === "merchant" || matchScope === "merchant_product"
      ? normalizeMatchKey(row.counterparty)
      : "";
    const productKey = matchScope === "product" || matchScope === "merchant_product"
      ? normalizeMatchKey(row.product)
      : "";
    const conditionKey = [
      transactionType,
      matchScope,
      counterpartyKey,
      productKey
    ].join("\u0000");
    const group = byCondition.get(conditionKey) ?? [];
    group.push(row);
    byCondition.set(conditionKey, group);
  }
  for (const group of byCondition.values()) {
    if (group.length < 2) continue;
    const first = group[0];
    const matchScope = String(first.match_scope ?? "");
    const counterpartyKey = matchScope === "merchant" || matchScope === "merchant_product"
      ? normalizeMatchKey(first.counterparty)
      : "";
    const productKey = matchScope === "product" || matchScope === "merchant_product"
      ? normalizeMatchKey(first.product)
      : "";
    issues.push({
      code: "duplicate_rule",
      message: `规则 ${group.map((row) => row.id).join("、")} 在同一收支类型、匹配范围和规范化条件下重复`,
      rule_ids: group.map((row) => Number(row.id)),
      transaction_type: String(first.transaction_type ?? ""),
      match_scope: matchScope,
      counterparty_key: counterpartyKey,
      product_key: productKey
    });
  }
  return issues;
}

function migrateSchema9To10InTransaction(db: DatabaseSync): SchemaMigrationReport {
  const report: SchemaMigrationReport = {
    from_version: SCHEMA9_VERSION,
    to_version: SCHEMA10_VERSION,
    category_count: 0,
    rule_count: 0,
    preserved_row_counts: migrationRowCounts(db),
    issues: []
  };
  const version = Number(
    (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version
  );
  if (version !== SCHEMA9_VERSION) {
    report.issues.push({
      code: "legacy_schema_invalid",
      message: `只支持从 schema ${SCHEMA9_VERSION} 迁移到 schema ${SCHEMA10_VERSION}，当前版本为 ${version}`,
      rule_ids: []
    });
    throw new SchemaMigrationError(report);
  }
  const shapeIssues = legacySchemaIssues(db);
  if (shapeIssues.length) {
    report.issues = shapeIssues;
    throw new SchemaMigrationError(report);
  }
  if (!tableColumns(db, "transactions").includes("source")) {
    db.exec("ALTER TABLE transactions ADD COLUMN source TEXT NOT NULL DEFAULT ''");
  }
  const categories = db.prepare(
    "SELECT category_key FROM category_definitions"
  ).all() as Array<{ category_key: string }>;
  const rows = (db.prepare(`
    SELECT id,transaction_type,counterparty,product,category_key,category
    FROM auto_rules ORDER BY id
  `).all() as Array<Record<string, unknown>>).map(legacyRuleRow);
  report.category_count = categories.length;
  report.rule_count = rows.length;
  report.issues = migrationRuleIssues(db, rows);
  if (report.issues.length) throw new SchemaMigrationError(report);

  const investmentAccounts = db.prepare(`
    SELECT account_key FROM account_definitions
    WHERE account_type='investment'
    ORDER BY is_active DESC, sort_order, account_key
  `).all() as Array<{ account_key?: string }>;
  const unassignedInvestmentTransactions = Number((db.prepare(`
    SELECT COUNT(*) AS count FROM transactions
    WHERE type IN ('加仓','提现')
  `).get() as { count: number }).count);
  if (investmentAccounts.length > 1 && unassignedInvestmentTransactions > 0) {
    report.issues.push({
      code: "ambiguous_investment_account",
      message: `schema 9 中有 ${unassignedInvestmentTransactions} 条理财流水，但存在 ${investmentAccounts.length} 个理财账户，无法安全推断归属账户`,
      rule_ids: []
    });
    throw new SchemaMigrationError(report);
  }

  db.exec(`
    ALTER TABLE category_definitions
      ADD COLUMN description TEXT NOT NULL DEFAULT '';
    DROP INDEX IF EXISTS idx_auto_rules_match;
    ALTER TABLE auto_rules RENAME TO auto_rules_schema9;
    CREATE TABLE auto_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_type TEXT NOT NULL CHECK(transaction_type IN ('支出','收入')),
      match_scope TEXT NOT NULL DEFAULT 'product'
        CHECK(match_scope IN ('product','merchant','merchant_product')),
      counterparty TEXT NOT NULL DEFAULT '',
      product TEXT NOT NULL DEFAULT '',
      match_counterparty_key TEXT GENERATED ALWAYS AS (
        CASE
          WHEN match_scope IN ('merchant','merchant_product')
            THEN ${NORMALIZE_MATCH_KEY_FUNCTION}(counterparty)
          ELSE ''
        END
      ) STORED,
      match_product_key TEXT GENERATED ALWAYS AS (
        CASE
          WHEN match_scope IN ('product','merchant_product')
            THEN ${NORMALIZE_MATCH_KEY_FUNCTION}(product)
          ELSE ''
        END
      ) STORED,
      rewrite_merchant TEXT NOT NULL DEFAULT '',
      rewrite_product TEXT NOT NULL DEFAULT '',
      category_key TEXT NOT NULL,
      category TEXT NOT NULL,
      CHECK(
        (match_scope='product' AND match_counterparty_key='' AND match_product_key<>'')
        OR (match_scope='merchant' AND match_counterparty_key<>'' AND match_product_key='')
        OR (match_scope='merchant_product' AND match_counterparty_key<>'' AND match_product_key<>'')
      ),
      FOREIGN KEY(category_key) REFERENCES category_definitions(category_key)
    );
    CREATE TABLE IF NOT EXISTS operation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operation_id TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT 'local-user',
      operation_type TEXT NOT NULL,
      source_page TEXT NOT NULL,
      business_tab TEXT,
      selection_json TEXT NOT NULL DEFAULT '[]',
      total_count INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      skipped_count INTEGER NOT NULL DEFAULT 0,
      failure_count INTEGER NOT NULL DEFAULT 0,
      details_json TEXT NOT NULL DEFAULT '{}'
    );
  `);
  const insert = db.prepare(`
    INSERT INTO auto_rules
      (id,transaction_type,match_scope,counterparty,product,
       rewrite_merchant,rewrite_product,category_key,category)
    VALUES (?,?,?,?,?,?,?,?,?)
  `);
  for (const row of rows) {
    const fields = inferRuleFields(row);
    insert.run(
      fields.id,
      fields.transaction_type,
      fields.match_scope,
      fields.counterparty,
      fields.product,
      "",
      "",
      fields.category_key,
      fields.category
    );
  }
  db.exec(`
    DROP TABLE auto_rules_schema9;
    CREATE UNIQUE INDEX idx_auto_rules_match
      ON auto_rules(transaction_type, match_scope, match_counterparty_key, match_product_key);
    CREATE INDEX IF NOT EXISTS idx_operation_logs_created ON operation_logs(created_at, id);
  `);
  if (!tableColumns(db, "transactions").includes("account_key")) {
    db.exec(
      "ALTER TABLE transactions ADD COLUMN account_key TEXT "
      + "REFERENCES account_definitions(account_key)"
    );
  }
  let investmentAccount = db.prepare(`
    SELECT account_key FROM account_definitions
    WHERE account_type='investment'
    ORDER BY is_active DESC, sort_order, account_key
    LIMIT 1
  `).get() as { account_key?: string } | undefined;
  if (!investmentAccount?.account_key) {
    db.prepare(`
      INSERT INTO account_definitions
        (account_key,name,account_type,is_active,sort_order)
      VALUES (?,?,?,?,?)
    `).run("investment-default", "默认理财账户", "investment", 1, 1);
    investmentAccount = { account_key: "investment-default" };
  }
  const investmentAccountKey = investmentAccount.account_key ?? "investment-default";
  db.prepare(`
    UPDATE transactions
    SET account_key=?
    WHERE type IN ('加仓','提现') AND (account_key IS NULL OR TRIM(account_key)='')
  `).run(investmentAccountKey);
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_transactions_account
      ON transactions(account_key,type,month);
    PRAGMA user_version=${SCHEMA10_VERSION};
  `);
  const migratedRuleCount = Number(
    (db.prepare("SELECT COUNT(*) AS count FROM auto_rules").get() as { count: number }).count
  );
  const foreignKeyViolations = db.prepare("PRAGMA foreign_key_check").all().length;
  const integrity = String(
    (db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check
  );
  const migratedRowCounts = migrationRowCounts(db);
  const rowCountMismatch = Object.entries(report.preserved_row_counts).find(([table, count]) =>
    table === "account_definitions"
      ? migratedRowCounts[table] < count
      : migratedRowCounts[table] !== count
  );
  if (
    migratedRuleCount !== report.rule_count
    || rowCountMismatch
    || foreignKeyViolations !== 0
    || integrity !== "ok"
  ) {
    throw new AssetTrackError({
      code: "database.migration_validation_failed",
      status: 422,
      params: {
        migratedRuleCount,
        expectedRuleCount: report.rule_count,
        rowCountMismatch: rowCountMismatch?.[0] ?? "",
        foreignKeyViolations,
        integrity
      }
    });
  }
  return report;
}

export function migrateSchema9To10(db: DatabaseSync): SchemaMigrationReport {
  registerSchemaFunctions(db);
  const version = Number(
    (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version
  );
  if (version !== SCHEMA9_VERSION) {
    const report: SchemaMigrationReport = {
      from_version: SCHEMA9_VERSION,
      to_version: SCHEMA10_VERSION,
      category_count: 0,
      rule_count: 0,
      preserved_row_counts: {},
      issues: [{
        code: "legacy_schema_invalid",
        message: `只支持从 schema ${SCHEMA9_VERSION} 迁移到 schema ${SCHEMA10_VERSION}，当前版本为 ${version}`,
        rule_ids: []
      }]
    };
    throw new SchemaMigrationError(report);
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const report = migrateSchema9To10InTransaction(db);
    db.exec("COMMIT");
    return report;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Keep the original migration error authoritative.
    }
    throw error;
  }
}

function createTaxonomyTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS attribute_groups (
      group_key TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      selection_mode TEXT NOT NULL DEFAULT 'single'
        CHECK(selection_mode IN ('single')),
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS attribute_options (
      attribute_key TEXT PRIMARY KEY,
      group_key TEXT NOT NULL,
      name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE(group_key, name),
      FOREIGN KEY(group_key) REFERENCES attribute_groups(group_key)
    );
    CREATE TABLE IF NOT EXISTS category_attributes (
      category_key TEXT NOT NULL,
      attribute_key TEXT NOT NULL,
      PRIMARY KEY(category_key, attribute_key),
      FOREIGN KEY(category_key) REFERENCES category_definitions(category_key) ON DELETE CASCADE,
      FOREIGN KEY(attribute_key) REFERENCES attribute_options(attribute_key) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS tags (
      tag_key TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '#7c3aed',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS transaction_tags (
      transaction_id INTEGER NOT NULL,
      tag_key TEXT NOT NULL,
      PRIMARY KEY(transaction_id, tag_key),
      FOREIGN KEY(transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
      FOREIGN KEY(tag_key) REFERENCES tags(tag_key) ON DELETE RESTRICT
    );
    CREATE INDEX IF NOT EXISTS idx_attribute_options_group
      ON attribute_options(group_key, sort_order);
    CREATE INDEX IF NOT EXISTS idx_category_attributes_attribute
      ON category_attributes(attribute_key);
    CREATE INDEX IF NOT EXISTS idx_transaction_tags_tag
      ON transaction_tags(tag_key);
    CREATE INDEX IF NOT EXISTS idx_transaction_tags_transaction
      ON transaction_tags(transaction_id);
  `);
}

function seedTaxonomy(
  db: DatabaseSync,
  preserveLegacyAttributes = true,
  legacyCategoryColumnsExist = true
): void {
  const groups = [
    ["attr-group-necessity", "必要性", 0],
    ["attr-group-pattern", "消费频率", 1],
    ["attr-group-scale", "支出规模", 2]
  ] as const;
  const groupInsert = db.prepare(`
    INSERT OR IGNORE INTO attribute_groups
      (group_key,name,selection_mode,is_active,sort_order)
    VALUES (?,?,'single',1,?)
  `);
  groups.forEach(([key, name, order]) => groupInsert.run(key, name, order));
  const options = [
    ["attr-necessity-required", "attr-group-necessity", "必要", 0],
    ["attr-necessity-controlled", "attr-group-necessity", "可控", 1],
    ["attr-necessity-not-applicable", "attr-group-necessity", "不适用", 2],
    ["attr-pattern-recurring", "attr-group-pattern", "周期", 0],
    ["attr-pattern-daily", "attr-group-pattern", "日常", 1],
    ["attr-pattern-occasional", "attr-group-pattern", "偶尔", 2],
    ["attr-pattern-not-applicable", "attr-group-pattern", "不适用", 3],
    ["attr-scale-large", "attr-group-scale", "大额", 0]
  ] as const;
  const optionInsert = db.prepare(`
    INSERT OR IGNORE INTO attribute_options
      (attribute_key,group_key,name,is_active,sort_order)
    VALUES (?,?,?,1,?)
  `);
  options.forEach((row) => optionInsert.run(...row));
  const categoryRows = preserveLegacyAttributes && legacyCategoryColumnsExist
    ? db.prepare(
      "SELECT category_key,necessity,pattern,is_big_ticket FROM category_definitions"
    ).all() as Array<Record<string, unknown>>
    : [];
  const relationInsert = db.prepare(
    "INSERT OR IGNORE INTO category_attributes(category_key,attribute_key) VALUES (?,?)"
  );
  const necessityKeys: Record<string, string> = {
    必要: "attr-necessity-required",
    可控: "attr-necessity-controlled",
    不适用: "attr-necessity-not-applicable"
  };
  const patternKeys: Record<string, string> = {
    周期: "attr-pattern-recurring",
    日常: "attr-pattern-daily",
    偶尔: "attr-pattern-occasional",
    不适用: "attr-pattern-not-applicable"
  };
  categoryRows.forEach((row) => {
    const categoryKey = scalarText(row.category_key);
    const necessity = necessityKeys[scalarText(row.necessity)];
    const pattern = patternKeys[scalarText(row.pattern)];
    if (necessity) relationInsert.run(categoryKey, necessity);
    if (pattern) relationInsert.run(categoryKey, pattern);
    if (Number(row.is_big_ticket ?? 0) === 1) relationInsert.run(categoryKey, "attr-scale-large");
  });
  if (!preserveLegacyAttributes && legacyCategoryColumnsExist) {
    // Schema 12 keeps the old columns only as a compatibility bridge for
    // older callers and backups.  A user who chose "clear" must not retain
    // the old semantic values in that bridge after migration.
    db.exec(`
      UPDATE category_definitions
      SET necessity='不适用', pattern='不适用', is_big_ticket=0
    `);
  }
  db.prepare(`
    INSERT OR IGNORE INTO tags(tag_key,name,description,color,is_active,sort_order)
    VALUES ('tag-travel','旅行','跨分类记录一次旅行的相关支出。','#7c3aed',1,0)
  `).run();
}

function seedDefaultCategoryAttributes(db: DatabaseSync): void {
  const insert = db.prepare(
    "INSERT OR IGNORE INTO category_attributes(category_key,attribute_key) VALUES (?,?)"
  );
  for (const [name, keys] of Object.entries(DEFAULT_CATEGORY_ATTRIBUTES)) {
    const category = categoryKey(name);
    keys.forEach((key) => insert.run(category, key));
  }
}

function migrateSchema11To12InTransaction(db: DatabaseSync, preserveLegacyAttributes = true): SchemaMigrationReport {
  const report: SchemaMigrationReport = {
    from_version: SCHEMA11_VERSION,
    to_version: SCHEMA12_VERSION,
    category_count: Number((db.prepare("SELECT COUNT(*) AS count FROM category_definitions").get() as { count: number }).count),
    rule_count: Number((db.prepare("SELECT COUNT(*) AS count FROM auto_rules").get() as { count: number }).count),
    preserved_row_counts: migrationRowCounts(db),
    issues: []
  };
  const version = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  if (version !== SCHEMA11_VERSION) {
    report.issues.push({
      code: "legacy_schema_invalid",
      message: `只支持从 schema ${SCHEMA11_VERSION} 迁移到 schema ${SCHEMA12_VERSION}，当前版本为 ${version}`,
      rule_ids: []
    });
    throw new SchemaMigrationError(report);
  }
  const shapeIssues = schema11Issues(db);
  if (shapeIssues.length) {
    report.issues = shapeIssues;
    throw new SchemaMigrationError(report);
  }
  createTaxonomyTables(db);
  seedTaxonomy(db, preserveLegacyAttributes);
  db.exec(`PRAGMA user_version=${SCHEMA12_VERSION}`);
  const migratedRowCounts = migrationRowCounts(db);
  const rowCountMismatch = Object.entries(report.preserved_row_counts).find(
    ([table, count]) => migratedRowCounts[table] !== count
  );
  const foreignKeyViolations = db.prepare("PRAGMA foreign_key_check").all().length;
  const integrity = String((db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check);
  if (rowCountMismatch || foreignKeyViolations !== 0 || integrity !== "ok") {
    throw new AssetTrackError({
      code: "database.migration_validation_failed",
      status: 422,
      params: {
        rowCountMismatch: rowCountMismatch?.[0] ?? "",
        foreignKeyViolations,
        integrity
      }
    });
  }
  return report;
}

export function migrateSchema11To12(
  db: DatabaseSync,
  options: { preserveLegacyAttributes?: boolean } = {}
): SchemaMigrationReport {
  registerSchemaFunctions(db);
  const version = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  if (version !== SCHEMA11_VERSION) {
    throw new SchemaMigrationError({
      from_version: SCHEMA11_VERSION,
      to_version: SCHEMA12_VERSION,
      category_count: 0,
      rule_count: 0,
      preserved_row_counts: {},
      issues: [{
        code: "legacy_schema_invalid",
        message: `只支持从 schema ${SCHEMA11_VERSION} 迁移到 schema ${SCHEMA12_VERSION}，当前版本为 ${version}`,
        rule_ids: []
      }]
    });
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const report = migrateSchema11To12InTransaction(db, options.preserveLegacyAttributes ?? true);
    db.exec("COMMIT");
    return report;
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* preserve original error */ }
    throw error;
  }
}

function migrateSchema10To11InTransaction(db: DatabaseSync): SchemaMigrationReport {
  const report: SchemaMigrationReport = {
    from_version: SCHEMA10_VERSION,
    to_version: SCHEMA11_VERSION,
    category_count: 0,
    rule_count: 0,
    preserved_row_counts: migrationRowCounts(db),
    issues: []
  };
  const version = Number(
    (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version
  );
  if (version !== SCHEMA10_VERSION) {
    report.issues.push({
      code: "legacy_schema_invalid",
      message: `只支持从 schema ${SCHEMA10_VERSION} 迁移到 schema ${CURRENT_SCHEMA_VERSION}，当前版本为 ${version}`,
      rule_ids: []
    });
    throw new SchemaMigrationError(report);
  }
  const shapeIssues = schema10Issues(db);
  if (shapeIssues.length) {
    report.issues = shapeIssues;
    throw new SchemaMigrationError(report);
  }
  const categories = db.prepare(
    "SELECT category_key FROM category_definitions"
  ).all() as Array<{ category_key: string }>;
  const rows = (db.prepare(`
    SELECT id,transaction_type,match_scope,counterparty,product,
           rewrite_merchant,rewrite_product,category_key,category
    FROM auto_rules ORDER BY id
  `).all() as Array<Record<string, unknown>>).map(schema10RuleRow);
  report.category_count = categories.length;
  report.rule_count = rows.length;
  report.issues = schema10RuleIssues(db, rows);
  if (report.issues.length) throw new SchemaMigrationError(report);

  db.exec(`
    DROP INDEX IF EXISTS idx_auto_rules_match;
    ALTER TABLE auto_rules RENAME TO auto_rules_schema10;
    CREATE TABLE auto_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_type TEXT NOT NULL CHECK(transaction_type IN ('支出','收入','代付')),
      match_scope TEXT NOT NULL DEFAULT 'product'
        CHECK(match_scope IN ('product','merchant','merchant_product')),
      counterparty TEXT NOT NULL DEFAULT '',
      product TEXT NOT NULL DEFAULT '',
      match_counterparty_key TEXT GENERATED ALWAYS AS (
        CASE
          WHEN match_scope IN ('merchant','merchant_product')
            THEN ${NORMALIZE_MATCH_KEY_FUNCTION}(counterparty)
          ELSE ''
        END
      ) STORED,
      match_product_key TEXT GENERATED ALWAYS AS (
        CASE
          WHEN match_scope IN ('product','merchant_product')
            THEN ${NORMALIZE_MATCH_KEY_FUNCTION}(product)
          ELSE ''
        END
      ) STORED,
      rewrite_merchant TEXT NOT NULL DEFAULT '',
      rewrite_product TEXT NOT NULL DEFAULT '',
      category_key TEXT NOT NULL,
      category TEXT NOT NULL,
      CHECK(
        (match_scope='product' AND match_counterparty_key='' AND match_product_key<>'')
        OR (match_scope='merchant' AND match_counterparty_key<>'' AND match_product_key='')
        OR (match_scope='merchant_product' AND match_counterparty_key<>'' AND match_product_key<>'')
      ),
      FOREIGN KEY(category_key) REFERENCES category_definitions(category_key)
    );
    INSERT INTO auto_rules
      (id,transaction_type,match_scope,counterparty,product,
       rewrite_merchant,rewrite_product,category_key,category)
    SELECT id,transaction_type,match_scope,counterparty,product,
           rewrite_merchant,rewrite_product,category_key,category
    FROM auto_rules_schema10
    ORDER BY id;
    DROP TABLE auto_rules_schema10;
    CREATE UNIQUE INDEX idx_auto_rules_match
      ON auto_rules(transaction_type, match_scope, match_counterparty_key, match_product_key);
    PRAGMA user_version=${SCHEMA11_VERSION};
  `);

  const migratedRuleCount = Number(
    (db.prepare("SELECT COUNT(*) AS count FROM auto_rules").get() as { count: number }).count
  );
  const foreignKeyViolations = db.prepare("PRAGMA foreign_key_check").all().length;
  const integrity = String(
    (db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check
  );
  const migratedRowCounts = migrationRowCounts(db);
  const rowCountMismatch = Object.entries(report.preserved_row_counts).find(
    ([table, count]) => migratedRowCounts[table] !== count
  );
  if (
    migratedRuleCount !== report.rule_count
    || rowCountMismatch
    || foreignKeyViolations !== 0
    || integrity !== "ok"
  ) {
    throw new AssetTrackError({
      code: "database.migration_validation_failed",
      status: 422,
      params: {
        migratedRuleCount,
        expectedRuleCount: report.rule_count,
        rowCountMismatch: rowCountMismatch?.[0] ?? "",
        foreignKeyViolations,
        integrity
      }
    });
  }
  return report;
}

export function migrateSchema10To11(db: DatabaseSync): SchemaMigrationReport {
  registerSchemaFunctions(db);
  const version = Number(
    (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version
  );
  if (version !== SCHEMA10_VERSION) {
    const report: SchemaMigrationReport = {
      from_version: SCHEMA10_VERSION,
      to_version: SCHEMA11_VERSION,
      category_count: 0,
      rule_count: 0,
      preserved_row_counts: {},
      issues: [{
        code: "legacy_schema_invalid",
        message: `只支持从 schema ${SCHEMA10_VERSION} 迁移到 schema ${SCHEMA11_VERSION}，当前版本为 ${version}`,
        rule_ids: []
      }]
    };
    throw new SchemaMigrationError(report);
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const report = migrateSchema10To11InTransaction(db);
    db.exec("COMMIT");
    return report;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Keep the original migration error authoritative.
    }
    throw error;
  }
}

function combineMigrationReports(
  initialVersion: number,
  reports: SchemaMigrationReport[]
): SchemaMigrationReport {
  if (reports.length === 1) return reports[0];
  const last = reports.at(-1)!;
  return {
    from_version: initialVersion,
    to_version: CURRENT_SCHEMA_VERSION,
    category_count: last.category_count,
    rule_count: last.rule_count,
    preserved_row_counts: reports[0].preserved_row_counts,
    issues: reports.flatMap((report) => report.issues)
  };
}

/** One public upgrade, also recognizing the exact/range/full unpublished layouts. */
function migrateRulesToSchema13InTransaction(db: DatabaseSync, fromVersion: number): SchemaMigrationReport {
  if (!canMigrateSchema(db)) {
    throw new SchemaMigrationError({ from_version: fromVersion, to_version: SCHEMA13_VERSION,
      category_count: 0, rule_count: 0, preserved_row_counts: {},
      issues: [{ code: "legacy_schema_invalid", message: `不支持从 schema ${fromVersion} 升级此数据库结构`, rule_ids: [] }] });
  }
  const counts = migrationRowCounts(db);
  const columns = new Set(tableColumns(db, "auto_rules"));
  if (!columns.has("match_amount_minor")) {
    db.exec(`ALTER TABLE auto_rules ADD COLUMN match_amount_minor INTEGER
      CHECK(match_amount_minor IS NULL OR (typeof(match_amount_minor)='integer' AND match_amount_minor BETWEEN 0 AND 9007199254740991));
      ALTER TABLE auto_rules ADD COLUMN match_amount_key INTEGER
      GENERATED ALWAYS AS (COALESCE(match_amount_minor,-1)) VIRTUAL;`);
  }
  if (!columns.has("match_amount_min_minor")) {
    for (const definition of RANGE_COLUMNS_SQL) db.exec(`ALTER TABLE auto_rules ADD COLUMN ${definition}`);
  }
  if (!columns.has("rewrite_empty_mode")) db.exec(`ALTER TABLE auto_rules ADD COLUMN ${REWRITE_MODE_COLUMN}`);
  db.exec(`DROP INDEX idx_auto_rules_match;
    CREATE UNIQUE INDEX idx_auto_rules_match ON auto_rules
      (transaction_type,match_scope,match_counterparty_key,match_product_key,match_amount_min_key,match_amount_max_key);
    PRAGMA user_version=${SCHEMA13_VERSION};`);
  const migratedCounts = migrationRowCounts(db);
  const rowCountMismatch = Object.entries(counts).find(([table, count]) => migratedCounts[table] !== count);
  const foreignKeyViolations = db.prepare("PRAGMA foreign_key_check").all().length;
  const integrity = String(
    (db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check
  );
  if (rowCountMismatch || foreignKeyViolations !== 0 || integrity !== "ok") {
    throw new AssetTrackError({
      code: "database.migration_validation_failed",
      status: 422,
      params: { rowCountMismatch: rowCountMismatch?.[0] ?? "", foreignKeyViolations, integrity }
    });
  }
  return { from_version: fromVersion, to_version: SCHEMA13_VERSION,
    category_count: counts.category_definitions, rule_count: counts.auto_rules,
    preserved_row_counts: counts, issues: [] };
}

export function migrateSchemaToCurrent(
  db: DatabaseSync,
  options: { preserveLegacyAttributes?: boolean } = {}
): SchemaMigrationReport {
  registerSchemaFunctions(db);
  const initialVersion = Number(
    (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version
  );
  if (initialVersion === CURRENT_SCHEMA_VERSION && !canMigrateSchema(db)) {
    throw new AssetTrackError({
      code: "database.migration_not_required",
      status: 409,
      params: { version: initialVersion }
    });
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const reports: SchemaMigrationReport[] = [];
    let version = initialVersion;
    let complete = false;
    while (!complete) {
      const previousVersion = version;
      switch (version) {
        case SCHEMA9_VERSION:
          reports.push(migrateSchema9To10InTransaction(db));
          break;
        case SCHEMA10_VERSION:
          reports.push(migrateSchema10To11InTransaction(db));
          break;
        case SCHEMA12_VERSION:
        case DEVELOPMENT_RANGE_SCHEMA_VERSION:
        case DEVELOPMENT_REWRITE_SCHEMA_VERSION:
          reports.push(migrateRulesToSchema13InTransaction(db, version));
          break;
        case SCHEMA13_VERSION: {
          if (!tableColumns(db, "auto_rules").includes("match_amount_min_key")) {
            reports.push(migrateRulesToSchema13InTransaction(db, version));
          }
          const preserved = migrationRowCounts(db);
          const counts = statementMigrationCounts(db);
          const issues = upgradeStatementSchema(db);
          upgradeMonthAssetAccounts(db);
          validateStatementMigration(db, counts);
          reports.push({ from_version: version, to_version: SCHEMA18_VERSION,
            category_count: preserved.category_definitions, rule_count: preserved.auto_rules,
            preserved_row_counts: { ...preserved, ...counts }, issues });
          break;
        }
        case SCHEMA16_VERSION: {
          const preserved = migrationRowCounts(db);
          const counts = statementMigrationCounts(db);
          upgradeKeywordExpressions(db);
          upgradeMonthAssetAccounts(db);
          validateStatementMigration(db, counts);
          reports.push({ from_version: version, to_version: SCHEMA18_VERSION,
            category_count: preserved.category_definitions, rule_count: preserved.auto_rules,
            preserved_row_counts: { ...preserved, ...counts }, issues: [] });
          break;
        }
        case SCHEMA17_VERSION: {
          const preserved = migrationRowCounts(db);
          const counts = statementMigrationCounts(db);
          upgradeMonthAssetAccounts(db);
          validateStatementMigration(db, counts);
          reports.push({ from_version: version, to_version: SCHEMA18_VERSION,
            category_count: preserved.category_definitions, rule_count: preserved.auto_rules,
            preserved_row_counts: { ...preserved, ...counts }, issues: [] });
          break;
        }
        case SCHEMA18_VERSION:
          reports.push(migrateSchema18To19InTransaction(db));
          complete = true;
          break;
        case SCHEMA11_VERSION:
          reports.push(migrateSchema11To12InTransaction(db, options.preserveLegacyAttributes ?? true));
          break;
        default: {
          const report: SchemaMigrationReport = {
            from_version: initialVersion,
            to_version: CURRENT_SCHEMA_VERSION,
            category_count: 0,
            rule_count: 0,
            preserved_row_counts: {},
            issues: [{
              code: "legacy_schema_invalid",
              message: `不支持从 schema ${version} 自动迁移到 schema ${CURRENT_SCHEMA_VERSION}`,
              rule_ids: []
            }]
          };
          throw new SchemaMigrationError(report);
        }
      }
      version = Number(
        (db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version
      );
      if (!complete && version === previousVersion) {
        throw new AssetTrackError({
          code: "database.migration_version_stalled",
          status: 422,
          params: { version, current: CURRENT_SCHEMA_VERSION }
        });
      }
    }
    const report = combineMigrationReports(initialVersion, reports);
    db.exec("COMMIT");
    return report;
  } catch (error) {
    try {
      db.exec("ROLLBACK");
    } catch {
      // Keep the original migration error authoritative.
    }
    throw error;
  }
}

function createStatementTables(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE auto_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_type TEXT NOT NULL CHECK(transaction_type IN ('支出','收入','代付')),
      keyword TEXT NOT NULL CHECK(length(keyword)>0),
      category_key TEXT NOT NULL REFERENCES category_definitions(category_key),
      unified_product_name TEXT NOT NULL DEFAULT '',
      min_minor INTEGER NOT NULL DEFAULT 0 CHECK(typeof(min_minor)='integer'),
      max_minor INTEGER NOT NULL DEFAULT 9007199254740991 CHECK(typeof(max_minor)='integer' AND max_minor<=9007199254740991),
      CHECK(min_minor>=0 AND max_minor>=min_minor)
    );
    CREATE UNIQUE INDEX idx_auto_rules_match ON auto_rules(transaction_type,keyword,min_minor,max_minor,category_key);
    CREATE TABLE statement_imports (
      id INTEGER PRIMARY KEY,
      month TEXT NOT NULL,
      filename TEXT NOT NULL,
      digest TEXT NOT NULL,
      content TEXT NOT NULL,
      row_count INTEGER NOT NULL,
      UNIQUE(month,digest)
    );
    ALTER TABLE transactions ADD COLUMN unified_product_name TEXT;
    ALTER TABLE transactions ADD COLUMN import_id INTEGER REFERENCES statement_imports(id);
    ALTER TABLE transactions ADD COLUMN source_row INTEGER;
    ALTER TABLE debt_manager ADD COLUMN import_id INTEGER REFERENCES statement_imports(id);
    ALTER TABLE debt_manager ADD COLUMN source_row INTEGER;
    CREATE TABLE debt_repayments (
      id INTEGER PRIMARY KEY,
      debt_id INTEGER NOT NULL REFERENCES debt_manager(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      amount REAL NOT NULL CHECK(amount>0),
      import_id INTEGER REFERENCES statement_imports(id),
      source_row INTEGER
    );
    CREATE INDEX idx_debt_repayments_debt_date ON debt_repayments(debt_id,date);
  `);
}

function upgradeStatementSchema(db: DatabaseSync): SchemaMigrationIssue[] {
  const legacy = db.prepare(`SELECT id,transaction_type,match_scope,product,counterparty,category_key,
    rewrite_product,match_amount_min_key,match_amount_max_key FROM auto_rules ORDER BY id`).all();
  db.exec("DROP TABLE auto_rules");
  createStatementTables(db);
  const insert = db.prepare(`
    INSERT INTO auto_rules (id,transaction_type,keyword,category_key,unified_product_name,min_minor,max_minor)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(transaction_type,keyword,min_minor,max_minor,category_key)
    DO UPDATE SET unified_product_name=CASE WHEN auto_rules.unified_product_name=excluded.unified_product_name
      THEN auto_rules.unified_product_name ELSE '' END
  `);
  const groupedIds = new Map<string, number[]>();
  for (const rule of legacy) {
    const keyword = composeKeyword(
      rule.match_scope === "merchant" ? "" : scalarText(rule.product),
      rule.match_scope === "product" ? "" : scalarText(rule.counterparty)
    );
    const id = Number(rule.id);
    const type = scalarText(rule.transaction_type);
    const category = scalarText(rule.category_key);
    const minimum = Number(rule.match_amount_min_key);
    const maximum = Number(rule.match_amount_max_key) < 0 ? Number.MAX_SAFE_INTEGER : Number(rule.match_amount_max_key);
    const key = JSON.stringify([type, keyword, minimum, maximum, category]);
    const group = groupedIds.get(key) ?? [];
    group.push(id);
    groupedIds.set(key, group);
    insert.run(id, type, keyword, category, scalarText(rule.rewrite_product), minimum, maximum);
  }
  return [...groupedIds.values()].filter((ids) => ids.length > 1).map((ids) => ({
    code: "duplicate_rule", message: `等价规则 ${ids.join("、")} 已合并，原规则仍在保护备份中。`, rule_ids: ids
  }));
}

function upgradeKeywordExpressions(db: DatabaseSync): void {
  const rules = db.prepare(`SELECT id,transaction_type,keyword,category_key,unified_product_name,min_minor,max_minor
    FROM auto_rules ORDER BY id`).all();
  db.exec("DELETE FROM auto_rules");
  const insert = db.prepare(`INSERT INTO auto_rules
    (id,transaction_type,keyword,category_key,unified_product_name,min_minor,max_minor) VALUES (?,?,?,?,?,?,?)`);
  for (const rule of rules) {
    insert.run(rule.id, rule.transaction_type, convertLegacyKeyword(scalarText(rule.keyword)),
      rule.category_key, rule.unified_product_name, rule.min_minor, rule.max_minor);
  }
}

function upgradeMonthAssetAccounts(db: DatabaseSync): void {
  db.exec(`
    ALTER TABLE month_status ADD COLUMN asset_account_keys TEXT;
    ALTER TABLE month_status ADD COLUMN asset_balances_saved INTEGER NOT NULL DEFAULT 0;
    WITH balances AS (
      SELECT month,account_key FROM cash_account_balances
      UNION ALL SELECT month,account_key FROM investment_account_balances
    ), rosters AS (
      SELECT month,json_group_array(account_key) AS keys FROM balances GROUP BY month
    )
    UPDATE month_status SET asset_balances_saved=1,
      asset_account_keys=(SELECT keys FROM rosters WHERE rosters.month=month_status.month)
    WHERE month IN (SELECT month FROM rosters);
    PRAGMA user_version=${SCHEMA18_VERSION};
  `);
}

function migrateSchema18To19InTransaction(db: DatabaseSync): SchemaMigrationReport {
  const version = Number((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version);
  const report: SchemaMigrationReport = {
    from_version: SCHEMA18_VERSION,
    to_version: CURRENT_SCHEMA_VERSION,
    category_count: 0,
    rule_count: 0,
    preserved_row_counts: migrationRowCounts(db),
    issues: []
  };
  if (version !== SCHEMA18_VERSION || !canMigrateSchema(db)) {
    report.issues.push({
      code: "legacy_schema_invalid",
      message: `只支持从 schema ${SCHEMA18_VERSION} 升级完整数据库结构，当前版本为 ${version}`,
      rule_ids: []
    });
    throw new SchemaMigrationError(report);
  }
  const counts = statementMigrationCounts(db);
  report.category_count = Number(report.preserved_row_counts.category_definitions ?? 0);
  report.rule_count = Number(report.preserved_row_counts.auto_rules ?? 0);
  const categoryAttributes = db.prepare(
    "SELECT category_key,attribute_key FROM category_attributes ORDER BY category_key,attribute_key"
  ).all() as Array<{ category_key: string; attribute_key: string }>;
  db.exec(`
    PRAGMA defer_foreign_keys=ON;
    CREATE TABLE category_definitions_schema19 (
      category_key TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      transaction_type TEXT NOT NULL CHECK(transaction_type IN ('支出','收入')),
      color TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    INSERT INTO category_definitions_schema19
      (category_key,name,description,transaction_type,color,is_active,sort_order)
    SELECT category_key,name,description,transaction_type,color,is_active,sort_order
      FROM category_definitions;
    DROP TABLE category_definitions;
    ALTER TABLE category_definitions_schema19 RENAME TO category_definitions;
    PRAGMA user_version=${CURRENT_SCHEMA_VERSION};
  `);
  const restoreAttribute = db.prepare(
    "INSERT INTO category_attributes(category_key,attribute_key) VALUES (?,?)"
  );
  categoryAttributes.forEach(({ category_key, attribute_key }) =>
    restoreAttribute.run(category_key, attribute_key)
  );
  // SQLite keeps a deferred-counter for DROP TABLE's implicit delete, even
  // after the replacement parent and cascaded attribute rows are restored.
  // Reset that counter only after the explicit foreign-key check is clean.
  validateStatementMigration(db, counts);
  const migratedRuleCount = Number((db.prepare("SELECT COUNT(*) AS count FROM auto_rules").get() as { count: number }).count);
  if (migratedRuleCount !== report.rule_count) {
    throw new AssetTrackError({
      code: "database.migration_validation_failed",
      status: 422,
      params: { rowCountMismatch: "auto_rules", expected: report.rule_count, actual: migratedRuleCount }
    });
  }
  db.exec("PRAGMA defer_foreign_keys=OFF");
  return report;
}

export function createSchema(db: DatabaseSync, version: typeof SCHEMA13_VERSION | typeof SCHEMA16_VERSION | typeof SCHEMA17_VERSION | typeof SCHEMA18_VERSION | typeof CURRENT_SCHEMA_VERSION = CURRENT_SCHEMA_VERSION): void {
  registerSchemaFunctions(db);
  db.exec(`
    CREATE TABLE category_definitions (
      category_key TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      transaction_type TEXT NOT NULL CHECK(transaction_type IN ('支出','收入')),
      ${version === CURRENT_SCHEMA_VERSION ? "" : `
      necessity TEXT NOT NULL CHECK(necessity IN ('必要','可控','不适用')),
      pattern TEXT NOT NULL CHECK(pattern IN ('周期','日常','偶尔','不适用')),
      is_big_ticket INTEGER NOT NULL DEFAULT 0,`}
      color TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE account_definitions (
      account_key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      account_type TEXT NOT NULL CHECK(account_type IN ('cash','investment')),
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE(account_type, name)
    );
    CREATE TABLE transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month TEXT NOT NULL,
      transaction_date TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('支出','收入','代付','加仓','提现')),
      category_key TEXT,
      category TEXT NOT NULL DEFAULT '',
      counterparty TEXT NOT NULL DEFAULT '',
      product TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT '',
      account_key TEXT REFERENCES account_definitions(account_key),
      amount REAL NOT NULL,
      FOREIGN KEY(category_key) REFERENCES category_definitions(category_key)
      );
    CREATE TABLE operation_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      operation_id TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      actor TEXT NOT NULL DEFAULT 'local-user',
      operation_type TEXT NOT NULL,
      source_page TEXT NOT NULL,
      business_tab TEXT,
      selection_json TEXT NOT NULL DEFAULT '[]',
      total_count INTEGER NOT NULL DEFAULT 0,
      success_count INTEGER NOT NULL DEFAULT 0,
      skipped_count INTEGER NOT NULL DEFAULT 0,
      failure_count INTEGER NOT NULL DEFAULT 0,
      details_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE TABLE cash_account_balances (
      month TEXT NOT NULL,
      account_key TEXT NOT NULL,
      balance REAL NOT NULL DEFAULT 0,
      PRIMARY KEY(month, account_key),
      FOREIGN KEY(account_key) REFERENCES account_definitions(account_key)
    );
    CREATE TABLE investment_account_balances (
      month TEXT NOT NULL,
      account_key TEXT NOT NULL,
      principal REAL NOT NULL DEFAULT 0,
      market_value REAL NOT NULL DEFAULT 0,
      cash_balance REAL NOT NULL DEFAULT 0,
      PRIMARY KEY(month, account_key),
      FOREIGN KEY(account_key) REFERENCES account_definitions(account_key)
    );
    CREATE TABLE fixed_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month TEXT NOT NULL,
      asset_key TEXT NOT NULL,
      asset_name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '',
      purchase_date TEXT,
      purchase_price REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT '在用',
      note TEXT NOT NULL DEFAULT '',
      UNIQUE(month, asset_key)
    );
    CREATE TABLE debt_manager (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT NOT NULL DEFAULT '',
      counterparty TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL DEFAULT 0,
      start_date TEXT NOT NULL,
      is_paid INTEGER NOT NULL DEFAULT 0,
      paid_date TEXT
    );
    ${version === SCHEMA13_VERSION ? `
    CREATE TABLE auto_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_type TEXT NOT NULL CHECK(transaction_type IN ('支出','收入','代付')),
      match_scope TEXT NOT NULL DEFAULT 'product'
        CHECK(match_scope IN ('product','merchant','merchant_product')),
      counterparty TEXT NOT NULL DEFAULT '',
      product TEXT NOT NULL DEFAULT '',
      match_counterparty_key TEXT GENERATED ALWAYS AS (
        CASE
          WHEN match_scope IN ('merchant','merchant_product')
            THEN ${NORMALIZE_MATCH_KEY_FUNCTION}(counterparty)
          ELSE ''
        END
      ) STORED,
      match_product_key TEXT GENERATED ALWAYS AS (
        CASE
          WHEN match_scope IN ('product','merchant_product')
            THEN ${NORMALIZE_MATCH_KEY_FUNCTION}(product)
          ELSE ''
        END
      ) STORED,
      match_amount_minor INTEGER CHECK(match_amount_minor IS NULL OR
        (typeof(match_amount_minor)='integer' AND match_amount_minor BETWEEN 0 AND 9007199254740991)),
      match_amount_key INTEGER GENERATED ALWAYS AS (COALESCE(match_amount_minor,-1)) VIRTUAL,
      ${RANGE_COLUMNS_SQL.join(",\n      ")},
      ${REWRITE_MODE_COLUMN},
      rewrite_merchant TEXT NOT NULL DEFAULT '',
      rewrite_product TEXT NOT NULL DEFAULT '',
      category_key TEXT NOT NULL,
      category TEXT NOT NULL,
      CHECK(
        (match_scope='product' AND match_counterparty_key='' AND match_product_key<>'')
        OR (match_scope='merchant' AND match_counterparty_key<>'' AND match_product_key='')
        OR (match_scope='merchant_product' AND match_counterparty_key<>'' AND match_product_key<>'')
      ),
      FOREIGN KEY(category_key) REFERENCES category_definitions(category_key)
    );
    ` : ""}
    CREATE TABLE month_status (
      month TEXT PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'draft',
      locked_at TEXT,
      updated_at TEXT,
      fixed_assets_initialized INTEGER NOT NULL DEFAULT 0,
      revision INTEGER NOT NULL DEFAULT 0${version === CURRENT_SCHEMA_VERSION || version === SCHEMA18_VERSION ? ", asset_account_keys TEXT, asset_balances_saved INTEGER NOT NULL DEFAULT 0" : ""}
    );
    CREATE INDEX idx_transactions_month ON transactions(month);
    CREATE INDEX idx_transactions_type ON transactions(type);
    CREATE INDEX idx_transactions_category_key ON transactions(category_key);
    CREATE INDEX idx_transactions_account ON transactions(account_key,type,month);
    CREATE INDEX idx_transactions_month_date ON transactions(month, transaction_date, id);
    CREATE INDEX idx_cash_balances_month ON cash_account_balances(month);
    CREATE INDEX idx_investment_balances_month ON investment_account_balances(month);
    CREATE INDEX idx_fixed_assets_month ON fixed_assets(month);
    CREATE INDEX idx_debt_start ON debt_manager(start_date);
    CREATE INDEX idx_debt_paid ON debt_manager(is_paid);
    ${version === SCHEMA13_VERSION ? `
    CREATE UNIQUE INDEX idx_auto_rules_match
      ON auto_rules(transaction_type, match_scope, match_counterparty_key, match_product_key, match_amount_min_key, match_amount_max_key);
    ` : ""}
    CREATE INDEX idx_operation_logs_created ON operation_logs(created_at, id);
  `);
  createTaxonomyTables(db);
  const legacyCategorySchema = version !== CURRENT_SCHEMA_VERSION;
  const insert = legacyCategorySchema
    ? db.prepare(`
      INSERT INTO category_definitions
        (category_key, name, transaction_type, necessity, pattern,
         is_big_ticket, color, is_active, sort_order, description)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `)
    : db.prepare(`
      INSERT INTO category_definitions
        (category_key, name, transaction_type, color, is_active, sort_order, description)
      VALUES (?, ?, ?, ?, 1, ?, ?)
    `);
  Object.entries(legacyCategorySchema ? LEGACY_CATEGORY_METADATA : CATEGORY_TRANSACTION_TYPES)
    .sort(([left], [right]) => left.localeCompare(right))
    .forEach(([name, metadata], order) => {
      if (legacyCategorySchema) {
        const legacy = metadata as typeof LEGACY_CATEGORY_METADATA[keyof typeof LEGACY_CATEGORY_METADATA];
        insert.run(
          categoryKey(name), name, legacy.type,
          legacy.necessity === "必要" || legacy.necessity === "可控" ? legacy.necessity : "不适用",
          ["周期", "日常", "偶尔"].includes(legacy.pattern) ? legacy.pattern : "不适用",
          "is_big_ticket" in legacy && legacy.is_big_ticket ? 1 : 0,
          categoryColor(order), order, ""
        );
      } else {
        insert.run(categoryKey(name), name, String(metadata), categoryColor(order), order, "");
      }
    });
  const account = db.prepare(`
    INSERT INTO account_definitions
      (account_key, name, account_type, is_active, sort_order)
    VALUES (?, ?, ?, 1, ?)
  `);
  account.run("cash-default", "默认现金账户", "cash", 0);
  account.run("investment-default", "默认理财账户", "investment", 1);
  seedTaxonomy(db, legacyCategorySchema, legacyCategorySchema);
  if (!legacyCategorySchema) seedDefaultCategoryAttributes(db);
  if (version !== SCHEMA13_VERSION) createStatementTables(db);
  db.exec(`PRAGMA user_version=${version}`);
}
