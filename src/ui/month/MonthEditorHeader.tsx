import type { ReactNode } from "react";
import type {
  MonthDeletionPreview,
  MonthSection,
  MonthWorkspace
} from "../../types/month";
import { businessLabel, t } from "../../i18n";
import { money } from "../../domain/moneyFormat";
import { type MonthMetrics } from "../monthEditorModel";
import { reconciliationStatus, reconciliationTone } from "../analysisModel";
import type { OperationState } from "../editorPrimitives";
import { ReconciliationHint } from "../ReconciliationHint";

interface MonthEditorHeaderProps {
  activeSection?: MonthSection;
  draft: MonthWorkspace;
  month: string;
  state: OperationState;
  dirtySections: MonthSection[];
  monthMetrics: MonthMetrics;
  reconciliationTolerance: number;
  statusBar?: ReactNode;
  businessTabs?: ReactNode;
  deletionPreview: MonthDeletionPreview | null;
  deleteConfirm: string;
  showDeleteConfirm: boolean;
  onOpenImport: () => void;
  onApplyRules?: () => void;
  canApplyRules?: boolean;
  onAddTransaction?: () => void;
  onReload: () => Promise<void>;
  onSave: () => Promise<void>;
  onLoad: () => Promise<void>;
  onRequestDelete: () => void;
  onDelete: () => Promise<void>;
  onDeleteConfirmChange: (value: string) => void;
  onCancelDelete: () => void;
}

function activeSectionTitle(
  section: MonthSection,
  draft: MonthWorkspace
): string {
  if (section === "fixed_assets") {
    return t(
      `固定资产（${draft.fixed_assets.length} 项）`,
      `Fixed assets (${draft.fixed_assets.length})`
    );
  }
  if (section === "debts") return t("借款", "Debts");
  return section === "assets"
    ? t("资产账户", "Asset accounts")
    : t("流水", "Transactions");
}

function importButton(
  onOpenImport: () => void,
  disabled: boolean
) {
  return (
    <button
      type="button"
      className="mod-cta"
      disabled={disabled}
      onClick={onOpenImport}
      title={t(
        "支持第一行为字段名的标准 CSV、XLSX、XLS 账单",
        "Accepts standard CSV, XLSX, and XLS statements with headers on the first row."
      )}
    >
      {t("导入账单", "Import statement")}
    </button>
  );
}

export function MonthEditorHeader({
  activeSection,
  draft,
  month,
  state,
  dirtySections,
  monthMetrics,
  reconciliationTolerance,
  statusBar,
  businessTabs,
  deletionPreview,
  deleteConfirm,
  showDeleteConfirm,
  onOpenImport,
  onApplyRules,
  canApplyRules = false,
  onAddTransaction,
  onReload,
  onSave,
  onLoad,
  onRequestDelete,
  onDelete,
  onDeleteConfirmChange,
  onCancelDelete
}: MonthEditorHeaderProps) {
  const discrepancyStatus = monthMetrics.discrepancy === null
    ? ""
    : reconciliationStatus(monthMetrics.discrepancy, reconciliationTolerance);
  const showAllSections = activeSection === undefined;
  const busy = state.kind === "pending";
  const deleteBlocked = deletionPreview?.locked || Boolean(deletionPreview?.dependent_months.length);
  const transactionActions = <>
    {importButton(onOpenImport, busy)}
    {onApplyRules && <button type="button" disabled={busy || dirtySections.length > 0 || !canApplyRules}
      onClick={onApplyRules}
      title={dirtySections.length > 0
        ? t("请先保存或放弃本月未保存的修改。", "Save or discard the current month’s unsaved changes first.")
        : canApplyRules
          ? t("按当前规则处理本月全部适用流水并立即保存；冲突流水保持不变。", "Apply current rules to all eligible entries in this month and save immediately; conflicts remain unchanged.")
          : t("当前没有可用规则。", "There are no rules to apply.")}
    >{t("应用规则", "Apply rules")}</button>}
    {onAddTransaction && <button type="button" onClick={onAddTransaction} disabled={busy || dirtySections.length > 0}>
      {t("新增单笔", "Add transaction")}
    </button>}
  </>;

  return (
    <>
      {activeSection && (
        <section className={`asset-track-month-header asset-track-page-heading${businessTabs ? " asset-track-ledger-heading" : ""}`}>
          <div className="asset-track-page-heading-content">
            <div className="asset-track-page-heading-main">
              <h2>{activeSectionTitle(activeSection, draft)}</h2>
              {activeSection === "assets" && <span className="asset-track-page-heading-hint">
                {t("在本页维护当月账户和月末余额。", "Manage this month’s accounts and closing balances here.")}
              </span>}
              {activeSection === "fixed_assets" && <span className="asset-track-page-heading-hint">{t(
                "固定资产不计入总资产、对账和消费计算。",
                "Fixed assets are excluded from total assets, reconciliation, and spending calculations."
              )}</span>}
              {activeSection !== "transactions" && statusBar && <div className="asset-track-month-inline-status">{statusBar}</div>}
            </div>
          </div>
          {businessTabs}
          {activeSection === "transactions" && <div className="asset-track-page-actions">{transactionActions}</div>}
          {(activeSection === "assets" || activeSection === "fixed_assets") && <div className="asset-track-page-actions">
            <button
              type="button"
              disabled={state.kind === "pending"}
              onClick={() => void onReload()}
            >
              {t("放弃并重载", "Discard and reload")}
            </button>
            <button
              type="button"
              className="mod-cta"
              disabled={state.kind === "pending" || !dirtySections.includes(activeSection)}
              onClick={() => void onSave()}
            >
              {activeSection === "assets" ? t("保存资产", "Save assets") : t("保存固定资产", "Save fixed assets")}
            </button>
          </div>}
        </section>
      )}
      {activeSection === "transactions" && statusBar}

      {showAllSections && <section className="asset-track-month-header">
        <div>
          <h2>{month}</h2>
          <span>{businessLabel(draft.status)}</span>
        </div>
        <div className="asset-track-actions">
          {transactionActions}

          <button
            type="button"
            disabled={state.kind === "pending"}
            onClick={() => void onLoad()}
          >
            {t("放弃并重载", "Discard and reload")}
          </button>
          <button
            type="button"
            className="mod-warning"
            disabled={state.kind === "pending"}
            onClick={onRequestDelete}
          >
            {t("删除月份", "Delete month")}
          </button>
          <button
            type="button"
            className="mod-cta"
            disabled={state.kind === "pending"}
            onClick={() => void onSave()}
          >
            {t("保存月份", "Save month")}
          </button>
        </div>
      </section>}

      {showAllSections && <section
        className="asset-track-month-metrics"
        aria-label={t("本月摘要", "Monthly summary")}
      >
        <div className={`asset-track-month-metric ${reconciliationTone(
          monthMetrics.discrepancy,
          reconciliationTolerance
        ) ?? ""}`}>
          <div className="asset-track-month-metric-label">
            <span>{t("对账差额", "Reconciliation difference")}</span>
            <ReconciliationHint
              discrepancy={monthMetrics.discrepancy}
              tolerance={reconciliationTolerance}
            />
          </div>
          <strong>
            {monthMetrics.discrepancy === null
              ? t("不可比较", "Unavailable")
              : money(monthMetrics.discrepancy)}
            {discrepancyStatus && <small className="asset-track-month-metric-suffix">
              （{businessLabel(discrepancyStatus)}）
            </small>}
          </strong>
        </div>
        <div className="asset-track-month-metric inflow">
          <span>{t("收入", "Income")}</span>
          <strong>{money(monthMetrics.income)}</strong>
        </div>
        <div className="asset-track-month-metric outflow">
          <span>{t("净支出", "Net expense")}</span>
          <strong>{money(monthMetrics.expense)}</strong>
        </div>
      </section>}

      {showDeleteConfirm && deletionPreview && <section className="asset-track-delete-confirm" aria-label={t("删除影响", "Deletion impact")}>
        <strong>{t(
          "删除后会清理该月全部数据库事实，且无法在界面中撤销。",
          "Deleting this month removes all of its database records and cannot be undone in the interface."
        )}</strong>
        <p>{t(
          `本月借款 ${deletionPreview.loans} 笔，偿还／收回 ${deletionPreview.repayments} 笔，旧版结清 ${deletionPreview.legacy_settlements} 笔。`,
          `This month: ${deletionPreview.loans} loans, ${deletionPreview.repayments} repayments or recoveries, and ${deletionPreview.legacy_settlements} legacy settlements.`
        )}</p>
        {deletionPreview.affected_loans > 0 && <p>{t(
          `会保留其他月份发起的借款，并重新计算其中 ${deletionPreview.affected_loans} 笔的未结余额。`,
          `Loans from other months will be retained; ${deletionPreview.affected_loans} outstanding balances will be recalculated.`
        )}</p>}
        {deletionPreview.dependent_months.length > 0 && <p role="alert">{t(
          `不能删除：请先在借款页切换到 ${deletionPreview.dependent_months.join("、")}，处理引用本月借款的偿还或收回记录。`,
          `Cannot delete. First switch the debt ledger to ${deletionPreview.dependent_months.join(", ")} and resolve the settlements on this month’s loans.`
        )}</p>}
        {deletionPreview.locked && <p role="alert">{t("本月已锁定，不能删除。", "This month is locked and cannot be deleted.")}</p>}
        {!deleteBlocked && <label>
          {t(`输入完整月份 ${month}`, `Enter the full month ${month}`)}
          <input
            autoFocus
            value={deleteConfirm}
            onChange={(event) => onDeleteConfirmChange(event.target.value.trim())}
          />
        </label>}
        {!deleteBlocked && <button
          type="button"
          className="mod-warning"
          disabled={deleteConfirm !== month || state.kind === "pending"}
          onClick={() => void onDelete()}
        >
          {t(`确认删除 ${month}`, `Confirm deletion of ${month}`)}
        </button>}
        <button type="button" onClick={onCancelDelete}>
          {t("取消", "Cancel")}
        </button>
      </section>}
    </>
  );
}
