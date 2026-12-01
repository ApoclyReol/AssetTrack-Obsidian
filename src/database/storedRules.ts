import type { DatabaseSync } from "node:sqlite";
import { keywordFields } from "../domain/keywords";
import { RuleMatcher } from "../domain/rules";
import { readRuleAmountFields } from "../domain/ruleAmounts";
import { rows, text, type Row } from "./repositoryPrimitives";

export function storedRuleRows(db: DatabaseSync): Row[] {
  return rows(db.prepare(`SELECT r.*,d.name AS category,d.is_active AS category_active
    FROM auto_rules r JOIN category_definitions d ON d.category_key=r.category_key ORDER BY r.id`).all()).map((row) => {
    const fields = keywordFields(text(row.keyword));
    const min = Number(row.min_minor);
    const max = Number(row.max_minor);
    return { ...row, ...fields,
      match_amount_minor: min === max ? min : null,
      match_amount_min_minor: min === max ? null : min || null,
      match_amount_max_minor: min === max || max === Number.MAX_SAFE_INTEGER ? null : max,
      rewrite_product: text(row.unified_product_name) };
  });
}

export function storedRuleMatcher(db: DatabaseSync): RuleMatcher {
  return new RuleMatcher(storedRuleRows(db).map((rule) => ({
    id: Number(rule.id),
    transaction_type: text(rule.transaction_type),
    keyword: text(rule.keyword),
    match_scope: rule.match_scope === "merchant_product" ? "merchant_product" : "product",
    product: text(rule.product),
    counterparty: text(rule.counterparty),
    category: text(rule.category),
    category_key: text(rule.category_key),
    category_active: Boolean(rule.category_active),
    rewrite_product: text(rule.rewrite_product),
    ...readRuleAmountFields(rule)
  })));
}
