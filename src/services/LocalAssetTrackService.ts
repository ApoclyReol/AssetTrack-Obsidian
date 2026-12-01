import { previewTransactionMerge, type MergeTransactionsRequest, type MergePreviewResult } from "../domain/transactionMerge";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AssetTrackRepository } from "../database/AssetTrackRepository";
import { DatabaseManager } from "../database/DatabaseManager";
import { CURRENT_SCHEMA_VERSION } from "../database/schema";
import { inspectCsv, previewCsv, readStandardStatement } from "../domain/csv";
import {
  previewTransactionOperation as buildTransactionOperationPreview,
  validateTransactionOperationRequest
} from "../domain/transactionOperations";
import type {
  AccountDefinition,
  AttributeGroup,
  AttributeOption,
  TaxonomyRemoval,
  CategoryDefinition,
  MonthCreationPolicy,
  TagDefinition,
  TaxonomyWorkspace
} from "../types/configuration";
import type {
  AnnualOverview
} from "../types/analysis";
import type {
  CategoryBackfillPreview,
  CategoryBackfillRequest,
  CategoryBackfillResult,
  ProductRenamePreview,
  ProductRenameRequest,
  ProductRenameResult,
  CounterpartyRenamePreview,
  CounterpartyRenameRequest,
  CounterpartyRenameResult,
  ProductHistoryQuery,
  ProductHistoryResult,
  ProductHistoryIndexResult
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
  Transaction, TransactionEdit
} from "../types/transactions";
import type { AnalysisRuntimeSettings } from "../types/settings";
import type {
  TransactionOperationPreviewRequest,
  OperationAuditContext,
  OperationPreview
} from "../types/operations";
import type {
  RuleCandidate,
  SavedRule,
  RuleWorkspaceShell,
  RuleImpactPreview,
  RuleWorkspaceAnalytics
} from "../types/rules";
import type {
  BackupRestoreResult,
  BackupValidation
} from "../types/backup";
import { BackupService } from "./BackupService";
import type { AssetTrackService } from "./AssetTrackService";
import { AssetTrackError } from "../application/errors";

export class LocalAssetTrackService implements AssetTrackService {
  private readonly repository: AssetTrackRepository;
  private readonly backups: BackupService;

  constructor(
    private readonly manager: DatabaseManager,
    private readonly workspaceRoot: string,
    private readonly pluginVersion: string,
    options: AnalysisRuntimeSettings = {
      reconciliationTolerance: 100
    }
  ) {
    this.repository = new AssetTrackRepository(manager, options);
    this.backups = new BackupService(manager, pluginVersion);
  }

  private ready(): void {
    this.repository.initialize();
  }

  async importStatement(_month: string, filename: string, content: ArrayBuffer, allowExisting = false) {
    this.ready();
    const buffer = Buffer.from(content);
    const rows = readStandardStatement(filename, buffer);
    const fileMonth = rows[0].date.slice(0, 7);
    return this.repository.importStatement(fileMonth, { filename, rows, allowExisting,
      digest: createHash("sha256").update(buffer).digest("hex"), content: buffer.toString("base64") });
  }

  async statementFile(id: number) {
    this.ready();
    return this.repository.statementFile(id);
  }

  async statementRuleSource(id: number, sourceRow: number) {
    const source = await this.statementFile(id);
    if (!source) return null;
    const row = readStandardStatement(source.filename, Buffer.from(source.content, "base64"))
      .find(entry => entry.row === sourceRow);
    return row ? { product: row.product, counterparty: row.counterparty, amount: row.amount,
      unified_product_name: row.project || null } : null;
  }

  updateRuntimeSettings(settings: AnalysisRuntimeSettings): void {
    this.repository.updateRuntimeSettings(settings);
  }

  async meta(): Promise<Record<string, unknown>> {
    this.ready();
    return {
      app_name: "Asset Track",
      app_version: this.pluginVersion,
      protocol_version: "typescript-local-1",
      schema_version: CURRENT_SCHEMA_VERSION,
      source_revision: this.sourceRevision()
    };
  }

  async months(): Promise<MonthCreationPolicy> {
    this.ready();
    return this.repository.monthCreationPolicy();
  }

  async month(month: string): Promise<MonthWorkspace> {
    this.ready();
    return this.repository.getMonth(month);
  }

  async monthOverview(month: string): Promise<MonthOverview> {
    this.ready();
    return this.repository.monthOverview(month);
  }

  async currentAsset(): Promise<CurrentAsset> {
    this.ready();
    return this.repository.currentAsset();
  }

  async annual(year: string): Promise<AnnualOverview> {
    this.ready();
    return this.repository.annual(year);
  }

  async createMonth(month: string): Promise<MonthWorkspace> {
    this.ready();
    return this.repository.createMonth(month);
  }

  async deleteMonth(
    month: string,
    revision: number
  ): Promise<Record<string, unknown>> {
    this.ready();
    return this.repository.deleteMonth(month, revision);
  }

  async saveMonth(
    month: string,
    payload: {
      expected_revision: number;
      replace_account_list?: boolean;
      cash_accounts: MonthWorkspace["cash_accounts"];
      investment_accounts: MonthWorkspace["investment_accounts"];
      transactions: Transaction[];
      fixed_assets: FixedAsset[];
      debt_revision?: number;
      debts?: MonthWorkspace["debts"];
      operation_logs: Array<{
        preview: OperationPreview;
        selection: string[];
      }>;
    }
  ): Promise<MonthWorkspace> {
    this.ready();
    return this.repository.saveMonth(
      month,
      payload.expected_revision,
      payload.cash_accounts,
      payload.investment_accounts,
      payload.transactions,
      payload.fixed_assets,
      payload.debt_revision === undefined || payload.debts === undefined
        ? undefined
        : {
            expected_revision: payload.debt_revision,
            rows: payload.debts
          },
      payload.operation_logs,
      payload.replace_account_list
    );
  }

  async saveMonthSection(
    month: string,
    payload: MonthSectionSaveRequest
  ): Promise<MonthWorkspace> {
    this.ready();
    return this.repository.saveMonthSection(month, payload);
  }

  async editTransaction(month: string, revision: number, edit: TransactionEdit): Promise<MonthWorkspace> {
    this.ready();
    return this.repository.editTransaction(month, revision, edit);
  }

  async editDebt(month: string, revision: number, debtRevision: number, edit: DebtEdit): Promise<MonthWorkspace> {
    this.ready();
    return this.repository.editDebt(month, revision, debtRevision, edit);
  }

  async validateTransactions(
    month: string,
    rows: Transaction[]
  ): Promise<{ issues: Array<Record<string, unknown>> }> {
    this.ready();
    return { issues: this.repository.validateTransactionRows(month, rows) };
  }

  async applyRules(
    month: string,
    rows: Transaction[]
  ): Promise<{
    base_revision: number;
    rules_revision: number;
    proposed_rows: Transaction[];
    issues: Array<Record<string, unknown>>;
  }> {
    this.ready();
    return this.repository.rulesPreview(month, rows);
  }

  async previewTransactionMerge(request: MergeTransactionsRequest): Promise<MergePreviewResult> {
    this.ready();
    const workspace = await this.repository.getMonth(request.month);
    if (request.expected_revision !== workspace.revision) {
      throw new AssetTrackError({ code: "revision_conflict", status: 409 });
    }
    const result = previewTransactionMerge(request);
    const issues = this.repository.validateTransactionRows(request.month, request.rows);
    if (issues.some((issue) => issue.blocking)) throw new AssetTrackError({ code: "transaction.validation_failed", status: 422 });
    const mergedIssues = this.repository.validateTransactionRows(request.month, result.rows);
    if (mergedIssues.some((issue) => issue.blocking)) throw new AssetTrackError({ code: "transaction.validation_failed", status: 422 });
    return result;
  }

  async previewTransactionOperation(
    request: TransactionOperationPreviewRequest
  ): Promise<{ preview: OperationPreview; rows: Transaction[] }> {
    this.ready();
    const requestIssues = validateTransactionOperationRequest(request.rows, request);
    if (requestIssues.length) {
      const issue = requestIssues[0];
      throw new AssetTrackError({
        code: issue.code,
        status: 422,
        params: issue.params
      });
    }
    const currentRules = this.repository.rules();
    if (request.rules_revision !== undefined && request.rules_revision !== currentRules.revision) {
      throw new AssetTrackError({
        code: "rules.revision_conflict",
        status: 409,
        params: {
          expected_rules_revision: request.rules_revision,
          actual_rules_revision: currentRules.revision
        }
      });
    }
    const ruleRows = request.rules ?? currentRules.rows;
    if (request.operation_type === "bulk-edit-category") {
      const targetKey = request.target_category_key?.trim() ?? "";
      const category = this.repository.categories().rows.find((row) => row.category_key === targetKey);
      const targetValue = request.target_value?.trim() ?? "";
      const selected = request.rows.filter((row, index) => {
        const id = typeof row.id === "number" ? row.id : null;
        return (id !== null && request.transaction_ids.includes(id))
          || (request.transaction_keys ?? []).includes(
            row.id !== undefined ? `id:${row.id}` : `client:${row.client_id ?? `row-${index}`}`
          );
      });
      if (!targetKey && !targetValue) {
        return buildTransactionOperationPreview(
          request.rows,
          request,
          ruleRows as import("../domain/rules").RuleRow[]
        );
      }
      if (!category || !category.is_active) {
        throw new AssetTrackError({
          code: "transaction.category.invalid_target",
          status: 422,
        });
      }
      if (selected.some((row) => (row.type === "代付" ? "支出" : row.type) !== category.transaction_type)) {
        throw new AssetTrackError({
          code: "transaction.category.mismatched_target",
          status: 422,
        });
      }
    }
    if (request.operation_type === "bulk-add-tag"
      || request.operation_type === "bulk-remove-tag"
      || request.operation_type === "bulk-replace-tags") {
      const taxonomy = this.repository.taxonomy();
      const definitions = new Map(taxonomy.tags.map((tag) => [tag.tag_key, tag] as const));
      const targetKeys = request.operation_type === "bulk-replace-tags" || Boolean(request.target_tag_keys?.length)
        ? [...new Set((request.target_tag_keys ?? []).map((key) => key.trim()).filter(Boolean))]
        : [request.target_tag_key?.trim() ?? ""];
      for (const targetKey of targetKeys) {
        const definition = definitions.get(targetKey);
        if (!definition || (request.operation_type !== "bulk-remove-tag" && !definition.is_active)) {
          throw new AssetTrackError({
            code: "transaction.tag.invalid_target",
            status: 422,
            params: { tag_key: targetKey }
          });
        }
      }
    }
    const normalizedRequest = request.operation_type === "bulk-edit-category"
      && request.target_category_key?.trim()
      ? {
          ...request,
          // category_key is the identity; always carry the current canonical
          // name into the preview so the operation log cannot fail later only
          // because a caller supplied a stale display label.
          target_value: this.repository.categories().rows.find((row) =>
            row.category_key === request.target_category_key?.trim()
          )?.name ?? request.target_value
        }
      : request;
    return buildTransactionOperationPreview(
      normalizedRequest.rows,
      normalizedRequest,
      ruleRows as import("../domain/rules").RuleRow[]
    );
  }

  async inspectCsv(
    month: string,
    filename: string,
    content: ArrayBuffer,
    selection?: CsvStructureSelection
  ): Promise<CsvInspection> {
    return inspectCsv(month, filename, Buffer.from(content), selection);
  }

  async previewMappedCsv(
    month: string,
    filename: string,
    content: ArrayBuffer,
    mapping: CsvColumnMapping,
    selection?: CsvStructureSelection
  ): Promise<CsvImportPreview> {
    this.ready();
    const preview = previewCsv(
      month,
      filename,
      Buffer.from(content),
      mapping,
      selection
    );
    const categories = this.repository.categories().rows;
    const byName = new Map(categories.map((category) => [category.name, category]));
    preview.rows = preview.rows.map((row) => {
      const definition = byName.get(row.category);
      if (["加仓", "提现"].includes(row.type)) {
        return { ...row, category: "", category_key: null };
      }
      return { ...row, category_key: definition?.category_key ?? null };
    });
    preview.issues = this.repository.validateTransactionRows(month, preview.rows);
    return preview;
  }

  async ruleCandidates(
    month: string,
    rows: Transaction[],
    minOccurrences = 2
  ): Promise<{
    month: string;
    rules_revision: number;
    min_occurrences: number;
    rows: RuleCandidate[];
  }> {
    this.ready();
    return this.repository.ruleCandidates(month, rows, minOccurrences);
  }

  async ruleWorkspaceShell(): Promise<RuleWorkspaceShell> {
    this.ready();
    return this.repository.ruleWorkspaceShell();
  }

  async ruleImpactPreview(rule: import("../domain/rules").RuleRow): Promise<RuleImpactPreview> {
    this.ready();
    return this.repository.ruleImpactPreview(rule);
  }

  async ruleSampleRows(month: string): Promise<readonly Transaction[]> {
    this.ready();
    return this.repository.ruleSampleRows(month);
  }

  async ruleWorkspaceAnalytics(
    minOccurrences = 2
  ): Promise<RuleWorkspaceAnalytics> {
    this.ready();
    return this.repository.ruleWorkspaceAnalytics(minOccurrences);
  }

  async productOverview(query: ProductHistoryQuery = {}): Promise<ProductHistoryIndexResult> {
    this.ready();
    return this.repository.productOverview(query);
  }

  async productHistoryIndex(
    query: ProductHistoryQuery
  ): Promise<ProductHistoryIndexResult> {
    this.ready();
    return this.repository.productHistoryIndex(query);
  }

  async productHistory(query: ProductHistoryQuery): Promise<ProductHistoryResult> {
    this.ready();
    return this.repository.productHistory(query);
  }

  async previewCategoryBackfill(
    request: Omit<CategoryBackfillRequest, "expected_month_revisions">
  ): Promise<CategoryBackfillPreview> {
    this.ready();
    return this.repository.previewCategoryBackfill(request);
  }

  async applyCategoryBackfill(
    request: CategoryBackfillRequest
  ): Promise<CategoryBackfillResult> {
    this.ready();
    return this.repository.applyCategoryBackfill(request);
  }

  async previewProductRename(
    request: Omit<ProductRenameRequest, "expected_month_revisions">
  ): Promise<ProductRenamePreview> {
    this.ready();
    return this.repository.previewProductRename(request);
  }

  async applyProductRename(request: ProductRenameRequest): Promise<ProductRenameResult> {
    this.ready();
    return this.repository.applyProductRename(request);
  }

  async previewCounterpartyRename(
    request: Omit<CounterpartyRenameRequest, "expected_month_revisions">
  ): Promise<CounterpartyRenamePreview> {
    this.ready();
    return this.repository.previewCounterpartyRename(request);
  }

  async applyCounterpartyRename(request: CounterpartyRenameRequest): Promise<CounterpartyRenameResult> {
    this.ready();
    return this.repository.applyCounterpartyRename(request);
  }

  async debts(): Promise<{ revision: number; rows: MonthWorkspace["debts"] }> {
    this.ready();
    return this.repository.debts();
  }

  async saveDebts(
    revision: number,
    rows: Array<Record<string, unknown>>
  ): Promise<unknown> {
    this.ready();
    return this.repository.saveDebts(revision, rows);
  }

  async rules(): Promise<{
    revision: number;
    rows: Array<Record<string, unknown>>;
  }> {
    this.ready();
    return this.repository.rules();
  }

  async saveRules(
    revision: number,
    rows: Array<Record<string, unknown>>,
    audit?: OperationAuditContext
  ): Promise<{ revision: number; rows: SavedRule[] }> {
    this.ready();
    return this.repository.saveRules(revision, rows, audit);
  }

  async categories(): Promise<{
    revision: number;
    rows: CategoryDefinition[];
  }> {
    this.ready();
    return this.repository.categories();
  }

  async taxonomy(): Promise<TaxonomyWorkspace> {
    this.ready();
    return this.repository.taxonomy();
  }

  async saveTaxonomy(
    attributeRevision: number,
    groups: AttributeGroup[],
    options: AttributeOption[],
    tagRevision: number,
    tags: TagDefinition[],
    removals: TaxonomyRemoval[] = []
  ): Promise<TaxonomyWorkspace> {
    this.ready();
    if (removals.some((item) => item.expected_count > 0)) {
      await this.createProtectionBackup("before-taxonomy-removal");
    }
    return this.repository.saveTaxonomy(
      attributeRevision,
      groups,
      options,
      tagRevision,
      tags,
      removals
    );
  }

  async createProtectionBackup(prefix = "before-taxonomy-delete"): Promise<string> {
    this.ready();
    const directory = join(this.workspaceRoot, "backups");
    mkdirSync(directory, { recursive: true });
    const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "-") || "before-taxonomy-delete";
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    let target = join(directory, `${safePrefix}-${stamp}.db`);
    let sequence = 1;
    while (existsSync(target)) {
      target = join(directory, `${safePrefix}-${stamp}-${sequence}.db`);
      sequence += 1;
    }
    await this.manager.snapshot(target);
    const inspection = DatabaseManager.inspect(target);
    if (!inspection.valid) {
      throw new AssetTrackError({
        code: "database.protection_backup_invalid",
        status: 422,
        params: { details: inspection.error ?? "" }
      });
    }
    return target;
  }

  async previewCategoryRemoval(sourceKey: string, targetKey?: string) {
    this.ready();
    return this.repository.previewCategoryRemoval(sourceKey, targetKey);
  }

  async applyCategoryRemoval(preview: import("../types/categoryRemoval").CategoryRemovalPreview): Promise<void> {
    this.ready();
    await this.createProtectionBackup("before-category-removal");
    await this.repository.applyCategoryRemoval(preview);
  }

  async saveCategories(
    revision: number,
    rows: CategoryDefinition[],
    audit?: OperationAuditContext
  ): Promise<{
    revision: number;
    rows: CategoryDefinition[];
    rules_revision: number;
  }> {
    this.ready();
    return this.repository.saveCategories(revision, rows, audit);
  }

  async accounts(): Promise<{
    revision: number;
    rows: AccountDefinition[];
  }> {
    this.ready();
    return this.repository.accounts();
  }

  async saveAccounts(
    revision: number,
    rows: AccountDefinition[]
  ): Promise<{ revision: number; rows: AccountDefinition[] }> {
    this.ready();
    return this.repository.saveAccounts(revision, rows);
  }

  async backup(directory?: string): Promise<{
    path: string;
    validation: BackupValidation;
  }> {
    this.ready();
    if (!directory) {
      throw new AssetTrackError({
        code: "backup.directory_required",
        status: 422
      });
    }
    const result = await this.backups.exportZip(directory);
    return {
      path: result.path,
      validation: result.validation
    };
  }

  async validateBackup(path: string): Promise<BackupValidation> {
    return this.backups.validate(path);
  }

  async restoreBackup(
    path: string,
    beforeCommit?: () => void
  ): Promise<BackupRestoreResult> {
    const result = await this.backups.restore(path, beforeCommit);
    this.ready();
    this.repository.invalidateCaches();
    return result;
  }

  async runtimeStatus(): Promise<Record<string, unknown>> {
    this.ready();
    const validation = this.manager.validate(false);
    return {
      state: "ready",
      runtime: "typescript",
      node_version: process.versions.node,
      electron_version: process.versions.electron ?? null,
      db_path: this.manager.getPath(),
      workspace_path: this.workspaceRoot,
      schema_version: validation.schema_version,
      journal_mode: "wal",
      connection_open: this.manager.isOpen
    };
  }

  async exportDiagnostics(): Promise<{
    path: string;
    payload: Record<string, unknown>;
  }> {
    this.ready();
    const payload = {
      generated_at: new Date().toISOString(),
      plugin_version: this.pluginVersion,
      source_revision: this.sourceRevision(),
      runtime: await this.runtimeStatus(),
      schema: this.manager.validate(true)
    };
    const directory = join(this.workspaceRoot, "logs");
    mkdirSync(directory, { recursive: true });
    const path = join(
      directory,
      `asset-track-diagnostics-${new Date().toISOString().replace(/[:.]/g, "-")}.json`
    );
    writeFileSync(path, JSON.stringify(payload, null, 2), "utf8");
    return { path, payload };
  }

  async reopen(): Promise<void> {
    await this.manager.reopen();
  }

  async close(): Promise<void> {
    await this.manager.closeWhenIdle();
  }

  private sourceRevision(): string {
    const status = this.manager.isOpen ? this.manager.validate(false) : null;
    return createHash("sha256")
      .update(JSON.stringify({
        schema: status?.schema_version ?? CURRENT_SCHEMA_VERSION,
        database: this.manager.getPath()
      }))
      .digest("hex")
      .slice(0, 16);
  }
}
