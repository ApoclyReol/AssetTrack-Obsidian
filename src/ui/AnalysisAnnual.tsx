import { useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { AnalysisTrendRow, AnnualOverview, TransactionAnalysisDrilldown } from "../types/analysis";
import { t } from "../i18n";
import { money } from "../domain/moneyFormat";
import { sum } from "../domain/money";
import { SpendingAnalysis } from "./AnalysisDimensions";
import {
  axis, Cards, Empty, INFLOW, OUTFLOW, percent, SavingsBarShape, tooltipMoney, tooltipPercent, type LoadState
} from "./AnalysisPrimitives";

type AnnualTab = "spending" | "income" | "flow" | "savings";
type TrendPeriod = "year" | "rolling" | "history";

export function AnnualAnalysis({ year, state, onOpenTransactions, onOpenFixedAssets }: {
  year: string;
  state: LoadState<AnnualOverview>;
  onOpenTransactions?: (drilldown: TransactionAnalysisDrilldown) => void;
  onOpenFixedAssets?: (month: string) => void;
}) {
  const [tab, setTab] = useState<AnnualTab>("spending");
  const [range, setRange] = useState<TrendPeriod>("year");
  if (state.kind === "loading") return <Empty text={t("正在加载年度分析…", "Loading annual analysis…")} />;
  if (state.kind === "error") return <Empty text={state.message} />;
  const data = state.data;
  const latest = data.latest;
  if (!latest) return <Empty text={t(`${year} 暂无数据。`, `No data is available for ${year}.`)} />;

  const purchases = data.fixed_assets.filter((asset) => asset.purchase_date?.startsWith(year));
  const disposals = data.fixed_assets.filter((asset) => asset.first_disposed_month?.startsWith(year));
  const purchaseTotal = money(sum(purchases.map((asset) => asset.purchase_price)));
  const history = range === "history";
  const months = range === "rolling" ? data.rolling_rows : data.rows;
  const rows: AnalysisTrendRow[] = history
    ? data.quarterly_trend ?? []
    : months.map((row) => ({ ...row, period: row.month }));
  const bounds = history ? data.history_months : [rows[0]?.period, rows.at(-1)?.period];
  const period = bounds?.every(Boolean) ? bounds.join(" – ") : "";
  const savings = tab === "savings";
  const tabs = { spending: t("消费分析", "Spending analysis"), income: t("收入分析", "Income analysis"), flow: t("收支趋势", "Income and expense"), savings: t("储蓄率", "Savings rate") };
  const ranges = { year: t("所选年", "Selected year"), rolling: t("近 12 个有数据月", "Latest 12 recorded months"), history: t("全历史", "All history") };
  return <>
    <Cards items={[
      { label: t("年度收入", "Annual income"), value: money(data.metrics.total_income), tone: "inflow" },
      { label: t("年度净支出", "Annual net expense"), value: money(data.metrics.total_expense), tone: "outflow" },
      { label: t("年度储蓄率", "Annual savings rate"), value: data.metrics.savings_rate === null ? "—" : percent(data.metrics.savings_rate),
        hint: t(`储蓄 ${money(data.metrics.savings)}`, `Savings ${money(data.metrics.savings)}`) },
      { label: t("期末市场净资产", "Closing market net assets"), value: money(latest.market_net_assets),
        hint: t(`${latest.month} 月末 · 现金 ${money(latest.cash)} · 借款余额 ${money(latest.debt)}`,
          `${latest.month} close · Cash ${money(latest.cash)} · Debt balance ${money(latest.debt)}`) },
      { label: t("期末总资产", "Closing total assets"), value: money(latest.total_assets),
        hint: t(`${latest.month} 月末 · 理财本金 ${money(latest.principal)} · 持仓 ${money(latest.inv_position)}`,
          `${latest.month} close · Principal ${money(latest.principal)} · Position ${money(latest.inv_position)}`) },
      { label: t("固定资产", "Fixed assets"), value: t(`购入 ${purchases.length} 项`, `${purchases.length} purchased`),
        hint: t(`购入额 ${purchaseTotal} · 首次记录处置 ${disposals.length} 项`, `Purchases ${purchaseTotal} · ${disposals.length} first recorded disposals`),
        action: onOpenFixedAssets ? { label: t("查看台账", "Open register"), run: () => onOpenFixedAssets(latest.month) } : undefined }
    ]} />
    <nav className="asset-track-analysis-tabs asset-track-analysis-page-tabs" aria-label={t("年度分析内容", "Annual analysis view")}>
      {(Object.keys(tabs) as AnnualTab[]).map((value) => (
        <button key={value} type="button" aria-pressed={tab === value} onClick={() => setTab(value)}>{tabs[value]}</button>
      ))}
    </nav>
    <div className="asset-track-analysis-tab-body" hidden={tab !== "spending"}>
      <SpendingAnalysis comparison={data.spending_comparison} months={data.months} annual onOpenTransactions={onOpenTransactions} />
    </div>
    {tab === "income" && <SpendingAnalysis flow="income" comparison={data.income_comparison}
      months={data.months} annual onOpenTransactions={onOpenTransactions} />}
    {(tab === "flow" || savings) && <section className="asset-track-analysis-workspace">
      <header className="asset-track-analysis-workspace-heading">
        <div><h3>{tabs[tab]}</h3><small>{period} · {history
          ? t("按季度汇总，仅统计有数据的月份", "By quarter, recorded months only")
          : t(`${rows.length} 个有数据月`, `${rows.length} recorded months`)}</small></div>
        <nav className="asset-track-analysis-tabs" aria-label={t("趋势范围", "Trend range")}>
          {(Object.keys(ranges) as TrendPeriod[]).map((value) => (
            <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}>{ranges[value]}</button>
          ))}
        </nav>
      </header>
      <div className="asset-track-analysis-trend-chart">
        {rows.length && (!savings || rows.some((row) => row.savings_rate !== null)) ? (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={rows} margin={{ top: 12, right: 18, bottom: 8, left: 3 }}>
              <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
              <XAxis dataKey="period" />
              <YAxis tickFormatter={savings ? (value) => `${value}%` : axis} />
              <Tooltip formatter={savings ? tooltipPercent : tooltipMoney} />
              <ReferenceLine y={0} stroke="var(--text-muted)" />
              {savings ? <Bar dataKey="savings_rate" name={tabs.savings} shape={SavingsBarShape} /> : <>
                <Legend />
                <Bar dataKey="total_income" name={t("收入", "Income")} fill={INFLOW} />
                <Bar dataKey="total_expense" name={t("净支出", "Net expense")} fill={OUTFLOW} />
              </>}
            </ComposedChart>
          </ResponsiveContainer>
        ) : <Empty text={t("这个范围内暂无可显示的数据。", "No data is available for this range.")} />}
      </div>
    </section>}
  </>;
}
