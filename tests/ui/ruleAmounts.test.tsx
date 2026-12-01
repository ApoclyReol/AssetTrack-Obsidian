// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RuleAmountConditionInput } from "../../src/ui/RuleAmountConditionInput";
import { RuleCreationContent } from "../../src/ui/RuleCreationModal";
import { EMPTY_RULE_AMOUNT, ruleAmountBounds } from "../../src/domain/ruleAmounts";
import type { SavedRule } from "../../src/types/rules";
import type { CategoryDefinition } from "../../src/types/configuration";
import { setTestLanguage } from "../mocks/obsidian";

const category: CategoryDefinition = { category_key: "subscription", name: "订阅服务", transaction_type: "支出", is_active: true,
  sort_order: 0, necessity: "必要", pattern: "周期", is_big_ticket: false, color: "#123456" };
const initial: SavedRule = { ...EMPTY_RULE_AMOUNT, transaction_type: "支出", match_scope: "merchant", counterparty: "平台", product: "",
  category_key: category.category_key, category: category.name };
afterEach(() => { cleanup(); setTestLanguage("zh-CN"); });

function ControlledAmount() {
  const [value, setValue] = useState(EMPTY_RULE_AMOUNT);
  return <><RuleAmountConditionInput value={value} onChange={next => setValue({ ...EMPTY_RULE_AMOUNT, ...next })} label="金额条件" />
    <button disabled={!ruleAmountBounds(value)}>保存</button></>;
}
function click(name: string, role: "checkbox" | "button" = "button") { fireEvent.click(screen.getByRole(role, { name })); }
function enter(label: string, value: string) { fireEvent.change(screen.getByRole("textbox", { name: label }), { target: { value } }); }

describe("rule editor amount conditions", () => {
  it("saves inclusive limits and permits one endpoint to remain blank", async () => {
    const confirm = vi.fn().mockResolvedValue(undefined);
    render(<RuleCreationContent initial={initial} categories={[category]} onConfirm={confirm} onClose={vi.fn()} />);
    click("限制金额", "checkbox");
    enter("下限", "2"); enter("上限", "50");
    expect(screen.getByText("[2.00, 50.00]")).toBeTruthy();
    enter("下限", "");
    expect(screen.getByText("≤ 50.00")).toBeTruthy();
    click("确认保存规则");
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      match_amount_minor: null, match_amount_min_minor: null, match_amount_max_minor: 5000,
      match_amount_min_exclusive: false, match_amount_max_exclusive: false
    })));
  });

  it("keeps invalid decimal text editable and blocks reversed limits", async () => {
    const user = userEvent.setup();
    render(<ControlledAmount />);
    click("限制金额", "checkbox"); enter("下限", "2"); enter("上限", "1");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "保存" }).disabled).toBe(true);
    const upper = screen.getByRole<HTMLInputElement>("textbox", { name: "上限" });
    await user.clear(upper); await user.type(upper, "50.001");
    expect(upper.value).toBe("50.001"); expect(upper.getAttribute("aria-invalid")).toBe("true");
    await user.keyboard("{Backspace}");
    expect(upper.value).toBe("50.00"); expect(screen.getByRole<HTMLButtonElement>("button", { name: "保存" }).disabled).toBe(false);
  });

  it("displays a legacy exclusive endpoint as the equivalent included cent", () => {
    render(<RuleCreationContent initial={{ ...initial, match_amount_min_minor: 200, match_amount_max_minor: 5000,
      match_amount_min_exclusive: true }} categories={[category]} onConfirm={vi.fn()} onClose={vi.fn()} />);
    expect(screen.getByText("[2.01, 50.00]")).toBeTruthy();
    click("限制金额", "checkbox");
    expect(screen.queryByRole("textbox", { name: "下限" })).toBeNull();
    expect(screen.getByText("不限金额")).toBeTruthy();
  });

  it("writes a single value only after a valid amount is entered", async () => {
    const confirm = vi.fn().mockResolvedValue(undefined);
    render(<RuleCreationContent initial={{ ...initial, match_amount_min_minor: 200, match_amount_max_minor: 5000 }}
      categories={[category]} onConfirm={confirm} onClose={vi.fn()} />);
    click("单值");
    expect(screen.queryByRole("textbox", { name: "下限" })).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "确认保存规则" }).disabled).toBe(true);
    enter("单值金额", "19.90");
    click("确认保存规则");
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      match_amount_minor: 1990, match_amount_min_minor: null, match_amount_max_minor: null
    })));
  });

  it("localizes the range editor and validation in English", () => {
    setTestLanguage("en");
    render(<RuleCreationContent initial={initial} categories={[category]} onConfirm={vi.fn()} onClose={vi.fn()} />);
    click("Limit by amount", "checkbox");
    enter("Lower bound", "20"); enter("Upper bound", "10");
    expect(screen.getByRole("button", { name: "Range" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("alert").textContent).toContain("lower bound must not exceed");
  });
});
it("shows keyword guidance on hover and dismisses it when the pointer leaves", async () => {
  render(<RuleCreationContent initial={initial} categories={[category]} onConfirm={vi.fn()} onClose={vi.fn()} />);
  const hint = screen.getByLabelText("关键词写法说明");
  expect(screen.queryByRole("tooltip")).toBeNull();
  fireEvent.mouseEnter(hint);
  const tooltip = await screen.findByRole("tooltip");
  expect(tooltip.textContent).toContain("同时满足");
  expect(tooltip.textContent).toContain('项目:"聚餐"');
  fireEvent.mouseLeave(hint);
  await waitFor(() => expect(screen.queryByRole("tooltip")).toBeNull());
});
