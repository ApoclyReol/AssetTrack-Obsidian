// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { CategoryDefinition } from "../../src/types/configuration";
import type { SavedRule } from "../../src/types/rules";
import { RuleCreationContent } from "../../src/ui/RuleCreationModal";
import { setTestLanguage } from "../mocks/obsidian";

const rule: SavedRule = {
  id: 1,
  transaction_type: "支出",
  match_scope: "product",
  product: "会员",
  category_key: "subscription",
  category: "订阅服务",
  match_amount_minor: 1990
};
const categories: CategoryDefinition[] = [{
  category_key: "subscription",
  name: "订阅服务",
  transaction_type: "支出",
  is_active: true,
  sort_order: 0,
  necessity: "必要",
  pattern: "周期",
  is_big_ticket: false,
  color: "#123456"
}];

afterEach(() => {
  cleanup();
  setTestLanguage("zh-CN");
});

it("explains conflicting conditions and blocks saving until the new rule changes", async () => {
  const existing = { ...rule, id: 22, match_amount_minor: null };
  const confirm = vi.fn().mockResolvedValue(undefined);

  render(<RuleCreationContent
    initial={{ ...rule, id: undefined, match_amount_minor: null }}
    rules={[existing]}
    categories={categories}
    onConfirm={confirm}
    onClose={vi.fn()}
  />);

  expect(screen.getByRole("alert").textContent).toContain("与规则 #22 冲突，已归类到「订阅服务」。");
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "确认保存规则" }).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "编辑规则 #22" })).toBeNull();

  fireEvent.change(screen.getByRole("textbox", { name: "关键词" }), { target: { value: "另一会员" } });
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "确认保存规则" }));

  await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ product: "另一会员" })));
  expect(confirm.mock.calls[0][0]).not.toHaveProperty("id");
});
