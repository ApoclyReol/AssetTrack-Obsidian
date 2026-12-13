import { expect, it } from "vitest";
import { buildLedgerReport } from "../../src/domain/ledgerReport";
import { transactionProjectKey } from "../../src/domain/transactionLabels";
import type { Transaction } from "../../src/types/transactions";
import { fixture } from "./databaseTestFixtures";

it("uses the same explicit project names in monthly edits, cross-month previews and reports", async () => {
  const { repository } = fixture();
  const row: Transaction = {
    transaction_date: "2026-01-01", type: "支出", category: "", product: "A-B", amount: 20, unified_product_name: "A-B"
  };
  const saved = await repository.saveMonth("2026-01", 0,
    [{ account_key: "cash-default", balance: 100 }],
    [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }],
    [row, { ...row, unified_product_name: "AB" }, { ...row, unified_product_name: "Ａ－Ｂ" },
      { ...row, unified_product_name: null }, { ...row, product: "AB", unified_product_name: null }], []);
  const entries = saved.transactions;
  const keys = entries.map(transactionProjectKey);
  expect(keys[0]).not.toBe(keys[1]);
  expect(keys[0]).toBe(keys[2]);
  expect(keys[3]).toBe(keys[4]);
  expect(keys[3]).not.toBe(keys[0]);
  expect(repository.productOverview({ group_by: "project" }).groups.filter(g => g.product).map(g => g.occurrences).sort()).toEqual([1, 2]);
  expect(buildLedgerReport("2026-01", repository.ledgerReport("2026-01")).projects.map(g => g.entries.length).sort()).toEqual([1, 2]);
  expect(repository.previewProjectRename({ source_project: "A-B", target_project: "新项目" }).transaction_count).toBe(2);
  const updated = await repository.editTransaction(saved.month, saved.revision, {
    action: "edit-project", id: entries[0].id!, field: "project", value: "新项目"
  });
  expect(updated.transactions.map(entry => entry.unified_product_name)).toEqual(["新项目", "AB", "新项目", null, null]);
});
