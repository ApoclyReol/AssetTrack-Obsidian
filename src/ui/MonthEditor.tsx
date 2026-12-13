import { AssetTrackError } from "../application/errors";
import { RuleMatcher } from "../domain/rules";
import { ruleConflictMessages } from "./rules/ruleConflictMessages";
import {
  type ChangeEvent,
  forwardRef,
  useImperativeHandle,
  useRef,
  useState
} from "react";
import { Notice, type App } from "obsidian";
import type {
  DebtEdit,
  FixedAsset,
  MonthDeletionPreview,
  MonthSection,
  RuleApplicationResult
} from "../types/month";
import type {
  AssetTrackSettings
} from "../types/settings";
import type {
  Transaction, TransactionProjectEdit
} from "../types/transactions";
import type { TransactionAnalysisDrilldown } from "../types/analysis";
import type { MonthEditorPort } from "../services/ports";
import type { TransactionBusinessTab } from "../types/operations";
import { chooseAction, confirmAction } from "./ConfirmModal";
import type { StatementResult } from "../types/statement";
import type { SavedRule } from "../types/rules";
import { t } from "../i18n";
import type {
  EditorDraftSnapshot,
  MonthEditorDraftSnapshot
} from "./editorDraft";
import {
  number,
  Status,
  messageFor
} from "./editorPrimitives";
import {
  draftMonthMetrics,
  readImportFile,
  isEmptyMonthDraft,
  type MonthMetrics
} from "./monthEditorModel";
import { MonthEditorHeader } from "./month/MonthEditorHeader";
import { MonthEditorStatusBar } from "./month/MonthEditorStatusBar";
import { MonthEditorAssetsSection } from "./month/MonthEditorAssetsSection";
import { openTransactionRecord, TransactionBusinessTabs, TransactionLedger } from "./month/TransactionLedger";
import { LedgerRecordModal } from "./month/LedgerRecordModal";
import { TransactionTagsForm } from "./month/TransactionRecordForm";
import { MonthEditorSupplementalSections } from "./month/MonthEditorSupplementalSections";
import { monthWorkflowSummary } from "./monthWorkflow";
import { RuleCreationModal } from "./RuleCreationModal";
import { StatementImportModal } from "./StatementImportModal";
import type { EditorSession } from "./editorSession";
import { useMonthEditorSession } from "./month/useMonthEditorSession";

export interface MonthEditorHandle extends EditorSession {
  requestDelete: () => void;
  openImport: () => void;
}

export { MONTH_SECTIONS, type MonthMetrics } from "./monthEditorModel";

export const MonthEditor = forwardRef<MonthEditorHandle, {
  app?: App;
  api: MonthEditorPort;
  settings?: AssetTrackSettings;
  hostWindow: Window;
  month: string;
  months: string[];
  transactionDrilldown?: TransactionAnalysisDrilldown | null;
  onClearTransactionDrilldown?: () => void;
  dataVersion: number;
  reconciliationTolerance: number;
  activeSection?: MonthSection;
  onMetricsChange?: (metrics: MonthMetrics | null) => void;
  onDeleted: (next: string) => Promise<void>;
  onSaved: (importedMonth?: string) => Promise<void>;
  onNavigateSection?: (section: MonthSection) => Promise<void>;
  onNavigateAnalysis?: () => Promise<void>;
  onDataChanged?: () => void;
  initialDraft?: MonthEditorDraftSnapshot;
  onSessionChange: (snapshot: EditorDraftSnapshot | null) => void;
}>(function MonthEditor({
  app,
  api,
  hostWindow,
  month,
  months,
  transactionDrilldown,
  onClearTransactionDrilldown,
  dataVersion,
  reconciliationTolerance,
  activeSection,
  onMetricsChange,
  onDeleted,
  onSaved,
  onNavigateSection,
  onNavigateAnalysis,
  onDataChanged,
  initialDraft,
  onSessionChange
}, ref) {
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletionPreview, setDeletionPreview] = useState<MonthDeletionPreview | null>(null);
  const deletePreviewPending = useRef(false);
  const session = useMonthEditorSession({
    api,
    month,
    dataVersion,
    activeSection,
    initialDraft,
    onMetricsChange,
    onSessionChange,
    onSaved,
    onReloaded: () => {
      setShowDeleteConfirm(false);
      setDeletionPreview(null);
      setDeleteConfirm("");
    }
  });
  const {
    draft,
    categories,
    rules,
    rulesRevision,
    setRules,
    setRulesRevision,
    issues,
    state,
    setState,
    dirtySections,
    dirtySectionsRef,
    load,
    commitLedgerRecord,
    mark,
    reloadCurrentSection,
    save,
    saveAll,
    discardAll,
    acknowledgeDataChange,
    hasUnsavedChanges,
    getDraftSnapshot
  } = session;
  const tags = draft?.tags ?? [];
  const [businessTab, setBusinessTab] = useState<TransactionBusinessTab>("outgoing");
  const csvInputRef = useRef<HTMLInputElement | null>(null);
  const importBusy = useRef(false);
  const ruleLookupPending = useRef(false);
  const [statementReceipt, setStatementReceipt] = useState<StatementResult | null>(null);
  const openImport = () => {
    if (!api.importStatement || importBusy.current) return;
    if (dirtySectionsRef.current.length) {
      new Notice(t("请先保存本月编辑，再导入账单。", "Save the current changes before importing."));
      return;
    }
    const chooseFile = () => csvInputRef.current?.click();
    if (app) new StatementImportModal(app, chooseFile).open();
    else chooseFile();
  };
  const importStatement = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !api.importStatement || importBusy.current) return;
    if (dirtySectionsRef.current.length) {
      new Notice(t("请先保存本月编辑，再导入账单。", "Save the current changes before importing."));
      return;
    }
    importBusy.current = true;
    setStatementReceipt(null);
    setState({ kind: "pending", message: t("正在导入标准账单…", "Importing the standard statement…") });
    try {
      const content = await readImportFile(file);
      let result: StatementResult;
      try {
        result = await api.importStatement(month, file.name, content);
      } catch (error) {
        if (!(error instanceof AssetTrackError) || error.code !== "statement.existing_month" || !app) throw error;
        if (!await confirmAction(app, t("追加本月流水", "Append to this month"),
          t("本月已有流水。请确认文件只包含尚未入账的流水。", "This month already has transactions. Confirm that the file contains only new entries."),
          t("追加导入", "Append statement"))) {
          setState({ kind: "idle" });
          return;
        }
        result = await api.importStatement(month, file.name, content, true);
      }
      if (result.month === month) await load();
      else new Notice(t(`已打开账单所属月份 ${result.month}，导入 ${result.rows} 笔。`,
        `Opened ${result.month} and imported ${result.rows} entries.`));
      await onSaved(result.month);
      setStatementReceipt(result);
      setState({ kind: "idle" });
    } catch (error) {
      const message = error instanceof AssetTrackError && error.code.startsWith("statement.") ? error.message : messageFor(error);
      setState({ kind: "error", message });
      new Notice(message);
    } finally {
      importBusy.current = false;
    }
  };
  const downloadSource = async (id: number) => {
    try {
      const source = await api.statementFile?.(id);
      if (!source) return;
      const data = Uint8Array.from(hostWindow.atob(source.content), (character) => character.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([data]));
      const anchor = hostWindow.document.body.createEl("a");
      anchor.href = url;
      anchor.download = source.filename;
      anchor.click();
      anchor.remove();
      hostWindow.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      new Notice(messageFor(error));
    }
  };
  const [lastSavedAt, setLastSavedAt] = useState<string>();
  const actionRef = useRef<MonthEditorHandle>({
    requestDelete: () => undefined,
    openImport: () => undefined,
    save: async () => false,
    saveAll: async () => false,
    discard: async () => undefined,
    discardAll: async () => undefined,
    getDraftSnapshot: () => null,
    hasUnsavedChanges: () => false
  });
  useImperativeHandle(ref, () => ({
    requestDelete: () => actionRef.current.requestDelete(),
    openImport: () => actionRef.current.openImport(),
    save: () => actionRef.current.save(),
    saveAll: () => actionRef.current.saveAll(),
    discard: () => actionRef.current.discard(),
    discardAll: () => actionRef.current.discardAll(),
    getDraftSnapshot: () => actionRef.current.getDraftSnapshot(),
    hasUnsavedChanges: () => actionRef.current.hasUnsavedChanges()
  }), [ref]);

  if (!draft) return <Status state={state} />;
  const monthMetrics = draftMonthMetrics(draft);
  const emptyMonth = isEmptyMonthDraft(draft, dirtySections.length > 0);
  const showAllSections = activeSection === undefined;

  const updateAsset = (index: number, field: keyof FixedAsset, value: string) => {
    const rows = draft.fixed_assets.map((row, rowIndex) =>
      rowIndex === index
        ? {
            ...row,
            [field]: field === "purchase_price" ? number(value) : value
          }
        : row
    );
    mark({ ...draft, fixed_assets: rows }, "fixed_assets");
  };

  const deleteFixedAsset = (index: number) => {
    mark({
      ...draft,
      fixed_assets: draft.fixed_assets.filter((_, item) => item !== index)
    }, "fixed_assets");
  };

  const addFixedAsset = () => {
    mark({
      ...draft,
      fixed_assets: [
        ...draft.fixed_assets,
        {
          client_id: crypto.randomUUID(),
          asset_key: crypto.randomUUID(),
          asset_name: "",
          category: "",
          purchase_date: null,
          purchase_price: 0,
          status: "在用",
          note: ""
        }
      ]
    }, "fixed_assets");
  };

  const openTransactionRule = async (row: Transaction) => {
    if (!app || ruleLookupPending.current || (row.type !== "支出" && row.type !== "收入" && row.type !== "代付")) return;
    const type = row.type;
    ruleLookupPending.current = true;
    try {
      const shell = await api.ruleWorkspaceShell();
      let source = row;
      if (row.import_id && row.source_row && api.statementRuleSource) {
        try {
          source = { ...row, ...await api.statementRuleSource(row.import_id, row.source_row) };
        } catch (error) {
          if (!(error instanceof AssetTrackError && error.code.startsWith("statement."))) throw error;
        }
      }
      const match = new RuleMatcher(shell.rules).resolve(source);
      const candidates = shell.rules.filter(rule => rule.id != null && match.rule_ids.includes(rule.id));
      let selected = candidates[0];
      if (candidates.length > 1) {
        const message = match.project_alias
          ? match.status === "conflict"
            ? t(`项目「${match.project_alias}」关联多个分类。`, `Project “${match.project_alias}” has several categories.`)
            : t(`以下规则为项目「${match.project_alias}」提供分类。`, `These rules provide the category for “${match.project_alias}”.`)
          : match.status === "conflict"
            ? t("以下规则命中了同一笔流水，分类不同。", "These rules match the same entry with different categories.")
            : t("以下规则均匹配这笔流水。", "These rules match the same entry.");
        const key = await chooseAction(app, t("选择匹配规则", "Choose a matching rule"),
          message,
          candidates.map(rule => ({ value: String(rule.id), text: `#${rule.id} · ${rule.category}` })));
        if (key === null) return;
        selected = candidates.find(rule => String(rule.id) === key) ?? selected;
      }
      new RuleCreationModal({
        app,
        sampleRows: row.id === undefined ? [...draft.transactions, source]
          : draft.transactions.map(item => item.id === row.id ? source : item),
        categories: shell.categories,
        rules: shell.rules,
        initial: selected ?? {
          transaction_type: type, counterparty: source.counterparty, product: source.product,
          keyword: !source.product && !source.counterparty && source.unified_product_name
            ? `项目:${JSON.stringify(source.unified_product_name)}` : undefined,
          category_key: row.category_key ?? "", category: row.category, rewrite_product: row.unified_product_name ?? ""
        },
        onConfirm: async (rule) => {
          const nextRules: SavedRule[] = selected
            ? shell.rules.map(item => item.id === selected.id ? rule : item)
            : [...shell.rules, rule];
          const conflicts = ruleConflictMessages(nextRules);
          if (conflicts.length) throw new Error(conflicts.map(item => item.message).join("\n"));
          const saved = await api.saveRules(shell.rules_revision, nextRules.map(item => ({ ...item })), {
            source_page: "记录/流水", operation_type: selected ? "save-rules" : "create-rule",
            selection: row.id === undefined ? [] : [`id:${row.id}`]
          });
          acknowledgeDataChange();
          onDataChanged?.();
          setRules(saved.rows);
          setRulesRevision(saved.revision);
          new Notice(t("规则已保存。", "Rule saved."));
        }
      }).open();
    } catch (error) {
      new Notice(messageFor(error));
    } finally {
      ruleLookupPending.current = false;
    }
  };

  const openRecord = (row?: Transaction) => {
    if (!app || dirtySections.length > 0 || state.kind === "pending") return;
    openTransactionRecord({
      app, month, tab: businessTab, row, categories, tags,
      onEdit: (edit) => commitLedgerRecord(() => api.editTransaction(month, draft.revision, edit)),
      onRemember: (entry) => void openTransactionRule(entry)
    });
  };

  const editDebt = (edit: DebtEdit) => commitLedgerRecord(() => api.editDebt(month, draft.revision, draft.debt_revision, edit));
  const saveTransaction = (row: Transaction) => commitLedgerRecord(() => api.editTransaction(month, draft.revision, { action: "save", row }));
  const saveProject = (edit: TransactionProjectEdit) => commitLedgerRecord(() => api.editTransaction(month, draft.revision, edit));
  const applyMonthRules = async () => {
    if (!draft || rulesRevision === null || !rules.length) return;
    const resultRef: { current?: RuleApplicationResult } = {};
    try {
      await commitLedgerRecord(async () => {
        resultRef.current = await api.applyRules(month);
        return resultRef.current.workspace;
      });
    } catch (error) {
      new Notice(messageFor(error));
      return;
    }
    const result = resultRef.current;
    if (!result) return;
    const message = result.changed_count > 0
      ? result.conflict_count > 0
        ? t(`已应用并保存规则：更新 ${result.changed_count} 笔，${result.conflict_count} 笔冲突流水保持不变。`,
            `Rules applied and saved: ${result.changed_count} updated; ${result.conflict_count} conflicting entries left unchanged.`)
        : t(`规则已应用并保存，更新 ${result.changed_count} 笔流水。`,
            `Rules applied and saved ${result.changed_count} transactions.`)
      : result.conflict_count > 0
        ? t(`没有流水可更新；${result.conflict_count} 笔存在规则冲突，保持不变。`,
            `No transactions were updated; ${result.conflict_count} conflicting entries remain unchanged.`)
        : t("当前流水无需更新。", "No current transactions needed an update.");
    new Notice(message);
  };
  const openTags = (row: Transaction) => {
    if (!app) return;
    new LedgerRecordModal(app, t("编辑标签", "Edit tags"), close =>
      <TransactionTagsForm row={row} tags={tags} onSave={saveTransaction} onClose={close} />).open();
  };
  const deleteTransaction = async (row: Transaction) => {
    if (!app || row.id === undefined) return;
    const id = row.id;
    const confirmed = await confirmAction(app, t("删除流水", "Delete transaction"),
      row.import_id ? t("删除这笔流水？原账单将保留。", "Delete this entry? The source statement will be kept.")
        : t("删除这笔流水？", "Delete this entry?"), t("删除流水", "Delete transaction"));
    if (!confirmed) return;
    try {
      await commitLedgerRecord(() => api.editTransaction(month, draft.revision, { action: "delete", id }));
    } catch (error) {
      new Notice(messageFor(error));
    }
  };

  const saveAndClearStatementReceipt = async (): Promise<boolean> => {
    const saved = await save();
    if (saved) {
      setStatementReceipt(null);
      setLastSavedAt(new Date().toLocaleTimeString());
    }
    return saved;
  };

  const saveAllAndClearStatementReceipt = async (): Promise<boolean> => {
    const saved = await saveAll();
    if (saved) {
      setStatementReceipt(null);
      setLastSavedAt(new Date().toLocaleTimeString());
    }
    return saved;
  };

  const deleteMonth = async (preview = deletionPreview) => {
    if (!preview || preview.locked || preview.dependent_months.length) return;
    const requiresConfirmation = !emptyMonth || draft.fixed_assets.length > 0 || Boolean(draft.statement_files?.length)
      || preview.loans + preview.repayments + preview.legacy_settlements > 0;
    if (requiresConfirmation && deleteConfirm !== month) {
      const message = t("确认月份不匹配，未删除。", "The confirmation month did not match. Nothing was deleted.");
      new Notice(message);
      setState({ kind: "error", message });
      return;
    }
    setState({ kind: "pending", message: t(`正在删除 ${month}…`, `Deleting ${month}…`) });
    try {
      await api.deleteMonth(month, draft.revision, preview.debt_impact_revision);
      const remaining = months.filter((item) => item !== month).sort();
      const next = remaining.filter((item) => item < month).at(-1) ?? remaining.at(0) ?? "";
      onSessionChange(null);
      dirtySectionsRef.current = [];
      await onDeleted(next);
      setShowDeleteConfirm(false);
      setDeletionPreview(null);
      setDeleteConfirm("");
      new Notice(t(`${month} 已删除`, `${month} deleted`));
    } catch (error) {
      const message = messageFor(error);
      new Notice(message);
      setState({ kind: "error", message });
    }
  };

  const requestDelete = () => {
    if (deletePreviewPending.current || state.kind === "pending") return;
    if (showDeleteConfirm) {
      setShowDeleteConfirm(false);
      setDeletionPreview(null);
      setDeleteConfirm("");
      return;
    }
    deletePreviewPending.current = true;
    setState({ kind: "pending", message: t("正在检查删除影响…", "Checking deletion impact…") });
    void (async () => {
      try {
        const preview = await api.previewMonthDeletion(month);
        if (preview.revision !== draft.revision) {
          setState({ kind: "error", message: t("本月已被修改，请重载后再删除。", "This month has changed. Reload before deleting.") });
          return;
        }
        const noDebtImpact = preview.loans + preview.repayments + preview.legacy_settlements === 0;
        if (emptyMonth && !draft.fixed_assets.length && !draft.statement_files?.length
          && noDebtImpact && !preview.locked && !preview.dependent_months.length) {
          await deleteMonth(preview);
          return;
        }
        setDeletionPreview(preview);
        setShowDeleteConfirm(true);
        setState({ kind: "idle" });
      } catch (error) {
        const message = messageFor(error);
        new Notice(message);
        setState({ kind: "error", message });
      } finally {
        deletePreviewPending.current = false;
      }
    })();
  };

  actionRef.current = {
    requestDelete,
    openImport: openImport,
    save: saveAndClearStatementReceipt,
    saveAll: saveAllAndClearStatementReceipt,
    discard: reloadCurrentSection,
    discardAll,
    getDraftSnapshot,
    hasUnsavedChanges
  };

  const workflow = monthWorkflowSummary(
    draft,
    issues,
    dirtySections,
    reconciliationTolerance
  );
  const goToNextStep = async (): Promise<void> => {
    if (workflow.status === "completed") {
      await onNavigateAnalysis?.();
      return;
    }
    if (workflow.nextSection === "transactions") {
      if (workflow.status === "not-started") {
        openImport();
      } else if (activeSection !== undefined && activeSection !== "transactions") {
        await onNavigateSection?.("transactions");
      }
      return;
    }
    if (workflow.nextSection) await onNavigateSection?.(workflow.nextSection);
  };
  const statusBar = <MonthEditorStatusBar
    state={state}
    workflow={workflow}
    issues={issues}
    lastSavedAt={lastSavedAt}
    activeSection={activeSection}
    compact={activeSection !== undefined}
    onNextStep={goToNextStep}
    onViewTransactions={onNavigateSection
      ? () => { void onNavigateSection("transactions"); }
      : undefined}
  />;
  const sectionStatus = activeSection === "transactions"
    ? (importBusy.current || state.kind === "error" ? <Status state={state} /> : undefined)
    : activeSection ? <Status state={state} inline /> : statusBar;

  return (
    <main className={activeSection === "transactions" || activeSection === "fixed_assets"
      ? "asset-track-editor asset-track-fit-page"
      : activeSection === "assets" ? "asset-track-editor asset-track-assets-page" : "asset-track-editor"}>
      <input ref={csvInputRef} type="file" accept=".csv,.xls,.xlsx" hidden
        onChange={(event) => void importStatement(event)} />
      {statementReceipt && <section className="asset-track-statement-receipt" role="status">
        <strong>{statementReceipt.duplicate
          ? t("此账单已导入", "This statement was already imported")
          : t(`已导入 ${statementReceipt.rows} 笔 · 待分类 ${statementReceipt.unclassified} 笔`,
            `Imported ${statementReceipt.rows} · ${statementReceipt.unclassified} uncategorized`)}</strong>
        {Object.entries(statementReceipt.summary).map(([type, total]) =>
          <span key={type}>{type} {total.rows} · {total.amount.toFixed(2)}</span>)}
        {!!statementReceipt.warnings.length && <details><summary>{t("查看导入提醒", "Import notes")}</summary>
          <ul>{statementReceipt.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
        </details>}
        <button type="button" onClick={() => setStatementReceipt(null)}>{t("关闭", "Close")}</button>
      </section>}
      <MonthEditorHeader
        activeSection={activeSection}
        draft={draft}
        month={month}
        state={state}
        dirtySections={dirtySections}
        monthMetrics={monthMetrics}
        reconciliationTolerance={reconciliationTolerance}
        statusBar={sectionStatus}
        businessTabs={activeSection === "transactions"
          ? <TransactionBusinessTabs tab={businessTab} onChange={setBusinessTab} /> : undefined}
        deletionPreview={deletionPreview}
        deleteConfirm={deleteConfirm}
        showDeleteConfirm={showDeleteConfirm}
        onOpenImport={openImport}
        onApplyRules={app ? () => void applyMonthRules() : undefined}
        canApplyRules={rules.length > 0 && rulesRevision !== null}
        onAddTransaction={app ? () => openRecord() : undefined}
        onReload={reloadCurrentSection}
        onSave={async () => { await saveAndClearStatementReceipt(); }}
        onLoad={load}
        onRequestDelete={requestDelete}
        onDelete={() => deleteMonth()}
        onDeleteConfirmChange={setDeleteConfirm}
        onCancelDelete={() => {
          setShowDeleteConfirm(false);
          setDeletionPreview(null);
          setDeleteConfirm("");
        }}
      />
      {activeSection === undefined && statusBar}
      {(activeSection === "transactions" || activeSection === "debts") && dirtySections.length > 0 &&
        <div className="asset-track-ledger-toolbar asset-track-status is-warning">
          <span>{t("本月有旧草稿，请先保存或放弃。", "This month has an existing draft. Save or discard it first.")}</span>
          <div className="asset-track-ledger-detail-actions">
            <button type="button" disabled={state.kind === "pending"} onClick={() => void discardAll()}>
              {t("放弃草稿", "Discard draft")}
            </button>
            <button type="button" disabled={state.kind === "pending"} onClick={() =>
              void (dirtySections.length === 1 && dirtySections[0] === activeSection
                ? saveAndClearStatementReceipt() : saveAllAndClearStatementReceipt())}>
              {t("保存草稿", "Save draft")}
            </button>
          </div>
        </div>}
      {(showAllSections || activeSection === "assets") && <MonthEditorAssetsSection
        draft={draft}
        disabled={state.kind === "pending"}
        onCashChange={(cash_accounts) => mark({ ...draft, cash_accounts }, "assets")}
        onInvestmentChange={(investment_accounts) => mark({ ...draft, investment_accounts }, "assets")}
      />}
      {(showAllSections || activeSection === "transactions") && <TransactionLedger
        rows={draft.transactions}
        categories={categories}
        tags={tags}
        tab={businessTab}
        onTabChange={showAllSections ? setBusinessTab : undefined}
        drilldown={transactionDrilldown}
        onClearDrilldown={onClearTransactionDrilldown}
        onTags={app ? openTags : undefined}
        onDelete={app ? row => void deleteTransaction(row) : undefined}
        onRule={app ? row => void openTransactionRule(row) : undefined}
        onSaveRecord={app ? saveTransaction : undefined}
        onSaveProject={app ? saveProject : undefined}
        onSource={(id) => { void downloadSource(id); }}
        orphanedSources={draft.statement_files?.filter(file =>
          !draft.transactions.some(row => row.import_id === file.id))}
        disabled={state.kind === "pending" || dirtySections.length > 0}
        editingBlocked={dirtySections.length > 0}
      />}
      {(showAllSections || activeSection === "debts" || activeSection === "fixed_assets") && <MonthEditorSupplementalSections
        app={app}
        month={month}
        activeSection={activeSection === "debts" || activeSection === "fixed_assets" ? activeSection : undefined}
        debts={draft.debts}
        fixedAssets={draft.fixed_assets}
        onDebtEdit={editDebt}
        debtActionsDisabled={state.kind === "pending" || dirtySections.length > 0}
        onFixedAssetUpdate={updateAsset}
        onFixedAssetDelete={deleteFixedAsset}
        onFixedAssetAdd={addFixedAsset}
      />}
    </main>
  );
});
