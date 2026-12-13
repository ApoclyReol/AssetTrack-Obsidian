import { describe, expect, it } from "vitest";
import { fixture } from "./databaseTestFixtures";

const jan = "2026-01";
const feb = "2026-02";
const mar = "2026-03";

async function manualLoan() {
  const f = fixture();
  const start = await f.repository.createMonth(jan);
  const loan = await f.repository.editDebt(jan, start.revision, start.debt_revision, {
    action: "save", type: "借入", date: "2026-01-03", amount: 100, counterparty: "测试对方", description: "测试借款"
  });
  return { ...f, loan, id: loan.debts[0].id! };
}

describe("delete month and correct debt settlements", () => {
  it("blocks deleting an opening month and restores the balance when deleting a repayment month", async () => {
    const { manager, repository: repo, loan, id } = await manualLoan();
    const february = await repo.createMonth(feb);
    const repayment = await repo.editDebt(feb, february.revision, february.debt_revision, {
      action: "settle", id, date: "2026-02-05", amount: 40
    });
    const march = await repo.createMonth(mar);
    expect(march.debts[0].remaining_amount).toBe(60);
    const opening = repo.previewMonthDeletion(jan);
    expect(opening).toMatchObject({ revision: loan.revision, loans: 1, repayments: 0, dependent_months: [feb] });
    await expect(repo.deleteMonth(jan, opening.revision, opening.debt_impact_revision))
      .rejects.toMatchObject({ code: "month.debt_dependency", params: { months: feb } });
    expect((await repo.getMonth(mar)).debts[0].remaining_amount).toBe(60);
    const closing = repo.previewMonthDeletion(feb);
    expect(closing).toMatchObject({ revision: repayment.revision, loans: 0, repayments: 1,
      affected_loans: 1, dependent_months: [] });
    expect(await repo.deleteMonth(feb, closing.revision, closing.debt_impact_revision))
      .toMatchObject({ deleted_rows: { debt_manager: 0, debt_repayments: 1 } });
    expect((await repo.getMonth(mar)).debts[0].remaining_amount).toBe(100);
    expect((await repo.getMonth(jan)).debts[0].amount).toBe(100);
    await repo.deleteMonth(jan, loan.revision);
    expect((await repo.getMonth(mar)).debts).toEqual([]);
    expect(manager.connection().prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  });

  it("recomputes cross-month effects after preview instead of applying stale deletion", async () => {
    const { repository: repo, id } = await manualLoan();
    const preview = repo.previewMonthDeletion(jan);
    const february = await repo.createMonth(feb);
    await repo.editDebt(feb, february.revision, february.debt_revision, {
      action: "settle", id, date: "2026-02-15", amount: 40
    });
    await expect(repo.deleteMonth(jan, preview.revision, preview.debt_impact_revision))
      .rejects.toMatchObject({ code: "month.debt_dependency" });
    expect((await repo.getMonth(jan)).debts[0].amount).toBe(100);
    expect((await repo.getMonth(feb)).debts[0].remaining_amount).toBe(60);
  });

  it("clears a legacy settlement with its own month rather than dropping the earlier loan", async () => {
    const { manager, repository: repo, id } = await manualLoan();
    await repo.createMonth(feb);
    manager.connection().prepare("UPDATE debt_manager SET is_paid=1, paid_date=? WHERE id=?").run("2026-02-28", id);
    const opening = repo.previewMonthDeletion(jan);
    expect(opening.dependent_months).toEqual([feb]);
    await expect(repo.deleteMonth(jan, opening.revision)).rejects.toMatchObject({ code: "month.debt_dependency" });
    const closing = repo.previewMonthDeletion(feb);
    expect(closing).toMatchObject({ legacy_settlements: 1, affected_loans: 1 });
    await repo.deleteMonth(feb, closing.revision, closing.debt_impact_revision);
    expect((await repo.getMonth(jan)).debts[0]).toMatchObject({
      remaining_amount: 100, amount: 100, paid_date: null, is_paid: false
    });
  });

  it("corrects/removes one repayment, protects other months and tests total rather than just current-month balances", async () => {
    const { repository: repo, id } = await manualLoan();
    let month = await repo.createMonth(feb);
    month = await repo.editDebt(feb, month.revision, month.debt_revision, {
      action: "settle", id, date: "2026-02-05", amount: 40
    });
    const repayment = month.debts[0].repayments![0];
    const march = await repo.createMonth(mar);
    await expect(repo.editDebt(mar, march.revision, march.debt_revision, {
      action: "delete-settlement", id, repayment_id: repayment.id
    })).rejects.toMatchObject({ code: "debt.ledger.payment_not_found" });
    await repo.editDebt(mar, march.revision, march.debt_revision, {
      action: "settle", id, date: "2026-03-05", amount: 50
    });
    month = await repo.getMonth(feb);
    const correction = { action: "edit-settlement", id, repayment_id: repayment.id, date: "2026-02-06" } as const;
    await expect(repo.editDebt(feb, month.revision, month.debt_revision, { ...correction, amount: 51 }))
      .rejects.toMatchObject({ code: "debt.ledger.overpayment" });
    month = await repo.editDebt(feb, month.revision, month.debt_revision, { ...correction, amount: 25 });
    expect((await repo.getMonth(mar)).debts[0].remaining_amount).toBe(25);
    expect(month.debts[0].repayments).toEqual([{ id: repayment.id, date: "2026-02-06", amount: 25 }]);
    month = await repo.editDebt(feb, month.revision, month.debt_revision, {
      action: "delete-settlement", id, repayment_id: repayment.id
    });
    expect(month.debts[0].remaining_amount).toBe(100);
    expect((await repo.getMonth(mar)).debts[0].remaining_amount).toBe(50);
    expect((await repo.getMonth(mar)).debts[0].repayments).toHaveLength(1);
  });
});
