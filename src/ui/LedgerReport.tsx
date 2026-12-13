import type { App } from "obsidian";
import { useEffect, useMemo, useState } from "react";
import { buildLedgerReport, reportSignedAmount, type ReportGroup } from "../domain/ledgerReport";
import { sum } from "../domain/money";
import { money } from "../domain/moneyFormat";
import { t } from "../i18n";
import type { AnalysisPort } from "../services/ports";
import type { LedgerReportData } from "../types/analysis";
import type { Transaction } from "../types/transactions";
import { messageFor } from "./editorPrimitives";
import type { LoadState } from "./AnalysisPrimitives";
import { LedgerReportDetailModal, type ReportMeasure } from "./LedgerReportDetailModal";

const reportMoney = (amount: number) => money(amount, "neutral", 2);
const countLabel = (count: number) => t(`${count} 笔`, `${count} entries`);
type OpenDetail = (label: string, entries: Transaction[], measure: ReportMeasure, period?: string) => void;

function ReportRank({ title, groups, value, measure, onOpen }: {
  title: string;
  groups: ReportGroup[];
  value: (group: ReportGroup) => string;
  measure: ReportMeasure;
  onOpen: OpenDetail;
}) {
  const renderRows = (rows: ReportGroup[]) => rows.map((group) => <li key={group.name}>
    <button className="asset-track-report-rank-row" type="button"
      onClick={() => onOpen(`${title} · ${group.name}`, group.entries, measure)}>
      <span className="asset-track-report-rank-name">{group.name}</span>
      <strong className="asset-track-report-number">{value(group)}</strong>
      <span className="asset-track-report-chevron" aria-hidden="true">›</span>
    </button>
  </li>);
  return <section className="asset-track-report-panel asset-track-report-rank">
    <h4>{title}</h4>
    {groups.length ? <>
      <ol>{renderRows(groups.slice(0, 5))}</ol>
      {groups.length > 5 && <details>
        <summary>{t("查看完整排行", "Show full ranking")}</summary>
        <ol start={6}>{renderRows(groups.slice(5))}</ol>
      </details>}
    </> : <p>{t("暂无相关记录。", "No matching records yet.")}</p>}
  </section>;
}

function Calendar({ calendar, onOpen }: {
  calendar: ReturnType<typeof buildLedgerReport>["calendar"];
  onOpen: OpenDetail;
}) {
  return <section className="asset-track-report-panel">
    <div className="asset-track-report-section-heading"><h3>{t("消费日历", "Spending calendar")}</h3>
      <div className="asset-track-report-legend">
        <span>{t("支出笔数", "Expense count")}</span>
        {["0", "1", "2–3", "4+"].map((label, level) => <span key={label}><i data-level={level} aria-hidden="true" />{label}</span>)}
        <span><i className="asset-track-report-missing" aria-hidden="true" />{t("无记录", "Missing")}</span>
      </div>
    </div>
    <div className="asset-track-report-calendar">
      {calendar.map(({ month, recorded, expenseCount: monthlyExpenses, days }) => {
        const offset = (new Date(`${month}-01T00:00:00Z`).getUTCDay() + 6) % 7;
        return <section className="asset-track-report-month" key={month} data-recorded={recorded} aria-label={month}>
          <div><strong>{t(`${Number(month.slice(5))} 月`, month)}</strong>
            <small>{recorded ? t(`${monthlyExpenses} 笔支出`, `${monthlyExpenses} expenses`) : t("无记录", "Missing")}</small></div>
          <div className="asset-track-report-days">
            {(t("一 二 三 四 五 六 日", "Mo Tu We Th Fr Sa Su").split(" ")).map((day) => <span className="asset-track-report-weekday" key={day}>{day}</span>)}
            {Array.from({ length: offset }, (_, index) => <span key={`pad-${index}`} />)}
            {days.map(({ date, entries, expenseCount }, index) => {
              const level = expenseCount === 0 ? 0 : expenseCount === 1 ? 1 : expenseCount <= 3 ? 2 : 3;
              const label = t(`${date} · ${expenseCount} 笔支出`, `${date} · ${expenseCount} expenses`);
              return recorded
                ? <button key={date} type="button" data-level={level} title={label} aria-label={label}
                  onClick={() => onOpen(date, entries, "day", date)}>{index + 1}</button>
                : <span key={date} className="asset-track-report-missing" aria-hidden="true">{index + 1}</span>;
            })}
          </div>
        </section>;
      })}
    </div>
  </section>;
}

function ReportContent({ period, data, onOpen }: { period: string; data: LedgerReportData; onOpen: OpenDetail }) {
  const report = useMemo(() => buildLedgerReport(period, data), [period, data]);
  const { annual, calendar, recordedMonths, productsByMonth, products, projects, noProject, expenses, income, consumption } = report;
  const missing = calendar.filter(month => !month.recorded);
  const mostFrequent = annual ? productsByMonth[0] : products[0];
  const leadingProject = projects[0];
  const findings = mostFrequent && (annual ? mostFrequent.months > 1 : mostFrequent.entries.length > 1)
    ? { group: mostFrequent, measure: "count" as const, text: annual
      ? t(`「${mostFrequent.name}」在有记录的 ${recordedMonths.length} 个月里有 ${mostFrequent.months} 个月出现过支出。`,
        `${mostFrequent.name} appeared in ${mostFrequent.months} of ${recordedMonths.length} recorded months.`)
      : t(`这个月「${mostFrequent.name}」有 ${mostFrequent.entries.length} 笔支出。`,
        `There were ${mostFrequent.entries.length} expenses for ${mostFrequent.name} this month.`) }
    : leadingProject && leadingProject.net > 0
      ? { group: leadingProject, measure: "net" as const, text: t(
        `净支出最高的项目是「${leadingProject.name}」，合计 ${reportMoney(leadingProject.net)}。`,
        `${leadingProject.name} had the highest net spending at ${reportMoney(leadingProject.net)}.`) }
      : null;
  const incomeTotal = sum(income.map(row => row.amount));
  const spendingTotal = sum(consumption.map(reportSignedAmount));
  const metric = (label: string, amount: number, entries: Transaction[], measure: ReportMeasure, detailLabel: string, tone: string) =>
    <button type="button" className="asset-track-report-metric" disabled={!entries.length}
      onClick={() => onOpen(detailLabel, entries, measure)}>
      <span>{label}</span>
      <strong className="asset-track-report-number" data-tone={tone}>{recordedMonths.length ? reportMoney(amount) : "—"}</strong>
      {Boolean(entries.length) && <span className="asset-track-report-chevron" aria-hidden="true">›</span>}
    </button>;
  return <article className={`asset-track-report asset-track-report--${annual ? "annual" : "monthly"}`}>
    <header className="asset-track-report-hero">
      <div className="asset-track-report-heading"><p>{annual ? t("年度报告书", "Annual report") : t("月度报告书", "Monthly report")}</p><h2>{period}</h2></div>
      <div className="asset-track-report-totals">
        {metric(t("收入", "Income"), incomeTotal, income, "income", t("全部收入", "All income"), incomeTotal ? "credit" : "")}
        {metric(t("净支出", "Net spending"), spendingTotal, consumption, "net", t("全部消费明细", "All spending entries"),
          spendingTotal > 0 ? "debit" : spendingTotal < 0 ? "credit" : "")}
      </div>
      <div className="asset-track-report-coverage">
        <span>{t("已记录月份", "Recorded months")} <strong className="asset-track-report-number">{recordedMonths.length} / {calendar.length}</strong></span>
        {Boolean(missing.length) && <span>{t("无记录", "Missing records")} · {missing.map(({ month }) =>
          annual ? t(`${Number(month.slice(5))} 月`, month.slice(5)) : month).join("、")}</span>}
      </div>
      {findings && <button className="asset-track-report-finding" type="button"
        onClick={() => onOpen(findings.group.name, findings.group.entries, findings.measure)}>
        <span>{findings.text}</span><span className="asset-track-report-chevron" aria-hidden="true">›</span>
      </button>}
    </header>

    <Calendar calendar={calendar} onOpen={onOpen} />

    <section className="asset-track-report-panel">
      <div className="asset-track-report-section-heading">
        <h3>{annual ? t("十二个月的代表项目", "Representative projects by month") : t("当月代表项目", "Project of the month")}</h3>
        <span>{t("每月净支出最高且净额为正的具名项目", "Named project with the highest positive net spending each month")}</span>
      </div>
      <div className="asset-track-report-representatives">{calendar.map(({ month, recorded, representative }) => <section key={month}
        aria-label={month} data-state={representative ? "project" : recorded ? "no-project" : "missing"}>
        <span>{t(`${Number(month.slice(5))} 月`, month)}</span>
        {representative ? <button type="button" onClick={() => onOpen(
          representative.name, representative.entries, "net", month)}>
          <strong>{representative.name}</strong><span className="asset-track-report-number">{reportMoney(representative.net)}</span>
          <span className="asset-track-report-chevron" aria-hidden="true">›</span></button>
          : <span>{recorded ? t("无符合条件项目", "No qualifying project") : t("无记录", "Missing")}</span>}
      </section>)}</div>
    </section>

    <section className="asset-track-report-review">
      <div className="asset-track-report-section-heading"><h3>{t("项目与商品回顾", "Projects and original items")}</h3>
        <button type="button" disabled={!expenses.length} onClick={() => onOpen(t("全部支出", "All expenses"), expenses, "count")}>
          {t(`查看 ${expenses.length} 笔支出`, `View ${expenses.length} expenses`)}
        </button>
      </div>
      <div className="asset-track-report-ranks">
        <ReportRank title={t("项目净支出", "Net spending by project")} groups={projects}
          value={(group) => reportMoney(group.net)} measure="net" onOpen={onOpen} />
        {annual && <ReportRank title={t("出现月份最多的商品", "Original items by months present")} groups={productsByMonth}
          value={(group) => t(`${group.months} / ${recordedMonths.length} 个月`, `${group.months} / ${recordedMonths.length} months`)} measure="count" onOpen={onOpen} />}
        <ReportRank title={t("支出笔数最多的商品", "Original items by expense count")} groups={products}
          value={(group) => countLabel(group.entries.length)} measure="count" onOpen={onOpen} />
      </div>
      {Boolean(noProject.length) && <button type="button" className="asset-track-report-rank-row asset-track-report-unassigned"
        onClick={() => onOpen(t("未设项目的消费", "Spending without a project"), noProject, "net")}>
        <span>{t(`未设项目 · ${noProject.length} 笔`, `Without a project · ${noProject.length} entries`)}</span>
        <strong className="asset-track-report-number">{reportMoney(sum(noProject.map(reportSignedAmount)))}</strong>
        <span className="asset-track-report-chevron" aria-hidden="true">›</span>
      </button>}
    </section>
  </article>;
}

export function LedgerReport({ app, period, api }: { app: App; period: string; api: Pick<AnalysisPort, "ledgerReport"> }) {
  const [state, setState] = useState<LoadState<LedgerReportData>>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setState({ kind: "loading" });
    void api.ledgerReport(period).then(
      (data) => { if (active) setState({ kind: "ready", data }); },
      (error: unknown) => { if (active) setState({ kind: "error", message: messageFor(error) }); }
    );
    return () => { active = false; };
  }, [api, period, attempt]);

  if (state.kind === "loading") return <p role="status">{t("正在读取报告…", "Loading report…")}</p>;
  if (state.kind === "error") return <div role="alert">{state.message} <button type="button"
    onClick={() => setAttempt((value) => value + 1)}>{t("重试", "Retry")}</button></div>;
  return <ReportContent period={period} data={state.data} onOpen={(label, entries, measure, range) =>
    new LedgerReportDetailModal(app, label, entries, measure, range ?? period).open()} />;
}
