import { describe, expect, it } from "vitest";
import { compileKeyword, convertLegacyKeyword, keywordKey } from "../../src/domain/keywords";
import { RuleMatcher, type RuleRow } from "../../src/domain/rules";
import type { Transaction } from "../../src/types/transactions";

const row: Transaction = { type: "支出", product: "冰拿铁", counterparty: "瑞幸咖啡",
  transaction_date: "2026-11-01", amount: 19.9, category: "" };
const rule = (id: number, keyword: string, normal: Partial<RuleRow> = {}): RuleRow => ({
  id, keyword, transaction_type: "支出", category: "分类" + id, category_key: String(id), ...normal
});

describe("boolean keywords", () => {
  it("supports precedence, one parenthesis level, exclusions and field restrictions", () => {
    const compiled = compileKeyword('(瑞幸 OR 蜜雪冰城) AND 商品:"拿铁" AND NOT 储值');
    if (!("score" in compiled)) throw new Error("Expected a valid expression");
    expect(compiled.score(row)).toBe(4);
    expect(compiled.score({ product: "储值拿铁券", counterparty: "瑞幸咖啡" })).toBeNull();
    expect(compiled.score({ product: "美式", counterparty: "瑞幸拿铁部" })).toBeNull();
    expect(compileKeyword("((瑞幸))")).toEqual({ issue: "depth" });
    expect(compileKeyword("瑞幸 AND NOT (储值)")).toEqual({ issue: "term" });
    expect(compileKeyword("瑞幸 OR NOT 储值")).toEqual({ issue: "term" });
    expect(compileKeyword("A OR B OR C OR D OR E OR F OR G OR H OR I")).toEqual({ issue: "limit" });
    expect(keywordKey("A AND (B OR C)")).toBe(keywordKey("(C AND A) OR (B AND A)"));
  });

  it("uses the successful branch score before amount specificity and leaves category ties for review", () => {
    const rules = [rule(1, "瑞幸 OR 一个从未匹配的长商品词", { match_amount_minor: 1990 }), rule(2, "瑞幸 AND 拿铁")];
    expect(new RuleMatcher(rules).resolve(row)).toMatchObject({ status: "matched", selected_rule_id: 2 });
    const overlapping = [rule(1, "瑞幸"), rule(2, "拿铁 AND 拿铁")];
    expect(new RuleMatcher(overlapping).resolve(row)).toMatchObject({ status: "conflict", rule_ids: [1, 2] });
    expect(new RuleMatcher([overlapping[0], { ...overlapping[1], match_amount_min_minor: 1990, match_amount_max_minor: 5000 }])
      .resolve(row)).toMatchObject({ status: "matched", selected_rule_id: 2 });
  });

  it("keeps old text literal and the two old fields in their original order", () => {
    const literal = compileKeyword(convertLegacyKeyword("coffee and tea"));
    expect(literal).toMatchObject({ text: '"coffee and tea"' });
    if (!("score" in literal)) throw new Error("Expected a valid expression");
    expect(literal.score({ product: "Coffee beans", counterparty: "Tea shop" })).toBeNull();
    expect(literal.score({ product: "Coffee and tea", counterparty: "Shop" })).not.toBeNull();
    expect(convertLegacyKeyword("拿铁｜瑞幸")).toBe('商品:"拿铁" AND 交易对方:"瑞幸"');
  });

  it("matches project conditions without expanding existing unqualified or item keywords", () => {
    const projectOnly = { ...row, product: "", counterparty: "", unified_product_name: "聚餐" };
    expect(new RuleMatcher([rule(1, "项目:聚餐")]).resolve(projectOnly)).toMatchObject({ selected_rule_id: 1 });
    expect(new RuleMatcher([rule(1, "聚餐"), rule(2, "商品:聚餐")]).resolve(projectOnly)).toMatchObject({ status: "none" });
    const qualified = rule(1, "项目:聚餐 AND 交易对方:夜市 AND NOT 商品:储值", { match_amount_max_minor: 5000 });
    const entry = { ...projectOnly, counterparty: "社区夜市", amount: 50 };
    expect(new RuleMatcher([qualified]).resolve(entry)).toMatchObject({ selected_rule_id: 1 });
    expect(new RuleMatcher([qualified]).resolve({ ...entry, amount: 50.01 })).toMatchObject({ status: "none" });
    expect(new RuleMatcher([qualified]).resolve({ ...entry, product: "储值券" })).toMatchObject({ status: "none" });
    expect(convertLegacyKeyword("项目:聚餐")).toBe('"项目:聚餐"');
  });
});
