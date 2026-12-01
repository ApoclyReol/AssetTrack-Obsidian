import { MonthCreationModal } from "../../src/ui/MonthCreationModal";
// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRef } from "react";
import type { App } from "obsidian";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AssetTrackError } from "../../src/application/errors";
import type {
  ConfigurationEditorPort,
  MonthEditorPort
} from "../../src/services/ports";
import type {
  CategoryDefinition
} from "../../src/types/configuration";
import type {
  MonthWorkspace
} from "../../src/types/month";
import type {
  RuleWorkspace,
  SavedRule
} from "../../src/types/rules";
import {
  AssetTrackEditorApp,
  MonthEditor,
  RulesEditor
} from "../../src/ui/AssetTrackEditorApp";
import type { EditorShellPort } from "../../src/services/ports";
import type { RulesEditorHandle } from "../../src/ui/RulesEditor";
import type {
  MonthEditorDraftSnapshot,
  RulesEditorDraftSnapshot
} from "../../src/ui/editorDraft";

afterEach(cleanup);

const category: CategoryDefinition = {
  category_key: "food",
  name: "恢复分类",
  transaction_type: "支出",
  necessity: "必要",
  pattern: "日常",
  is_big_ticket: false,
  color: "#ffffff",
  is_active: true,
  sort_order: 0
};

function monthWorkspace(revision: number): MonthWorkspace {
  return {
    month: "2026-08",
    revision,
    status: "saved",
    debt_revision: 2,
    cash_accounts: [],
    investment_accounts: [],
    transactions: [{
      id: 1,
      transaction_date: "2026-08-01",
      type: "支出",
      category_key: "food",
      category: "恢复分类",
      counterparty: "恢复商户",
      product: "恢复商品",
      amount: 12
    }],
    debts: [{
      id: 1,
      start_date: "2026-08-01",
      description: "恢复借款",
      counterparty: "朋友",
      amount: 100,
      is_paid: false,
      paid_date: null
    }],
    fixed_assets: [],
        computed: null,
    overview: { available: false }
  };
}

function createRuleWorkspaceFixture(): RuleWorkspace {
  return {
    categories_revision: 4,
    rules_revision: 5,
    categories: [category],
    rules: [],
    recommendations: [],
    historical_products: [],
    rule_conflicts: [],
    summary: {
      product_conflicts: 0,
      rule_conflicts: 0,
      duplicate_rules: 0,
      inactive_category_transactions: 0,
      uncategorized_transactions: 0,
      stable_products_without_rule: 0
    }
  };
}

function ruleWorkspaceWithRule(): RuleWorkspace {
  const rule: SavedRule = {
    id: 1,
    transaction_type: "支出",
    match_scope: "product",
    counterparty: "",
    product: "恢复商品",
    category_key: "food",
    category: "恢复分类"
  };
  return {
    ...createRuleWorkspaceFixture(),
    rules: [rule]
  };
}

function debtReconciliationWorkspace(): MonthWorkspace {
  return {
    month: "2026-02",
    revision: 1,
    status: "saved",
    debt_revision: 1,
    cash_accounts: [{ account_key: "cash-default", account: "现金", balance: 800 }],
    investment_accounts: [],
    transactions: [],
    debts: [{
      id: 1,
      start_date: "2026-01-01",
      description: "信用借款",
      counterparty: "银行",
      amount: 200,
      is_paid: false,
      paid_date: null
    }],
    fixed_assets: [],
        computed: null,
    overview: {
      available: true,
      reconciliation: {
        available: true,
        actual: { all_out: 0, daifu: 0, net_expense: 0 },
        theoretical: {
          previous_cash: 1000,
          income: 0,
          debt_change: 0,
          cash: 800,
          deposit: 0,
          withdraw: 0,
          net_expense: 200
        },
        discrepancy: -200,
        explanation: {
          level: "error",
          title: "",
          summary: "",
          causes: [],
          suggestions: []
        }
      }
    }
  };
}

function monthApi(overrides: Partial<MonthEditorPort> = {}): MonthEditorPort {
  return {
    month: vi.fn().mockResolvedValue(monthWorkspace(1)),
    deleteMonth: vi.fn().mockResolvedValue({}),
    saveMonth: vi.fn().mockResolvedValue(monthWorkspace(1)),
    saveMonthSection: vi.fn().mockResolvedValue(monthWorkspace(1)),
    editTransaction: vi.fn().mockResolvedValue(monthWorkspace(1)),
    editDebt: vi.fn().mockResolvedValue(monthWorkspace(1)),
    validateTransactions: vi.fn().mockResolvedValue({ issues: [] }),
    previewTransactionMerge: vi.fn(),
    previewTransactionOperation: vi.fn(),
    inspectCsv: vi.fn(),
    previewMappedCsv: vi.fn(),
    categories: vi.fn().mockResolvedValue({ revision: 1, rows: [] }),
    ruleWorkspaceShell: vi.fn().mockResolvedValue({
      categories_revision: 1,
      rules_revision: 1,
      categories: [],
      rules: []
    }),
    saveRules: vi.fn().mockResolvedValue(undefined),
    ...overrides
  };
}

function configurationApi(overrides: Partial<ConfigurationEditorPort> = {}): ConfigurationEditorPort {
  return {
    ruleWorkspaceShell: vi.fn().mockResolvedValue({
      categories_revision: 1,
      rules_revision: 1,
      categories: [],
      rules: []
    }),
    saveRules: vi.fn().mockResolvedValue(undefined),
    ruleImpactPreview: vi.fn(),
    ruleWorkspaceAnalytics: vi.fn().mockResolvedValue({}),
    productOverview: vi.fn(),
    productHistoryIndex: vi.fn(),
    productHistory: vi.fn(),
    previewCategoryBackfill: vi.fn(),
    applyCategoryBackfill: vi.fn(),
    previewProductRename: vi.fn(),
    applyProductRename: vi.fn(),
    previewCounterpartyRename: vi.fn(),
    applyCounterpartyRename: vi.fn(),
    saveCategories: vi.fn().mockResolvedValue({ revision: 1, rows: [] }),
    ...overrides
  };
}

describe("editor draft restoration", () => {
  it("keeps a draft month selectable in records after opening from monthly analysis", async () => {
    const month = vi.fn((targetMonth: string) => Promise.resolve({
      ...monthWorkspace(1),
      month: targetMonth
    }));
    const api = {
      months: vi.fn().mockResolvedValue({
        months: ["2026-08", "2026-09"],
        saved_months: ["2026-08"],
        draft_month: "2026-09",
        next_target: "2026-10",
        max_creatable_month: "2026-10",
        can_create: false,
        reason: { code: "month.draft_exists", params: { month: "2026-09" } }
      }),
      month,
      ruleWorkspaceShell: vi.fn().mockResolvedValue({
        categories_revision: 1,
        rules_revision: 1,
        categories: [],
        rules: []
      }),
      validateTransactions: vi.fn().mockResolvedValue({ issues: [] })
    } as unknown as EditorShellPort;

    render(
      <AssetTrackEditorApp
        app={{} as App}
        api={api}
        settings={{
          dataDirectory: "Asset-track",
          csvMappings: [],
          baseCurrency: "CNY",
          currencyFormat: "standard",
          reconciliationTolerance: 100,
          largeExpenseThreshold: 1000
        }}
        hostWindow={window}
        confirmAction={vi.fn().mockResolvedValue(true)}
        chooseAction={vi.fn().mockResolvedValue("cancel")}
        initialMode="transactions"
        initialAnalysisMode="monthly"
        initialMonth="2026-08"
        onSessionChange={vi.fn()}
        onStateChange={vi.fn()}
        notifyDataChanged={vi.fn()}
        subscribeDataChanges={vi.fn(() => () => undefined)}
        getCsvMapping={vi.fn()}
        saveCsvMapping={vi.fn().mockResolvedValue(undefined)}
      />
    );

    const monthSelect = await screen.findByRole("combobox", { name: "编辑月份" });
    await waitFor(() => expect((monthSelect as HTMLSelectElement).value).toBe("2026-08"));

    fireEvent.change(monthSelect, { target: { value: "2026-09" } });

    await waitFor(() => expect((monthSelect as HTMLSelectElement).value).toBe("2026-09"));
    expect(month).toHaveBeenCalledWith("2026-09");

    fireEvent.click(screen.getByRole("button", { name: "配置" }));
    const configuration = await screen.findByRole("navigation", { name: "配置子导航" });
    const tabs = within(configuration).getAllByRole("button");
    expect(tabs.map(button => button.textContent)).toEqual(["分类设计", "匹配规则", "商品总览", "数据健康"]);
    expect(tabs[0].classList.contains("is-active")).toBe(true);
  });

  it("jumps to a created month and reloads the previous month after deletion", async () => {
    const emptyDraft: MonthWorkspace = {
      ...monthWorkspace(0),
      month: "2026-09",
      status: "draft",
      transactions: [],
      cash_accounts: [],
      investment_accounts: []
    };
    const month = vi.fn((targetMonth: string) => Promise.resolve(
      targetMonth === "2026-09" ? emptyDraft : { ...monthWorkspace(1), month: targetMonth }
    ));
    const policies = [
      {
        months: ["2026-08"],
        saved_months: ["2026-08"],
        draft_month: null,
        next_target: "2026-09",
        max_creatable_month: "2026-10",
        can_create: true,
        reason: null
      },
      {
        months: ["2026-08", "2026-09"],
        saved_months: ["2026-08"],
        draft_month: "2026-09",
        next_target: "2026-10",
        max_creatable_month: "2026-10",
        can_create: false,
        reason: { code: "month.draft_exists", params: { month: "2026-09" } }
      },
      {
        months: ["2026-08"],
        saved_months: ["2026-08"],
        draft_month: null,
        next_target: "2026-09",
        max_creatable_month: "2026-10",
        can_create: true,
        reason: null
      }
    ];
    let policyIndex = 0;
    const createMonth = vi.fn().mockResolvedValue(emptyDraft);
    const deleteMonth = vi.fn().mockResolvedValue({});
    const api = {
      months: vi.fn(() => Promise.resolve(policies[Math.min(policyIndex++, policies.length - 1)])),
      month,
      createMonth,
      deleteMonth,
      ruleWorkspaceShell: vi.fn().mockResolvedValue({
        categories_revision: 1,
        rules_revision: 1,
        categories: [],
        rules: []
      }),
      validateTransactions: vi.fn().mockResolvedValue({ issues: [] })
    } as unknown as EditorShellPort;

    render(
      <AssetTrackEditorApp
        app={{} as App}
        api={api}
        settings={{
          dataDirectory: "Asset-track",
          csvMappings: [],
          baseCurrency: "CNY",
          currencyFormat: "standard",
          reconciliationTolerance: 100,
          largeExpenseThreshold: 1000
        }}
        hostWindow={window}
        confirmAction={vi.fn().mockResolvedValue(true)}
        chooseAction={vi.fn().mockResolvedValue("cancel")}
        initialMode="transactions"
        initialAnalysisMode="annual"
        initialMonth="2026-08"
        onSessionChange={vi.fn()}
        onStateChange={vi.fn()}
        notifyDataChanged={vi.fn()}
        subscribeDataChanges={vi.fn(() => () => undefined)}
        getCsvMapping={vi.fn()}
        saveCsvMapping={vi.fn().mockResolvedValue(undefined)}
      />
    );

    const monthSelect = await screen.findByRole("combobox", { name: "编辑月份" });
    const chooseMonth = vi.spyOn(MonthCreationModal.prototype, "open").mockImplementation(function (this: MonthCreationModal) {
      (this as unknown as { onChoose: (value: string) => void }).onChoose("2026-09");
    });
    const createButton = await screen.findByRole("button", { name: "创建月份" });
    fireEvent.click(createButton);
    await waitFor(() => expect((monthSelect as HTMLSelectElement).value).toBe("2026-09"));
    expect(createMonth).toHaveBeenCalledWith("2026-09");
    chooseMonth.mockRestore();

    fireEvent.click(screen.getByRole("button", { name: "删除月份" }));
    await waitFor(() => expect((monthSelect as HTMLSelectElement).value).toBe("2026-08"));
    expect(deleteMonth).toHaveBeenCalledWith("2026-09", expect.any(Number));
    expect(month).toHaveBeenLastCalledWith("2026-08");
    expect(await screen.findByRole("textbox", { name: "项目 恢复商品" })).toBeTruthy();
  });

  it("restores a month draft and reports an external revision change", async () => {
    const snapshot: MonthEditorDraftSnapshot = {
      kind: "transactions",
      month: "2026-08",
      workspace: monthWorkspace(3),
      categories: [category],
      issues: []
    };
    const api = monthApi({
      month: vi.fn().mockResolvedValue(monthWorkspace(4)),
      categories: vi.fn().mockResolvedValue({
        revision: 1,
        rows: [category]
      }),
      ruleWorkspaceShell: vi.fn().mockResolvedValue({
        categories_revision: 4,
        rules_revision: 5,
        categories: [category],
        rules: []
      })
    });
    const onSessionChange = vi.fn();

    render(
      <MonthEditor
        api={api}
        hostWindow={window}
        month="2026-08"
        months={["2026-08"]}
        dataVersion={0}
        reconciliationTolerance={100}
        onDeleted={vi.fn()}
        onSaved={vi.fn()}
        initialDraft={snapshot}
        onSessionChange={onSessionChange}
        getCsvMapping={vi.fn()}
        saveCsvMapping={vi.fn()}
      />
    );

    expect(screen.getByText("恢复商品")).toBeTruthy();
    expect(screen.getByText("恢复借款")).toBeTruthy();
    await waitFor(() => expect(screen.getByText(
      "草稿已恢复，但其他窗口已修改当前月份；重新加载前不能覆盖保存。"
    )).toBeTruthy());
    expect(onSessionChange).toHaveBeenCalledWith(snapshot);
  });

  it("does not leave a fixed asset save message in the page or carry it to another section", async () => {
    const asset = { id: 1, asset_name: "示例资产", category: "", purchase_price: 20, status: "在用", note: "" };
    const save = vi.fn().mockResolvedValue({ ...monthWorkspace(2), fixed_assets: [{ ...asset, asset_name: "更新资产" }] });
    const api = monthApi({
      month: vi.fn().mockResolvedValue({ ...monthWorkspace(1), fixed_assets: [asset] }),
      saveMonthSection: save
    });
    const props = {
      api, hostWindow: window, month: "2026-08", months: ["2026-08"], dataVersion: 0,
      reconciliationTolerance: 100, onDeleted: vi.fn(), onSaved: vi.fn(), onSessionChange: vi.fn(),
      getCsvMapping: vi.fn(), saveCsvMapping: vi.fn()
    };
    const { rerender } = render(<MonthEditor {...props} activeSection="fixed_assets" />);
    fireEvent.change(await screen.findByDisplayValue("示例资产"), { target: { value: "更新资产" } });
    fireEvent.click(screen.getByRole("button", { name: "保存固定资产" }));
    await waitFor(() => expect(props.onSaved).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByText(/正在保存/)).toBeNull());
    expect(screen.queryByText("固定资产已保存。")).toBeNull();
    rerender(<MonthEditor {...props} activeSection="assets" />);
    expect(screen.queryByText("固定资产已保存。")).toBeNull();
    rerender(<MonthEditor {...props} activeSection="debts" />);
    expect(screen.queryByText("固定资产已保存。")).toBeNull();
  });

  it("restores category and rule drafts without replacing local names", async () => {
    const workspace = createRuleWorkspaceFixture();
    const snapshot: RulesEditorDraftSnapshot = {
      kind: "rules",
      workspace,
      category_dirty: true,
      rule_dirty: false,
      analytics_ready: true
    };
    const api = configurationApi({
      ruleWorkspaceShell: vi.fn().mockResolvedValue({
        categories_revision: 4,
        rules_revision: 5,
        categories: [{ ...category, name: "数据库分类" }],
        rules: []
      }),
      ruleWorkspaceAnalytics: vi.fn().mockResolvedValue({
        categories_revision: 4,
        rules_revision: 5,
        categories: [{ ...category, name: "数据库分类" }],
        rules: [],
        recommendations: [],
        rule_conflicts: [],
        summary: workspace.summary
      })
    });
    const onSessionChange = vi.fn();

    render(
      <RulesEditor
        app={{} as App}
        api={api}
        hostWindow={window}
        dataVersion={0}
        initialDraft={snapshot}
        onSessionChange={onSessionChange}
        onSaved={vi.fn()}
        onDataChanged={vi.fn()}
        confirmAction={vi.fn()}
      />
    );

    expect(within(document.querySelector(".asset-track-category-table") as HTMLElement).getByDisplayValue("恢复分类")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "分类定义" })).toBeTruthy();
    expect(onSessionChange).toHaveBeenCalledWith(expect.objectContaining({
      kind: "rules",
      category_dirty: true,
      rule_dirty: false
    }));
  });

  it("confirms removal of a project's rules from the draft while preserving unrelated rules", async () => {
    const workspace = ruleWorkspaceWithRule();
    workspace.rules = [
      { ...workspace.rules[0], rewrite_product: "聚餐" },
      { ...workspace.rules[0], id: 2, keyword: "火锅", rewrite_product: "聚餐" },
      { ...workspace.rules[0], id: 4, keyword: "聚餐" },
      { ...workspace.rules[0], id: 3, keyword: "单条规则" }
    ];
    const confirm = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const saveRules = vi.fn();
    const api = configurationApi({
      ruleWorkspaceShell: vi.fn().mockResolvedValue(workspace),
      ruleWorkspaceAnalytics: vi.fn().mockResolvedValue(workspace),
      saveRules
    });
    render(<RulesEditor app={{} as App} api={api} hostWindow={window} dataVersion={0}
      initialDraft={{ kind: "rules", workspace, category_dirty: false, rule_dirty: true, analytics_ready: true, active_section: "matching" }}
      onSessionChange={vi.fn()} onSaved={vi.fn()} onDataChanged={vi.fn()} confirmAction={confirm} />);
    const group = screen.getByText("聚餐").closest("tr")!;
    fireEvent.click(within(group).getByRole("button", { name: "删除" }));
    expect(confirm).toHaveBeenCalledWith("删除整组规则？", "将从草稿中删除「聚餐」的全部 3 条规则。已保存流水不受影响。", "删除规则");
    expect(screen.getByText("聚餐")).toBeTruthy();
    fireEvent.click(within(group).getByRole("button", { name: "删除" }));
    await waitFor(() => expect(screen.queryByText("聚餐")).toBeNull());
    expect(screen.getByRole("cell", { name: "单条规则" })).toBeTruthy();
    expect(saveRules).not.toHaveBeenCalled();
  });

  it("blocks every configuration save entry after a revision conflict", async () => {
    const workspace = createRuleWorkspaceFixture();
    const snapshot: RulesEditorDraftSnapshot = {
      kind: "rules",
      workspace,
      category_dirty: true,
      rule_dirty: false,
      analytics_ready: true,
      active_section: "matching"
    };
    const analytics = {
      categories_revision: workspace.categories_revision,
      rules_revision: workspace.rules_revision,
      categories: workspace.categories,
      rules: workspace.rules,
      recommendations: [],
      historical_products: [],
      rule_conflicts: [],
      summary: workspace.summary
    };
    const api = configurationApi({
      ruleWorkspaceShell: vi.fn().mockResolvedValue({
        categories_revision: workspace.categories_revision,
        rules_revision: workspace.rules_revision,
        categories: workspace.categories,
        rules: workspace.rules
      }),
      ruleWorkspaceAnalytics: vi.fn().mockResolvedValue(analytics),
      saveCategories: vi.fn().mockRejectedValue(new AssetTrackError({ code: "revision_conflict", status: 409 }))
    });
    const onSessionChange = vi.fn();
    const ref = createRef<RulesEditorHandle>();

    render(
      <RulesEditor
        ref={ref}
        app={{} as App}
        api={api}
        hostWindow={window}
        dataVersion={0}
        section="categories"
        initialDraft={snapshot}
        onSessionChange={onSessionChange}
        onSaved={vi.fn()}
        onDataChanged={vi.fn()}
        confirmAction={vi.fn()}
      />
    );

    const saveButton = await screen.findByRole("button", { name: "保存分类" });
    expect(onSessionChange).toHaveBeenCalledWith(expect.objectContaining({ active_section: "categories" }));
    fireEvent.click(saveButton);
    await waitFor(() => expect(saveButton).toHaveProperty("disabled", true));
    await expect(ref.current?.save()).resolves.toBe(false);
    await expect(ref.current?.saveAll()).resolves.toBe(false);
  });

  it("does not let an older analytics response replace a saved category snapshot", async () => {
    const workspace = createRuleWorkspaceFixture();
    const snapshot: RulesEditorDraftSnapshot = {
      kind: "rules",
      workspace,
      category_dirty: true,
      rule_dirty: false,
      analytics_ready: true
    };
    let resolveOld!: (value: typeof workspace & Record<string, unknown>) => void;
    let resolveNew!: (value: typeof workspace & Record<string, unknown>) => void;
    const oldAnalytics = new Promise<typeof workspace & Record<string, unknown>>((resolve) => { resolveOld = resolve; });
    const newAnalytics = new Promise<typeof workspace & Record<string, unknown>>((resolve) => { resolveNew = resolve; });
    const savedCategory = { ...category, name: "保存后分类" };
    const ruleWorkspaceAnalytics = vi.fn()
      .mockImplementationOnce(() => oldAnalytics)
      .mockImplementationOnce(() => newAnalytics);
    const api = configurationApi({
      ruleWorkspaceShell: vi.fn().mockResolvedValue({
        categories_revision: workspace.categories_revision,
        rules_revision: workspace.rules_revision,
        categories: workspace.categories,
        rules: workspace.rules
      }),
      ruleWorkspaceAnalytics,
      saveCategories: vi.fn().mockResolvedValue({
        revision: workspace.categories_revision + 1,
        rules_revision: workspace.rules_revision,
        rows: [savedCategory]
      })
    });
    const ref = createRef<RulesEditorHandle>();

    render(
      <RulesEditor
        ref={ref}
        app={{} as App}
        api={api}
        hostWindow={window}
        dataVersion={0}
        section="categories"
        initialDraft={snapshot}
        onSessionChange={vi.fn()}
        onSaved={vi.fn()}
        onDataChanged={vi.fn()}
        confirmAction={vi.fn()}
      />
    );

    await waitFor(() => expect(ruleWorkspaceAnalytics).toHaveBeenCalledTimes(1));
    const savePromise = ref.current?.save();
    await waitFor(() => expect(ruleWorkspaceAnalytics).toHaveBeenCalledTimes(2));
    resolveNew({
      ...workspace,
      categories_revision: workspace.categories_revision + 1,
      categories: [savedCategory],
      rules: workspace.rules,
      recommendations: [],
      historical_products: [],
      rule_conflicts: [],
      summary: workspace.summary
    });
    await expect(savePromise).resolves.toBe(true);
    resolveOld({
      ...workspace,
      categories: [{ ...category, name: "旧 analytics 分类" }],
      rules: workspace.rules,
      recommendations: [],
      historical_products: [],
      rule_conflicts: [],
      summary: workspace.summary
    });
    await waitFor(() => expect(within(document.querySelector(".asset-track-category-table") as HTMLElement).getByDisplayValue("保存后分类")).toBeTruthy());
    expect(within(document.querySelector(".asset-track-category-table") as HTMLElement).queryByText("旧 analytics 分类")).toBeNull();
  });

  it("uses the new rules revision when saving category and rule drafts together", async () => {
    const workspace = ruleWorkspaceWithRule();
    const snapshot: RulesEditorDraftSnapshot = {
      kind: "rules",
      workspace,
      category_dirty: true,
      rule_dirty: true,
      analytics_ready: true
    };
    const analytics = {
      categories_revision: 6,
      rules_revision: 7,
      categories: [{ ...category, name: "恢复分类" }],
      rules: workspace.rules,
      recommendations: [],
      historical_products: [],
      rule_conflicts: [],
      summary: workspace.summary
    };
    const api = configurationApi({
      ruleWorkspaceShell: vi.fn().mockResolvedValue({
        categories_revision: 4,
        rules_revision: 5,
        categories: [{ ...category, name: "数据库分类" }],
        rules: workspace.rules
      }),
      saveCategories: vi.fn().mockResolvedValue({
        revision: 6,
        rows: [{ ...category, name: "恢复分类" }]
      }),
      ruleWorkspaceAnalytics: vi.fn().mockResolvedValue(analytics),
      saveRules: vi.fn().mockResolvedValue(undefined)
    });
    const ref = createRef<RulesEditorHandle>();

    render(
      <RulesEditor
        ref={ref}
        app={{} as App}
        api={api}
        hostWindow={window}
        dataVersion={0}
        initialDraft={snapshot}
        onSessionChange={vi.fn()}
        onSaved={vi.fn()}
        onDataChanged={vi.fn()}
        confirmAction={vi.fn()}
      />
    );

    await waitFor(() => expect(screen.getAllByDisplayValue("恢复分类").length).toBeGreaterThan(0));
    await expect(ref.current?.save()).resolves.toBe(true);
    const mocks = api as unknown as Record<string, { mock: { calls: unknown[][] } }>;
    expect(mocks.saveCategories.mock.calls)
      .toContainEqual([4, workspace.categories]);
    expect(mocks.saveRules.mock.calls)
      .toContainEqual([7, expect.any(Array), { source_page: "配置/匹配规则" }]);
  });

  it.each([
    ["assets", "资产账户", "在本页维护当月账户和月末余额。"],
    ["fixed_assets", "固定资产（0 项）", "固定资产不计入总资产、对账和消费计算。"]
  ] as const)("keeps transaction validation messages off the %s subpage", (section, title, hint) => {
    const snapshot: MonthEditorDraftSnapshot = {
      kind: "transactions",
      month: "2026-08",
      workspace: monthWorkspace(1),
      categories: [category],
      issues: [{
        row_index: 0,
        type: "支出",
        field: "分类",
        issue: "支出未选择有效分类",
        severity: "警告",
        blocking: false
      }],
      active_section: section,
      dirty_sections: ["transactions"]
    };

    render(
      <MonthEditor
        api={monthApi()}
        hostWindow={window}
        month="2026-08"
        months={["2026-08"]}
        dataVersion={0}
        reconciliationTolerance={100}
        activeSection={section}
        onDeleted={vi.fn()}
        onSaved={vi.fn()}
        initialDraft={snapshot}
        onSessionChange={vi.fn()}
        getCsvMapping={vi.fn()}
        saveCsvMapping={vi.fn()}
      />
    );

    expect(screen.getByRole("heading", { name: title })).toBeTruthy();
    expect(screen.getByText(hint)).toBeTruthy();
    expect(screen.queryByText("草稿有提醒")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("recalculates reconciliation for repayments in the loaded month", async () => {
    const workspace = debtReconciliationWorkspace();
    workspace.debts[0] = { ...workspace.debts[0], remaining_amount: 0,
      repayments: [{ date: "2026-02-15", amount: 200 }], is_paid: true, paid_date: "2026-02-15" };
    const snapshot: MonthEditorDraftSnapshot = {
      kind: "transactions",
      month: "2026-02",
      workspace,
      categories: [],
      issues: []
    };
    const api = monthApi({
      month: vi.fn().mockResolvedValue(workspace),
      categories: vi.fn().mockResolvedValue({
        revision: 1,
        rows: []
      }),
      ruleWorkspaceShell: vi.fn().mockResolvedValue({
        categories_revision: 1,
        rules_revision: 1,
        categories: [],
        rules: []
      })
    });

    render(
      <MonthEditor
        api={api}
        hostWindow={window}
        month="2026-02"
        months={["2026-01", "2026-02"]}
        dataVersion={0}
        reconciliationTolerance={100}
        onDeleted={vi.fn()}
        onSaved={vi.fn()}
        initialDraft={snapshot}
        onSessionChange={vi.fn()}
        getCsvMapping={vi.fn()}
        saveCsvMapping={vi.fn()}
      />
    );

    const metrics = screen.getByLabelText("本月摘要");
    expect(within(metrics).queryByText("-¥200.0")).toBeNull();
    expect(within(metrics).getAllByText("¥0.0").length).toBeGreaterThan(0);
  });
});
