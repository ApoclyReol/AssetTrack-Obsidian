// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { HistoryBackfillContent } from "../../src/ui/configuration/RuleHistoryWorkspace";
import type { ConfigurationEditorPort } from "../../src/services/ports";
import { fixture } from "../database/databaseTestFixtures";
import { categoryKey } from "../../src/database/schema";

afterEach(cleanup);

it("consumes the preview once and refreshes the embedded category migration after a real write", async () => {
  const { repository } = fixture();
  const from = categoryKey("餐饮基础");
  const categories = repository.categories().rows;
  const to = categories.find(row => row.category_key !== from && row.transaction_type === "支出" && row.is_active)!;
  await repository.saveMonth("2026-01", 0, [
    { account_key: "cash-default", balance: 100 }
  ], [
    { account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }
  ], [{ transaction_date: "2026-01-01", type: "支出", category_key: from, category: "餐饮基础", product: "合成餐饮", amount: 20 }], []);
  const productHistory = vi.fn(async (query: Parameters<ConfigurationEditorPort["productHistory"]>[0]) => repository.productHistory(query));
  const apply = vi.fn(async (request: Parameters<ConfigurationEditorPort["applyCategoryBackfill"]>[0]) => repository.applyCategoryBackfill(request));
  const api = {
    productHistory,
    previewCategoryBackfill: async (request: Parameters<ConfigurationEditorPort["previewCategoryBackfill"]>[0]) => repository.previewCategoryBackfill(request),
    applyCategoryBackfill: apply
  } as unknown as ConfigurationEditorPort;
  const onSaved = vi.fn();
  render(<HistoryBackfillContent api={api} categories={categories} mode="category" embedded
    initialQuery={{ category_key: from }} hostWindow={window} confirmAction={vi.fn()} onSaved={onSaved} onDataChanged={vi.fn()} />);
  await screen.findByText("合成餐饮");
  fireEvent.click(screen.getByRole("button", { name: "全选商品" }));
  fireEvent.change(screen.getByLabelText("选中商品的目标分类"), { target: { value: to.category_key } });
  fireEvent.click(screen.getByRole("button", { name: "生成迁移预览" }));
  const confirm = await screen.findByRole("button", { name: "确认写入" });
  fireEvent.click(confirm);
  fireEvent.click(confirm);
  await screen.findByText("该分类没有可迁移的历史商品。");
  expect(screen.queryByRole("button", { name: "确认写入" })).toBeNull();
  expect(apply).toHaveBeenCalledOnce();
  expect(onSaved).toHaveBeenCalledOnce();
  expect(productHistory).toHaveBeenCalledTimes(2);
  await waitFor(async () => expect((await repository.getMonth("2026-01")).transactions[0].category_key).toBe(to.category_key));
});
