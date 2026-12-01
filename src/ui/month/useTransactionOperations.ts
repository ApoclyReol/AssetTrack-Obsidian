import { TransactionMergeModal } from "../TransactionMergeModal";
import type { TransactionGroup } from "../transactionGrouping";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction
} from "react";
import { Notice, type App } from "obsidian";
import { AssetTrackError } from "../../application/errors";
import type {
  CategoryDefinition,
  TagDefinition
} from "../../types/configuration";
import type {
  MonthWorkspace
} from "../../types/month";
import type {
  OperationPreview,
  OperationPreviewChange,
  PendingOperationLog,
  TransactionBusinessTab,
  TransactionOperationRequest
} from "../../types/operations";
import type {
  SavedRule
} from "../../types/rules";
import type {
  Transaction
} from "../../types/transactions";
import type { MonthEditorPort } from "../../services/ports";
import {
  isSelectableTransaction,
  transactionCategoryType,
  transactionKey as operationTransactionKey
} from "../../domain/transactionOperations";
import { previewAiClassification } from "../../services/aiClassification";
import { t } from "../../i18n";
import {
  messageFor,
  type OperationState
} from "../editorPrimitives";
import {
  transactionKey as uiTransactionKey,
  type TransactionKey
} from "../transactionGrouping";
import { confirmAction } from "../ConfirmModal";
import { TransactionBatchEditModal } from "../TransactionBatchEditModal";
import { TransactionInfoEditModal } from "../TransactionInfoEditModal";
import { TransactionTagBatchEditModal } from "../TransactionTagBatchEditModal";
import { TransactionOperationModal } from "../TransactionOperationModal";

export type MonthOperationRequest = TransactionOperationRequest & {
  rows: Transaction[];
  selected_rows: Transaction[];
  /** React-draft generation; stripped before crossing the service boundary. */
  draft_generation: number;
  /** UI request identity; stripped before crossing the service boundary. */
  request_sequence?: number;
};

export interface OperationPreviewResult {
  preview: OperationPreview;
  rows: Transaction[];
}

export type AiRetryStatus = "classified" | "unclassified" | "need_review" | "error";

function operationSuccessNotice(
  request: MonthOperationRequest,
  preview: OperationPreview
): string {
  const failureText = preview.failure_count > 0
    ? t(`，失败/冲突 ${preview.failure_count} 条`, `, ${preview.failure_count} failed or conflicted`)
    : "";
  const skippedText = preview.skipped_count > 0
    ? t(`，未更新 ${preview.skipped_count} 条`, `, ${preview.skipped_count} unchanged`)
    : "";
  if (request.operation_type === "apply-rules") {
    const matchedCount = preview.changes.filter((change) =>
      change.status !== "failure" && (change.rule_ids?.length ?? 0) > 0
    ).length;
    const unmatchedCount = preview.changes.filter((change) =>
      change.status === "skip" && !(change.rule_ids?.length ?? 0)
    ).length;
    return t(
      `规则已应用到草稿：命中 ${matchedCount} 条，未命中 ${unmatchedCount} 条${failureText}；实际更新 ${preview.change_count} 条。保存流水后生效。`,
      `Rules applied to the draft: ${matchedCount} matched, ${unmatchedCount} unmatched${failureText}; ${preview.change_count} actually updated. Save transactions to persist.`
    );
  }
  if (request.operation_type === "ai-classification") {
    return t(
      `AI 分类建议已进入草稿：更新 ${preview.change_count} 条${skippedText}${failureText}。保存流水后生效。`,
      `AI classification suggestions entered the draft: ${preview.change_count} updated${skippedText}${failureText}. Save transactions to persist.`
    );
  }
  if (request.operation_type === "income-to-daifu" || request.operation_type === "daifu-to-income") {
    return t(
      `流水类型转换已进入草稿：更新 ${preview.change_count} 条${skippedText}${failureText}。保存流水后生效。`,
      `Transaction type conversion entered the draft: ${preview.change_count} updated${skippedText}${failureText}. Save transactions to persist.`
    );
  }
  if (request.operation_type.startsWith("bulk-edit-") || request.operation_type.startsWith("bulk-")) {
    return t(
      `批量修改已进入草稿：更新 ${preview.change_count} 条${skippedText}${failureText}。保存流水后生效。`,
      `Batch edit entered the draft: ${preview.change_count} updated${skippedText}${failureText}. Save transactions to persist.`
    );
  }
  return t(
    `已写入草稿：更新 ${preview.change_count} 条${skippedText}${failureText}。保存流水后生效。`,
    `${preview.change_count} updates entered the draft${skippedText}${failureText}. Save transactions to persist.`
  );
}

export interface TransactionOperations {
  canUndo: boolean;
  undoLabel?: string;
  recordUndo: (nextRows: Transaction[], label?: string) => void;
  undo: () => void;
  businessTab: TransactionBusinessTab;
  selectedTransactionKeys: Set<TransactionKey>;
  changeBusinessTab: (next: TransactionBusinessTab) => void;
  onSelectedTransactionKeysChange: (keys: Set<TransactionKey>) => void;
  protectTransaction: (index: number) => void;
  invalidatePendingOperationLogs: () => void;
  operationRequest: (
    operationType: TransactionOperationRequest["operation_type"],
    rows: Transaction[],
    business?: TransactionBusinessTab,
    includeProtected?: boolean,
    extra?: Partial<TransactionOperationRequest>,
    allRows?: Transaction[]
  ) => MonthOperationRequest;
  previewOperation: (
    operationType: TransactionOperationRequest["operation_type"],
    rows: Transaction[],
    business?: TransactionBusinessTab,
    extra?: Partial<TransactionOperationRequest>,
    allRows?: Transaction[],
    requestSequenceOverride?: number,
    presentation?: "modal" | "direct",
    canonicalRows?: Transaction[]
  ) => Promise<void>;
  applyOperationPreview: (
    request: MonthOperationRequest,
    preview: OperationPreview,
    nextRows: Transaction[],
    rerun?: (includeProtected: boolean) => Promise<OperationPreviewResult>,
    retry?: (statuses: AiRetryStatus[]) => Promise<OperationPreviewResult>
  ) => Promise<void>;
  mergeGroup: (group: TransactionGroup) => Promise<void>;
  applyRules: (keys?: ReadonlySet<TransactionKey>) => Promise<void>;
  openInfoEdit: (business: TransactionBusinessTab, keys: ReadonlySet<TransactionKey>) => void;
  executeSelectedOperation: (
    operationType: TransactionOperationRequest["operation_type"],
    business: TransactionBusinessTab,
    keys: ReadonlySet<TransactionKey>,
    predicate: (row: Transaction) => boolean,
    extra?: Partial<TransactionOperationRequest>
  ) => Promise<void>;
  executeAiClassification: (
    business: TransactionBusinessTab,
    keys: ReadonlySet<TransactionKey>
  ) => Promise<void>;
  openBatchEdit: (
    operationType: Extract<TransactionOperationRequest["operation_type"], "bulk-edit-counterparty" | "bulk-edit-product" | "bulk-edit-category">,
    business: TransactionBusinessTab,
    keys: ReadonlySet<TransactionKey>,
    predicate: (row: Transaction) => boolean
  ) => void;
  openTagBatchEdit: (
    operationType: Extract<TransactionOperationRequest["operation_type"], "bulk-add-tag" | "bulk-remove-tag">,
    business: TransactionBusinessTab,
    keys: ReadonlySet<TransactionKey>,
    predicate: (row: Transaction) => boolean
  ) => void;
}

export interface TransactionOperationsOptions {
  app?: App;
  api: MonthEditorPort;
  settings?: Parameters<typeof previewAiClassification>[3];
  hostWindow: Window;
  month: string;
  draft: MonthWorkspace | null;
  categories: CategoryDefinition[];
  tags?: TagDefinition[];
  rules: SavedRule[];
  rulesRevision: number | null;
  setState: Dispatch<SetStateAction<OperationState>>;
  mark: (next: MonthWorkspace, section: "transactions") => void;
  pendingOperationLogsRef: MutableRefObject<PendingOperationLog[]>;
  transactionResetVersion: number;
  dataVersion?: number;
}

export function countAssignedCategories(
  rows: Array<Pick<Transaction, "category_key">>
): number {
  return rows.filter((row) => Boolean(row.category_key?.trim())).length;
}

function transactionIndexMap(rows: Transaction[]): Map<Transaction, number> {
  const indexes = new Map<Transaction, number>();
  rows.forEach((row, index) => {
    if (!indexes.has(row)) indexes.set(row, index);
  });
  return indexes;
}

function operationAuditFields(row: Transaction): Record<string, unknown> {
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

function sameOperationFields(
  left: Record<string, unknown>,
  right: Record<string, unknown>
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function rebaseOperationPreviewToCanonical(
  result: OperationPreviewResult,
  canonicalRows: Transaction[]
): OperationPreviewResult {
  const canonicalById = new Map<number, Transaction>();
  const canonicalByKey = new Map<string, Transaction>();
  canonicalRows.forEach((row, index) => {
    if (typeof row.id === "number") canonicalById.set(row.id, row);
    canonicalByKey.set(operationTransactionKey(row, index), row);
  });
  const changes = result.preview.changes.map((change) => {
    const canonical = change.transaction_id === null
      ? canonicalByKey.get(change.transaction_key ?? "")
      : canonicalById.get(change.transaction_id);
    if (!canonical) return change;
    const before = operationAuditFields(canonical);
    const changedFromCanonical = !sameOperationFields(before, change.after);
    // The service preview compares the draft to itself. Rebase the audit
    // baseline and recalculate status against the persisted row so a manual
    // edit followed by a rule pass remains a valid, saveable change. A rule
    // conflict is kept as a failure only when the final draft still matches
    // the canonical row; otherwise the user's manual edit must be persisted.
    const status: OperationPreviewChange["status"] = changedFromCanonical
      ? "change"
      : change.status === "failure" ? "failure" : "skip";
    return {
      ...change,
      before,
      status,
      reason: changedFromCanonical && change.status === "skip"
        ? "保留未保存的手工编辑"
        : change.reason
    };
  });
  return {
    ...result,
    preview: {
      ...result.preview,
      total_count: changes.length,
      change_count: changes.filter((change) => change.status === "change").length,
      skipped_count: changes.filter((change) => change.status === "skip").length,
      failure_count: changes.filter((change) => change.status === "failure").length,
      protected_count: changes.filter((change) => change.reason === "位于本次保护范围").length,
      changes
    }
  };
}

export function useTransactionOperations({
  app,
  api,
  settings,
  hostWindow,
  month,
  draft,
  categories,
  tags = [],
  rules,
  rulesRevision,
  setState,
  mark,
  pendingOperationLogsRef,
  transactionResetVersion,
  dataVersion = 0
}: TransactionOperationsOptions): TransactionOperations {
  const [businessTab, setBusinessTab] = useState<TransactionBusinessTab>("outgoing");
  const [selectedTransactionKeys, setSelectedTransactionKeys] = useState<Set<TransactionKey>>(
    () => new Set()
  );
  const [protectedTransactionKeys, setProtectedTransactionKeys] = useState<Set<TransactionKey>>(
    () => new Set()
  );
  const undoStack = useRef<Array<{ rows: Transaction[]; logs: PendingOperationLog[]; selected: Set<TransactionKey>; protected: Set<TransactionKey>; label: string }>>([]);
  const expectedRows = useRef(draft?.transactions);
  const [undoCount, setUndoCount] = useState(0);
  const clearUndo = useCallback(() => { undoStack.current = []; setUndoCount(0); }, []);
  const recordUndo = useCallback((nextRows: Transaction[], label = t("草稿修改", "Draft edit")) => {
    if (!draft || nextRows === draft.transactions) return;
    undoStack.current.push({ rows: draft.transactions, logs: [...pendingOperationLogsRef.current],
      selected: new Set(selectedTransactionKeys), protected: new Set(protectedTransactionKeys), label });
    if (undoStack.current.length > 10) undoStack.current.shift();
    expectedRows.current = nextRows;
    setUndoCount(undoStack.current.length);
  }, [draft, pendingOperationLogsRef, protectedTransactionKeys, selectedTransactionKeys]);
  const undo = useCallback(() => {
    if (!draft || expectedRows.current !== draft.transactions) return;
    const previous = undoStack.current.pop();
    if (!previous) return;
    requestSequence.current++;
    expectedRows.current = previous.rows;
    pendingOperationLogsRef.current = previous.logs;
    setSelectedTransactionKeys(previous.selected);
    setProtectedTransactionKeys(previous.protected);
    setUndoCount(undoStack.current.length);
    mark({ ...draft, transactions: previous.rows }, "transactions");
    new Notice(t("已撤回上一步草稿操作。", "Undid the last draft operation."));
  }, [draft, mark, pendingOperationLogsRef]);
  useEffect(() => {
    if (expectedRows.current !== draft?.transactions) clearUndo();
    expectedRows.current = draft?.transactions;
  }, [draft, clearUndo]);
  useEffect(() => { clearUndo(); }, [month, transactionResetVersion, dataVersion, clearUndo]);
  const draftIdentity = useRef(draft);
  const draftGeneration = useRef(0);
  const mounted = useRef(true);
  const requestSequence = useRef(0);
  const contextRef = useRef({ month, draft });
  contextRef.current = { month, draft };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      requestSequence.current += 1;
    };
  }, []);

  useEffect(() => {
    if (draftIdentity.current !== draft) {
      draftGeneration.current += 1;
      requestSequence.current += 1;
    }
    draftIdentity.current = draft;
  }, [draft, month]);

  useEffect(() => {
    requestSequence.current += 1;
  }, [month, transactionResetVersion]);

  useEffect(() => {
    setSelectedTransactionKeys(new Set());
    setProtectedTransactionKeys(new Set());
  }, [transactionResetVersion]);

  const changeBusinessTab = useCallback((next: TransactionBusinessTab): void => {
    requestSequence.current += 1;
    setBusinessTab(next);
    setSelectedTransactionKeys(new Set());
    setProtectedTransactionKeys(new Set());
  }, []);

  const onSelectedTransactionKeysChange = useCallback((keys: Set<TransactionKey>): void => {
    setSelectedTransactionKeys(keys);
  }, []);

  const uiKeyFor = useCallback((row: Transaction, index: number): TransactionKey =>
    uiTransactionKey(row) ?? `draft:${index}`, []);

  useEffect(() => {
    const validKeys = new Set(
      draft?.transactions.map((row, index) => uiKeyFor(row, index)) ?? []
    );
    setSelectedTransactionKeys((current) => new Set(
      [...current].filter((key) => validKeys.has(key))
    ));
    setProtectedTransactionKeys((current) => new Set(
      [...current].filter((key) => validKeys.has(key))
    ));
  }, [draft, uiKeyFor]);

  const operationRows = useCallback((
    keys: ReadonlySet<TransactionKey> | null,
    predicate: (row: Transaction) => boolean,
    business?: TransactionBusinessTab
  ): Transaction[] => {
    if (!draft) return [];
    return draft.transactions.filter((row, index) => {
      if (!predicate(row)) return false;
      if (business && !isSelectableTransaction(row, business)) return false;
      return keys === null || keys.has(uiKeyFor(row, index));
    });
  }, [draft, uiKeyFor]);

  const operationRequest = useCallback((
    operationType: TransactionOperationRequest["operation_type"],
    rows: Transaction[],
    business?: TransactionBusinessTab,
    includeProtected = false,
    extra: Partial<TransactionOperationRequest> = {},
    allRows = draft?.transactions ?? []
  ): MonthOperationRequest => {
    if (!draft) {
      throw new AssetTrackError({ code: "month.not_loaded", status: 409 });
    }
    const indexByRow = transactionIndexMap(draft.transactions);
    return {
      month,
      operation_type: operationType,
      transaction_ids: rows.flatMap((row) => typeof row.id === "number" ? [row.id] : []),
      transaction_keys: rows.map((row) => operationTransactionKey(row, indexByRow.get(row) ?? -1)),
      expected_revision: draft.revision,
      source_page: "记录/流水",
      business_tab: business ?? (operationType === "apply-rules" ? "all" : undefined),
      protected_transaction_ids: draft.transactions.flatMap((row, index) =>
        typeof row.id === "number" && protectedTransactionKeys.has(uiKeyFor(row, index))
          ? [row.id] : []
      ),
      protected_transaction_keys: draft.transactions.flatMap((row, index) =>
        protectedTransactionKeys.has(uiKeyFor(row, index))
          ? [operationTransactionKey(row, index)]
          : []
      ),
      include_protected: includeProtected,
      ...extra,
      rows: allRows,
      selected_rows: rows,
      draft_generation: draftGeneration.current
    };
  }, [draft, month, protectedTransactionKeys, uiKeyFor]);

  const nextRequestSequence = useCallback((): number => {
    requestSequence.current += 1;
    return requestSequence.current;
  }, []);

  const isCurrentRequest = useCallback((
    sequence: number,
    sourceDraft: MonthWorkspace | null,
    sourceMonth: string
  ): boolean => mounted.current
    && requestSequence.current === sequence
    && contextRef.current.month === sourceMonth
    && contextRef.current.draft === sourceDraft, []);

  const isActiveMonth = useCallback((sourceMonth: string): boolean =>
    mounted.current && contextRef.current.month === sourceMonth, []);

  const ensureRequestContext = useCallback((
    request: MonthOperationRequest,
    sourceDraft: MonthWorkspace | null,
    sourceMonth: string
  ): boolean => {
    if (!mounted.current) return false;
    if (contextRef.current.month !== sourceMonth || contextRef.current.draft !== sourceDraft
      || request.draft_generation !== draftGeneration.current) {
      throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
    }
    return request.request_sequence === undefined
      || requestSequence.current === request.request_sequence;
  }, []);

  const applyOperationResultToDraft = useCallback((
    request: MonthOperationRequest,
    result: OperationPreviewResult
  ): void => {
    if (!ensureRequestContext(request, draft, month) || !draft) return;
    const indexByRow = transactionIndexMap(draft.transactions);
    const selection = request.selected_rows.map((row) => operationTransactionKey(
      row,
      indexByRow.get(row) ?? -1
    ));
    const labels: Partial<Record<OperationPreview["operation_type"], string>> = {
      "apply-rules": t("规则分类", "Rule classification"),
      "bulk-edit-category": t("修改分类", "Edit category"),
      "bulk-edit-product": t("修改商品", "Edit item"),
      "bulk-edit-counterparty": t("修改交易对手", "Edit counterparty"),
      "bulk-add-tag": t("添加标签", "Add tags"),
      "bulk-remove-tag": t("移除标签", "Remove tags"),
      "ai-classification": t("AI 分类", "AI classification")
    };
    recordUndo(result.rows, labels[result.preview.operation_type]);
    pendingOperationLogsRef.current = [
      ...pendingOperationLogsRef.current,
      { preview: result.preview, selection }
    ];
    mark({ ...draft, transactions: result.rows }, "transactions");
    const message = operationSuccessNotice(request, result.preview);
    new Notice(message);
    setState({ kind: "success", message });
  }, [draft, ensureRequestContext, mark, month, pendingOperationLogsRef, recordUndo, setState]);

  const applyOperationPreview = useCallback(async (
    request: MonthOperationRequest,
    preview: OperationPreview,
    nextRows: Transaction[],
    rerun?: (includeProtected: boolean) => Promise<OperationPreviewResult>,
    retry?: (statuses: AiRetryStatus[]) => Promise<OperationPreviewResult>
  ): Promise<void> => {
    const sourceDraft = draft;
    const sourceMonth = month;
    const trackedRequest = request.request_sequence === undefined
      ? { ...request, request_sequence: nextRequestSequence() }
      : request;
    if (!ensureRequestContext(trackedRequest, sourceDraft, sourceMonth)) return;
    const apply = (result: OperationPreviewResult): void => {
      applyOperationResultToDraft(trackedRequest, result);
    };
    const confirm = async (
      includeProtected: boolean,
      replacement?: OperationPreviewResult
    ): Promise<void> => {
      if (replacement) {
        apply(replacement);
        return;
      }
      if (includeProtected && !trackedRequest.include_protected && rerun) {
        if (!ensureRequestContext(trackedRequest, sourceDraft, sourceMonth)) return;
        const rerunResult = await rerun(true);
        if (!ensureRequestContext(trackedRequest, sourceDraft, sourceMonth)) return;
        if (app) {
          new TransactionOperationModal({
            app,
            preview: rerunResult.preview,
            onConfirm: async () => apply({
              preview: rerunResult.preview,
              rows: rerunResult.rows
            })
          }).open();
        } else if (hostWindow.confirm(t("确认包含保护范围并进入草稿？", "Include protected rows in the draft?"))) {
          apply(rerunResult);
        }
        return;
      }
      apply({ preview, rows: nextRows });
    };
    if (app) {
      new TransactionOperationModal({ app, preview, onConfirm: confirm, onRetry: retry,
        onProtectedChange: rerun ? async include => {
          if (!ensureRequestContext(trackedRequest, sourceDraft, sourceMonth)) throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
          const result = await rerun(include);
          if (!ensureRequestContext(trackedRequest, sourceDraft, sourceMonth)) throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
          return result;
        } : undefined }).open();
    } else if (hostWindow.confirm(t(
      `将变更 ${preview.change_count} 条流水，确认进入草稿？`,
      `Apply ${preview.change_count} transaction changes to the draft?`
    ))) {
      await confirm(false);
    }
  }, [app, applyOperationResultToDraft, draft, ensureRequestContext, hostWindow, month, nextRequestSequence]);

  const previewOperation = useCallback(async (
    operationType: TransactionOperationRequest["operation_type"],
    rows: Transaction[],
    business?: TransactionBusinessTab,
    extra: Partial<TransactionOperationRequest> = {},
    allRows?: Transaction[],
    requestSequenceOverride?: number,
    presentation: "modal" | "direct" = "modal",
    canonicalRows?: Transaction[]
  ): Promise<void> => {
    if (!rows.length) {
      new Notice(t("当前范围没有可操作流水。", "There are no operable transactions in the current range."));
      return;
    }
    const sourceDraft = draft;
    const sourceMonth = month;
    const sequence = requestSequenceOverride ?? nextRequestSequence();
    const request = {
      ...operationRequest(operationType, rows, business, false, extra, allRows),
      request_sequence: sequence
    };
    const {
      selected_rows: _selectedRows,
      draft_generation: _draftGeneration,
      request_sequence: _requestSequence,
      ...previewRequest
    } = request;
    const operationUsesRules = operationType === "apply-rules"
      || operationType === "ai-classification";
    if (operationUsesRules && rulesRevision === null) {
      throw new AssetTrackError({ code: "rules.not_loaded", status: 409 });
    }
    const result = await api.previewTransactionOperation({
      ...previewRequest,
      rules,
      rules_revision: operationUsesRules ? rulesRevision ?? undefined : undefined
    });
    if (!ensureRequestContext(request, sourceDraft, sourceMonth)) return;
    const rebasedResult = canonicalRows
      ? rebaseOperationPreviewToCanonical(result, canonicalRows)
      : result;
    if (presentation === "direct") {
      applyOperationResultToDraft(request, rebasedResult);
      return;
    }
    await applyOperationPreview(request, rebasedResult.preview, rebasedResult.rows);
  }, [api, applyOperationPreview, applyOperationResultToDraft, draft, ensureRequestContext, month, nextRequestSequence, operationRequest, rules, rulesRevision]);

  const protectTransaction = useCallback((index: number): void => {
    if (!draft) return;
    setProtectedTransactionKeys((current) => {
      const next = new Set(current);
      next.add(uiKeyFor(draft.transactions[index], index));
      return next;
    });
  }, [draft, uiKeyFor]);

  const invalidatePendingOperationLogs = useCallback((): void => {
    // Manual edits change the final draft by user intent, so an older preview
    // no longer describes the operation that will be persisted.
    pendingOperationLogsRef.current = pendingOperationLogsRef.current.filter((entry) => entry.preview.operation_type === "merge-transactions");
  }, [pendingOperationLogsRef]);

  const mergeGroup = useCallback(async (group: TransactionGroup): Promise<void> => {
    if (!app || !draft) return;
    const sourceDraft = draft;
    const sourceMonth = month;
    const sequence = nextRequestSequence();
    setState({ kind: "pending", message: t("正在预览合并…", "Preparing merge preview…") });
    try {
      const request = {
        month, expected_revision: draft.revision,
        group_by: group.groupBy, rows: draft.transactions,
        groups: [{ transaction_keys: group.indexes.map((index) => operationTransactionKey(draft.transactions[index], index)) }]
      };
      const result = await api.previewTransactionMerge(request);
      if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) return;
      setState({ kind: "idle" });
      const tagDefinitions = tags.length ? tags : (await api.taxonomy?.())?.tags ?? [];
      if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) return;
      new TransactionMergeModal({ app, result, tagNames: Object.fromEntries(tagDefinitions.map((tag) => [tag.tag_key, tag.name])),
        onPreview: async (includeTagged) => {
          const next = await api.previewTransactionMerge({ ...request, include_tagged: includeTagged });
          if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
          return next;
        }, onConfirm: async (isOpen, confirmedResult) => {
          if (!isOpen() || !isCurrentRequest(sequence, sourceDraft, sourceMonth)) throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
          recordUndo(confirmedResult.rows, t("合并流水", "Merge transactions"));
          pendingOperationLogsRef.current.push({ preview: confirmedResult.preview, selection: confirmedResult.groups.flatMap((group) => group.source_keys) });
          mark({ ...sourceDraft, transactions: confirmedResult.rows }, "transactions");
          setSelectedTransactionKeys(new Set());
          new Notice(t("合并已进入草稿，保存流水后生效。", "Merge added to the draft. Save transactions to persist it."));
        } }).open();
    } catch (error) {
      if (isCurrentRequest(sequence, sourceDraft, sourceMonth)) {
        new Notice(messageFor(error)); setState({ kind: "error", message: messageFor(error) });
      }
    }
  }, [app, api, draft, month, nextRequestSequence, setState, isCurrentRequest, pendingOperationLogsRef, mark, tags]);

  const loadAuditBaseline = useCallback(async (sourceMonth: string, sourceDraft: MonthWorkspace | null) => {
    if (!sourceDraft || typeof api.month !== "function") return undefined;
    const canonical = await api.month(sourceMonth);
    if (canonical.revision !== sourceDraft.revision) throw new AssetTrackError({ code: "revision_conflict", status: 409 });
    let rows = canonical.transactions.map(row => ({ ...row }));
    for (const entry of pendingOperationLogsRef.current) {
      for (const change of entry.preview.changes) {
        rows = rows.map(row => operationTransactionKey(row) === change.transaction_key ? { ...row, ...change.after } : row);
      }
    }
    return rows;
  }, [api, pendingOperationLogsRef]);

  const applyRules = useCallback(async (keys?: ReadonlySet<TransactionKey>): Promise<void> => {
    const rows = operationRows(
      keys?.size ? keys : null,
      (row) => row.type === "支出" || row.type === "收入" || row.type === "代付"
    );
    if (!rows.length) {
      new Notice(t("当前月份没有可应用规则的流水。", "There are no transactions that can use rules in this month."));
      return;
    }
    const sourceDraft = draft;
    const sourceMonth = month;
    const sequence = nextRequestSequence();
    if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) return;
    setState({ kind: "pending", message: t("正在检查规则并写入草稿…", "Checking rules and writing to the draft…") });
    try {
      const canonicalRows = await loadAuditBaseline(sourceMonth, sourceDraft);
      if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) return;
      // Applying rules is an explicit user action over the current draft. A
      // row marked protected because it was manually edited must still be
      // eligible here: the manual product/counterparty value may be exactly
      // what makes the row match a rule. Other batch operations continue to
      // respect the protection set.
      await previewOperation(
        "apply-rules",
        rows,
        undefined,
        { include_protected: true },
        undefined,
        sequence,
        "direct",
        canonicalRows
      );
      if (isActiveMonth(sourceMonth)) setState({ kind: "idle" });
    } catch (error) {
      if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) return;
      const message = messageFor(error);
      new Notice(message);
      setState({ kind: "error", message });
    }
  }, [draft, isActiveMonth, isCurrentRequest, loadAuditBaseline, month, nextRequestSequence, operationRows, previewOperation, setState]);

  const executeSelectedOperation = useCallback(async (
    operationType: TransactionOperationRequest["operation_type"],
    business: TransactionBusinessTab,
    keys: ReadonlySet<TransactionKey>,
    predicate: (row: Transaction) => boolean,
    extra: Partial<TransactionOperationRequest> = {}
  ): Promise<void> => {
    const sourceDraft = draft;
    const sourceMonth = month;
    const sequence = nextRequestSequence();
    if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) return;
    const selectedRows = operationRows(keys, predicate, business);
    if (!selectedRows.length) {
      new Notice(t("当前选择没有可操作流水。", "The current selection has no operable transactions."));
      return;
    }
    const isConversion = operationType === "income-to-daifu" || operationType === "daifu-to-income";
    if (isConversion) {
      const message = operationType === "income-to-daifu"
        ? t(
          `将 ${selectedRows.length} 条收入改为代付回款，并清空分类。此操作用于纠正账单导入方向，是否继续？`,
          `Convert ${selectedRows.length} income transactions to paid-on-behalf repayments and clear their categories? This is used to correct imported bill direction.`
        )
        : t(
          `将 ${selectedRows.length} 条代付回款改为收入，并清空分类。此操作用于纠正账单导入方向，是否继续？`,
          `Convert ${selectedRows.length} paid-on-behalf repayment transactions to income and clear their categories? This is used to correct imported bill direction.`
        );
      const confirmed = app
        ? await confirmAction(
          app,
          t("转换流水类型", "Convert transaction type"),
          message,
          t("确认转换", "Convert")
        )
        : hostWindow.confirm(message);
      if (!confirmed) return;
    }
    setState({ kind: "pending", message: t("正在检查批量修改并写入草稿…", "Checking the batch edit and writing to the draft…") });
    try {
      await previewOperation(
        operationType,
        selectedRows,
        business,
        extra,
        undefined,
        sequence,
        isConversion ? "direct" : "modal"
      );
      if (isConversion
        ? isActiveMonth(sourceMonth)
        : isCurrentRequest(sequence, sourceDraft, sourceMonth)) {
        setState({ kind: "idle" });
      }
    } catch (error) {
      if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) return;
      const message = messageFor(error);
      new Notice(message);
      setState({ kind: "error", message });
    }
  }, [app, draft, hostWindow, isActiveMonth, isCurrentRequest, month, nextRequestSequence, operationRows, pendingOperationLogsRef, previewOperation, setState]);

  const executeAiClassification = useCallback(async (
    business: TransactionBusinessTab,
    keys: ReadonlySet<TransactionKey>
  ): Promise<void> => {
    if (!app || !settings) {
      new Notice(t("请先在设置中填写 AI API 地址、模型和 Key；未配置时不会联网。", "Fill in the AI API URL, model, and key in settings first. No network request is made before configuration."));
      return;
    }
    const rows = operationRows(
      keys,
      (row) => row.type === "支出" || row.type === "收入" || row.type === "代付",
      business
    );
    if (!rows.length) {
      new Notice(t("请选择可分类的支出、收入或代付流水。", "Select classifiable expense, income, or paid-on-behalf transactions."));
      return;
    }
    const sourceDraft = draft;
    const sourceMonth = month;
    const sequence = nextRequestSequence();
    if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) return;
    setState({ kind: "pending", message: t("正在生成 AI 分类建议…", "Generating AI classification suggestions…") });
    try {
      const request = {
        ...operationRequest("ai-classification", rows, business, false, {
          rules_revision: rulesRevision ?? undefined
        }),
        request_sequence: sequence
      };
      const key = app.secretStorage.getSecret("asset-track-ai-api-key") ?? "";
      const result = await previewAiClassification(request.rows, request, categories, settings, key, hostWindow);
      if (!ensureRequestContext(request, sourceDraft, sourceMonth)) return;
      await applyOperationPreview(request, result.preview, result.rows, async (includeProtected) => {
        if (!ensureRequestContext(request, sourceDraft, sourceMonth)) {
          throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
        }
        const rerunRequest = { ...request, include_protected: includeProtected };
        const rerun = await previewAiClassification(rerunRequest.rows, rerunRequest, categories, settings, key, hostWindow);
        if (!ensureRequestContext(request, sourceDraft, sourceMonth)) {
          throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
        }
        return { preview: rerun.preview, rows: rerun.rows };
      }, async (statuses) => {
        if (!ensureRequestContext(request, sourceDraft, sourceMonth)) {
          throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
        }
        if (!sourceDraft) return { preview: result.preview, rows: result.rows };
        const indexByRow = transactionIndexMap(sourceDraft.transactions);
        const retryRowsById = new Map<number, Transaction>();
        const retryRowsByKey = new Map<string, Transaction>();
        rows.forEach((row) => {
          if (typeof row.id === "number") retryRowsById.set(row.id, row);
          retryRowsByKey.set(operationTransactionKey(row, indexByRow.get(row) ?? -1), row);
        });
        const retryRows = result.batch.rows
          .filter((row) => statuses.includes(row.status))
          .flatMap((candidate) =>
            (candidate.transaction_id !== null
              ? retryRowsById.get(candidate.transaction_id)
              : candidate.transaction_key
                ? retryRowsByKey.get(candidate.transaction_key)
                : undefined) ?? []
          );
        const retryRequest = {
          ...operationRequest("ai-classification", retryRows, business, false, {
            rules_revision: rulesRevision ?? undefined
          }),
          request_sequence: sequence
        };
        const retried = await previewAiClassification(retryRequest.rows, retryRequest, categories, settings, key, hostWindow);
        if (!ensureRequestContext(request, sourceDraft, sourceMonth)) {
          throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
        }
        return { preview: retried.preview, rows: retried.rows };
      });
      if (isCurrentRequest(sequence, sourceDraft, sourceMonth)) setState({ kind: "idle" });
    } catch (error) {
      if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) return;
      const message = messageFor(error);
      new Notice(message);
      setState({ kind: "error", message });
    }
  }, [app, applyOperationPreview, categories, draft, ensureRequestContext, hostWindow, isCurrentRequest, month, nextRequestSequence, operationRequest, operationRows, rulesRevision, setState, settings]);

  const openBatchEdit = useCallback((
    operationType: Extract<TransactionOperationRequest["operation_type"], "bulk-edit-counterparty" | "bulk-edit-product" | "bulk-edit-category">,
    business: TransactionBusinessTab,
    keys: ReadonlySet<TransactionKey>,
    predicate: (row: Transaction) => boolean
  ): void => {
    if (!app) {
      new Notice(t("当前窗口不支持批量编辑窗口。", "This window does not support the batch edit modal."));
      return;
    }
    const rows = operationRows(keys, predicate, business);
    const transactionType = operationType === "bulk-edit-category"
      ? (() => {
          const type = rows.find((row) => row.type === "支出" || row.type === "收入" || row.type === "代付")?.type;
          return type === "代付" ? "支出" : type as "支出" | "收入" | undefined;
        })()
      : undefined;
    const selectedCategoryTypes = new Set(
      rows
        .map((row) => transactionCategoryType(row.type))
        .filter((type): type is "支出" | "收入" => type !== null)
    );
    const categorySelectionConflict = operationType === "bulk-edit-category"
      && selectedCategoryTypes.size > 1;
    const categorySelectionConflictTypes = categorySelectionConflict
      ? [...new Set(rows.map((row) => row.type))]
      : undefined;
    new TransactionBatchEditModal({
      app,
      operationType,
      categories,
      transactionType,
      categorySelectionConflict,
      categorySelectionConflictTypes,
      onPreview: async value => {
        if (contextRef.current.draft !== draft) throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
        const selectedRows = operationRows(keys, predicate, business);
        const request = operationRequest(operationType, selectedRows, business, false, value);
        return (await api.previewTransactionOperation({ ...request, rules: [] })).preview;
      },
      onConfirm: async (value) => {
        const sourceDraft = draft;
        const sourceMonth = month;
        const sequence = nextRequestSequence();
        if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) return;
        const selectedRows = operationRows(keys, predicate, business);
        if (!selectedRows.length) {
          throw new AssetTrackError({ code: "transaction.selection.no_editable_rows", status: 422 });
        }
        setState({ kind: "pending", message: t("正在执行批量修改…", "Applying batch changes…") });
        try {
          const request = {
            ...operationRequest(operationType, selectedRows, business, false, value),
            request_sequence: sequence
          };
          const {
            selected_rows: _selectedRows,
            draft_generation: _draftGeneration,
            request_sequence: _requestSequence,
            ...previewRequest
          } = request;
          const result = await api.previewTransactionOperation({
            ...previewRequest,
            rules: []
          });
          if (!ensureRequestContext(request, sourceDraft, sourceMonth)) return;
          setState({ kind: "idle" });
          applyOperationResultToDraft(request, result);
        } catch (error) {
          if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) return;
          const message = messageFor(error);
          setState({ kind: "error", message });
          throw error;
        }
      }
    }).open();
  }, [api, app, applyOperationResultToDraft, categories, draft, ensureRequestContext, isCurrentRequest, month, nextRequestSequence, operationRequest, operationRows, setState]);

  const openInfoEdit = useCallback((business: TransactionBusinessTab, keys: ReadonlySet<TransactionKey>): void => {
    if (!app || !draft) return;
    const selectedRows = operationRows(keys, row => row.type === "支出" || row.type === "收入" || row.type === "代付", business);
    if (!selectedRows.length) return;
    const sourceDraft = draft;
    const sourceMonth = month;
    new TransactionInfoEditModal({
      app, count: selectedRows.length,
      onConfirm: async target => {
        const sequence = nextRequestSequence();
        if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
        setState({ kind: "pending", message: t("正在修改流水信息…", "Updating transaction information…") });
        try {
          let nextRows = sourceDraft.transactions;
          let baseline = await loadAuditBaseline(sourceMonth, sourceDraft);
          const logs: PendingOperationLog[] = [];
          for (const field of ["counterparty", "product"] as const) {
            if (target[field] === undefined) continue;
            if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
            const request = operationRequest(field === "counterparty" ? "bulk-edit-counterparty" : "bulk-edit-product",
              selectedRows, business, true, { target_value: target[field] }, nextRows);
            const { selected_rows: _selectedRows, draft_generation: _generation, request_sequence: _sequence, ...previewRequest } = request;
            const preview = await api.previewTransactionOperation({ ...previewRequest, rules: [] });
            if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
            if (preview.preview.failure_count) throw new Error(t("部分流水无法修改，请检查所选流水后重试。", "Some transactions could not be edited. Check the selection and try again."));
            const result = baseline ? rebaseOperationPreviewToCanonical(preview, baseline) : preview;
            nextRows = result.rows;
            baseline = nextRows;
            logs.push({ preview: result.preview, selection: request.transaction_keys ?? [] });
          }
          if (!logs.some(log => log.preview.change_count > 0)) {
            new Notice(t("所选流水内容已一致，无需修改。", "The selected transactions already match. No changes are needed."));
            setState({ kind: "idle" });
            return;
          }
          recordUndo(nextRows, t("编辑信息", "Edit information"));
          pendingOperationLogsRef.current = [...pendingOperationLogsRef.current, ...logs];
          mark({ ...sourceDraft, transactions: nextRows }, "transactions");
          const message = t("信息修改已进入草稿，保存流水后生效。", "Information changes entered the draft. Save transactions to persist them.");
          new Notice(message);
          setState({ kind: "success", message });
        } catch (error) {
          if (isCurrentRequest(sequence, sourceDraft, sourceMonth)) setState({ kind: "error", message: messageFor(error) });
          throw error;
        }
      }
    }).open();
  }, [api, app, draft, isCurrentRequest, loadAuditBaseline, mark, month, nextRequestSequence, operationRequest, operationRows, pendingOperationLogsRef, recordUndo, setState]);

  const openTagBatchEdit = useCallback((
    operationType: Extract<TransactionOperationRequest["operation_type"], "bulk-add-tag" | "bulk-remove-tag">,
    business: TransactionBusinessTab,
    keys: ReadonlySet<TransactionKey>,
    predicate: (row: Transaction) => boolean
  ): void => {
    if (!app) {
      new Notice(t("当前窗口不支持批量标签窗口。", "This window does not support the batch tag modal."));
      return;
    }
    const selectedRows = operationRows(keys, predicate, business);
    if (!selectedRows.length) return;
    new TransactionTagBatchEditModal({
      app,
      operationType,
      tags,
      allowModeSwitch: true,
      count: selectedRows.length,
      presentTagKeys: [...new Set(selectedRows.flatMap(row => row.tag_keys ?? []))],
      onConfirm: async (value) => {
        const sourceDraft = draft;
        const sourceMonth = month;
        const sequence = nextRequestSequence();
        if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
        const selectedRows = operationRows(keys, predicate, business);
        if (!selectedRows.length) {
          throw new AssetTrackError({ code: "transaction.selection.no_editable_rows", status: 422 });
        }
        setState({ kind: "pending", message: t("正在准备标签批量预览…", "Preparing the batch tag preview…") });
        try {
          const baseline = await loadAuditBaseline(sourceMonth, sourceDraft);
          if (!isCurrentRequest(sequence, sourceDraft, sourceMonth)) throw new AssetTrackError({ code: "operation.preview_draft_mismatch", status: 409 });
          await previewOperation(
            value.operation_type ?? operationType,
            selectedRows,
            business,
            { ...value, include_protected: true },
            undefined,
            sequence,
            "direct",
            baseline
          );
          if (isCurrentRequest(sequence, sourceDraft, sourceMonth)) setState({ kind: "idle" });
        } catch (error) {
          if (isCurrentRequest(sequence, sourceDraft, sourceMonth)) {
            const message = messageFor(error);
            setState({ kind: "error", message });
          }
          throw error;
        }
      }
    }).open();
  }, [app, draft, isCurrentRequest, loadAuditBaseline, month, nextRequestSequence, operationRows, previewOperation, setState, tags]);

  return {
    canUndo: undoCount > 0, undoLabel: undoStack.current.at(-1)?.label, recordUndo, undo,
    mergeGroup,
    businessTab,
    selectedTransactionKeys,
    changeBusinessTab,
    onSelectedTransactionKeysChange,
    protectTransaction,
    invalidatePendingOperationLogs,
    operationRequest,
    previewOperation,
    applyOperationPreview,
    applyRules,
    executeSelectedOperation,
    executeAiClassification,
    openBatchEdit,
    openInfoEdit,
    openTagBatchEdit
  };
}
