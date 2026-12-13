// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HistoryBackfillContent } from "../../src/ui/configuration/RuleHistoryWorkspace";
import { ProductRenameContent } from "../../src/ui/ProductRenameModal";
import { HistoryItemEditorContent } from "../../src/ui/HistoryItemEditorModal";
import type { App } from "obsidian";
import { fixture } from "../database/databaseTestFixtures";
import type { ConfigurationEditorPort } from "../../src/services/ports";
import type {
  HistoricalProductStat
} from "../../src/types/rules";

function configurationApi(overrides: Partial<ConfigurationEditorPort> = {}): ConfigurationEditorPort {
  return {
    ruleWorkspaceShell: vi.fn(),
    saveRules: vi.fn(),
    ruleImpactPreview: vi.fn(),
    ruleWorkspaceAnalytics: vi.fn(),
    productOverview: vi.fn(),
    productHistoryIndex: vi.fn(),
    productHistory: vi.fn(),
    previewCategoryBackfill: vi.fn(),
    applyCategoryBackfill: vi.fn(),
    previewProductRename: vi.fn(),
    applyProductRename: vi.fn(),
    previewCounterpartyRename: vi.fn(),
    applyCounterpartyRename: vi.fn(),
    saveCategories: vi.fn(),
    ...overrides
  };
}

describe("rule history workspace loading", () => {
  afterEach(cleanup);

  it("loads category conflicts by default without a manual load button", async () => {
    const loadStats = vi.fn().mockResolvedValue({
      categories_revision: 1,
      rules_revision: 1,
      groups: []
    });
    const api = configurationApi({
      productHistoryIndex: loadStats,
      productHistory: vi.fn(),
      previewCategoryBackfill: vi.fn(),
      applyCategoryBackfill: vi.fn()
    });
    render(
      <HistoryBackfillContent
        api={api}
        categories={[]}
        mode="product"
        hostWindow={window}
        confirmAction={vi.fn()}
        onSaved={vi.fn()}
        onDataChanged={vi.fn()}
        onClose={vi.fn()}
      />
    );

    expect(screen.queryByRole("button", { name: "加载统计" })).toBeNull();
    await waitFor(() => expect(loadStats).toHaveBeenCalledWith({
      issue_filter: "conflict"
    }));
    expect(screen.getByText("暂无商品-分类冲突。")).toBeTruthy();
    expect(screen.queryByText(/已加载/)).toBeNull();
  });

  it("loads category migration items directly without the generic filter panel", async () => {
    const loadCategory = vi.fn().mockResolvedValue({
      groups: [],
      rows: []
    });
    const loadIndex = vi.fn();
    const api = configurationApi({
      productHistoryIndex: loadIndex,
      productHistory: loadCategory,
      previewCategoryBackfill: vi.fn(),
      applyCategoryBackfill: vi.fn()
    });
    render(
      <HistoryBackfillContent
        api={api}
        categories={[{
          category_key: "food",
          name: "餐饮",
          transaction_type: "支出",
          color: "#ffffff",
          is_active: true,
          sort_order: 0
        }, {
          category_key: "other",
          name: "其他",
          transaction_type: "支出",
          color: "#000000",
          is_active: true,
          sort_order: 1
        }]}
        mode="category"
        initialQuery={{ category_key: "food" }}
        hostWindow={window}
        confirmAction={vi.fn()}
        onSaved={vi.fn()}
        onDataChanged={vi.fn()}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => expect(loadCategory).toHaveBeenCalledWith({
      category_key: "food",
      read_scope: "all"
    }));
    expect(loadIndex).not.toHaveBeenCalled();
    expect(screen.getByText("该分类没有可迁移的历史商品。")).toBeTruthy();
  });

  it("keeps embedded product issue panels free of generic filters", async () => {
    const loadStats = vi.fn()
      .mockResolvedValue({
        categories_revision: 1,
        rules_revision: 1,
        groups: []
      });
    const api = configurationApi({
      productHistoryIndex: loadStats,
      productHistory: vi.fn(),
      previewCategoryBackfill: vi.fn(),
      applyCategoryBackfill: vi.fn()
    });
    render(
      <HistoryBackfillContent
        api={api}
        categories={[]}
        mode="product"
        embedded
        hostWindow={window}
        confirmAction={vi.fn()}
        onSaved={vi.fn()}
        onDataChanged={vi.fn()}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => expect(loadStats).toHaveBeenCalledWith({
      issue_filter: "conflict"
    }));
    expect(screen.queryByLabelText("商品搜索")).toBeNull();
    expect(loadStats).toHaveBeenCalledTimes(1);
  });

  it("loads the unfiltered product overview through the dedicated overview API", async () => {
    const loadOverview = vi.fn().mockResolvedValue({
      categories_revision: 1,
      rules_revision: 1,
      groups: []
    });
    const loadIndex = vi.fn();
    const api = configurationApi({
      productOverview: loadOverview,
      productHistoryIndex: loadIndex,
      productHistory: vi.fn(),
      previewCategoryBackfill: vi.fn(),
      applyCategoryBackfill: vi.fn()
    });
    render(
      <HistoryBackfillContent
        api={api}
        categories={[]}
        mode="product"
        overview
        embedded
        hostWindow={window}
        initialQuery={{}}
        confirmAction={vi.fn()}
        onSaved={vi.fn()}
        onDataChanged={vi.fn()}
        onClose={vi.fn()}
      />
    );

    await waitFor(() => expect(loadOverview).toHaveBeenCalledTimes(1));
    expect(loadIndex).not.toHaveBeenCalled();
    expect(screen.getByLabelText("商品搜索")).toBeTruthy();
    expect(screen.queryByLabelText("问题类型")).toBeNull();
    expect(screen.getByText("暂无商品记录。")).toBeTruthy();
  });

  it("expands project entries by original item within the current date window", async () => {
    const { repository } = fixture();
    const save = (month: string) => repository.saveMonth(month, 0,
      [{ account_key: "cash-default", balance: 100 }],
      [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }],
      [
        { transaction_date: `${month}-01`, type: "支出", category: "", product: "商品甲", unified_product_name: "同一项目", amount: 8 },
        { transaction_date: `${month}-02`, type: "代付", category: "", product: "商品乙", unified_product_name: "同一项目", amount: 10 },
        { transaction_date: `${month}-03`, type: "收入", category: "", product: "另一商品", unified_product_name: "同一项目", amount: 3 }
      ], []);
    await save("2026-01");
    await save("2026-02");
    const loadEntries = vi.fn(async (query: Parameters<ConfigurationEditorPort["productHistory"]>[0]) =>
      repository.productHistory(query));
    const api = configurationApi({
      productOverview: async (query) => repository.productOverview(query),
      productHistory: loadEntries
    });
    render(<HistoryBackfillContent api={api} categories={[]} mode="product" overview embedded
      hostWindow={window} groupBy="project" initialQuery={{ from_date: "2026-02-01", to_date: "2026-02-28" }}
      confirmAction={vi.fn()} onSaved={vi.fn()} onDataChanged={vi.fn()} />);

    const projectRow = (await screen.findByText("净支出")).closest("tr");
    const view = projectRow?.querySelector("button[aria-expanded]");
    expect(view).toBeTruthy();
    const overview = within(projectRow!.closest("table")!);
    expect(overview.getAllByRole("columnheader").map(header => header.querySelector("button")?.textContent?.trim()))
      .toEqual(["项目", "分类", "流水数", "净额", "操作"]);
    expect(overview.getAllByText("同一项目")).toHaveLength(2);
    expect(overview.getByText("收入").closest("td")?.textContent).toContain("同一项目");
    expect(overview.queryByText("2026-02-02")).toBeNull();
    expect(overview.queryByText("商品乙")).toBeNull();
    fireEvent.click(view!);
    const item = await screen.findByRole("button", { name: "商品乙 · 1" });
    expect(loadEntries).toHaveBeenCalledWith({
      group_by: "project", product_key: "同一项目", from_date: "2026-02-01", to_date: "2026-02-28", transaction_type: undefined
    });
    const detail = within(item.closest("td")!);
    expect(item.closest("td")?.colSpan).toBe(5);
    expect(detail.getByText("最近日期：2026-02-02")).toBeTruthy();
    expect(detail.queryByText("2026-01-02")).toBeNull();
    expect(detail.queryByText("2026-02-03")).toBeNull();
    fireEvent.click(item);
    expect(detail.getByText("2026-02-02")).toBeTruthy();
    expect(detail.queryByText("2026-02-01")).toBeNull();

    const search = screen.getByRole("textbox", { name: "项目／原商品搜索" });
    fireEvent.change(search, { target: { value: "同一项目" } });
    await waitFor(() => expect(screen.getAllByText("同一项目")).toHaveLength(2));
    fireEvent.change(search, { target: { value: "商品乙" } });
    await waitFor(() => expect(screen.getAllByText("同一项目")).toHaveLength(1));
  });

  it("loads the current product-name transaction list and confirms a compact edit", async () => {
    const group = {
      transaction_type: "支出",
      product_key: "拿铁大杯",
      product: "拿铁大杯",
      counterparty: "商户甲",
      variants: ["拿铁大杯"],
      counterparties: ["商户甲"],
      counterparty_count: 1,
      category_counts: [{
        category_key: "food",
        category: "餐饮",
        occurrences: 1,
        is_active: true
      }],
      recommended_category: "餐饮",
      recommended_category_key: "food",
      category_confidence: 1,
      has_category_conflict: false,
      category_status: "正常",
      occurrences: 1,
      months_count: 1,
      total_amount: 20,
      average_amount: 20,
      latest_amount: 20,
      last_date: "2026-01-01",
      first_month: "2026-01",
      last_month: "2026-01",
      matching_rule_count: 0,
      matching_rule_ids: [],
      matching_rule_levels: [],
      rule_coverage: "none",
      matched_occurrences: 0,
      unmatched_occurrences: 1,
      conflicted_occurrences: 0,
      rule_status: "未创建",
      history_rule_mismatch: false
    } satisfies HistoricalProductStat;
    const loadCandidates = vi.fn<ConfigurationEditorPort["productHistory"]>()
      .mockResolvedValue({
      groups: [],
      rows: [{
        id: 1,
        month: "2026-01",
        transaction_date: "2026-01-01",
        type: "支出",
        category_key: "food",
        category: "餐饮",
        category_active: true,
        counterparty: "商户甲",
        product: "拿铁大杯",
        amount: 20,
        rule_match: { status: "none", rule_ids: [], reason: "none" }
      }, {
        id: 2,
        month: "2026-02",
        transaction_date: "2026-02-01",
        type: "支出",
        category_key: "food",
        category: "餐饮",
        category_active: true,
        counterparty: "商户乙",
        product: "拿铁（大杯）",
        amount: 22,
        rule_match: { status: "none", rule_ids: [], reason: "none" }
      }]
      });
    const previewProductRename = vi.fn().mockResolvedValue({
      transaction_ids: [1, 2],
      target_product: "咖啡",
      transaction_count: 2,
      month_count: 2,
      months: [
        { month: "2026-01", revision: 3, count: 1 },
        { month: "2026-02", revision: 4, count: 1 }
      ],
      variants: [
        { product: "拿铁大杯", occurrences: 1, months_count: 1 },
        { product: "拿铁（大杯）", occurrences: 1, months_count: 1 }
      ]
    });
    const applyProductRename = vi.fn().mockResolvedValue({
      transaction_ids: [1, 2],
      target_product: "咖啡",
      transaction_count: 2,
      month_count: 2,
      months: [
        { month: "2026-01", revision: 3, count: 1 },
        { month: "2026-02", revision: 4, count: 1 }
      ],
      variants: [],
      updated_count: 2,
      revisions: { "2026-01": 5, "2026-02": 6 }
    });
    const api = configurationApi({
      productHistory: loadCandidates,
      previewProductRename,
      applyProductRename
    });
    const onClose = vi.fn();

    render(
      <ProductRenameContent
        api={api}
        group={group}
        hostWindow={window}
        onSaved={vi.fn()}
        onDataChanged={vi.fn()}
        onClose={onClose}
      />
    );

    await waitFor(() => expect(loadCandidates).toHaveBeenCalledTimes(1));
    expect(loadCandidates.mock.calls[0][0]).toMatchObject({
      transaction_type: "支出",
      product_key: "拿铁大杯"
    });
    expect(screen.getByText("拿铁大杯")).toBeTruthy();
    expect(screen.getByText("拿铁（大杯）")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "全选流水" }));
    fireEvent.change(screen.getByLabelText("修改为商品名称"), {
      target: { value: "咖啡" }
    });
    fireEvent.click(screen.getByRole("button", { name: "修改商品" }));
    await waitFor(() => expect(previewProductRename).toHaveBeenCalledWith({
      transaction_ids: [1, 2],
      target_product: "咖啡"
    }));
    expect(screen.queryByText(/已准备修改/)).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "确认修改 2 条" }));
    await waitFor(() => expect(applyProductRename).toHaveBeenCalledWith({
      transaction_ids: [1, 2],
      target_product: "咖啡",
      expected_month_revisions: { "2026-01": 3, "2026-02": 4 }
    }));
    expect(onClose).toHaveBeenCalled();
  });
  it("shows a meaningful rule task for an already covered item", async () => {
    const group = {
      transaction_type: "支出",
      product_key: "拿铁大杯",
      product: "拿铁大杯",
      counterparty: "商户甲",
      variants: ["拿铁大杯"],
      counterparties: ["商户甲"],
      counterparty_count: 1,
      category_counts: [{
        category_key: "food",
        category: "餐饮",
        occurrences: 1,
        is_active: true
      }],
      recommended_category: "餐饮",
      recommended_category_key: "food",
      category_confidence: 1,
      has_category_conflict: false,
      category_status: "正常",
      occurrences: 1,
      months_count: 1,
      total_amount: 20,
      average_amount: 20,
      latest_amount: 20,
      last_date: "2026-01-01",
      first_month: "2026-01",
      last_month: "2026-01",
      matching_rule_count: 1,
      matching_rule_ids: [],
      matching_rule_levels: [],
      rule_coverage: "full",
      matched_occurrences: 1,
      unmatched_occurrences: 0,
      conflicted_occurrences: 0,
      rule_status: "已覆盖",
      history_rule_mismatch: false
    } satisfies HistoricalProductStat;
    const loadHistory = vi.fn().mockResolvedValue({ rows: [], groups: [] });
    const api = configurationApi({ productHistory: loadHistory });
    render(<HistoryItemEditorContent options={{ app: {} as App, api, categories: [], group, groupBy: "product", initialTask: "category",
      onSaved: vi.fn(), onDataChanged: vi.fn(), onCreateRule: vi.fn() }} hostWindow={window}
      onSwitch={next => next()} onCommitted={vi.fn()} />);
    expect(screen.getByRole("button", { name: "历史分类", pressed: true })).toBeTruthy();
    await waitFor(() => expect(loadHistory).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "匹配规则" }));
    expect(screen.getByText("当前流水已全部命中规则。如需调整，请前往配置中的匹配规则。")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "修改为商品名称" })).toBeNull();
  });

});
