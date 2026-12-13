import { Fragment, useEffect, useState } from "react";
import { money } from "../../domain/moneyFormat";
import { normalizeProductKey } from "../../domain/rules";
import { projectNameKey } from "../../domain/transactionLabels";
import type { ProductHistoryTransaction } from "../../types/history";
import type { HistoricalProductStat, HistoryGroupBy } from "../../types/rules";
import { businessLabel, t } from "../../i18n";
import { ActionTableHeader, StaticTableHeader } from "../TablePrimitives";
import { EmptyState } from "../editorPrimitives";
import {
  categoryStatusLabel,
  categorySummary,
  errorMessage,
  healthLabels,
  HistorySortButton,
  ruleCoverageLabel,
  ruleStatusLabel,
  statusStack
} from "./ruleHistoryPrimitives";
import type { HistorySort } from "./ruleHistoryTypes";

export interface ProductHistoryTableProps {
  groups: HistoricalProductStat[];
  sort: HistorySort;
  onSort: (next: HistorySort) => void;
  onOpenDetail: (group: HistoricalProductStat) => void;
  onOpenProductRename?: (group: HistoricalProductStat) => void;
  onOpenCounterpartyRename?: (group: HistoricalProductStat) => void;
  onCreateRule?: (group: HistoricalProductStat) => void;
}

interface ProductGroupTableProps extends ProductHistoryTableProps {
  overview: boolean;
  groupBy?: HistoryGroupBy;
  onOpenProjectRename?: (group: HistoricalProductStat) => void;
  loadEntries?: (group: HistoricalProductStat) => Promise<ProductHistoryTransaction[]>;
}

function ProductGroupTable({
  groups,
  overview,
  sort,
  onSort,
  onOpenDetail,
  onOpenProductRename,
  onOpenCounterpartyRename,
  onCreateRule,
  onOpenProjectRename,
  groupBy = "product",
  loadEntries
}: ProductGroupTableProps) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const project = groupBy === "project";
  const compactProject = overview && project;
  const showRelated = overview && groupBy === "product";
  const columnCount = compactProject ? 5 : 8 + Number(overview) + Number(showRelated);
  const nameHeading = project ? t("项目", "Project")
    : groupBy === "counterparty" ? t("交易对手", "Counterparty")
      : overview ? t("原商品", "Original item") : t("商品", "Item");
  return groups.length === 0
    ? <EmptyState text={overview
      ? groupBy === "counterparty"
        ? t("暂无交易对手记录。", "No counterparty records yet.")
        : project ? t("暂无项目记录。", "No project records yet.") : t("暂无商品记录。", "No item records yet.")
      : t("暂无商品-分类冲突。", "No item-category conflicts.")} />
    : <div className="asset-track-table-scroll asset-track-history-group-scroll"><table className={`asset-track-history-group-table${overview ? " asset-track-history-group-table--overview" : " asset-track-history-group-table--health"}${project ? " asset-track-history-group-table--project" : ""}`}>
      <thead><tr>
        {!compactProject && <><th scope="col" className="asset-track-date-column"><HistorySortButton field="last_date" label={t("最近日期", "Latest date")} sort={sort} onSort={onSort} /></th>
        <th scope="col" className="asset-track-type-column"><HistorySortButton field="transaction_type" label={t("收支", "Type")} sort={sort} onSort={onSort} /></th></>}
        <th scope="col"><HistorySortButton field="product" label={nameHeading} sort={sort} onSort={onSort} /></th>
        <StaticTableHeader label={compactProject ? t("分类", "Category") : t("所属分类", "Category")} className="asset-track-centered-column" />
        {!project && <>
          <StaticTableHeader label={t("所属规则", "Rule")} className="asset-track-centered-column" />
          <StaticTableHeader label={t("健康状态", "Health")} className="asset-track-centered-column" />
        </>}
        <th scope="col" className="asset-track-count-column"><HistorySortButton field="occurrences" label={t("流水数", "Transactions")} sort={sort} onSort={onSort} /></th>
        {overview && <th scope="col" className="asset-track-amount-column"><HistorySortButton field="total_amount"
          label={project ? t("净额", "Net amount") : t("金额", "Amount")} sort={sort} onSort={onSort} /></th>}
        {showRelated && <StaticTableHeader label={t("关联项目", "Related projects")} />}
        <ActionTableHeader />
      </tr></thead>
      <tbody>{groups.map((group) => {
        const health = healthLabels(group).join(" · ");
        const key = `${group.transaction_type}\u0000${group.product_key}`;
        const expanded = key === openKey;
        return <Fragment key={key}><tr>
          {!compactProject && <><td className="asset-track-date-cell">{group.last_date || "—"}</td>
            <td className="asset-track-type-cell">{businessLabel(group.transaction_type)}</td></>}
          <td title={compactProject ? undefined : group.variants.join("、")}>
            {group.product || (project ? t("未设项目", "No project") : groupBy === "counterparty"
              ? t("未填写交易对手", "Counterparty not specified")
              : t("（空商品）", "(empty item)"))}
            {compactProject && <span className="asset-track-project-flow-badge">
              {group.transaction_type === "支出" ? t("净支出", "Net spending") : businessLabel(group.transaction_type)}
            </span>}
          </td>
          <td className="asset-track-centered-cell">{project ? categorySummary(group.category_counts)
            : statusStack(categorySummary(group.category_counts), categoryStatusLabel(group.category_status))}</td>
          {!project && <>
            <td className="asset-track-centered-cell">{statusStack(
              ruleCoverageLabel(group.rule_coverage),
              group.rule_status === "冲突" || group.rule_status === "重复"
                ? ruleStatusLabel(group.rule_status)
                : t(
                    `${group.matched_occurrences}/${group.occurrences} 条流水已覆盖`,
                    `${group.matched_occurrences}/${group.occurrences} transactions covered`
                  )
            )}</td>
            <td className="asset-track-centered-cell">{health}</td>
          </>}
          <td className="asset-track-count-cell">{group.occurrences}</td>
          {overview && <td className="asset-track-amount-cell">{money(group.total_amount, "neutral", 2)}</td>}
          {showRelated && <td>{group.related_items?.slice(0, 2).map((item) => relatedName(item.name, false)).join("、") || "—"}
            {(group.related_items?.length ?? 0) > 2 && t(` 等 ${group.related_items?.length} 项`, ` +${(group.related_items?.length ?? 0) - 2} more`)}</td>}
          <td className="asset-track-actions-cell asset-track-history-action-cell">
            <div className="asset-track-history-actions">
              {project && group.product_key && onOpenProjectRename && <button type="button" onClick={() => onOpenProjectRename(group)}>
                {t("跨月更名／合并", "Rename or merge across months")}
              </button>}
              {onOpenProductRename && <button type="button" onClick={() => onOpenProductRename(group)}>{t("编辑商品", "Edit item")}</button>}
              {onOpenCounterpartyRename && <button type="button" onClick={() => onOpenCounterpartyRename(group)}>{t("编辑交易对手", "Edit counterparty")}</button>}
              {onCreateRule && group.rule_suggestion && group.unmatched_occurrences > 0 && <button type="button" onClick={() => onCreateRule(group)}>{group.rule_coverage === "partial" ? t("补充规则", "Complete rule coverage") : t("创建规则", "Create rule")}</button>}
              {overview && loadEntries && <button type="button" aria-expanded={expanded}
                onClick={() => setOpenKey(expanded ? null : key)}>{expanded ? t("收起", "Collapse") : t("查看流水", "View transactions")}</button>}
              {!project && <button type="button" onClick={() => onOpenDetail(group)}>{t("编辑分类", "Edit category")}</button>}
            </div>
          </td>
        </tr>{expanded && loadEntries && <tr className="asset-track-overview-detail-row"><td colSpan={columnCount}>
          <OverviewEntries group={group} groupBy={groupBy} load={loadEntries} />
        </td></tr>}</Fragment>;
      })}</tbody>
    </table></div>;
}

export function ProductHealthTable(props: ProductHistoryTableProps) {
  return <ProductGroupTable {...props} overview={false} />;
}

export function ProductOverviewTable(props: Omit<ProductGroupTableProps, "overview">) {
  return <ProductGroupTable {...props} overview />;
}

function relatedName(name: string, project: boolean): string {
  return name || (project ? t("（空商品）", "(empty item)") : t("未设项目", "No project"));
}

function OverviewEntries({ group, groupBy, load }: {
  group: HistoricalProductStat;
  groupBy: HistoryGroupBy;
  load: NonNullable<ProductGroupTableProps["loadEntries"]>;
}) {
  const [rows, setRows] = useState<ProductHistoryTransaction[] | null>(null);
  const [message, setMessage] = useState("");
  const [selection, setSelection] = useState<string | null>(null);
  const project = groupBy === "project";
  useEffect(() => {
    let active = true;
    void load(group).then(
      (entries) => { if (active) setRows(entries); },
      (error: unknown) => { if (active) setMessage(errorMessage(error)); }
    );
    return () => { active = false; };
  }, [group, load]);

  if (message) return <p role="alert">{message}</p>;
  if (!rows) return <p role="status">{t("正在读取逐笔流水…", "Loading transactions…")}</p>;
  const visibleRows = selection === null ? rows : rows.filter((row) =>
    (project ? normalizeProductKey(row.product) : projectNameKey(row.project_name)) === selection);
  return <div className="asset-track-overview-detail">
    {project && <p className="asset-track-overview-latest">
      {t("最近日期", "Latest date")}：{group.last_date || "—"}
    </p>}
    {Boolean(group.related_items?.length) && <div className="asset-track-overview-related" role="group"
      aria-label={project ? t("筛选原商品", "Filter original items") : t("筛选项目", "Filter projects")}>
      <button type="button" aria-pressed={selection === null} onClick={() => setSelection(null)}>{t(`全部（${rows.length}）`, `All (${rows.length})`)}</button>
      {group.related_items?.map((item) => <button key={item.key} type="button" aria-pressed={selection === item.key}
        onClick={() => setSelection(item.key)}>{relatedName(item.name, project)} · {item.count}</button>)}
    </div>}
    <div className="asset-track-overview-entry-scroll"><table className="asset-track-history-detail-table"><thead><tr>
      {[t("日期", "Date"), t("收支", "Type"), t("原商品", "Original item"), t("交易对手", "Counterparty"), t("项目", "Project"),
        t("分类", "Category")].map((heading) => <StaticTableHeader key={heading} label={heading} />)}
      <StaticTableHeader label={t("金额", "Amount")} className="asset-track-amount-column" />
    </tr></thead><tbody>{visibleRows.map((row) => <tr key={row.id}>
      <td>{row.transaction_date}</td><td>{businessLabel(row.type)}</td><td>{row.product || "—"}</td>
      <td>{row.counterparty || "—"}</td><td>{row.project_name || t("未设项目", "No project")}</td><td>{row.category || "—"}</td>
      <td className="asset-track-amount-cell">{money(row.type === "代付" && project ? -row.amount : row.amount, "neutral", 2)}</td>
    </tr>)}</tbody></table></div>
    {visibleRows.length === 0 && <p>{t("此范围内没有相关流水。", "No matching transactions in this period.")}</p>}
  </div>;
}
