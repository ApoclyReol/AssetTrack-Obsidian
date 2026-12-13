import type { Transaction } from "../types/transactions";
import { transactionProjectKey } from "../domain/transactionLabels";

type TransactionKey = number | string;

export function transactionKey(row: Pick<Transaction, "id" | "client_id">): TransactionKey | null {
  if (typeof row.id === "number" && Number.isFinite(row.id)) return row.id;
  const clientId = row.client_id?.trim();
  return clientId ? clientId : null;
}

interface TransactionGroup {
  key: string;
  type: Transaction["type"];
  label: string;
  count: number;
  amount: number;
  categories: string[];
  indexes: number[];
  transactionKeys: TransactionKey[];
}

export function groupTransactions(rows: readonly Transaction[]): TransactionGroup[] {
  const groups = new Map<string, TransactionGroup>();
  rows.forEach((row, index) => {
    const key = transactionProjectKey(row, index);
    let group = groups.get(key);
    if (!group) {
      group = {
        key, type: row.type, label: row.unified_product_name || row.product,
        count: 0, amount: 0, categories: [], indexes: [], transactionKeys: []
      };
      groups.set(key, group);
    }
    group.count += 1;
    group.amount += row.amount;
    group.indexes.push(index);
    const id = transactionKey(row);
    if (id !== null && !group.transactionKeys.includes(id)) group.transactionKeys.push(id);
    if (row.type === "支出" || row.type === "收入" || row.type === "代付") {
      const category = row.category.trim();
      if (category && !group.categories.includes(category)) group.categories.push(category);
    }
  });
  return [...groups.values()];
}
