import type { Transaction } from "../types/transactions";

/** Shared identity for transaction summary groups and their merge validation. */
export function normalizeTransactionLabel(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("zh-CN")
    .replace(/[\s\p{P}]+/gu, "");
}
export function projectGroupingLabel(value: string): string {
  return normalizeTransactionLabel(value.replace(/(?:[｜|（(]\s*)?(?:订单(?:编号|号)?|交易单号|流水号)\s*[:：#-]?\s*[\da-z]{5,}[）)]?$/iu, ""));
}

export function transactionProjectKey(row: Transaction, fallback: number): string {
  const month = row.transaction_date.slice(0, 7);
  const category = row.category_key || row.category;
  const project = projectGroupingLabel(row.unified_product_name || row.product);
  if (!project) return JSON.stringify(["entry", row.type, row.id ?? row.client_id ?? fallback]);
  return JSON.stringify(["project", row.type, month, category, project]);
}
