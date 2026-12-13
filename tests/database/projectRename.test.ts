import { describe, expect, it } from "vitest";
import { categoryKey } from "../../src/database/schema";
import type { ProjectRenamePreview } from "../../src/types/projectRename";
import { fixture } from "./databaseTestFixtures";

const source = "午餐旧名";
const target = "工作日午餐";
const expenseCategory = categoryKey("餐饮基础");

async function ledger() {
  const { manager, repository } = fixture();
  const write = (month: string, projects: Array<[string, string]>) => repository.saveMonth(month, 0,
    [{ account_key: "cash-default", balance: 100 }],
    [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }],
    projects.map(([name, type], index) => ({
      type, category: "", product: `合成商品${index}`, counterparty: "合成商户",
      transaction_date: `${month}-0${index + 1}`, amount: 20, unified_product_name: name || null
    })), []);
  const jan = await write("2026-01", [[source, "支出"], [source, "收入"], [target, "支出"]]);
  const feb = await write("2026-02", [[source, "代付"], ["", "支出"]]);
  await repository.saveRules(repository.rules().revision, [
    { transaction_type: "支出", product: "合成午餐", category_key: expenseCategory,
      category: "餐饮基础", rewrite_product: source }
  ]);
  return { manager, repository, jan, feb };
}

function applyInput(preview: ProjectRenamePreview, updateRules = false) {
  return {
    source_project: preview.source_project,
    target_project: preview.target_project,
    expected_revision: preview.revision,
    mode: preview.mode,
    update_rules: updateRules
  };
}

describe("rename or merge a project across months", () => {
  it("previews the full cross-type and cross-month merge and moves only the source rows by default", async () => {
    const { repository, jan, feb } = await ledger();
    const preview = repository.previewProjectRename({ source_project: source, target_project: target });
    expect(preview).toMatchObject({ mode: "merge", transaction_count: 3, target_transaction_count: 1 });
    expect(preview.months).toEqual([
      { month: "2026-01", count: 2, writable: true },
      { month: "2026-02", count: 1, writable: true }
    ]);
    expect(preview.source_rules).toHaveLength(1);
    await expect(repository.applyProjectRename(applyInput(preview))).resolves.toEqual({ updated_count: 3, updated_rule_count: 0 });
    const afterJan = await repository.getMonth(jan.month);
    const afterFeb = await repository.getMonth(feb.month);
    expect(afterJan.transactions.map(row => row.unified_product_name)).toEqual([target, target, target]);
    expect(afterFeb.transactions.map(row => row.unified_product_name)).toEqual([target, null]);
    expect(afterJan.transactions.map(({ unified_product_name: ignored, ...row }) => row))
      .toEqual(jan.transactions.map(({ unified_product_name: ignored, ...row }) => row));
    expect(afterJan.revision).toBe(jan.revision + 1);
    expect(afterFeb.revision).toBe(feb.revision + 1);
    expect(repository.rules().rows[0].rewrite_product).toBe(source);
    expect(repository.operationLogs(1)[0]).toMatchObject({ operation_type: "history-project-rename", total_count: 3 });
  });

  it("permits a true rename, including a selected rule update, in the same transaction", async () => {
    const { repository } = await ledger();
    const preview = repository.previewProjectRename({ source_project: source, target_project: "午餐新名" });
    expect(preview.mode).toBe("rename");
    await expect(repository.applyProjectRename(applyInput(preview, true))).resolves.toEqual({ updated_count: 3, updated_rule_count: 1 });
    expect(repository.rules().rows[0]).toMatchObject({ rewrite_product: "午餐新名" });
    expect(repository.operationLogs(1)[0]).toMatchObject({ operation_type: "history-project-rename", total_count: 4 });
    expect((await repository.getMonth("2026-02")).transactions[0].unified_product_name).toBe("午餐新名");
  });

  it("rejects if a target now exists or a month changed after preview", async () => {
    const { repository, feb } = await ledger();
    const preview = repository.previewProjectRename({ source_project: source, target_project: "尚未存在" });
    await repository.saveMonth(feb.month, feb.revision, feb.cash_accounts, feb.investment_accounts,
      feb.transactions.map((row, i) => i === 1 ? { ...row, unified_product_name: "尚未存在" } : row), []);
    await expect(repository.applyProjectRename(applyInput(preview))).rejects.toMatchObject({ status: 409 });
    expect((await repository.getMonth("2026-01")).transactions[0].unified_product_name).toBe(source);
  });

  it("stops if any affected month is locked, without mutating a writable month or rules", async () => {
    const { repository, manager } = await ledger();
    manager.connection().prepare("UPDATE month_status SET status='locked' WHERE month='2026-02'").run();
    const preview = repository.previewProjectRename({ source_project: source, target_project: target });
    expect(preview.months[1].writable).toBe(false);
    await expect(repository.applyProjectRename(applyInput(preview, true))).rejects.toMatchObject({ code: "project.month_not_writable" });
    expect((await repository.getMonth("2026-01")).transactions[0].unified_product_name).toBe(source);
    expect(repository.rules().rows[0].rewrite_product).toBe(source);
  });

  it("shows a target rule conflict and blocks synchronization, without blocking an explicit history-only merge", async () => {
    const { repository } = await ledger();
    const rules = repository.rules();
    await repository.saveRules(rules.revision, [
      ...rules.rows, { transaction_type: "支出", product: "另一商品", category_key: categoryKey("餐饮改善"),
        category: "餐饮改善", rewrite_product: target }
    ]);
    const preview = repository.previewProjectRename({ source_project: source, target_project: target });
    expect(preview.rule_conflict_types).toEqual(["支出"]);
    await expect(repository.applyProjectRename(applyInput(preview, true))).rejects.toMatchObject({ code: "project.rule_alias_conflict" });
    expect((await repository.getMonth("2026-01")).transactions[0].unified_product_name).toBe(source);
    await expect(repository.applyProjectRename(applyInput(preview))).resolves.toEqual({ updated_count: 3, updated_rule_count: 0 });
  });

  it("shares the same normalized project identity used in the project overview", async () => {
    const { repository, feb } = await ledger();
    await repository.saveMonth(feb.month, feb.revision, feb.cash_accounts, feb.investment_accounts,
      feb.transactions.map((row, i) => ({ ...row, unified_product_name: i === 0 ? "Play 午餐" : "ＰＬＡＹ   午餐" })), []);
    const preview = repository.previewProjectRename({ source_project: "Play 午餐", target_project: "PLAY 午餐" });
    expect(preview).toMatchObject({ mode: "rename", transaction_count: 2, target_transaction_count: 0 });
    await expect(repository.applyProjectRename(applyInput(preview))).resolves.toEqual({ updated_count: 2, updated_rule_count: 0 });
    expect((await repository.getMonth("2026-02")).transactions.map(row => row.unified_product_name)).toEqual(["PLAY 午餐", "PLAY 午餐"]);
  });
});
