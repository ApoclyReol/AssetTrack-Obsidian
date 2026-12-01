// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CategoryDefinition } from "../../src/types/configuration";
import type { SavedRule } from "../../src/types/rules";
import { MatchingRulesTable } from "../../src/ui/rules/MatchingRulesTable";

const categories: CategoryDefinition[] = [
  {
    category_key: "food",
    name: "餐饮",
    description: "",
    transaction_type: "支出",
    necessity: "必要",
    pattern: "日常",
    is_big_ticket: false,
    color: "#ffffff",
    is_active: true,
    sort_order: 0
  },
  {
    category_key: "transport",
    name: "交通",
    description: "",
    transaction_type: "支出",
    necessity: "可控",
    pattern: "日常",
    is_big_ticket: false,
    color: "#000000",
    is_active: true,
    sort_order: 1
  }
];

const rules: SavedRule[] = [
  {
    id: 1,
    transaction_type: "支出",
    keyword: "咖啡",
    match_scope: "product",
    counterparty: "商户甲",
    product: "咖啡",
    category_key: "food",
    category: "餐饮",
    occurrences: 3,
    last_month: "2026-06"
  },
  {
    id: 2,
    transaction_type: "收入",
    keyword: "支付宝",
    match_scope: "merchant",
    counterparty: "支付宝",
    product: "",
    category_key: "food",
    category: "餐饮",
    occurrences: 12,
    last_month: "2026-08"
  },
  {
    id: 3,
    transaction_type: "支出",
    keyword: '商品:"公交" AND 交易对方:"商户乙"',
    match_scope: "merchant_product",
    counterparty: "商户乙",
    product: "公交",
    category_key: "transport",
    category: "交通",
    rule_status: "冲突",
    occurrences: 1,
    last_month: "2026-07"
  }
];

function renderTable(onSort = vi.fn(), onChange = vi.fn(), entries = rules,
  onRemoveProject = vi.fn<(project: string, members: readonly SavedRule[]) => void>()) {
  return render(
    <MatchingRulesTable
      rules={entries}
      categories={categories}
      sort={null}
      onSort={onSort}
      onChange={onChange}
      onRemove={vi.fn()}
      onRemoveProject={onRemoveProject}
      showSectionActions
      dirty={false}
      pageState={{ kind: "idle" }}
      saveState={{ kind: "idle" }}
      onReload={vi.fn().mockResolvedValue(undefined)}
      onSave={vi.fn().mockResolvedValue(undefined)}
      sectionRef={{ current: null }}
    />
  );
}

describe("keyword rules table", () => {
  afterEach(cleanup);

  it("displays a compound condition in one column", () => {
    renderTable();
    expect(screen.getByText('商品:"公交" AND 交易对方:"商户乙"')).toBeTruthy();
    expect(screen.getByRole("button", { name: "项目/关键词排序" })).toBeTruthy();
    expect(screen.getByText("相同项目自动合并。")).toBeTruthy();
    expect(screen.queryByText("仅交易对手")).toBeNull();
  });

  it("filters by keyword and classification", () => {
    renderTable();
    const search = screen.getByRole("searchbox", { name: "查找规则" });
    fireEvent.change(search, { target: { value: "支付宝" } });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByText("支付宝")).toBeTruthy();
    expect(screen.queryByText("咖啡")).toBeNull();
    fireEvent.change(search, { target: { value: "交通" } });
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByText('商品:"公交" AND 交易对方:"商户乙"')).toBeTruthy();
  });

  it("expands rules by project and keeps same-type category conflicts visible when filtered", () => {
    renderTable(vi.fn(), vi.fn(), [
      { ...rules[0], rewrite_product: "聚餐" },
      { ...rules[1], category_key: "work", category: "工资", rewrite_product: "另一项目" },
      { ...rules[2], rewrite_product: "聚餐" },
      { ...rules[2], id: 4, keyword: "退款", transaction_type: "代付", rewrite_product: "另一项目" },
      { ...rules[2], id: 5, keyword: "有轨电车" }
    ]);
    const group = screen.getByText("聚餐").closest("tr")!;
    const toggle = within(group).getByRole("button", { name: "展开" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getAllByText("支出关联多个分类")).toHaveLength(1);
    expect(screen.getByRole("cell", { name: "有轨电车" })).toBeTruthy();
    expect(screen.queryByText("未设置项目")).toBeNull();
    expect(screen.queryByText("咖啡")).toBeNull();
    fireEvent.click(toggle);
    const details = within(screen.getByRole("table", { name: "聚餐规则明细" }));
    expect(details.getByRole("cell", { name: "咖啡" })).toBeTruthy();
    expect(details.getByRole("columnheader", { name: "金额条件" })).toBeTruthy();
    expect(details.queryByRole("columnheader", { name: "分类" })).toBeNull();
    fireEvent.change(screen.getByRole("searchbox", { name: "查找规则" }), { target: { value: "咖啡" } });
    expect(within(screen.getByText("聚餐").closest("tr")!).getByRole("button", { name: "收起" }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("支出关联多个分类")).toBeTruthy();
    expect(screen.queryByRole("cell", { name: /公交/u })).toBeNull();
  });

  it("sorts the parent by label and children by keyword independently", () => {
    const onSort = vi.fn();
    renderTable(onSort, vi.fn(), [rules[0], rules[2]].map(rule => ({ ...rule, rewrite_product: "同组" })));
    fireEvent.click(screen.getByRole("button", { name: "项目/关键词排序" }));
    expect(onSort).toHaveBeenLastCalledWith({ key: "label", direction: "asc" });
    fireEvent.click(screen.getByRole("button", { name: "展开" }));
    fireEvent.click(screen.getByRole("button", { name: "关键词排序" }));
    expect(screen.getByRole("button", { name: "关键词排序，当前升序" })).toBeTruthy();
    expect(onSort).toHaveBeenCalledTimes(1);
  });

  it("passes the entire project to deletion while keeping unnamed rules as individual entries", () => {
    const removeProject = vi.fn<(project: string, members: readonly SavedRule[]) => void>();
    const members = [rules[0], rules[2]].map(rule => ({ ...rule, rewrite_product: "聚餐" }));
    renderTable(vi.fn(), vi.fn(), [...members, { ...rules[0], id: 4 }, { ...rules[0], id: 5 }], removeProject);
    expect(screen.getAllByRole("cell", { name: "咖啡" })).toHaveLength(2);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "公交" } });
    fireEvent.click(within(screen.getByText("聚餐").closest("tr")!).getByRole("button", { name: "删除" }));
    expect(removeProject).toHaveBeenCalledWith("聚餐", members);
  });

  it("keeps saving disabled with no draft changes", () => {
    renderTable();
    const toolbar = screen.getByRole("searchbox", { name: "查找规则" }).parentElement!;
    const save = within(toolbar).getByRole<HTMLButtonElement>("button", { name: "保存规则" });
    expect(save.disabled).toBe(true);
    expect(save.textContent).toBe("保存");
    expect(within(toolbar).getByRole("button", { name: "新建规则" }).textContent).toBe("新建");
  });

  it("groups a plain whole-name keyword only when the project's type and category agree", () => {
    const onChange = vi.fn();
    const project = { ...rules[0], keyword: "火锅", rewrite_product: "聚餐" };
    const alias = { ...rules[0], id: 4, keyword: "聚餐" };
    renderTable(vi.fn(), onChange, [
      alias, project, { ...rules[1], keyword: "聚餐" },
      { ...rules[2], keyword: "聚餐" }, { ...rules[0], id: 5, keyword: "聚餐 AND 火锅" }
    ]);
    const headings = screen.getAllByRole("cell", { name: "聚餐" });
    expect(headings).toHaveLength(3);
    const projectRow = headings[0].closest("tr")!;
    expect(within(projectRow).getByRole("cell", { name: "2" })).toBeTruthy();
    fireEvent.click(within(projectRow).getByRole("button", { name: "展开" }));
    const details = within(screen.getByRole("table", { name: "聚餐规则明细" }));
    expect(details.getByRole("cell", { name: "聚餐" })).toBeTruthy();
    expect(details.getByRole("cell", { name: "火锅" })).toBeTruthy();
    expect(alias.rewrite_product).toBeUndefined();
    expect(onChange).not.toHaveBeenCalled();
  });
});
