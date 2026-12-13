// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { fixture } from "../database/databaseTestFixtures";
import { categoryKey } from "../../src/database/schema";
import type { ConfigurationEditorPort } from "../../src/services/ports";
import { HistoryItemEditorContent } from "../../src/ui/HistoryItemEditorModal";

afterEach(cleanup);

it.each([
  { by: "product", label: "商品", input: "修改为商品名称", target: "新商品", field: "product", original: "旧商品", term: "商品" },
  { by: "counterparty", label: "交易对手", input: "修改为交易对手名称", target: "新商户", field: "counterparty", original: "旧商户", term: "交易对方" }
] as const)("previews and optionally syncs $label rules in the history item editor", async item => {
  const { repository } = fixture();
  const food = categoryKey("餐饮基础");
  await repository.saveMonth("2026-01", 0, [{ account_key: "cash-default", balance: 100 }],
    [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }],
    [{ transaction_date: "2026-01-01", type: "支出", category: "餐饮基础", category_key: food,
      product: "旧商品", counterparty: "旧商户", amount: 20 }], []);
  await repository.saveRules(repository.rules().revision, [{ transaction_type: "支出", category_key: food,
    keyword: `${item.term}:"${item.original}"` }]);
  const group = repository.productOverview({ group_by: item.by }).groups[0];
  const api: Partial<ConfigurationEditorPort> = {
    productHistory: async query => repository.productHistory(query),
    previewProductRename: async request => repository.previewProductRename(request),
    applyProductRename: async request => repository.applyProductRename(request),
    previewCounterpartyRename: async request => repository.previewCounterpartyRename(request),
    applyCounterpartyRename: async request => repository.applyCounterpartyRename(request)
  };
  const onSaved = vi.fn();
  render(<HistoryItemEditorContent options={{ app: {} as App, api: api as ConfigurationEditorPort, group, groupBy: item.by,
    categories: [], onSaved, onDataChanged: vi.fn() }}
    hostWindow={window} onSwitch={next => next()} onCommitted={vi.fn()} />);

  const selectAll = await screen.findByRole("button", { name: "全选流水" });
  await waitFor(() => expect((selectAll as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(selectAll);
  fireEvent.change(screen.getByLabelText(item.input), { target: { value: item.target } });
  fireEvent.click(screen.getByRole("button", { name: `修改${item.label}` }));
  const sync = await screen.findByRole<HTMLInputElement>("checkbox", { name: /同时更新 1 条匹配规则/ });
  expect(sync.checked).toBe(false);
  expect(sync.disabled).toBe(false);
  expect(screen.getByText(`${item.term}:"${item.original}"`)).toBeTruthy();
  expect(screen.getByText(`${item.term}:"${item.target}"`)).toBeTruthy();
  fireEvent.click(sync);
  fireEvent.click(screen.getByRole("button", { name: "确认修改 1 条" }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(repository.rules().rows[0].keyword).toBe(`${item.term}:"${item.target}"`);
  expect((await repository.getMonth("2026-01")).transactions[0][item.field]).toBe(item.target);
});
