import type { AnalysisMode } from "../constants";
import type { App } from "obsidian";
import { useState } from "react";
import type { AnalysisPort, EditorShellPort } from "../services/ports";
import type { AnnualOverview } from "../types/analysis";
import type { TransactionAnalysisDrilldown } from "../types/analysis";
import type { MonthOverview } from "../types/month";
import { t } from "../i18n";
import { Empty, type LoadState } from "./AnalysisPrimitives";
import { AnnualAnalysis } from "./AnalysisAnnual";
import { MonthlyAnalysis } from "./AnalysisMonthly";
import { AnalysisTransactionsModal } from "./AnalysisTransactionsModal";
import { LedgerReport } from "./LedgerReport";

export function AnalysisView({
  app,
  api,
  month,
  mode,
  year,
  annualState,
  reportApi,
  monthlyState,
  reconciliationTolerance,
  onOpenTransactions,
  onOpenFixedAssets
}: {
  app: App;
  api: EditorShellPort;
  month: string;
  mode: AnalysisMode;
  year: string;
  annualState: LoadState<AnnualOverview>;
  reportApi: Pick<AnalysisPort, "ledgerReport">;
  monthlyState: LoadState<MonthOverview>;
  reconciliationTolerance: number;
  onOpenFixedAssets?: (month: string) => void;
  onOpenTransactions?: (drilldown?: TransactionAnalysisDrilldown) => void;
}) {
  const [showReport, setShowReport] = useState(false);
  const period = mode === "annual" ? year : month;
  return (
    <main className="asset-track-analysis asset-track-fit-page">
      {period && <div className="asset-track-report-tabs" role="group" aria-label={t("分析视图", "Analysis view")}>
        <button type="button" aria-pressed={!showReport} className={!showReport ? "is-active" : ""}
          onClick={() => setShowReport(false)}>{t("分析概览", "Analysis overview")}</button>
        <button type="button" aria-pressed={showReport} className={showReport ? "is-active" : ""}
          onClick={() => setShowReport(true)}>{mode === "annual" ? t("年度报告书", "Annual report") : t("月度报告书", "Monthly report")}</button>
      </div>}
      {showReport && period && <LedgerReport key={period} app={app} period={period} api={reportApi} />}
      {!showReport && mode === "annual" && (
        <AnnualAnalysis state={annualState} year={year} onOpenFixedAssets={onOpenFixedAssets} onOpenTransactions={(drilldown) => {
          if (!drilldown || annualState.kind !== "ready") return;
          const targetMonth = drilldown.months?.at(-1) ?? annualState.data.months.at(-1);
          if (targetMonth) new AnalysisTransactionsModal(app, api, targetMonth, drilldown, "annual").open();
        }} />
      )}
      {!showReport && mode === "monthly" && month && (
        <MonthlyAnalysis
          month={month}
          state={monthlyState}
          reconciliationTolerance={reconciliationTolerance}
          onOpenTransactions={(drilldown) => {
            if (drilldown) new AnalysisTransactionsModal(app, api, month, drilldown, "monthly").open();
            else onOpenTransactions?.();
          }}
        />
      )}
      {mode === "monthly" && !month && <Empty text={t("尚无可分析月份。", "No months are available for analysis.")} />}
    </main>
  );
}
