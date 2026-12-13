import { ManagedModal } from "./ManagedModal";
import { Notice, type App } from "obsidian";
import { createElement, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type {
  CounterpartyRenamePreview,
  ProductHistoryTransaction
} from "../types/history";
import type {
  HistoricalProductStat
} from "../types/rules";
import type { ConfigurationEditorPort } from "../services/ports";
import { AssetTrackError } from "../application/errors";
import { displayError, t } from "../i18n";
import { money } from "../domain/moneyFormat";
import { StaticTableHeader } from "./TablePrimitives";
import { HistoryRenameRuleImpact } from "./HistoryRenameRuleImpact";

export type CounterpartyRenameGroup = Pick<HistoricalProductStat, "transaction_type" | "product_key" | "product">;

export interface CounterpartyRenameModalOptions {
  app: App;
  api: ConfigurationEditorPort;
  group: CounterpartyRenameGroup;
  onSaved: () => void;
  onDataChanged: () => void;
}

function errorMessage(error: unknown): string {
  if (error instanceof AssetTrackError && error.code === "revision_conflict") {
    return t("数据已被其他窗口修改，请重新加载。", "The data changed in another window. Reload and try again.");
  }
  return displayError(error);
}

export function CounterpartyRenameContent({
  api,
  group,
  hostWindow,
  onSaved,
  onDataChanged,
  onClose
}: Omit<CounterpartyRenameModalOptions, "app"> & { hostWindow: Window; onClose?: () => void }) {
  const [rows, setRows] = useState<ProductHistoryTransaction[] | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [targetCounterparty, setTargetCounterparty] = useState(group.product);
  const [preview, setPreview] = useState<CounterpartyRenamePreview | null>(null);
  const [syncRules, setSyncRules] = useState(false);
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [message, setMessage] = useState("");
  const mounted = useRef(true);
  const previewRequestSequence = useRef(0);

  useEffect(() => () => {
    mounted.current = false;
  }, []);

  useEffect(() => {
    let active = true;
    const timer = hostWindow.setTimeout(() => {
      setLoading(true);
      setMessage(t("正在加载当前交易对手的流水…", "Loading transactions for the current counterparty…"));
      void api.productHistory({
        read_scope: "all",
        group_by: "counterparty",
        transaction_type: group.transaction_type,
        product_key: group.product_key
      })
        .then((result) => {
          if (!active) return;
          setRows(result.rows);
          setSelectedIds(new Set());
          setPreview(null);
          setMessage("");
        })
        .catch((error: unknown) => {
          if (active) setMessage(errorMessage(error));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      previewRequestSequence.current += 1;
      hostWindow.clearTimeout(timer);
    };
  }, [api, group.product_key, group.transaction_type, hostWindow]);

  const visibleRows = rows ?? [];
  const selectedRows = visibleRows.filter((row) => selectedIds.has(row.id));
  const allSelected = visibleRows.length > 0 && visibleRows.every((row) => selectedIds.has(row.id));
  const toggleAll = () => {
    previewRequestSequence.current += 1;
    setSelectedIds(allSelected ? new Set() : new Set(visibleRows.map((row) => row.id)));
    setPreview(null);
    setLoading(false);
  };
  const toggleRow = (id: number) => {
    previewRequestSequence.current += 1;
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
    setPreview(null);
    setLoading(false);
  };
  const previewRename = async () => {
    if (!selectedRows.length || !targetCounterparty.trim()) {
      setMessage(t("请选择流水并填写目标交易对手名称。", "Select transactions and enter a target counterparty name."));
      return;
    }
    const sequence = ++previewRequestSequence.current;
    setLoading(true);
    setMessage(t("正在准备修改预览…", "Preparing the counterparty edit preview…"));
    try {
      const result = await api.previewCounterpartyRename({
        transaction_ids: selectedRows.map((row) => row.id),
        target_counterparty: targetCounterparty
      });
      if (sequence !== previewRequestSequence.current) return;
      setSyncRules(false);
      setPreview(result);
      setMessage("");
    } catch (error) {
      if (sequence === previewRequestSequence.current) setMessage(errorMessage(error));
    } finally {
      if (sequence === previewRequestSequence.current) setLoading(false);
    }
  };
  const applyRename = async () => {
    if (!preview) return;
    const sequence = ++previewRequestSequence.current;
    setLoading(true);
    setMessage(t("正在修改交易对手名称…", "Updating counterparty names…"));
    try {
      setCommitting(true);
      const result = await api.applyCounterpartyRename({
        transaction_ids: preview.transaction_ids,
        target_counterparty: preview.target_counterparty,
        ...(syncRules && preview.rule_impact ? { sync_rules: { expected_revision: preview.rule_impact.revision } } : {}),
        expected_month_revisions: Object.fromEntries(
          preview.months.map((month) => [month.month, month.revision])
        ),
        source_page: "configuration/product-overview"
      });
      if (!mounted.current || sequence !== previewRequestSequence.current) return;
      onSaved();
      if (!mounted.current) return;
      onDataChanged();
      if (!mounted.current) return;
      new Notice(result.updated_rule_count
        ? t(`已修改 ${result.updated_count} 条流水，同步更新 ${result.updated_rule_count} 条匹配规则。`, `Updated ${result.updated_count} transactions and ${result.updated_rule_count} matching rules.`)
        : t(`已修改 ${result.updated_count} 条流水中的交易对手名称。`, `Updated counterparty names in ${result.updated_count} transactions.`));
      onClose?.();
    } catch (error) {
      if (mounted.current && sequence === previewRequestSequence.current) setMessage(errorMessage(error));
    } finally {
      if (mounted.current && sequence === previewRequestSequence.current) { setLoading(false); setCommitting(false); }
    }
  };

  return <div className="asset-track-counterparty-rename-content" data-asset-track-busy={committing}>
    <p>{t(`当前交易对手：${group.product || "（空）"}。选择需要修改的流水，再填写新的交易对手名称。`, `Current counterparty: ${group.product || "(empty)"}. Select transactions to edit, then enter the new counterparty name.`)}</p>
    {message && <p className="asset-track-rule-history-message" role="status">{message}</p>}
    <div className="asset-track-rule-history-selection-actions">
      <button type="button" disabled={loading || !visibleRows.length} onClick={toggleAll}>
        {allSelected ? t("取消全选流水", "Deselect all transactions") : t("全选流水", "Select all transactions")}
      </button>
      <span className="asset-track-selected-count" role="status">{t(`已选择 ${selectedRows.length} 条流水`, `${selectedRows.length} transactions selected`)}</span>
    </div>
    <div className="asset-track-table-scroll asset-track-product-rename-scroll">
      {!rows ? null : !visibleRows.length
        ? <p className="asset-track-rule-history-empty">{t("没有找到当前交易对手的流水。", "No transactions found for this counterparty.")}</p>
        : <table className="asset-track-product-rename-table"><thead><tr>
          <StaticTableHeader label={t("选择", "Select")} className="asset-track-checkbox-heading" />
          <StaticTableHeader label={t("日期", "Date")} className="asset-track-date-column" />
          <StaticTableHeader label={t("交易对手", "Counterparty")} />
          <StaticTableHeader label={t("商品", "Item")} />
          <StaticTableHeader label={t("分类", "Category")} />
          <StaticTableHeader label={t("金额", "Amount")} className="asset-track-amount-column" />
        </tr></thead><tbody>{visibleRows.map((row) => <tr key={row.id}>
          <td><input className="asset-track-selection-checkbox" type="checkbox" disabled={loading} checked={selectedIds.has(row.id)} onChange={() => toggleRow(row.id)} aria-label={t(`选择 ${row.transaction_date} 的流水`, `Select transaction on ${row.transaction_date}`)} /></td>
          <td className="asset-track-date-cell">{row.transaction_date}</td>
          <td>{row.counterparty || t("（空）", "(empty)")}</td>
          <td>{row.product || t("（空商品）", "(empty item)")}</td>
          <td>{row.category || t("未分类", "Uncategorized")}</td>
          <td className="asset-track-amount-cell">{money(row.amount, row.type)}</td>
        </tr>)}</tbody></table>}
    </div>
    {preview?.rule_impact && <HistoryRenameRuleImpact impact={preview.rule_impact} checked={syncRules}
      disabled={loading} onChange={setSyncRules} />}
    <div className="asset-track-product-rename-form">
      <label>{t("修改为交易对手名称", "Change to counterparty name")}
        <input value={targetCounterparty} disabled={loading} onChange={(event) => { previewRequestSequence.current += 1; setTargetCounterparty(event.target.value); setPreview(null); setLoading(false); }} />
      </label>
      <button type="button" className="mod-cta" disabled={loading || !selectedRows.length} onClick={() => void previewRename()}>{t("修改交易对手", "Edit counterparty")}</button>
      {preview && <button type="button" className="mod-warning" disabled={loading} onClick={() => void applyRename()}>{t(`确认修改 ${preview.transaction_count} 条`, `Confirm ${preview.transaction_count} edits`)}</button>}
      {onClose && <button type="button" disabled={loading} onClick={onClose}>{t("关闭", "Close")}</button>}
    </div>
  </div>;
}

export class CounterpartyRenameModal extends ManagedModal {
  private root: Root | null = null;

  constructor(private readonly options: CounterpartyRenameModalOptions) {
    super(options.app);
  }

  onOpen(): void {
    this.installInteraction();
    this.setTitle(t("编辑交易对手", "Edit counterparty"));
    this.modalEl.addClass("asset-track-native-modal", "asset-track-product-rename-modal");
    const hostWindow = this.app.workspace.containerEl.ownerDocument.defaultView;
    if (!hostWindow) return;
    this.root = createRoot(this.contentEl);
    this.root.render(createElement(CounterpartyRenameContent, {
      api: this.options.api,
      group: this.options.group,
      hostWindow,
      onSaved: this.options.onSaved,
      onDataChanged: this.options.onDataChanged,
      onClose: () => this.completeClose()
    }));
  }

  onClose(): void {
    super.onClose();
    this.root?.unmount();
    this.root = null;
    this.contentEl.empty();
  }
}
