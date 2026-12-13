import { useState, type ReactNode } from "react";
import { scalarText } from "../domain/text";
import { displayError, getLocale, t } from "../i18n";
import { SortHeaderText } from "./TablePrimitives";

export type OperationState =
  | { kind: "idle"; message?: string }
  | { kind: "pending"; message: string }
  | { kind: "success"; message: string }
  | { kind: "error"; message: string };

export type SortState = { key: string; direction: "asc" | "desc" } | null;

export function issueIsBlocking(issue: Record<string, unknown>): boolean {
  return issue.blocking === true || issue.severity === "错误";
}

export function messageFor(error: unknown): string {
  return displayError(error);
}

export function number(value: string): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function clone<T>(data: T): T {
  return structuredClone(data);
}

function compareValues(left: unknown, right: unknown): number {
  if (typeof left === "number" || typeof right === "number") {
    return Number(left ?? 0) - Number(right ?? 0);
  }
  return scalarText(left).localeCompare(scalarText(right), getLocale(), {
    numeric: true,
    sensitivity: "base"
  });
}

export function sortRows<T>(
  rows: T[],
  sort: SortState,
  value: (row: T, key: string) => unknown
): Array<{ row: T; originalIndex: number }> {
  const indexed = rows.map((row, originalIndex) => ({ row, originalIndex }));
  if (!sort) return indexed;
  return indexed.sort((left, right) => {
    const compared = compareValues(
      value(left.row, sort.key),
      value(right.row, sort.key)
    );
    return sort.direction === "asc" ? compared : -compared;
  });
}

function toggleSort(current: SortState, key: string): SortState {
  if (!current || current.key !== key) return { key, direction: "asc" };
  return { key, direction: current.direction === "asc" ? "desc" : "asc" };
}

export function SortButton({
  label,
  field,
  sort,
  onSort
}: {
  label: string;
  field: string;
  sort: SortState;
  onSort: (next: SortState) => void;
}) {
  const mark =
    sort?.key === field ? (sort.direction === "asc" ? "↑" : "↓") : undefined;
  const active = sort?.key === field;
  return (
    <button
      type="button"
      className="asset-track-sort"
      aria-label={t(
        `${label}排序${active ? `，当前${sort.direction === "asc" ? "升序" : "降序"}` : ""}`,
        `Sort by ${label}${active ? `, currently ${sort.direction === "asc" ? "ascending" : "descending"}` : ""}`
      )}
      aria-pressed={active}
      aria-sort={
        active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"
      }
      onClick={() => onSort(toggleSort(sort, field))}
    >
      <SortHeaderText label={label} mark={mark} />
    </button>
  );
}

export function Section({
  title,
  children,
  sectionRef,
  className
}: {
  title?: string;
  children: ReactNode;
  sectionRef?: { current: HTMLElement | null };
  className?: string;
}) {
  return (
    <section ref={sectionRef} className={className ? `asset-track-section ${className}` : "asset-track-section"}>
      {title && <h3>{title}</h3>}
      {children}
    </section>
  );
}

export function NumberField({
  label,
  value,
  onChange
}: {
  label: string;
  value: unknown;
  onChange: (value: string) => void;
}) {
  const [editingValue, setEditingValue] = useState<string | null>(null);
  const displayValue = typeof value === "string" || (typeof value === "number" && value !== 0) ? value : "";
  return (
    <label>
      <span>{label}</span>
      <input
        type="number"
        min="0"
        step="0.01"
        value={editingValue ?? displayValue}
        onBlur={() => setEditingValue(null)}
        onChange={(event) => {
          const next = event.target.value;
          setEditingValue(next);
          onChange(next);
        }}
      />
    </label>
  );
}

export function Status({ state, inline = false }: { state: OperationState; inline?: boolean }) {
  if (state.kind === "idle" && !state.message) return null;
  return (
    <div
      className={`asset-track-status is-${state.kind}${inline ? " asset-track-status-inline" : ""}`}
      role={state.kind === "error" ? "alert" : "status"}
      aria-live={state.kind === "error" ? "assertive" : "polite"}
      aria-atomic="true"
    >
      {state.message}
    </div>
  );
}

export function EmptyState({ text }: { text: string }) {
  return <div className="asset-track-empty" role="status">{text}</div>;
}
