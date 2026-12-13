import { expect, it } from "vitest";
import { buildLedgerReport } from "../../src/domain/ledgerReport";
import type { Transaction } from "../../src/types/transactions";
import { fixture } from "./databaseTestFixtures";

it("uses saved natural periods and reconciles dated, original-item and project details", async () => {
  const { repository, manager } = fixture();
  const row = (transaction_date: string, type: string, amount: number,
    product: string, unified_product_name?: string): Transaction =>
    ({ transaction_date, type, category: "", amount, product, unified_product_name });
  const save = (month: string, transactions: Transaction[]) => repository.saveMonth(month, 0,
    [{ account_key: "cash-default", balance: 100 }],
    [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }],
    transactions, []);

  await save("2025-12", [row("2025-12-31", "支出", 500, "商店", "饮品")]);
  await save("2026-01", [
    row("2026-01-03", "支出", 12.31, "商店", "饮品"),
    row("2026-01-03", "支出", 25, "商店", "日用品"),
    row("2026-01-04", "支出", 4, "纯净水"),
    row("2026-01-05", "加仓", 100, "")
  ]);
  await save("2026-02", [
    row("2026-02-03", "代付", 40, "回款", "饮品"),
    row("2026-02-04", "收入", 5, "退款", "饮品")
  ]);
  await save("2026-04", []);
  await save("2026-05", [row("2026-05-05", "支出", 999, "草稿商品", "日用品")]);
  manager.connection().prepare("UPDATE month_status SET status='draft' WHERE month=?").run("2026-05");

  const data = repository.ledgerReport("2026");
  expect(data.recordedMonths).toEqual(["2026-01", "2026-02", "2026-04"]);
  expect(data.transactions.map((transaction) => transaction.type))
    .toEqual(["收入", "代付", "支出", "支出", "支出"]);
  const report = buildLedgerReport("2026", data);
  expect(report.calendar.slice(0, 5).map((month) => [month.recorded, month.representative?.name]))
    .toEqual([[true, "日用品"], [true, undefined], [false, undefined], [true, undefined], [false, undefined]]);
  expect(report.calendar).toHaveLength(12);
  expect(report.calendar[0].expenseCount).toBe(3);
  expect(report.calendar[3]).toMatchObject({ month: "2026-04", recorded: true, expenseCount: 0 });
  expect(report.noProject).toMatchObject([{ product: "纯净水", amount: 4 }]);
  expect(report.calendar[0].days[2].expenseCount).toBe(2);
  expect(report.calendar[1].days[2]).toMatchObject({ expenseCount: 0, entries: [{ type: "代付" }] });
  expect(report.projects.map((group) => [group.name, group.net])).toEqual([["日用品", 25], ["饮品", -27.69]]);
  expect(report.projects[1].entries.map((entry) => entry.type)).toEqual(["代付", "支出"]);
  expect(report.products.map((group) => [group.name, group.entries.length, group.months]))
    .toEqual([["商店", 2, 1], ["纯净水", 1, 1]]);
  expect(report.income).toMatchObject([{ product: "退款", amount: 5 }]);

  const february = buildLedgerReport("2026-02", repository.ledgerReport("2026-02"));
  expect(february.projects[0].net).toBe(-40);
  expect(february.products).toEqual([]);
  expect(() => repository.ledgerReport("2026-13")).toThrow();

  const query = { from_date: "2026-01-01", to_date: "2026-04-30" };
  const overview = repository.productOverview(query);
  const item = overview.groups.find((group) => group.product === "商店");
  expect(item?.total_amount).toBe(37.31);
  expect(item?.related_items).toEqual(expect.arrayContaining([
    { key: "饮品", name: "饮品", count: 1 }, { key: "日用品", name: "日用品", count: 1 }
  ]));
  const project = repository.productOverview({ ...query, group_by: "project" });
  expect(project.groups.find((group) => group.product === "" && group.transaction_type === "支出")?.occurrences).toBe(1);
  expect(project.groups.find((group) => group.product === "饮品" && group.transaction_type === "支出")).toMatchObject({
    occurrences: 2, total_amount: -27.69
  });
  const detail = repository.productHistory({ ...query, group_by: "project", product_key: "饮品" });
  expect(detail.rows.map((entry) => [entry.type, entry.project_name, entry.product]))
    .toEqual(expect.arrayContaining([["支出", "饮品", "商店"], ["代付", "饮品", "回款"], ["收入", "饮品", "退款"]]));
  expect(detail.rows).toHaveLength(3);
});
