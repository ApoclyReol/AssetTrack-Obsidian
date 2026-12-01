import { describe, expect, it } from "vitest";
import { CURRENT_SCHEMA_VERSION, categoryKey } from "../../src/database/schema";
import { fixture } from "./databaseTestFixtures";

describe("database read windows", () => {
  it("compares income categories separately from expenses and investment withdrawals", async () => {
    const { repository } = fixture();
    const incomeKey = categoryKey("工资收入");
    const investment = [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }];
    for (const [month, amount] of [["2025-03", 800], ["2025-04", 600], ["2026-02", 900]] as const) {
      await repository.saveMonth(month, 0, [{ account_key: "cash-default", balance: amount }], investment,
        [{ transaction_date: `${month}-01`, type: "收入", category_key: incomeKey, category: "工资收入", product: "工资", amount }], []);
    }
    await repository.saveMonth("2026-03", 0,
      [{ account_key: "cash-default", balance: 1200 }],
      investment,
      [
        { transaction_date: "2026-03-05", type: "收入", category_key: incomeKey,
          category: "工资收入", counterparty: "公司", product: "工资", amount: 1000 },
        { transaction_date: "2026-03-10", type: "收入", category_key: incomeKey,
          category: "工资收入", counterparty: "公司", product: "补发", amount: 200 },
        { transaction_date: "2026-03-09", type: "收入", category: "", product: "补贴", amount: 20 },
        { transaction_date: "2026-03-08", type: "支出", category: "", product: "餐费", amount: 30 },
        { transaction_date: "2026-03-11", type: "提现", account_key: "investment-default",
          category: "", product: "", amount: 50 }
      ], []);
    const overview = repository.monthOverview("2026-03");
    expect(overview.income_transactions?.map((row) => [row.product, row.category, row.amount]))
      .toEqual([["补发", "工资收入", 200], ["补贴", "", 20], ["工资", "工资收入", 1000]]);
    expect(overview.income_comparison).toEqual({
      current: [{ key: "工资收入", label: "工资收入", amount: 1200 }, { key: "", label: "", amount: 20 }],
      previous: [{ key: "工资收入", label: "工资收入", amount: 900 }],
      previousMonths: ["2026-02"]
    });
    expect(overview.spending_comparison?.current.category).toEqual([{ key: "", label: "", amount: 30 }]);
    expect(repository.annual("2026").income_comparison).toEqual({
      current: [{ key: "工资收入", label: "工资收入", amount: 2100 }, { key: "", label: "", amount: 20 }],
      previous: [{ key: "工资收入", label: "工资收入", amount: 800 }],
      previousMonths: ["2025-03"]
    });
  });

  it("applies runtime analysis settings without reopening the repository", async () => {
    const { repository } = fixture();
    const food = categoryKey("餐饮基础");
    const investment = [{
      account_key: "investment-default",
      principal: 0,
      market_value: 0,
      cash_balance: 0
    }];

    await repository.saveMonth(
      "2025-12",
      0,
      [{ account_key: "cash-default", balance: 1000 }],
      investment,
      [],
      []
    );
    await repository.saveMonth(
      "2026-01",
      0,
      [{ account_key: "cash-default", balance: 850 }],
      investment,
      [{
        transaction_date: "2026-01-01",
        type: "支出",
        category_key: food,
        category: "餐饮基础",
        product: "午餐",
        amount: 100
      }],
      []
    );

    const before = await repository.getMonth("2026-01");
    expect(before.computed).not.toBeNull();
    if (!before.computed) throw new Error("expected computed monthly calculation");
    expect(before.computed.big_tickets).toEqual([]);
    expect(before.overview.reconciliation?.explanation.level).toBe("success");

    repository.updateRuntimeSettings({ reconciliationTolerance: 10 });

    const after = await repository.getMonth("2026-01");
    expect(after.computed).not.toBeNull();
    if (!after.computed) throw new Error("expected computed monthly calculation");
    expect(after.computed.big_tickets).toEqual([]);
    expect(after.overview.reconciliation?.explanation.level).toBe("error");
    expect(repository.monthOverview("2026-01").reconciliation?.explanation.level)
      .toBe("error");
  });

  it("defaults product overview and matching rules to one year while system checks stay at five years", async () => {
    const { repository } = fixture();
    const food = categoryKey("餐饮基础");
    const investment = [{
      account_key: "investment-default",
      principal: 0,
      market_value: 0,
      cash_balance: 0
    }];
    const save = (month: string, product: string) => repository.saveMonth(
      month,
      0,
      [{ account_key: "cash-default", balance: 100 }],
      investment,
      [{
        transaction_date: `${month}-01`,
        type: "支出",
        category_key: food,
        category: "餐饮基础",
        counterparty: "测试商户",
        product,
        amount: 20
      }],
      []
    );

    await save("2019-01", "远期商品");
    await save("2026-01", "近期商品");

    const overview = repository.productOverview();
    expect(overview.scope).toMatchObject({
      kind: "analysis",
      from_date: "2025-02-01",
      to_date: "2026-01-31",
      month_count: 12
    });
    expect(overview.groups.map((row) => row.product)).toEqual(["近期商品"]);

    const selected = repository.productOverview({
      from_date: "2019-01-01",
      to_date: "2019-01-31"
    });
    expect(selected.scope).toMatchObject({
      from_date: "2019-01-01",
      to_date: "2019-01-31",
      month_count: 1
    });
    expect(selected.groups.map((row) => row.product)).toEqual(["远期商品"]);

    const health = repository.productHistoryIndex({ issue_filter: "conflict" });
    expect(health.scope).toMatchObject({
      kind: "system-check",
      from_date: "2021-02-01",
      to_date: "2026-01-31",
      month_count: 60
    });
    expect(health.groups).toEqual([]);

    const analytics = repository.ruleWorkspaceAnalytics();
    expect(analytics.scope).toMatchObject({
      kind: "analysis",
      from_date: "2025-02-01",
      to_date: "2026-01-31",
      month_count: 12
    });
    expect(analytics.historical_products.map((row) => row.product)).toEqual(["近期商品"]);
  });

  it("rejects incomplete or reversed product overview date ranges", () => {
    const { repository } = fixture();
    expect(() => repository.productOverview({ from_date: "2026-01-01" }))
      .toThrowError("history.date_range_incomplete");
    expect(() => repository.productOverview({
      from_date: "2026-02-01",
      to_date: "2026-01-31"
    })).toThrowError("history.date_range_invalid");
  });

  it("applies the same system window to rule reports, candidates, and impact previews", async () => {
    const { repository } = fixture();
    const food = categoryKey("餐饮基础");
    const investment = [{
      account_key: "investment-default",
      principal: 0,
      market_value: 0,
      cash_balance: 0
    }];
    const save = (month: string, product: string) => repository.saveMonth(
      month,
      0,
      [{ account_key: "cash-default", balance: 100 }],
      investment,
      [{
        transaction_date: `${month}-01`,
        type: "支出",
        category_key: food,
        category: "餐饮基础",
        counterparty: "测试商户",
        product,
        amount: 20
      }],
      []
    );

    await save("2019-01", "旧窗口商品");
    await save("2026-01", "当前窗口商品");

    const impact = repository.ruleImpactPreview({
      transaction_type: "支出",
      match_scope: "merchant_product",
      counterparty: "测试商户",
      product: "当前窗口商品",
      category_key: food,
      category: "餐饮基础"
    });
    expect(impact.transaction_count).toBe(1);

    const candidates = repository.ruleCandidates("2026-02", [], 1);
    expect(candidates.rows.map((row) => row.product)).toEqual(["当前窗口商品"]);

    const saved = await repository.saveRules(repository.rules().revision, [{
      transaction_type: "支出",
      counterparty: "测试商户",
      product: "当前窗口商品",
      category_key: food,
      category: "餐饮基础"
    }]);
    expect(saved.rows[0]).toMatchObject({
      occurrences: 1,
      last_month: "2026-01",
      last_used_date: "2026-01-01"
    });
  });
});
describe("analysis repository", () => {

  it("keeps tag overlap out of financial totals and reports spending dimensions", async () => {
    const { repository } = fixture();
    const category = categoryKey("餐饮基础");
    const taxonomy = repository.taxonomy();
    await repository.saveTaxonomy(
      taxonomy.attribute_revision,
      taxonomy.groups,
      taxonomy.options,
      taxonomy.tag_revision,
      [...taxonomy.tags, {
        tag_key: "tag-project",
        name: "项目",
        description: "测试标签",
        color: "#2563eb",
        is_active: true,
        sort_order: taxonomy.tags.length
      }]
    );
    const cash = [{ account_key: "cash-default", balance: 825 }];
    const investment = [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }];
    for (const [month, amount] of [["2025-01", 25], ["2025-12", 15]] as const) {
      await repository.saveMonth(month, 0, cash, investment, [{
        transaction_date: `${month}-01`, type: "支出", category_key: category,
        category: "餐饮基础", product: "旅途餐饮", amount, tag_keys: ["tag-travel"]
      }], []);
    }
    await repository.saveMonth(
      "2026-01",
      0,
      [{ account_key: "cash-default", balance: 850 }],
      [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }],
      [
        {
          transaction_date: "2026-01-01",
          type: "支出",
          category_key: category,
          category: "餐饮基础",
          product: "旅行餐饮",
          amount: 100,
          tag_keys: ["tag-travel", "tag-project"]
        },
        {
          transaction_date: "2026-01-02",
          type: "支出",
          category_key: category,
          category: "餐饮基础",
          product: "日常餐饮",
          amount: 50,
          tag_keys: ["tag-travel"]
        },
        {
          transaction_date: "2026-01-03",
          type: "收入",
          category_key: categoryKey("工资收入"),
          category: "工资收入",
          product: "工资",
          amount: 1000,
          tag_keys: ["tag-project"]
        }
      ],
      []
    );
    const monthly = repository.monthOverview("2026-01");
    expect(monthly.metrics?.total_expense).toBe(150);
    expect(monthly.tag_summary).toEqual(expect.arrayContaining([
      expect.objectContaining({ tag: "旅行", amount: 150, transaction_count: 2 }),
      expect.objectContaining({ tag: "项目", amount: 100, transaction_count: 1 })
    ]));
    expect((monthly.tag_summary ?? []).reduce((total, row) => total + row.amount, 0)).toBe(250);
    expect(monthly.attribute_summary).toEqual(expect.arrayContaining([
      expect.objectContaining({ attribute: "必要", amount: 150 })
    ]));
    expect(monthly.spending_comparison?.current.tag).toContainEqual({ key: "tag-travel", label: "旅行", amount: 150 });
    expect(monthly.spending_comparison).toMatchObject({
      previous: { tag: [{ key: "tag-travel", label: "旅行", amount: 15 }] },
      previousMonths: ["2025-12"]
    });
    const annual = repository.annual("2026");
    expect(annual.spending_comparison).toMatchObject({
      previous: { tag: [{ key: "tag-travel", label: "旅行", amount: 25 }] },
      previousMonths: ["2025-01"]
    });
    expect(annual.quarterly_trend).toEqual([
      { period: "2025 Q1", total_income: 0, total_expense: 25, savings_rate: null },
      { period: "2025 Q4", total_income: 0, total_expense: 15, savings_rate: null },
      { period: "2026 Q1", total_income: 1000, total_expense: 150, savings_rate: 85 }
    ]);
    expect(annual.metrics.total_expense).toBe(150);
    expect(annual.cost_audit.tags).toEqual(expect.arrayContaining([
      expect.objectContaining({ tag: "旅行", total: 150, trend: [{ month: "2026-01", amount: 150 }] }),
      expect.objectContaining({ tag: "项目", total: 100 })
    ]));
  });

it("matches the synthetic cross-month financial baseline", async () => {
    const { repository } = fixture();
    const wage = categoryKey("工资收入");
    const food = categoryKey("餐饮基础");
    await repository.saveMonth(
      "2025-12",
      0,
      [{ account_key: "cash-default", balance: 1000 }],
      [{
        account_key: "investment-default",
        principal: 200,
        market_value: 220,
        cash_balance: 10
      }],
      [
        {
          transaction_date: "2025-12-01",
          type: "收入",
          category_key: wage,
          category: "工资收入",
          product: "工资",
          amount: 5000
        },
        {
          transaction_date: "2025-12-02",
          type: "支出",
          category_key: food,
          category: "餐饮基础",
          product: "餐饮",
          amount: 1000
        },
        {
          transaction_date: "2025-12-03",
          type: "代付",
          category_key: food,
          category: "餐饮基础",
          product: "代买",
          amount: 100
        },
        {
          transaction_date: "2025-12-04",
          type: "加仓",
          category: "",
          product: "理财转入",
          amount: 200
        },
        {
          transaction_date: "2025-12-05",
          type: "提现",
          category: "",
          product: "理财转出",
          amount: 50
        }
      ],
      []
    );
    expect((await repository.getMonth("2025-12")).overview.category_summary)
      .toEqual(expect.arrayContaining([{ category: "餐饮基础", amount: 900 }]));
    expect(repository.annual("2025").cost_audit).toMatchObject({
      total_expense: 900,
      categories: [expect.objectContaining({ category: "餐饮基础", total: 900 })]
    });
    await repository.saveMonth(
      "2026-01",
      0,
      [{ account_key: "cash-default", balance: 1400 }],
      [{
        account_key: "investment-default",
        principal: 300,
        market_value: 330,
        cash_balance: 20
      }],
      [
        {
          transaction_date: "2026-01-01",
          type: "收入",
          category_key: wage,
          category: "工资收入",
          product: "工资",
          amount: 6000
        },
        {
          transaction_date: "2026-01-02",
          type: "支出",
          category_key: food,
          category: "餐饮基础",
          product: "餐饮",
          amount: 1500
        }
      ],
      []
    );
    const annual = repository.annual("2026");
    expect(annual.latest).toMatchObject({
      total_income: 6000,
      total_expense: 1500,
      total_assets: 1700,
      cost_assets: 1700,
      market_net_assets: 1750,
      savings_rate: 75,
      discrepancy: -4100
    });
    expect(repository.currentAsset()).toMatchObject({
      cost_assets: 1700,
      market_net_assets: 1750,
      total_assets: 1700,
      market_value: 330,
      investment_cash: 20
    });
    expect((await repository.getMonth("2026-01")).overview.investment)
      .toMatchObject({
        comparison: {
          available: true,
          previous_position: 230,
          amount_delta: 120,
          percent_delta: 52.2
        }
      });
    const fullMonth = await repository.getMonth("2026-01");
    expect(repository.monthOverview("2026-01")).toEqual(fullMonth.overview);
  });

it("tracks positions by account and monthly gain for the whole portfolio", async () => {
    const { manager, repository } = fixture();
    manager.connection().prepare(`
      INSERT INTO account_definitions
        (account_key,name,account_type,is_active,sort_order)
      VALUES (?,?,?,?,?)
    `).run("investment-b", "券商 B", "investment", 1, 2);

    const investmentAccounts = [
      { account_key: "investment-default", principal: 100, market_value: 110, cash_balance: 10 },
      { account_key: "investment-b", principal: 200, market_value: 210, cash_balance: 5 }
    ];
    await repository.saveMonth(
      "2025-12",
      0,
      [{ account_key: "cash-default", balance: 1000 }],
      investmentAccounts,
      [],
      []
    );
    await repository.saveMonth(
      "2026-01",
      0,
      [{ account_key: "cash-default", balance: 1000 }],
      [
        { account_key: "investment-default", principal: 150, market_value: 160, cash_balance: 12 },
        { account_key: "investment-b", principal: 180, market_value: 190, cash_balance: 6 }
      ],
      [
        {
          transaction_date: "2026-01-03",
          type: "加仓",
          account_key: "investment-default",
          category: "",
          product: "理财转入",
          amount: 50
        },
        {
          transaction_date: "2026-01-04",
          type: "提现",
          account_key: "investment-b",
          category: "",
          product: "理财转出",
          amount: 20
        }
      ],
      []
    );

    const overview = (await repository.getMonth("2026-01")).overview;
    expect(overview.investment_accounts).toMatchObject([
      { account_key: "investment-default", principal: 150, position: 172 },
      { account_key: "investment-b", principal: 180, position: 196 }
    ]);
    expect(overview.investment_accounts?.[0]).not.toHaveProperty("roi_percent");
    expect(overview.investment?.comparison).toMatchObject({ previous_position: 335, amount_delta: 3 });

  });

it("retains negative net category totals instead of dropping them", async () => {
    const { repository } = fixture();
    const food = categoryKey("餐饮基础");
    await repository.saveMonth(
      "2026-01",
      0,
      [{ account_key: "cash-default", balance: 100 }],
      [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }],
      [{
        transaction_date: "2026-01-01",
        type: "代付",
        category_key: food,
        category: "餐饮基础",
        product: "代买",
        amount: 20
      }],
      []
    );
    expect((await repository.getMonth("2026-01")).overview.category_summary)
      .toEqual([{ category: "餐饮基础", amount: -20 }]);
  });

it("summarizes recurring expenses by product without changing schema", async () => {
    const { repository, manager } = fixture();
    const subscription = categoryKey("订阅服务");
    await repository.saveMonth(
      "2026-01",
      0,
      [{ account_key: "cash-default", balance: 100 }],
      [{
        account_key: "investment-default",
        principal: 0,
        market_value: 0,
        cash_balance: 0
      }],
      [
        {
          transaction_date: "2026-01-02",
          type: "支出",
          category_key: subscription,
          category: "订阅服务",
          counterparty: "平台甲",
          product: "会员",
          amount: 10
        },
        {
          transaction_date: "2026-01-20",
          type: "支出",
          category_key: subscription,
          category: "订阅服务",
          counterparty: "平台乙",
          product: "会员",
          amount: 20
        }
      ],
      []
    );
    expect(repository.annual("2026").recurring_expenses).toEqual([{
      product: "会员",
      category: "订阅服务",
      months_count: 1,
      transaction_count: 2,
      total: 30,
      average_amount: 15,
      latest_amount: 20,
      last_date: "2026-01-20"
    }]);
    expect(manager.validate(false).schema_version).toBe(CURRENT_SCHEMA_VERSION);
  });

it("matches the frozen Python obsidian-v1 golden fixture", async () => {
    const { manager, repository } = fixture();
    const db = manager.connection();
    db.prepare("DELETE FROM account_definitions WHERE account_key='cash-default'").run();
    const account = db.prepare(`
      INSERT INTO account_definitions
        (account_key,name,account_type,is_active,sort_order)
      VALUES (?,?,'cash',1,?)
    `);
    [
      ["cash-boc", "中国银行"],
      ["cash-ccb", "建设银行"],
      ["cash-alipay", "支付宝"],
      ["cash-wechat", "微信"]
    ].forEach(([key, name], index) => account.run(key, name, index));
    const wage = categoryKey("工资收入");
    const home = categoryKey("居住固定");
    const food = categoryKey("餐饮基础");
    const traffic = categoryKey("交通通勤");
    await repository.saveMonth(
      "2025-12",
      0,
      [
        { account_key: "cash-boc", balance: 600 },
        { account_key: "cash-ccb", balance: 200 },
        { account_key: "cash-alipay", balance: 150 },
        { account_key: "cash-wechat", balance: 50 }
      ],
      [{
        account_key: "investment-default",
        principal: 200,
        market_value: 220,
        cash_balance: 10
      }],
      [
        {
          transaction_date: "2025-12-01", type: "收入",
          category_key: wage, category: "工资收入", product: "工资", amount: 5000
        },
        {
          transaction_date: "2025-12-02", type: "支出",
          category_key: home, category: "居住固定", product: "房租", amount: 1000
        },
        {
          transaction_date: "2025-12-03", type: "代付",
          category: "", product: "代买", amount: 100
        },
        {
          transaction_date: "2025-12-04", type: "加仓",
          category: "", product: "理财转入", amount: 200
        },
        {
          transaction_date: "2025-12-05", type: "提现",
          category: "", product: "理财转出", amount: 50
        }
      ],
      [
        {
          asset_key: "phone-a", asset_name: "手机", category: "电子设备",
          purchase_price: 5000, status: "在用", note: ""
        },
        {
          asset_key: "phone-b", asset_name: "手机", category: "电子设备",
          purchase_price: 3000, status: "闲置", note: ""
        }
      ]
    );
    await repository.saveMonth(
      "2026-01",
      0,
      [
        { account_key: "cash-boc", balance: 800 },
        { account_key: "cash-ccb", balance: 250 },
        { account_key: "cash-alipay", balance: 250 },
        { account_key: "cash-wechat", balance: 100 }
      ],
      [{
        account_key: "investment-default",
        principal: 300,
        market_value: 330,
        cash_balance: 20
      }],
      [
        {
          transaction_date: "2026-01-01", type: "收入",
          category_key: wage, category: "工资收入", product: "工资", amount: 6000
        },
        {
          transaction_date: "2026-01-02", type: "支出",
          category_key: food, category: "餐饮基础", product: "餐饮", amount: 1500
        }
      ],
      (await repository.getMonth("2026-01")).fixed_assets
    );
    db.prepare(`
      INSERT INTO debt_manager
        (description,counterparty,amount,start_date,is_paid,paid_date)
      VALUES ('信用借款','银行',200,'2026-01-01',0,NULL),
             ('朋友欠款','朋友',-50,'2026-01-01',0,NULL)
    `).run();
    await repository.saveMonth(
      "2026-03",
      0,
      [
        { account_key: "cash-boc", balance: 1200 },
        { account_key: "cash-ccb", balance: 0 },
        { account_key: "cash-alipay", balance: 0 },
        { account_key: "cash-wechat", balance: 0 }
      ],
      [{
        account_key: "investment-default",
        principal: 300,
        market_value: 310,
        cash_balance: 0
      }],
      [{
        transaction_date: "2026-03-01", type: "支出",
        category_key: traffic, category: "交通通勤", product: "交通", amount: 100
      }],
      []
    );
    await repository.createMonth("2026-04");
    const result = [
      ...repository.annual("2025").rows,
      ...repository.annual("2026").rows
    ];
    const byMonth = new Map(result.map((row) => [row.month, row]));
    expect(byMonth.get("2025-12")).toMatchObject({
      total_income: 5000,
      total_expense: 900,
      total_assets: 1200,
      theoretical_expense: null
    });
    expect(byMonth.get("2026-01")).toMatchObject({
      total_income: 6000,
      total_expense: 1500,
      total_assets: 1550,
      theoretical_expense: 5750,
      discrepancy: -4250,
      savings_rate: 75
    });
    expect(byMonth.get("2026-03")).toMatchObject({
      total_income: 0,
      total_expense: 100,
      theoretical_expense: null,
      savings_rate: null
    });
  });

it("excludes draft months from analysis and current assets", async () => {
    const { repository } = fixture();
    await repository.saveMonth(
      "2026-01",
      0,
      [{ account_key: "cash-default", balance: 1000 }],
      [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }],
      [],
      []
    );
    await repository.createMonth("2026-02");

    expect(repository.annual("2026").months).toEqual(["2026-01"]);
    expect(repository.currentAsset()).toMatchObject({ month: "2026-01", cash: 1000 });
    expect(repository.monthOverview("2026-02")).toEqual({ available: false });
    const draft = await repository.getMonth("2026-02");
    expect(draft.overview).toMatchObject({
      available: true,
      reconciliation: {
        available: false,
        theoretical: { previous_cash: 1000 }
      }
    });
  });

it("uses category keys when annual cost audit display names are stale", async () => {
    const { manager, repository } = fixture();
    const food = categoryKey("餐饮基础");
    await repository.saveMonth(
      "2026-01",
      0,
      [{ account_key: "cash-default", balance: 100 }],
      [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }],
      [{
        transaction_date: "2026-01-01",
        type: "支出",
        category_key: food,
        category: "餐饮基础",
        product: "午餐",
        amount: 20
      }],
      []
    );
    await manager.write((db) => {
      db.prepare("UPDATE transactions SET category=? WHERE month=?").run("旧分类名称", "2026-01");
    });

    expect(repository.annual("2026").cost_audit.categories).toEqual(
      expect.arrayContaining([expect.objectContaining({ category: "餐饮基础", total: 20 })])
    );
  });

it("filters big-ticket comparisons and applies the anomaly threshold", async () => {
    const { repository } = fixture();
    const food = categoryKey("餐饮基础");
    const big = categoryKey("大件大额");
    const investment = [{
      account_key: "investment-default",
      principal: 0,
      market_value: 0,
      cash_balance: 0
    }];
    await repository.saveMonth(
      "2025-12",
      0,
      [{ account_key: "cash-default", balance: 1000 }],
      investment,
      [
        {
          transaction_date: "2025-12-01", type: "支出",
          category_key: food, category: "餐饮基础",
          counterparty: "", product: "餐饮", amount: 100
        },
        {
          transaction_date: "2025-12-02", type: "支出",
          category_key: big, category: "大件大额",
          counterparty: "", product: "电脑", amount: 5000
        }
      ],
      []
    );
    await repository.saveMonth(
      "2026-01",
      0,
      [{ account_key: "cash-default", balance: 900 }],
      investment,
      [
        {
          transaction_date: "2026-01-01", type: "支出",
          category_key: food, category: "餐饮基础",
          counterparty: "", product: "餐饮", amount: 250
        },
        {
          transaction_date: "2026-01-02", type: "支出",
          category_key: big, category: "大件大额",
          counterparty: "", product: "相机", amount: 8000
        }
      ],
      []
    );
    const overview = (await repository.getMonth("2026-01")).overview;
    expect(
      overview.category_comparison?.rows.map((row) => row.category)
    ).not.toContain("大件大额");
    expect(
      overview.anomalies?.category_changes.some(
        (row) => row["分类"] === "餐饮基础"
      )
    ).toBe(true);
    expect(
      overview.anomalies?.category_changes.some(
        (row) => row["分类"] === "大件大额"
      )
    ).toBe(false);
  });

  it("normalizes product keys when detecting new big-ticket items", async () => {
    const { repository } = fixture();
    const food = categoryKey("餐饮基础");
    const investment = [{
      account_key: "investment-default",
      principal: 0,
      market_value: 0,
      cash_balance: 0
    }];
    await repository.saveMonth(
      "2025-12",
      0,
      [{ account_key: "cash-default", balance: 1000 }],
      investment,
      [{
        transaction_date: "2025-12-01",
        type: "支出",
        category_key: food,
        category: "餐饮基础",
        product: "Apple",
        amount: 2000
      }],
      []
    );
    await repository.saveMonth(
      "2026-01",
      0,
      [{ account_key: "cash-default", balance: 900 }],
      investment,
      [{
        transaction_date: "2026-01-01",
        type: "支出",
        category_key: food,
        category: "餐饮基础",
        product: " apple ",
        amount: 2000
      }],
      []
    );

    expect((await repository.getMonth("2026-01")).overview.anomalies?.new_big_items).toEqual([]);
  });
});


it("analyzes custom attributes over the latest twelve data months across gaps", async () => {
  const { repository } = fixture();
  const taxonomy = repository.taxonomy();
  await repository.saveTaxonomy(taxonomy.attribute_revision,
    [...taxonomy.groups, { group_key: "custom-frequency", selection_mode: "single", name: "自定义频率", is_active: true, sort_order: 99 }],
    [...taxonomy.options, { attribute_key: "custom-value", group_key: "custom-frequency", name: "自定义项目", is_active: true, sort_order: 0 }],
    taxonomy.tag_revision, taxonomy.tags);
  const categories = repository.categories();
  await repository.saveCategories(categories.revision, categories.rows.map((row) => ({ ...row,
    attribute_keys: row.name === "餐饮基础" ? ["custom-value"] : row.attribute_keys })));
  const months = ["2024-01", "2024-03", "2024-05", "2024-07", "2024-09", "2024-11", "2025-01", "2025-03", "2025-05", "2025-07", "2025-09", "2025-11", "2026-01"];
  for (const month of months) {
    await repository.saveMonth(month, 0, [{ account_key: "cash-default", balance: 100 }],
      [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }],
      [{ transaction_date: `${month}-02`, type: "支出", product: "午餐", category_key: categoryKey("餐饮基础"), category: "餐饮基础", amount: 10 }], []);
  }
  const analysis = repository.annual("2026");
  expect(analysis.attribute_expense_months).toEqual(months.slice(1));
  expect(analysis.attribute_expenses?.find((row) => row.attribute_key === "custom-value"))
    .toMatchObject({ group: "自定义频率", attribute: "自定义项目", rows: [{ product: "午餐", months_count: 12, total: 120 }] });
});
