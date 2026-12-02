import { useEffect, useRef, useState } from "react";
import type { FixedAsset } from "../types/month";
import { businessLabel, t } from "../i18n";
import { Section, SortButton, sortRows, type SortState } from "./editorPrimitives";
import { ActionTableHeader } from "./TablePrimitives";

function tableRowKey(row: { id?: number; client_id?: string }, index: number): string {
  if (typeof row.id === "number" && Number.isFinite(row.id)) return String(row.id);
  const clientId = row.client_id?.trim();
  return clientId || `unkeyed-${index}`;
}

function fixedAssetFieldLabel(field: keyof FixedAsset): string {
  switch (field) {
    case "asset_name": return t("名称", "name");
    case "category": return t("类别", "category");
    case "purchase_date": return t("购置日", "purchase date");
    case "purchase_price": return t("购买价", "purchase price");
    case "status": return t("状态", "status");
    case "note": return t("备注", "notes");
    default: return t("字段", "field");
  }
}

export function FixedAssetTable({
  rows,
  onUpdate,
  onDelete,
  onAdd,
  hideTitle = false
}: {
  rows: FixedAsset[];
  onUpdate: (index: number, field: keyof FixedAsset, value: string) => void;
  onDelete: (index: number) => void;
  onAdd: () => void;
  hideTitle?: boolean;
}) {
  const [sort, setSort] = useState<SortState>(null);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const previousRowCount = useRef(rows.length);
  const pendingFocusKey = useRef<string | null>(null);
  const sorted = sortRows(rows, sort, (row, key) => row[key as keyof FixedAsset]);
  useEffect(() => {
    if (rows.length > previousRowCount.current) {
      const newIndex = rows.length - 1;
      pendingFocusKey.current = tableRowKey(rows[newIndex], newIndex);
      const tableScroll = tableScrollRef.current;
      if (tableScroll) tableScroll.scrollTop = tableScroll.scrollHeight;
    }
    previousRowCount.current = rows.length;
  }, [rows]);
  useEffect(() => {
    if (!pendingFocusKey.current) return;
    const target = Array.from(tableScrollRef.current?.querySelectorAll("[data-asset-track-row-key]") ?? [])
      .find((element) => element.getAttribute("data-asset-track-row-key") === pendingFocusKey.current);
    const input = target?.querySelector("input:not(:disabled), select:not(:disabled)") as HTMLInputElement | HTMLSelectElement | null;
    if (!input) return;
    input.focus();
    pendingFocusKey.current = null;
  }, [rows, sorted]);
  return (
    <Section className="asset-track-scroll-panel" title={hideTitle ? undefined : t(`固定资产（${rows.length} 项）`, `Fixed assets (${rows.length})`)}>
      <div ref={tableScrollRef} className="asset-track-table-scroll">
        <table className="asset-track-fixed-assets-table">
          <thead>
            <tr>
              {[
                ["asset_name", t("名称", "Name")],
                ["category", t("类别", "Category")],
                ["purchase_date", t("购置日", "Purchase date")],
                ["purchase_price", t("购买价", "Purchase price")],
                ["status", t("状态", "Status")],
                ["note", t("备注", "Notes")]
              ].map(([field, label]) => (
                <th key={field} scope="col" className={field === "purchase_date"
                  ? "asset-track-date-column"
                  : field === "purchase_price"
                    ? "asset-track-amount-column"
                    : field === "status"
                      ? "asset-track-status-column"
                      : undefined}>
                  <SortButton field={field} label={label} sort={sort} onSort={setSort} />
                </th>
              ))}
              <ActionTableHeader />
            </tr>
          </thead>
          <tbody>
            {sorted.map(({ row, originalIndex }) => {
              const assetLabel = row.asset_name?.trim()
                || t(`第 ${originalIndex + 1} 行资产`, `Asset row ${originalIndex + 1}`);
              return (
              <tr data-asset-track-row-key={tableRowKey(row, originalIndex)} key={row.id ?? row.asset_key ?? row.client_id ?? originalIndex}>
                {(["asset_name", "category", "purchase_date", "purchase_price"] as const).map((field) => (
                  <td key={field} className={field === "purchase_date"
                    ? "asset-track-date-cell"
                    : field === "purchase_price"
                      ? "asset-track-amount-cell"
                      : undefined}>
                    <input
                      type={field === "purchase_price" ? "number" : field === "purchase_date" ? "date" : "text"}
                      value={String(row[field] ?? "")}
                      aria-label={t(`${assetLabel}${fixedAssetFieldLabel(field)}`, `${assetLabel} ${fixedAssetFieldLabel(field)}`)}
                      onChange={(event) => onUpdate(originalIndex, field, event.target.value)}
                    />
                  </td>
                ))}
                <td className="asset-track-status-cell">
                  <select
                    value={row.status}
                    aria-label={t(`${assetLabel}状态`, `${assetLabel} status`)}
                    onChange={(event) => onUpdate(originalIndex, "status", event.target.value)}
                  >
                    {["在用", "闲置", "已出售", "已报废"].map((value) => <option key={value} value={value}>{businessLabel(value)}</option>)}
                  </select>
                </td>
                <td><input value={row.note} aria-label={t(`${assetLabel}备注`, `${assetLabel} notes`)} onChange={(event) => onUpdate(originalIndex, "note", event.target.value)} /></td>
                <td className="asset-track-actions-cell"><button onClick={() => onDelete(originalIndex)}>{t("删除", "Delete")}</button></td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button onClick={onAdd}>{t("新增资产", "Add asset")}</button>
    </Section>
  );
}
