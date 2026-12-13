import { t } from "../i18n";

/** A dedicated trailing slot keeps the title at the cell center as sorting changes. */
export function SortHeaderText({ label, mark }: { label: string; mark?: "↑" | "↓" }) {
  return <span className="asset-track-sort-header-text">
    <span className="asset-track-sort-label">{label}</span>
    <span className="asset-track-sort-mark" aria-hidden="true">{mark}</span>
  </span>;
}

export function StaticTableHeader({
  label,
  className = ""
}: {
  label: string;
  className?: string;
}) {
  return (
    <th scope="col" className={className}>
      <button
        type="button"
        className="asset-track-sort asset-track-sort-static"
        aria-label={label}
        aria-disabled="true"
        tabIndex={-1}
      >
        {label}
      </button>
    </th>
  );
}

export function ActionTableHeader({ className = "" }: { className?: string }) {
  return <StaticTableHeader
    label={t("操作", "Actions")}
    className={`asset-track-actions-heading ${className}`.trim()}
  />;
}
