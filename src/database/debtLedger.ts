import type { DatabaseSync } from "node:sqlite";
import { normalizeDate } from "../domain/dates";
import { positiveAmountCents } from "../domain/money";
import type { DebtEdit } from "../types/month";
import { boolean, RepositoryValidationError, text } from "./repositoryPrimitives";

function reject(code: string): never {
  throw new RepositoryValidationError({ code });
}

export function writeDebtEdit(db: DatabaseSync, month: string, edit: DebtEdit): void {
  const loan = edit.id === undefined ? undefined : db.prepare(`
    SELECT d.*, EXISTS (SELECT 1 FROM debt_repayments WHERE debt_id=d.id) AS has_repayments,
      coalesce((SELECT sum(round(amount * 100)) FROM debt_repayments WHERE debt_id=d.id), 0) AS repaid_cents
    FROM debt_manager d WHERE d.id=?
  `).get(edit.id);
  if (edit.id !== undefined && !loan) reject("debt.ledger.not_found");

  if (edit.action === "delete") {
    if (!loan || text(loan.start_date).slice(0, 7) !== month) reject("debt.ledger.not_found");
    if (boolean(loan.is_paid) || boolean(loan.has_repayments)) reject("debt.ledger.has_history");
    db.prepare("DELETE FROM debt_manager WHERE id=?").run(edit.id);
    return;
  }

  if (edit.action === "clear-legacy-settlement") {
    if (!loan || !boolean(loan.is_paid) || text(loan.paid_date).slice(0, 7) !== month) reject("debt.ledger.payment_not_found");
    db.prepare("UPDATE debt_manager SET is_paid=0, paid_date=NULL WHERE id=?").run(edit.id);
    return;
  }

  if (edit.action === "edit-settlement" || edit.action === "delete-settlement") {
    const payment = db.prepare("SELECT date,amount FROM debt_repayments WHERE id=? AND debt_id=?")
      .get(edit.repayment_id, edit.id);
    if (!loan || !payment || text(payment.date).slice(0, 7) !== month) reject("debt.ledger.payment_not_found");
    if (edit.action === "delete-settlement") {
      db.prepare("DELETE FROM debt_repayments WHERE id=?").run(edit.repayment_id);
      return;
    }
    const date = normalizeDate(edit.date, month);
    if (date !== edit.date || date.slice(0, 7) !== month || date < text(loan.start_date)) reject("debt.ledger.date");
    const cents = positiveAmountCents(edit.amount);
    if (cents === null) reject("debt.ledger.amount");
    const available = Math.round(Math.abs(Number(loan.amount)) * 100) - Number(loan.repaid_cents)
      + Math.round(Number(payment.amount) * 100);
    if (boolean(loan.is_paid) || cents > available) reject("debt.ledger.overpayment");
    // Preserve the source file and original source-row reference on corrections.
    db.prepare("UPDATE debt_repayments SET date=?, amount=? WHERE id=?").run(date, cents / 100, edit.repayment_id);
    return;
  }

  const date = normalizeDate(edit.date, month);
  if (date !== edit.date || date.slice(0, 7) !== month) reject("debt.ledger.date");
  const cents = positiveAmountCents(edit.amount);
  if (cents === null) reject("debt.ledger.amount");

  if (edit.action === "settle") {
    if (!loan || date < text(loan.start_date)) reject("debt.ledger.date");
    if (boolean(loan.is_paid) || cents > Math.round(Math.abs(Number(loan.amount)) * 100) - Number(loan.repaid_cents)) {
      reject("debt.ledger.overpayment");
    }
    db.prepare("INSERT INTO debt_repayments(debt_id,date,amount) VALUES (?,?,?)").run(edit.id, date, cents / 100);
    return;
  }

  const counterparty = edit.counterparty.trim();
  const description = edit.description.trim();
  if (!counterparty) reject("debt.ledger.counterparty");
  if (edit.type !== "借入" && edit.type !== "借出") reject("debt.ledger.direction");
  const amount = (edit.type === "借入" ? cents : -cents) / 100;
  if (!loan) {
    db.prepare("INSERT INTO debt_manager(description,counterparty,amount,start_date) VALUES (?,?,?,?)")
      .run(description, counterparty, amount, date);
    return;
  }
  if (text(loan.start_date).slice(0, 7) !== month) reject("debt.ledger.not_found");
  if ((boolean(loan.is_paid) || boolean(loan.has_repayments))
    && (date !== text(loan.start_date) || amount !== Number(loan.amount) || counterparty !== text(loan.counterparty))) {
    reject("debt.ledger.has_history");
  }
  db.prepare("UPDATE debt_manager SET description=?,counterparty=?,amount=?,start_date=? WHERE id=?")
    .run(description, counterparty, amount, date, Number(loan.id));
}
