import { describe, expect, it } from "vitest";
import { categoryKey } from "../../src/database/schema";
import { fixture } from "./databaseTestFixtures";

const food = categoryKey("餐饮基础");
const other = categoryKey("餐饮改善");

async function ledger() {
  const { repository } = fixture();
  const saved = await repository.saveMonth("2026-01", 0,
    [{ account_key: "cash-default", balance: 100 }],
    [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }],
    [{ transaction_date: "2026-01-01", type: "支出", category: "餐饮基础", category_key: food,
      product: "旧拿铁大杯", counterparty: "旧商户", amount: 20 }], []);
  return { repository, id: saved.transactions[0].id! };
}

function expense(keyword: string, category_key = food, extra = {}) {
  return { keyword, transaction_type: "支出", category_key, ...extra };
}

describe("historical rename matching-rule impact", () => {
  it("previews shared and scoped keywords and keeps all rules unchanged by default", async () => {
    const { repository, id } = await ledger();
    const stored = await repository.saveRules(repository.rules().revision, [
      expense('商品:"旧拿铁大杯" AND 交易对方:"旧商户"'),
      expense("旧拿铁大杯"),
      expense('商品:"旧拿铁"'),
      expense('交易对方:"旧拿铁大杯"')
    ]);
    const preview = repository.previewProductRename({ transaction_ids: [id], target_product: "新豆 (AND)" });
    expect(preview.rule_impact.affected).toMatchObject([
      { keyword: '商品:"旧拿铁大杯" AND 交易对方:"旧商户"', replacement: '商品:"新豆 (and)" AND 交易对方:"旧商户"', shared: false },
      { keyword: "旧拿铁大杯", replacement: '"新豆 (and)"', shared: true },
      { keyword: '商品:"旧拿铁"', replacement: null }
    ]);
    const result = await repository.applyProductRename({ transaction_ids: [id], target_product: preview.target_product,
      expected_month_revisions: { "2026-01": 1 } });
    expect(result.updated_rule_count).toBe(0);
    expect(repository.rules().revision).toBe(stored.revision);
  });

  it("renames counterparty conditions and transactions together, preserving scope, amount, category and project", async () => {
    const { repository, id } = await ledger();
    const saved = await repository.saveRules(repository.rules().revision, [
      expense('商品:"旧拿铁大杯" AND 交易对方:"旧商户"', food,
        { match_amount_minor: 2000, rewrite_product: "工作日早餐" }),
      expense('商品:"旧商户"')
    ]);
    const preview = repository.previewCounterpartyRename({ transaction_ids: [id], target_counterparty: "新商户" });
    expect(preview.rule_impact.affected).toMatchObject([
      { id: saved.rows[0].id, keyword: '商品:"旧拿铁大杯" AND 交易对方:"旧商户"', replacement: '商品:"旧拿铁大杯" AND 交易对方:"新商户"' }
    ]);
    const result = await repository.applyCounterpartyRename({ transaction_ids: [id],
      target_counterparty: preview.target_counterparty, expected_month_revisions: { "2026-01": 1 },
      sync_rules: { expected_revision: preview.rule_impact.revision } });
    expect(result.updated_rule_count).toBe(1);
    expect((await repository.getMonth("2026-01")).transactions[0]).toMatchObject({ counterparty: "新商户", amount: 20, product: "旧拿铁大杯" });
    expect(repository.rules().rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: saved.rows[0].id, keyword: '商品:"旧拿铁大杯" AND 交易对方:"新商户"',
        match_amount_minor: 2000, rewrite_product: "工作日早餐", category_key: food }),
      expect.objectContaining({ id: saved.rows[1].id, keyword: '商品:"旧商户"' })
    ]));
    expect(repository.operationDetails(repository.operationLogs(1)[0].operation_id)).toMatchObject({
      metadata: { synced_rules: [expect.objectContaining({ id: saved.rows[0].id, replacement: '商品:"旧拿铁大杯" AND 交易对方:"新商户"' })] }
    });
  });

  it.each([
    [expense('商品:"新拿铁"', other), "same-condition"],
    [expense("新拿铁", other), "match-tie"],
    [expense('商品:"新拿铁"', other, { match_amount_min_minor: 1500, match_amount_max_minor: 2500 }), "amount-overlap"]
  ] as const)("does not write history or rules on collision with %j", async (targetRule, kind) => {
    const { repository, id } = await ledger();
    const amount = kind === "amount-overlap" ? { match_amount_min_minor: 1000, match_amount_max_minor: 2000 } : {};
    const saved = await repository.saveRules(repository.rules().revision, [
      expense('商品:"旧拿铁大杯"', food, amount),
      targetRule
    ]);
    const preview = repository.previewProductRename({ transaction_ids: [id], target_product: "新拿铁" });
    expect(preview.rule_impact.conflicts).toMatchObject([{ kind }]);
    const request = { transaction_ids: [id], target_product: preview.target_product, expected_month_revisions: { "2026-01": 1 } };
    await expect(repository.applyProductRename({ ...request, sync_rules: { expected_revision: preview.rule_impact.revision } }))
      .rejects.toMatchObject({ code: "history.rename_rule_conflict" });
    expect((await repository.getMonth("2026-01")).transactions[0].product).toBe("旧拿铁大杯");
    expect(repository.rules().revision).toBe(saved.revision);
    expect((await repository.applyProductRename(request)).updated_rule_count).toBe(0);
  });

  it("rejects stale rules when syncing without touching transactions", async () => {
    const { repository, id } = await ledger();
    await repository.saveRules(repository.rules().revision, [expense('商品:"旧拿铁大杯"')]);
    const preview = repository.previewProductRename({ transaction_ids: [id], target_product: "新拿铁" });
    const rules = repository.rules();
    await repository.saveRules(rules.revision, rules.rows.map(rule => ({ ...rule, keyword: "另一个商品" })));
    await expect(repository.applyProductRename({ transaction_ids: [id], target_product: preview.target_product,
      expected_month_revisions: { "2026-01": 1 }, sync_rules: { expected_revision: preview.rule_impact.revision } }))
      .rejects.toMatchObject({ status: 409 });
    expect((await repository.getMonth("2026-01")).transactions[0].product).toBe("旧拿铁大杯");
    expect(repository.rules().rows[0].keyword).toBe("另一个商品");
  });
});
