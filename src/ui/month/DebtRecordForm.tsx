import { useState } from "react";
import { businessLabel, t } from "../../i18n";
import { money } from "../../domain/moneyFormat";
import type { DebtEdit, DebtRecord, DebtRepayment } from "../../types/month";
import { LedgerAmountField, LedgerDateField, LedgerForm, ledgerDate } from "./LedgerRecordModal";

export function outstanding(row: DebtRecord): number {
  return row.remaining_amount ?? (row.is_paid ? 0 : Math.abs(row.amount));
}

export function settlementLabel(row: DebtRecord): string {
  return row.amount < 0 ? t("收回", "Recover") : t("偿还", "Repay");
}

export function DebtRecordForm({ month, row, onEdit, onClose }: {
  month: string; row?: DebtRecord; onEdit: (edit: DebtEdit) => Promise<void>; onClose: () => void;
}) {
  const [type, setType] = useState<"借入" | "借出">(row && row.amount < 0 ? "借出" : "借入");
  const [date, setDate] = useState(row?.start_date ?? ledgerDate(month));
  const [amount, setAmount] = useState(row ? String(Math.abs(row.amount)) : "");
  const [counterparty, setCounterparty] = useState(row?.counterparty ?? "");
  const [description, setDescription] = useState(row?.description ?? "");
  const id = row?.id;
  const locked = row?.has_repayments || row?.is_paid;
  return <LedgerForm onClose={onClose} saveText={t("保存借款", "Save loan")}
    remove={id === undefined || locked ? undefined : () => onEdit({ action: "delete", id })}
    deleteText={t("删除借款", "Delete loan")}
    deleteMessage={t("删除这笔借款？这会更新借款余额和对账。", "Delete this loan? This updates the loan balance and reconciliation.")}
    onSave={() => onEdit({ action: "save", id, type, date, amount: Number(amount), counterparty, description })}>
    <fieldset className="asset-track-ledger-fields" disabled={locked}>
      <label>{t("类型", "Type")}<select value={type} onChange={(event) => setType(event.target.value as "借入" | "借出")}>
        <option value="借入">{businessLabel("借入")}</option><option value="借出">{businessLabel("借出")}</option>
      </select></label>
      <LedgerDateField month={month} date={date} onChange={setDate} />
      <LedgerAmountField amount={amount} onChange={setAmount} />
      <label>{t("交易对方", "Counterparty")}<input required value={counterparty} onChange={(event) => setCounterparty(event.target.value)} /></label>
    </fieldset>
    <label className="asset-track-ledger-wide">{t("说明（可选）", "Description (optional)")}
      <input value={description} onChange={(event) => setDescription(event.target.value)} />
    </label>
    {locked && <small className="asset-track-ledger-wide">{t("已有偿还或收回记录，可修改说明。", "This loan has settlement history. You can edit its description.")}</small>}
  </LedgerForm>;
}

export function DebtSettlementForm({ month, row, onEdit, onClose }: {
  month: string; row: DebtRecord & { id: number }; onEdit: (edit: DebtEdit) => Promise<void>; onClose: () => void;
}) {
  const initialDate = ledgerDate(month);
  const [date, setDate] = useState(row.start_date > initialDate ? row.start_date : initialDate);
  const [amount, setAmount] = useState(() => String(outstanding(row)));
  const label = settlementLabel(row);
  return <LedgerForm onClose={onClose} saveText={row.amount < 0 ? t("记录收回", "Record recovery") : t("记录偿还", "Record repayment")}
    onSave={() => onEdit({ action: "settle", id: row.id, date, amount: Number(amount) })}>
    <p className="asset-track-ledger-wide">{row.counterparty} · {t("未结", "Outstanding")} {money(outstanding(row))}</p>
    <LedgerDateField month={month} date={date} min={row.start_date} onChange={setDate} />
    <LedgerAmountField amount={amount} max={outstanding(row)} onChange={setAmount} />
    <small className="asset-track-ledger-wide">{t(`可修改金额，记录部分${label}。`, "Change the amount to record a partial settlement.")}</small>
  </LedgerForm>;
}


export function DebtRepaymentEditForm({ month, row, repayment, onEdit, onClose }: {
  month: string; row: DebtRecord & { id: number }; repayment: DebtRepayment;
  onEdit: (edit: DebtEdit) => Promise<void>; onClose: () => void;
}) {
  const [date, setDate] = useState(repayment.date);
  const [amount, setAmount] = useState(String(repayment.amount));
  const remove = () => onEdit({ action: "delete-settlement", id: row.id, repayment_id: repayment.id });
  return <LedgerForm onClose={onClose} saveText={t("保存更正", "Save correction")}
    remove={remove} deleteText={t("撤销这笔还款", "Remove this settlement")}
    deleteMessage={t(
      "确认撤销这笔偿还或收回？系统会重新计算借款余额，原账单文件不变。",
      "Remove this settlement? The loan balance will be recalculated. The source statement file will not change."
    )}
    onSave={() => onEdit({ action: "edit-settlement", id: row.id, repayment_id: repayment.id, date, amount: Number(amount) })}>
    <p className="asset-track-ledger-wide">{row.counterparty} · {row.description}</p>
    <LedgerDateField month={month} date={date} min={row.start_date} onChange={setDate} />
    <LedgerAmountField amount={amount} onChange={setAmount} />
    {repayment.import_id !== undefined &&
      <small className="asset-track-ledger-wide">{t("仅更正台账记录，保留原账单。", "Corrects the ledger entry without altering the source statement.")}</small>}
  </LedgerForm>;
}
