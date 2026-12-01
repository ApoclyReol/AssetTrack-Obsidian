import type { DatabaseSync } from "node:sqlite";

export function monthAssetAccountKeys(db: DatabaseSync, month: string): string {
  const current = db.prepare("SELECT asset_account_keys FROM month_status WHERE month=?").get(month);
  if (typeof current?.asset_account_keys === "string") return current.asset_account_keys;
  const previous = db.prepare(`SELECT asset_account_keys FROM month_status
    WHERE month<? AND status IN ('saved','locked') AND asset_account_keys IS NOT NULL
    ORDER BY month DESC LIMIT 1`).get(month);
  if (typeof previous?.asset_account_keys === "string") return previous.asset_account_keys;
  return String(db.prepare(`SELECT json_group_array(account_key) AS keys FROM account_definitions WHERE is_active=1`).get()?.keys ?? "[]");
}

export function inheritMonthAssetAccounts(db: DatabaseSync, month: string): void {
  db.prepare(`UPDATE month_status SET asset_account_keys=?
    WHERE month=? AND asset_account_keys IS NULL`).run(monthAssetAccountKeys(db, month), month);
}

export function storeMonthAssetAccounts(db: DatabaseSync, month: string, keys: string[]): void {
  db.prepare("UPDATE month_status SET asset_account_keys=?,asset_balances_saved=1 WHERE month=?").run(JSON.stringify(keys), month);
}
