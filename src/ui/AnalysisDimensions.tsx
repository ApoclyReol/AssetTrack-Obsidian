import { useState } from "react";
import { Bar, Rectangle, Pie, PieChart, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine, type BarShapeProps, type YAxisTickContentProps } from "recharts";
import type { IncomeComparison, SpendingComparison, TransactionAnalysisDrilldown } from "../types/analysis";
import { roundHalfEven } from "../domain/money";
import { money } from "../domain/moneyFormat";
import { t } from "../i18n";
import { axis, Empty, INFLOW, OUTFLOW, percent, PIE_COLORS, signed, tooltipMoney } from "./AnalysisPrimitives";

type Dimension = TransactionAnalysisDrilldown["dimension"];
type SortKey = "name" | "amount" | "previous" | "delta" | "share";

function DifferenceLabel({ x, y, payload }: YAxisTickContentProps) {
  const name = String(payload.value);
  const units = Array.from(name).reduce((width, char) => width + (/^[ -~]$/u.test(char) ? 0.58 : 1), 0);
  const fontSize = units * 11 <= 118 ? 11 : 10;
  return <text x={x} y={y} fill="var(--text-muted)" fontSize={fontSize} textAnchor="end" dominantBaseline="central"
    textLength={units * fontSize > 118 ? 118 : undefined} lengthAdjust="spacingAndGlyphs">
    {name}
  </text>;
}

export function SpendingAnalysis({ flow, comparison, months, annual = false, onOpenTransactions }: {
  months: string[];
  annual?: boolean;
  onOpenTransactions?: (drilldown: TransactionAnalysisDrilldown) => void;
} & (
  | { flow?: "spending"; comparison: SpendingComparison | undefined }
  | { flow: "income"; comparison: IncomeComparison | undefined }
)) {
  const [dimension, setDimension] = useState<Dimension>("category");
  const [visual, setVisual] = useState<"share" | "difference">("share");
  const [sort, setSort] = useState<{ key: SortKey; ascending: boolean }>({ key: "delta", ascending: false });
  const income = flow === "income";
  const dimensionKey = income ? "category" : dimension;
  const labels = {
    category: income ? t("收入分类", "Income categories") : t("分类", "Categories"), attribute: t("属性", "Attributes"), tag: t("标签", "Tags")
  };
  const current = (flow === "income" ? comparison?.current : comparison?.current[dimension]) ?? [];
  const previous = (flow === "income" ? comparison?.previous : comparison?.previous?.[dimension]) ?? [];
  const comparable = comparison?.previous != null;
  const sortKey = sort.key === "delta" && !comparable ? "amount" : sort.key;
  const totalPositive = current.reduce((total, row) => total + Math.max(0, row.amount), 0);
  const currentByKey = new Map(current.map((row) => [row.key, row]));
  const previousByKey = new Map(previous.map((row) => [row.key, row]));
  const rows = [...new Set([...currentByKey.keys(), ...previousByKey.keys()])].map((key, index) => {
    const amount = currentByKey.get(key)?.amount ?? 0;
    const baseline = previousByKey.get(key)?.amount ?? 0;
    return {
      key, name: (currentByKey.get(key)?.label ?? previousByKey.get(key)?.label) || (income ? t("未分类收入", "Uncategorized income") : t("未分类支出", "Uncategorized expenses")),
      amount, previous: baseline, delta: roundHalfEven(amount - baseline),
      share: totalPositive > 0 ? Math.max(0, amount) / totalPositive * 100 : 0,
      fill: PIE_COLORS[index % PIE_COLORS.length], hasCurrent: currentByKey.has(key)
    };
  }).sort((left, right) => {
    const difference = sortKey === "name" ? left.name.localeCompare(right.name)
      : sortKey === "delta" ? Math.abs(left.delta) - Math.abs(right.delta) : left[sortKey] - right[sortKey];
    return difference * (sort.ascending ? 1 : -1) || left.name.localeCompare(right.name);
  });
  const fields: Array<[SortKey, string]> = [
    ["name", labels[dimensionKey]], ["amount", annual ? t("本年", "This year") : t("本月", "This month")],
    ["previous", annual ? t("上年同期", "Prior year") : t("上月", "Last month")],
    ["delta", t("差额", "Change")], ["share", t("占比", "Share")]
  ];
  const previousMonths = comparison?.previousMonths ?? [];
  const period = (values: string[]) => values.length > 1 ? `${values[0]} – ${values.at(-1)}` : values[0];
  const comparisonDetails = annual
    ? t(
      `${months.length} 个有数据月 · ${comparable ? `上年同期 ${period(previousMonths)}（${previousMonths.length} 个月）` : "上年同期无数据"}`,
      `${months.length} months recorded · ${comparable ? `Prior period ${period(previousMonths)} (${previousMonths.length} months)` : "No prior-period data"}`
    )
    : comparable ? t(`与 ${previousMonths[0]} 对比`, `Compared with ${previousMonths[0]}`) : t("上个自然月无数据", "No data for the previous calendar month");
  const positiveRows = rows.filter((row) => row.amount > 0);
  const shareNote = income ? t("占比按本期收入总额计算。", "Shares use total income for this period.") : dimension === "category"
    ? t("占比按正向净支出计算，负值保留在表格中。", "Shares use positive net spending. Negative amounts remain in the table.")
    : t("占比按本视图正向金额计算，同一笔流水可能计入多项。", "Shares use positive amounts in this view. A transaction can count in multiple groups.");
  return (
    <section className="asset-track-analysis-workspace">
      <header className="asset-track-analysis-workspace-heading">
        <div><h3>{income ? t("收入分析", "Income analysis") : t("消费分析", "Spending analysis")}</h3><small>{comparisonDetails}</small></div>
        {!income && <nav className="asset-track-analysis-tabs" aria-label={t("消费维度", "Spending dimension")}>
          {(Object.keys(labels) as Dimension[]).map((value) => (
            <button key={value} type="button" aria-pressed={dimension === value} onClick={() => setDimension(value)}>{labels[value]}</button>
          ))}
        </nav>}
      </header>
      <div className="asset-track-analysis-split">
        <div className="asset-track-table-scroll asset-track-ledger-scroll asset-track-analysis-spending-scroll">
          {rows.length ? <table className="asset-track-ledger-table asset-track-ledger-summary asset-track-analysis-spending-table">
            <thead><tr>{fields.map(([key, label]) => {
              const active = sortKey === key;
              return <th key={key} scope="col" aria-sort={active ? (sort.ascending ? "ascending" : "descending") : undefined}>
                <button type="button" className="asset-track-sort" aria-pressed={active} disabled={!comparable && (key === "previous" || key === "delta")}
                  title={key === "delta" ? t("按差额绝对值排序", "Sort by magnitude") : undefined}
                  onClick={() => setSort({ key, ascending: active ? !sort.ascending : key === "name" })}>
                  {label}{active ? (sort.ascending ? " ↑" : " ↓") : ""}
                </button>
              </th>;
            })}</tr></thead>
            <tbody>{rows.map((row) => <tr key={row.key}>
              <td>{onOpenTransactions && (row.hasCurrent || comparable) ? <button type="button" onClick={() =>
                onOpenTransactions({ dimension: dimensionKey, flow: income ? "income" : undefined,
                  key: row.key, label: row.name, months: row.hasCurrent ? months : previousMonths })
              }>{row.name} <span aria-hidden="true">›</span></button> : row.name}</td>
              <td className="asset-track-ledger-number">{money(row.amount)}</td>
              <td className="asset-track-ledger-number">{comparable ? money(row.previous) : "—"}</td>
              <td className={`asset-track-ledger-number ${comparable && row.delta !== 0 ? (row.delta > 0 ? "is-increase" : "is-decrease") : ""}`}>
                {comparable ? signed(row.delta, money) : "—"}
              </td>
              <td className="asset-track-ledger-number">{totalPositive > 0 && row.amount >= 0 ? percent(row.share) : "—"}</td>
            </tr>)}</tbody>
          </table> : <Empty text={t("该口径暂无数据。", "No data for this dimension.")} />}
        </div>
        <div className="asset-track-analysis-visual">
          <nav className="asset-track-analysis-tabs" aria-label={income ? t("收入图表", "Income chart") : t("消费图表", "Spending chart")}>
            <button type="button" aria-pressed={visual === "share"} onClick={() => setVisual("share")}>{t("占比", "Share")}</button>
            <button type="button" aria-pressed={visual === "difference"} onClick={() => setVisual("difference")}>{t("差异", "Difference")}</button>
          </nav>
          {visual === "share" && (positiveRows.length ? <>
            <p className="asset-track-analysis-note">{shareNote}</p>
            <ResponsiveContainer width="100%" height={152}>
              <PieChart><Pie data={positiveRows} dataKey="amount" nameKey="name" innerRadius={43} outerRadius={67} />
                <Tooltip formatter={tooltipMoney} /></PieChart>
            </ResponsiveContainer>
            <ul className="asset-track-analysis-pie-legend">{positiveRows.map((row) => <li key={row.key}>
              <i style={{ backgroundColor: row.fill }} /> <span>{row.name}</span><strong>{percent(row.share)}</strong></li>)}</ul>
          </> : <Empty text={t("暂无正向金额可以计算占比。", "No positive amounts for a share chart.")} />)}
          {visual === "difference" && (comparable && rows.length ? <ResponsiveContainer width="100%" height={Math.max(140, rows.length * 25 + 38)}>
            <BarChart layout="vertical" data={rows} margin={{ right: 9, top: 8 }}>
              <XAxis type="number" tickFormatter={axis} /><YAxis type="category" dataKey="name" width={132} interval={0} tick={DifferenceLabel} />
              <Tooltip formatter={tooltipMoney} /><ReferenceLine x={0} stroke="var(--text-muted)" />
              <Bar dataKey="delta" name={income ? t("收入差额", "Income change") : t("净支出差额", "Net spending change")}
                shape={(props: BarShapeProps) => (
                  <Rectangle {...props} fill={(rows[props.originalDataIndex]?.delta ?? 0) < 0 ? OUTFLOW : INFLOW} />
                )} />
            </BarChart>
          </ResponsiveContainer> : <Empty text={t("暂无可比较的差异。", "No comparable changes.")} />)}
        </div>
      </div>
    </section>
  );
}
