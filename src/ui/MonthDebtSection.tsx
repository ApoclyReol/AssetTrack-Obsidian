import type { App } from "obsidian";
import { useState } from "react";
import type { DebtEdit, DebtRecord } from "../types/month";
import { businessLabel, t } from "../i18n";
import { money } from "../domain/moneyFormat";
import { EmptyState, Section } from "./editorPrimitives";
import { DebtRecordForm, DebtSettlementForm, outstanding, settlementLabel } from "./month/DebtRecordForm";
import { LedgerRecordModal } from "./month/LedgerRecordModal";

export function debtSummary(rows: DebtRecord[]): { openAmount: number; paidCount: number } {
  return {
    openAmount: rows.filter(row => !row.is_paid).reduce((total, row) =>
      total + (row.remaining_amount === undefined ? row.amount : Math.sign(row.amount) * row.remaining_amount), 0),
    paidCount: rows.filter(row => row.is_paid).length
  };
}

export function MonthDebtSection({ app, month, rows, onEdit, disabled, hideHeader = false }: {
  app?: App;
  month: string;
  rows: DebtRecord[];
  onEdit: (edit: DebtEdit) => Promise<void>;
  disabled: boolean;
  hideHeader?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const payable = rows.filter(row => row.amount > 0).reduce((total, row) => total + outstanding(row), 0);
  const receivable = rows.filter(row => row.amount < 0).reduce((total, row) => total + outstanding(row), 0);
  const visible = showAll ? rows : rows.filter(row => !row.is_paid);
  const openRecord = (row?: DebtRecord) => {
    if (!app) return;
    new LedgerRecordModal(app, row ? t("编辑借款", "Edit loan") : t("新增借款", "Add loan"), (close) =>
      <DebtRecordForm month={month} row={row} onEdit={onEdit} onClose={close} />
    ).open();
  };
  const openSettlement = (row: DebtRecord) => {
    if (!app || row.id === undefined) return;
    const identified = { ...row, id: row.id };
    new LedgerRecordModal(app, settlementLabel(row), (close) =>
      <DebtSettlementForm month={month} row={identified} onEdit={onEdit} onClose={close} />
    ).open();
  };
  return <Section title={hideHeader ? undefined : t("借款台账", "Loan ledger")}>
    <div className="asset-track-ledger-toolbar">
      <div className="asset-track-debt-summary">
        <span>{t("待偿还", "Payable")} {money(payable)}</span>
        <span>{t("待收回", "Receivable")} {money(receivable)}</span>
      </div>
      {app && <button className="mod-cta" type="button" disabled={disabled} onClick={() => openRecord()}>
        {t("新增借款", "Add loan")}
      </button>}
    </div>
    <div className="asset-track-transaction-business-tabs asset-track-debt-filter" aria-label={t("借款筛选", "Loan filter")}>
      <button type="button" aria-pressed={!showAll} className={!showAll ? "is-active" : ""} onClick={() => setShowAll(false)}>{t("未结", "Open")}</button>
      <button type="button" aria-pressed={showAll} className={showAll ? "is-active" : ""} onClick={() => setShowAll(true)}>{t("全部", "All")}</button>
    </div>
    {visible.length ? <div className="asset-track-table-scroll">
      <table className="asset-track-debt-table">
        <thead><tr>{[
          t("日期", "Date"), t("类型", "Type"), t("对方", "Counterparty"), t("说明", "Description"),
          t("本金", "Principal"), t("未结金额", "Outstanding"), t("还款记录", "Settlements"), t("操作", "Actions")
        ].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{visible.map((row, index) => <tr key={row.id ?? index}>
          <td>{row.start_date}</td><td>{businessLabel(row.amount < 0 ? "借出" : "借入")}</td>
          <td>{row.counterparty}</td><td>{row.description}</td><td>{money(Math.abs(row.amount))}</td>
          <td>{money(outstanding(row))}</td>
          <td>{row.repayments?.length ? <details><summary>{row.repayments.length}</summary>
            {row.repayments.map((entry, entryIndex) => <div key={entryIndex}>{entry.date} · {money(entry.amount)}</div>)}
          </details> : row.is_paid ? row.paid_date : "—"}</td>
          <td><div className="asset-track-ledger-detail-actions">
            {app && row.id !== undefined && !row.is_paid && <button type="button" disabled={disabled}
              onClick={() => openSettlement(row)}>{settlementLabel(row)}</button>}
            {app && row.id !== undefined && row.start_date.startsWith(`${month}-`) && <button type="button" disabled={disabled}
              onClick={() => openRecord(row)}>{t("编辑", "Edit")}</button>}
          </div></td>
        </tr>)}</tbody>
      </table>
    </div> : <EmptyState text={showAll ? t("本月没有相关借款。", "No loans relate to this month.")
      : t("本月没有未结借款。", "No loans are outstanding this month.")} />}
  </Section>;
}
