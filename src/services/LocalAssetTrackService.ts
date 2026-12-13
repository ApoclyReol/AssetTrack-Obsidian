import type { ProjectRenameQuery, ProjectRenameRequest } from "../types/projectRename";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AssetTrackRepository } from "../database/AssetTrackRepository";
import { DatabaseManager } from "../database/DatabaseManager";
import { CURRENT_SCHEMA_VERSION } from "../database/schema";
import { readStandardStatement } from "../domain/csv";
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
import type { RuleApplicationResult } from "../types/month";
import type {
  AnnualOverview, LedgerReportData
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
  CurrentAsset,
  DebtEdit,
  FixedAsset,
  MonthDeletionPreview,
  MonthSectionSaveRequest,
  MonthOverview,
  MonthWorkspace
} from "../types/month";
import type {
  Transaction, TransactionEdit
} from "../types/transactions";
import type { AnalysisRuntimeSettings } from "../types/settings";
import type { OperationAuditContext } from "../types/operations";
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
    const rows = await readStandardStatement(filename, buffer);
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
    const row = (await readStandardStatement(source.filename, Buffer.from(source.content, "base64")))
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

  async ledgerReport(period: string): Promise<LedgerReportData> {
    this.ready();
    return this.repository.ledgerReport(period);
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

  async previewMonthDeletion(month: string): Promise<MonthDeletionPreview> {
    this.ready();
    return this.repository.previewMonthDeletion(month);
  }

  async deleteMonth(
    month: string,
    revision: number,
    expectedDebtImpact?: number
  ): Promise<Record<string, unknown>> {
    this.ready();
    return this.repository.deleteMonth(month, revision, expectedDebtImpact);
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

  async applyRules(month: string): Promise<RuleApplicationResult> {
    this.ready();
    return this.repository.applyRules(month);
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

  async previewProjectRename(query: ProjectRenameQuery) {
    this.ready();
    return this.repository.previewProjectRename(query);
  }

  async applyProjectRename(request: ProjectRenameRequest) {
    this.ready();
    return this.repository.applyProjectRename(request);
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
