export interface Transaction {
  id?: number;
  client_id?: string;
  source?: string;
  account_key?: string | null;
  transaction_date: string;
  type: string;
  category_key?: string | null;
  category: string;
  counterparty?: string;
  product: string;
  unified_product_name?: string | null;
  import_id?: number | null;
  source_row?: number | null;
  amount: number;
  /** Many-to-many transaction tags. Empty is a valid, healthy state. */
  tag_keys?: string[];
}

export type TransactionProjectEdit = { action: "edit-project"; id: number; field: "project" | "category"; value: string };

export type TransactionEdit =
  | { action: "save"; row: Transaction }
  | { action: "delete"; id: number }
  | TransactionProjectEdit;
