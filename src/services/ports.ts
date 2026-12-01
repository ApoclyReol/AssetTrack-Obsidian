import type { MergeTransactionsRequest, MergePreviewResult } from "../domain/transactionMerge";
import type { StatementResult } from "../types/statement";
import type {
  AccountDefinition,
  AttributeGroup,
  AttributeOption,
  CategoryDefinition,
  MonthCreationPolicy,
  TagDefinition,
  TaxonomyRemoval,
  TaxonomyWorkspace
} from "../types/configuration";
import type {
  AnnualOverview
} from "../types/analysis";
import type {
  CategoryBackfillPreview,
  CategoryBackfillRequest,
  CategoryBackfillResult,
  CounterpartyRenamePreview,
  CounterpartyRenameRequest,
  CounterpartyRenameResult,
  ProductHistoryIndexResult,
  ProductHistoryQuery,
  ProductHistoryResult,
  ProductRenamePreview,
  ProductRenameRequest,
  ProductRenameResult
} from "../types/history";
import type {
  CsvColumnMapping,
  CsvImportPreview,
  CsvInspection,
  CsvStructureSelection
} from "../types/csv";
import type {
  CurrentAsset,
  DebtEdit,
  FixedAsset,
  MonthSectionSaveRequest,
  MonthOverview,
  MonthWorkspace
} from "../types/month";
import type {
  OperationPreview,
  TransactionOperationPreviewRequest,
  OperationAuditContext,
  PendingOperationLog
} from "../types/operations";
import type {
  RuleImpactPreview,
  SavedRule,
  RuleWorkspaceAnalytics,
  RuleWorkspaceShell
} from "../types/rules";
import type {
  Transaction, TransactionEdit
} from "../types/transactions";
import type { AnalysisRuntimeSettings } from "../types/settings";
import type { RuleRow } from "../domain/rules";
import type { CategoryRemovalPreview } from "../types/categoryRemoval";
import type {
  BackupRestoreResult,
  BackupValidation
} from "../types/backup";

export interface MonthSaveRequest {
  replace_account_list?: boolean;
  expected_revision: number;
  cash_accounts: MonthWorkspace["cash_accounts"];
  investment_accounts: MonthWorkspace["investment_accounts"];
  transactions: Transaction[];
  fixed_assets: FixedAsset[];
  debt_revision?: number;
  debts?: MonthWorkspace["debts"];
  operation_logs: PendingOperationLog[];
}

export interface RuleLookupPort {
  ruleWorkspaceShell(): Promise<RuleWorkspaceShell>;
}

export interface RuleWritePort {
  saveRules(
    revision: number,
    rows: Array<Record<string, unknown>>,
    audit?: OperationAuditContext
  ): Promise<{ revision: number; rows: SavedRule[] }>;
}

export interface MonthEditorPort extends RuleLookupPort, RuleWritePort {
  importStatement?: (month: string, filename: string, content: ArrayBuffer, allowExisting?: boolean) => Promise<StatementResult>;
  statementFile?: (id: number) => Promise<{ filename: string; content: string } | null>;
  statementRuleSource?: (id: number, sourceRow: number) =>
    Promise<Pick<Transaction, "product" | "counterparty" | "amount" | "unified_product_name"> | null>;
  month(month: string): Promise<MonthWorkspace>;
  deleteMonth(month: string, revision: number): Promise<Record<string, unknown>>;
  saveMonth(month: string, payload: MonthSaveRequest): Promise<MonthWorkspace>;
  saveMonthSection(month: string, payload: MonthSectionSaveRequest): Promise<MonthWorkspace>;
  editTransaction(month: string, revision: number, edit: TransactionEdit): Promise<MonthWorkspace>;
  editDebt(month: string, revision: number, debtRevision: number, edit: DebtEdit): Promise<MonthWorkspace>;
  validateTransactions(
    month: string,
    rows: Transaction[]
  ): Promise<{ issues: Array<Record<string, unknown>> }>;
  previewTransactionMerge(request: MergeTransactionsRequest): Promise<MergePreviewResult>;
  previewTransactionOperation(
    request: TransactionOperationPreviewRequest
  ): Promise<{ preview: OperationPreview; rows: Transaction[] }>;
  inspectCsv(
    month: string,
    filename: string,
    content: ArrayBuffer,
    selection?: CsvStructureSelection
  ): Promise<CsvInspection>;
  previewMappedCsv(
    month: string,
    filename: string,
    content: ArrayBuffer,
    mapping: CsvColumnMapping,
    selection?: CsvStructureSelection
  ): Promise<CsvImportPreview>;
  categories(): Promise<{ revision: number; rows: CategoryDefinition[] }>;
  taxonomy?: () => Promise<TaxonomyWorkspace>;
  saveTaxonomy?: (
    attributeRevision: number,
    groups: AttributeGroup[],
    options: AttributeOption[],
    tagRevision: number,
    tags: TagDefinition[],
    removals?: TaxonomyRemoval[]
  ) => Promise<TaxonomyWorkspace>;
}

export interface ConfigurationEditorPort extends RuleLookupPort, RuleWritePort {
  previewCategoryRemoval?: (sourceKey: string, targetKey?: string) => Promise<CategoryRemovalPreview>;
  applyCategoryRemoval?: (preview: CategoryRemovalPreview) => Promise<void>;
  taxonomy?: () => Promise<TaxonomyWorkspace>;
  /** Create a local SQLite safety snapshot before destructive taxonomy edits. */
  createProtectionBackup?: (prefix?: string) => Promise<string>;
  saveTaxonomy?: (
    attributeRevision: number,
    groups: AttributeGroup[],
    options: AttributeOption[],
    tagRevision: number,
    tags: TagDefinition[],
    removals?: TaxonomyRemoval[]
  ) => Promise<TaxonomyWorkspace>;
  ruleImpactPreview(rule: RuleRow): Promise<RuleImpactPreview>;
  ruleSampleRows?: (month: string) => Promise<readonly Transaction[]>;
  ruleWorkspaceAnalytics(minOccurrences?: number): Promise<RuleWorkspaceAnalytics>;
  productOverview(query?: ProductHistoryQuery): Promise<ProductHistoryIndexResult>;
  productHistoryIndex(query: ProductHistoryQuery): Promise<ProductHistoryIndexResult>;
  productHistory(query: ProductHistoryQuery): Promise<ProductHistoryResult>;
  previewCategoryBackfill(
    request: Omit<CategoryBackfillRequest, "expected_month_revisions">
  ): Promise<CategoryBackfillPreview>;
  applyCategoryBackfill(request: CategoryBackfillRequest): Promise<CategoryBackfillResult>;
  previewProductRename(
    request: Omit<ProductRenameRequest, "expected_month_revisions">
  ): Promise<ProductRenamePreview>;
  applyProductRename(request: ProductRenameRequest): Promise<ProductRenameResult>;
  previewCounterpartyRename(
    request: Omit<CounterpartyRenameRequest, "expected_month_revisions">
  ): Promise<CounterpartyRenamePreview>;
  applyCounterpartyRename(request: CounterpartyRenameRequest): Promise<CounterpartyRenameResult>;
  saveCategories(
    revision: number,
    rows: CategoryDefinition[],
    audit?: OperationAuditContext
  ): Promise<{
    revision: number;
    rows: CategoryDefinition[];
    rules_revision: number;
  }>;
}

/** Capabilities composed by the editor shell while each child receives a narrower port. */
export interface EditorShellPort
  extends MonthEditorPort,
    ConfigurationEditorPort,
    AnalysisPort {
  months(): Promise<MonthCreationPolicy>;
  createMonth(month: string): Promise<MonthWorkspace>;
}

export interface AnalysisPort {
  annual(year: string): Promise<AnnualOverview>;
  monthOverview(month: string): Promise<MonthOverview>;
}

export interface BackupPort {
  backup(directory?: string): Promise<{
    path: string;
    validation: BackupValidation;
  }>;
  validateBackup(path: string): Promise<BackupValidation>;
  restoreBackup(path: string, beforeCommit?: () => void): Promise<BackupRestoreResult>;
}

export interface RuntimePort {
  updateRuntimeSettings(settings: AnalysisRuntimeSettings): void;
  meta(): Promise<Record<string, unknown>>;
  months(): Promise<MonthCreationPolicy>;
  currentAsset(): Promise<CurrentAsset>;
  createMonth(month: string): Promise<MonthWorkspace>;
  debts(): Promise<{ revision: number; rows: MonthWorkspace["debts"] }>;
  saveDebts(revision: number, rows: Array<Record<string, unknown>>): Promise<unknown>;
  rules(): Promise<{ revision: number; rows: Array<Record<string, unknown>> }>;
  accounts(): Promise<{ revision: number; rows: AccountDefinition[] }>;
  saveAccounts(revision: number, rows: AccountDefinition[]): Promise<{
    revision: number;
    rows: AccountDefinition[];
  }>;
  runtimeStatus(): Promise<Record<string, unknown>>;
  exportDiagnostics(): Promise<{ path: string; payload: Record<string, unknown> }>;
  reopen(): Promise<void>;
  close(): Promise<void>;
}
