import type { App } from "obsidian";
import { Fragment, useState } from "react";
import { money } from "../../domain/moneyFormat";
import { ruleCategoryType } from "../../domain/rules";
import { transactionProjectKey } from "../../domain/transactionLabels";
import { transactionTab } from "../../domain/transactionOperations";
import { businessLabel, t } from "../../i18n";
import type { TransactionAnalysisDrilldown } from "../../types/analysis";
import type { CategoryDefinition, TagDefinition } from "../../types/configuration";
import type { TransactionBusinessTab } from "../../types/operations";
import type { Transaction, TransactionEdit, TransactionProjectEdit } from "../../types/transactions";
import { EmptyState, Section, SortButton, sortRows, type SortState } from "../editorPrimitives";
import { StaticTableHeader } from "../TablePrimitives";
import { groupTransactions } from "../transactionGrouping";
import { LedgerInlineField, type LedgerField } from "./LedgerInlineField";
import { LedgerRecordModal } from "./LedgerRecordModal";
import { TransactionRecordForm } from "./TransactionRecordForm";

const BUSINESS_TABS = [
  { value: "outgoing", label: () => t("出账", "Outgoing") },
  { value: "incoming", label: () => t("入账", "Incoming") },
  { value: "investment", label: () => t("理财", "Investment") }
] as const;

export function TransactionBusinessTabs({ tab, onChange }: {
  tab: TransactionBusinessTab; onChange: (tab: TransactionBusinessTab) => void;
}) {
  return <div className="asset-track-transaction-business-tabs" role="tablist"
    aria-label={t("流水业务类型", "Transaction business type")}>
    {BUSINESS_TABS.map(item => <button key={item.value} type="button" role="tab"
      aria-selected={tab === item.value} className={tab === item.value ? "is-active" : ""}
      onClick={() => onChange(item.value)}>{item.label()}</button>)}
  </div>;
}

function matchesFilter(row: Transaction, drilldown: TransactionAnalysisDrilldown, categories: CategoryDefinition[]): boolean {
  if (drilldown.dimension === "tag") return row.tag_keys?.includes(drilldown.key) ?? false;
  if (drilldown.dimension === "category") return row.category_key === drilldown.key || row.category === drilldown.key;
  const category = categories.find(item => item.category_key === row.category_key)
    ?? categories.find(item => item.name === row.category);
  return category?.attribute_keys?.includes(drilldown.key) ?? false;
}

export function openTransactionRecord({ app, month, tab, row, categories, tags, onEdit, onRemember }: {
  app: App; month: string; tab: TransactionBusinessTab; row?: Transaction; categories: CategoryDefinition[];
  tags: TagDefinition[]; onEdit: (edit: TransactionEdit) => Promise<void>; onRemember: (row: Transaction) => void;
}): void {
  const title = row ? t("编辑流水", "Edit transaction") : t("新增单笔", "Add transaction");
  new LedgerRecordModal(app, title, (close) => <TransactionRecordForm
    month={month} tab={tab} row={row} categories={categories} tags={tags}
    onEdit={onEdit} onClose={close} onRemember={onRemember}
  />).open();
}

export function TransactionLedger({ rows, categories, tags, tab, onTabChange, drilldown, onClearDrilldown,
  onTags, onDelete, onRule, onSaveRecord, onSaveProject, onSource, orphanedSources, disabled, editingBlocked = disabled }: {
  rows: Transaction[]; categories: CategoryDefinition[]; tags: TagDefinition[];
  tab: TransactionBusinessTab; onTabChange?: (tab: TransactionBusinessTab) => void;
  drilldown?: TransactionAnalysisDrilldown | null; onClearDrilldown?: () => void;
  onTags?: (row: Transaction) => void;
  onDelete?: (row: Transaction) => void;
  onRule?: (row: Transaction) => void;
  onSaveRecord?: (row: Transaction) => Promise<void>;
  onSaveProject?: (edit: TransactionProjectEdit) => Promise<void>;
  editingBlocked?: boolean;
  onSource: (id: number) => void; disabled: boolean;
  orphanedSources?: Array<{ id: number; filename: string }>;
}) {
  const [onlyUnclassified, setOnlyUnclassified] = useState<TransactionBusinessTab | null>(null);
  const [expanded, setExpanded] = useState<{ key: string; id?: number } | null>(null);
  const [summarySort, setSummarySort] = useState<SortState>({ key: "count", direction: "desc" });
  const [detailSort, setDetailSort] = useState<SortState>({ key: "transaction_date", direction: "desc" });
  const pending = (row: Transaction) => Boolean(ruleCategoryType(row.type)) && !row.category_key && !row.category;
  const active = rows.filter(row => transactionTab(row.type) === tab
    && (!drilldown || matchesFilter(row, drilldown, categories)));
  const unclassified = active.filter(pending).length;
  const filtering = unclassified > 0 && onlyUnclassified === tab;
  const visible = filtering ? active.filter(pending) : active;
  const groups = sortRows(groupTransactions(visible, "product", undefined, [], true), summarySort, (group, field) =>
    field === "category" ? group.categories[0] ?? "" : group[field as "type" | "label" | "count" | "amount"]
  ).map(({ row }) => row);
  const tagNames = new Map(tags.map(item => [item.tag_key, item.name]));
  const title = (row: Transaction) => row.product || row.counterparty || businessLabel(row.type);

  const categoryName = (row: Transaction) => row.category || (pending(row) ? t("待分类", "Uncategorized") : "—");
  const detailHeader = (field: string, label: string, numeric = false) =>
    <th scope="col" className={numeric ? "asset-track-ledger-number" : undefined}>
      <SortButton field={field} label={label} sort={detailSort} onSort={setDetailSort} />
    </th>;
  const actionsHeader = <StaticTableHeader label={t("操作", "Actions")} className="asset-track-ledger-actions-head" />;
  const fullCounts = new Map<string, number>();
  if (drilldown) rows.forEach((row, index) => {
    const key = transactionProjectKey(row, index);
    fullCounts.set(key, (fullCounts.get(key) ?? 0) + 1);
  });
  const categoryOptions = (row: Transaction) => categories.filter(item =>
    item.transaction_type === ruleCategoryType(row.type) && (item.is_active || item.category_key === row.category_key));
  const editable = (row: Transaction, field: LedgerField, label: string, subdued = false) => {
    const value = String(row[field] ?? "");
    const save = onSaveRecord && row.id !== undefined ? (next: string) => {
      const category = field === "category_key" ? categories.find(item => item.category_key === next) : undefined;
      return onSaveRecord(field === "category_key" ? {
        ...row, category_key: category?.category_key ?? null, category: category?.name ?? ""
      } : { ...row, [field]: field === "amount" ? Number(next) : next });
    } : undefined;
    const shown = !save && field === "category_key" ? categoryName(row) : !save && field === "amount" ? money(row.amount) : value;
    return <LedgerInlineField value={shown} label={label}
      options={save && field === "category_key" ? categoryOptions(row) : undefined}
      type={field === "transaction_date" ? "date" : field === "amount" ? "number" : "text"}
      month={row.transaction_date.slice(0, 7)} disabled={editingBlocked} subdued={subdued}
      placeholder={field === "category_key" ? t("待分类", "Uncategorized") : "—"} onSave={save} />;
  };

  return <Section className="asset-track-scroll-panel asset-track-ledger-panel">
    <div className="asset-track-ledger-toolbar">
      <h3>{t("项目汇总", "Project summary")}</h3>
      {onTabChange && <TransactionBusinessTabs tab={tab} onChange={onTabChange} />}
      <div className="asset-track-ledger-filter">
        <small>{t(`${visible.length} 笔流水`, `${visible.length} transactions`)}</small>
        {unclassified > 0 && <button type="button" aria-pressed={filtering} className={filtering ? "is-active" : ""}
          onClick={() => { setExpanded(null); setOnlyUnclassified(filtering ? null : tab); }}>
          {t(`待分类 ${unclassified}`, `Uncategorized ${unclassified}`)}
        </button>}
      </div>
    </div>
    {drilldown && <div className="asset-track-ledger-toolbar"><span>{t(`已筛选：${drilldown.label}`, `Filtered: ${drilldown.label}`)}</span>
      {onClearDrilldown && <button type="button" onClick={onClearDrilldown}>{t("清除", "Clear")}</button>}
    </div>}
    {groups.length ? <div className="asset-track-table-scroll asset-track-ledger-scroll">
      <table className="asset-track-ledger-table asset-track-ledger-summary" aria-label={t("项目汇总", "Project summary")}>
        <colgroup><col className="ledger-date" /><col /><col className="ledger-count" />
          <col className="ledger-amount" /><col className="ledger-category" /><col className="ledger-actions" /></colgroup>
        <thead><tr>
          {[
            ["type", t("类型", "Type")], ["label", t("项目", "Project")], ["count", t("出现次数", "Occurrences")],
            ["amount", t("总金额", "Total amount")], ["category", t("分类", "Category")]
          ].map(([field, label]) => <th scope="col" key={field}
            className={field === "count" || field === "amount" ? "asset-track-ledger-number" : undefined}>
            <SortButton field={field} label={label} sort={summarySort} onSort={setSummarySort} />
          </th>)}
          {actionsHeader}
        </tr></thead>
        <tbody>{groups.map(group => {
          const details = group.indexes.map(index => visible[index]);
          const first = details[0];
          const isOpen = expanded?.id !== undefined ? group.transactionKeys.includes(expanded.id) : expanded?.key === group.key;
          const name = group.label || title(first);
          const fullCount = fullCounts.get(group.key) ?? group.count;
          const saveProject = onSaveProject && first.id !== undefined
            ? (field: TransactionProjectEdit["field"], value: string) => onSaveProject({ action: "edit-project", id: first.id!, field, value })
            : undefined;
          const toggle = () => setExpanded(isOpen ? null : { key: group.key, id: first.id });
          return <Fragment key={group.key}>
            <tr className={isOpen ? "is-open" : undefined}>
              <td className="asset-track-ledger-type">{businessLabel(group.type)}</td>
              <td>
                <LedgerInlineField value={name} label={t(`项目 ${name}`, `Project ${name}`)} disabled={editingBlocked}
                  required onSave={saveProject ? value => saveProject("project", value) : undefined} />
              </td>
              <td className="asset-track-ledger-number">
                {group.count}{fullCount > group.count && <small className="asset-track-ledger-full-count">
                  {t(` / 共 ${fullCount} 笔`, ` / ${fullCount} total`)}
                </small>}
              </td>
              <td className="asset-track-ledger-number">{money(group.amount)}</td>
              <td className={pending(first) ? "asset-track-ledger-uncategorized" : undefined}>
                {saveProject && ruleCategoryType(first.type) ? <LedgerInlineField value={first.category_key ?? ""}
                  label={t(`${name}的项目分类`, `Project category for ${name}`)} options={categoryOptions(first)}
                  disabled={editingBlocked} placeholder={t("待分类", "Uncategorized")}
                  onSave={value => saveProject("category", value)} /> : categoryName(first)}
              </td>
              <td className="asset-track-ledger-action-cell">
                <button type="button" aria-expanded={isOpen} onClick={toggle}>
                  {isOpen ? t("收起", "Collapse") : t("展开逐笔", "Expand entries")}
                </button>
              </td>
            </tr>
            {isOpen && <tr className="asset-track-ledger-details"><td colSpan={6}>
              <table className="asset-track-ledger-table asset-track-ledger-detail-table"
                aria-label={t(`${name}逐笔流水`, `${name} transactions`)}>
                <colgroup><col className="ledger-date" /><col className="ledger-counterparty" /><col />
                  <col className="ledger-amount" /><col className="ledger-category" /><col className="ledger-actions" /></colgroup>
                <thead><tr>
                  {detailHeader("transaction_date", t("日期", "Date"))}
                  {detailHeader("counterparty", t("交易对方", "Counterparty"))}
                  {detailHeader("product", t("商品", "Item"))}
                  {detailHeader("amount", t("金额", "Amount"), true)}
                  {detailHeader("category", t("分类", "Category"))}
                  {actionsHeader}
                </tr></thead>
                <tbody>{sortRows(details, detailSort, (row, field) => row[field as keyof Transaction])
                  .map(({ row, originalIndex }) => {
                    const type = ruleCategoryType(row.type);
                    return <tr key={row.id ?? row.client_id ?? originalIndex}>
                      <td>{editable(row, "transaction_date", t("日期", "Date"))}</td>
                      <td>{editable(row, "counterparty", t("交易对方", "Counterparty"))}</td>
                      <td><div className="asset-track-ledger-product">
                        {editable(row, "product", t("商品", "Item"), row.product === name)}
                        {(row.tag_keys ?? []).map(key => <span key={key} className="asset-track-ledger-tag">{tagNames.get(key) ?? key}</span>)}
                        {row.import_id && <button className="asset-track-ledger-source" type="button" onClick={() => onSource(row.import_id!)}
                          aria-label={row.source_row ? t(`原账单 · 第 ${row.source_row} 行`, `Source · row ${row.source_row}`) : undefined}
                          title={row.source || `#${row.source_row ?? ""}`}>{t("原账单", "Source statement")}</button>}
                      </div></td>
                      <td className="asset-track-ledger-number">{editable(row, "amount", t("金额", "Amount"))}</td>
                      <td className={pending(row) ? "asset-track-ledger-uncategorized" : undefined}>
                        {type ? editable(row, "category_key", t("分类", "Category")) : "—"}
                      </td>
                      <td>{row.id !== undefined && <div className="asset-track-ledger-detail-actions">
                        {onTags && <button type="button" disabled={disabled}
                          onClick={() => onTags(row)}>{t("标签", "Tags")}</button>}
                        {onDelete && <button type="button" disabled={disabled}
                          onClick={() => onDelete(row)}>{t("删除", "Delete")}</button>}
                        {onRule && type && <button type="button" disabled={disabled}
                          onClick={() => onRule(row)}>{t("规则", "Rule")}</button>}
                      </div>}</td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </td></tr>}
          </Fragment>;
        })}</tbody>
      </table>
    </div> : <EmptyState text={t("当前没有流水。", "There are no transactions here.")} />}
    {Boolean(orphanedSources?.length) && <details className="asset-track-ledger-archives">
      <summary>{t("原账单归档", "Archived statements")}</summary>
      <ul>{orphanedSources?.map(file => <li key={file.id}>
        <button type="button" onClick={() => onSource(file.id)}>{file.filename}</button>
      </li>)}</ul>
    </details>}
  </Section>;
}
