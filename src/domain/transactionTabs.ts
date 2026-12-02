import type { TransactionBusinessTab } from "../types/operations";

const OUTGOING_TYPES = new Set(["支出"]);
const INCOMING_TYPES = new Set(["收入", "代付"]);
const INVESTMENT_TYPES = new Set(["加仓", "提现"]);

export function transactionTab(type: string): TransactionBusinessTab | null {
  if (OUTGOING_TYPES.has(type)) return "outgoing";
  if (INCOMING_TYPES.has(type)) return "incoming";
  if (INVESTMENT_TYPES.has(type)) return "investment";
  return null;
}

export function transactionTypesForTab(tab: TransactionBusinessTab): string[] {
  return tab === "outgoing"
    ? [...OUTGOING_TYPES]
    : tab === "incoming" ? [...INCOMING_TYPES] : [...INVESTMENT_TYPES];
}
