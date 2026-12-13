import { useState } from "react";
import type { MonthOverview } from "../types/month";
import type { TransactionAnalysisDrilldown } from "../types/analysis";
import { businessLabel, t } from "../i18n";
import { money } from "../domain/moneyFormat";
import { reconciliationStatus, reconciliationTone } from "./analysisModel";
import { Cards, Empty, percent, signed, type LoadState } from "./AnalysisPrimitives";
import { SpendingAnalysis } from "./AnalysisDimensions";

export function MonthlyAnalysis({ month, state, reconciliationTolerance, onOpenTransactions }: {
  month: string;
  state: LoadState<MonthOverview>;
  reconciliationTolerance: number;
  onOpenTransactions?: (drilldown?: TransactionAnalysisDrilldown) => void;
}) {
  const [tab, setTab] = useState<"spending" | "income">("spending");
  if (state.kind === "loading") return <Empty text={t("正在加载月度分析…", "Loading monthly analysis…")} />;
  if (state.kind === "error") return <Empty text={state.message} />;
  const overview = state.data;
  const metrics = overview.metrics;
  if (!overview.available || !metrics) return <section className="asset-track-analysis-integrity is-warning" role="status">
    <h3>{t("暂无可分析数据", "No data available for analysis")}</h3>
    <p>{t("请先保存该月的流水和资产数据。", "Save this month’s transactions and asset balances first.")}</p>
    {onOpenTransactions && <button type="button" onClick={() => onOpenTransactions()}>{t("返回当前月流水", "Return to this month’s transactions")}</button>}
  </section>;
  const discrepancy = overview.reconciliation?.discrepancy ?? null;
  const status = reconciliationStatus(discrepancy, reconciliationTolerance);
  const investment = overview.investment;
  return <div className="asset-track-monthly-preview">
    <section className="asset-track-monthly-overview" aria-label={t("本月结算", "Monthly settlement")}>
      <h3>{t("本月结算", "Monthly settlement")}</h3>
      <Cards items={[
        { label: t("收入", "Income"), value: money(metrics.total_income), tone: "inflow" },
        { label: t("净支出", "Net expense"), value: money(metrics.total_expense), tone: "outflow" },
        { label: t("储蓄率", "Savings rate"), value: metrics.savings_rate === null ? "—" : percent(metrics.savings_rate),
          hint: t(`储蓄 ${money(metrics.surplus)}`, `Savings ${money(metrics.surplus)}`) },
        { label: t("对账状态", "Reconciliation"), value: status ? businessLabel(status) : t("不可比较", "Unavailable"),
          hint: discrepancy === null ? overview.reconciliation?.explanation?.summary : t(`差额 ${money(discrepancy)}`, `Difference ${money(discrepancy)}`),
          tone: reconciliationTone(discrepancy, reconciliationTolerance) },
      ]} />
    </section>
    <section className="asset-track-monthly-assets" aria-label={t("资产快照", "Asset snapshot")}>
      <h3>{t("资产快照", "Asset snapshot")}</h3>
      <Cards items={[
        { label: t("市场净资产", "Market net assets"), value: money(metrics.market_net_assets),
          hint: t(`总资产 ${money(metrics.total_assets)} · 现金 ${money(overview.cash_total)} · 环比 ${signed(metrics.asset_delta, money)}`,
            `Total assets ${money(metrics.total_assets)} · Cash ${money(overview.cash_total)} · Change ${signed(metrics.asset_delta, money)}`),
          title: overview.cash_accounts?.map((account) => `${account.account} ${money(account.balance)}`).join("\n") },
        { label: t("理财市值", "Investment market value"), value: money(investment?.market_value),
          hint: investment ? t(
            `本金 ${money(investment.principal)} · 账户现金 ${money(investment.cash_balance)} · 组合月收益 ${signed(investment.comparison.amount_delta, money)}`,
            `Principal ${money(investment.principal)} · Account cash ${money(investment.cash_balance)} · Monthly gain ${signed(investment.comparison.amount_delta, money)}`
          ) : undefined,
          title: overview.investment_accounts?.map((account) => t(
            `${account.name} · 本金 ${money(account.principal)} · 市值 ${money(account.market_value)} · 现金 ${money(account.cash_balance)}`,
            `${account.name} · Principal ${money(account.principal)} · Market value ${money(account.market_value)} · Cash ${money(account.cash_balance)}`
          )).join("\n") }
      ]} />
    </section>
    <nav className="asset-track-analysis-tabs asset-track-analysis-page-tabs" aria-label={t("月度分析内容", "Monthly analysis view")}>
      <button type="button" aria-pressed={tab === "spending"} onClick={() => setTab("spending")}>{t("消费分析", "Spending analysis")}</button>
      <button type="button" aria-pressed={tab === "income"} onClick={() => setTab("income")}>{t("收入分析", "Income analysis")}</button>
    </nav>
    {tab === "income"
      ? <SpendingAnalysis key="income" flow="income" comparison={overview.income_comparison} months={[month]} onOpenTransactions={onOpenTransactions} />
      : <SpendingAnalysis key="spending" comparison={overview.spending_comparison} months={[month]} onOpenTransactions={onOpenTransactions} />}
  </div>;
}
