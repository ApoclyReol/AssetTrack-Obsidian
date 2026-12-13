import type { Transaction } from "../types/transactions";
import { scalarText } from "./text";

/** Shared identity for ledger project summaries and project edits. */
export function normalizeTransactionLabel(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("zh-CN")
    .replace(/[\s\p{P}]+/gu, "");
}
export function fallbackItemGroupKey(value: string): string {
  return normalizeTransactionLabel(value.replace(/(?:[｜|（(]\s*)?(?:订单(?:编号|号)?|交易单号|流水号)\s*[:：#-]?\s*[\da-z]{5,}[）)]?$/iu, ""));
}

/** Explicit projects keep punctuation; width, case and whitespace are normalized. */
export function projectNameKey(value: unknown): string {
  return scalarText(value).normalize("NFKC").trim().toLocaleLowerCase("zh-CN")
    .replace(/\s+/g, " ").replace(/[|｜]+/g, "|");
}

export function isValidProjectName(value: string): boolean {
  return Boolean(projectNameKey(value) && fallbackItemGroupKey(value));
}

/** Keep unassigned item groups separate even when the text equals a project name. */
export function transactionGroupIdentity(row: Pick<Transaction, "unified_product_name" | "product">):
  readonly [kind: "project" | "item", name: string] | null {
  const project = projectNameKey(row.unified_product_name);
  if (project) return ["project", project];
  const item = fallbackItemGroupKey(row.product);
  return item ? ["item", item] : null;
}

export function transactionProjectKey(row: Transaction, fallback: number): string {
  const month = row.transaction_date.slice(0, 7);
  const category = row.category_key || row.category;
  const identity = transactionGroupIdentity(row);
  if (!identity) return JSON.stringify(["entry", row.type, row.id ?? row.client_id ?? fallback]);
  return JSON.stringify([row.type, month, category, ...identity]);
}
