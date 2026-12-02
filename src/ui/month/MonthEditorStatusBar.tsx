import type {
  MonthSection
} from "../../types/month";
import { t } from "../../i18n";
import {
  issueIsBlocking,
  type OperationState
} from "../editorPrimitives";
import type { MonthWorkflowSummary } from "../monthWorkflow";

interface MonthEditorStatusBarProps {
  state: OperationState;
  workflow: MonthWorkflowSummary;
  issues: Array<Record<string, unknown>>;
  lastSavedAt?: string;
  activeSection?: MonthSection;
  onNextStep: () => Promise<void>;
  onViewTransactions?: () => void;
  compact?: boolean;
}

export type StatusTone = "pending" | "error" | "warning" | "success";

function issueSummary(
  issues: Array<Record<string, unknown>>,
  blockingCount: number
): string | null {
  if (issues.length === 0) return null;
  return blockingCount > 0
    ? t(
      `待整理：还有 ${issues.length} 项待处理，其中 ${blockingCount} 项会阻止保存。请根据行号旁的标记检查。`,
      `Needs organizing: ${issues.length} items remain; ${blockingCount} block saving. Check the markers beside the row numbers.`
    )
    : t(
      `待整理：还有 ${issues.length} 项提醒，不会阻止保存。请根据行号旁的标记按需检查。`,
      `Needs organizing: ${issues.length} warnings remain. They do not block saving; review the row markers as needed.`
    );
}

export function draftStatus(
  state: OperationState,
  issueCount: number,
  blockingCount: number
): { label: string; tone: StatusTone } {
  if (state.kind === "pending") {
    return { label: t("处理中", "In progress"), tone: "pending" };
  }
  if (state.kind === "error" || blockingCount > 0) {
    return { label: t("草稿有错误", "Draft has errors"), tone: "error" };
  }
  if (issueCount > 0) {
    return { label: t("草稿有提醒", "Draft has reminders"), tone: "warning" };
  }
  return { label: t("草稿正常", "Draft is clear"), tone: "success" };
}

export function MonthEditorStatusBar({
  state,
  workflow,
  issues,
  lastSavedAt,
  activeSection,
  onNextStep,
  onViewTransactions,
  compact = false
}: MonthEditorStatusBarProps) {
  const blockingCount = issues.filter(issueIsBlocking).length;
  const status = draftStatus(state, issues.length, blockingCount);
  const statusLabel = activeSection === "transactions"
    ? status.tone === "error"
      ? t("流水有错误", "Transactions have errors")
      : status.tone === "warning"
        ? t("流水有提醒", "Transaction reminders")
        : status.tone === "pending"
          ? t("处理中", "In progress")
          : t("流水正常", "Transactions clear")
    : status.label;
  const issuesMessage = issueSummary(issues, blockingCount);
  const compactHeadline = state.kind === "pending" || state.kind === "error"
    ? state.message
    : issuesMessage ?? (state.kind === "success" ? state.message : "");
  const headline = state.kind === "pending" || state.kind === "error"
    ? state.message
    : issuesMessage ?? (state.kind === "success"
      ? state.message
      : t(`${workflow.label}：${workflow.description}`, `${workflow.label}: ${workflow.description}`));
  const showNextStep = state.kind === "idle"
    && workflow.nextAction.length > 0;
  const showViewTransactions = state.kind === "success"
    && activeSection !== "transactions"
    && onViewTransactions !== undefined;

  if (compact && status.tone === "success" && !compactHeadline) return null;

  return (
    <section
     className={"asset-track-month-status is-" + status.tone + (compact ? " is-compact" : "")}
     aria-label={t("本月状态", "Monthly status")}
      role={status.tone === "error" ? "alert" : "status"}
      aria-live={status.tone === "error" ? "assertive" : "polite"}
      aria-atomic="true"
    >
      {(!compact || status.tone !== "success") && <span className={`asset-track-month-status-state is-${status.tone}`}>
        {statusLabel}
      </span>}
      {!compact && <div className="asset-track-month-status-content">
        <strong>{headline}</strong>
        {state.kind !== "pending" && state.kind !== "error"
          && !issuesMessage && workflow.dirtySectionLabels.length > 0 && (
            <small>
              {t(
                `未保存范围：${workflow.dirtySectionLabels.join("、")}。检查无误后保存。`,
                `Unsaved areas: ${workflow.dirtySectionLabels.join(", ")}. Save after checking.`
              )}
            </small>
          )}
        {lastSavedAt && state.kind !== "pending" && (
          <small>{t(`最近保存：${lastSavedAt}`, `Last saved: ${lastSavedAt}`)}</small>
        )}
      </div>}
      {compact && compactHeadline && <strong className="asset-track-month-status-compact-headline">{compactHeadline}</strong>}
     <div className="asset-track-month-status-actions">
        {showNextStep && (
          <button type="button" onClick={() => void onNextStep()}>
            {workflow.nextAction}
          </button>
        )}
        {showViewTransactions && (
          <button type="button" onClick={onViewTransactions}>
            {t("查看变更流水", "View changed transactions")}
          </button>
        )}
      </div>
    </section>
  );
}
