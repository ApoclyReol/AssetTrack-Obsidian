export const INFLOW_COLOR = "var(--asset-track-inflow)";
export const OUTFLOW_COLOR = "var(--asset-track-outflow)";

export function changeTone(
  value: unknown
): "inflow" | "outflow" | undefined {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed === 0) return undefined;
  return parsed > 0 ? "inflow" : "outflow";
}

export function savingsColor(value: number | null): string {
  return (value ?? 0) >= 0 ? INFLOW_COLOR : OUTFLOW_COLOR;
}

export function reconciliationStatus(
  value: number | null,
  tolerance = 100
): "少收入" | "少支出" | "平账" | "" {
  if (value === null || !Number.isFinite(value)) return "";
  if (Math.abs(value) <= tolerance) return "平账";
  if (value > 0) return "少收入";
  if (value < 0) return "少支出";
  return "平账";
}

export function reconciliationTone(
  value: number | null,
  tolerance = 100
): "inflow" | "outflow" | undefined {
  return reconciliationStatus(value, tolerance) === "平账"
    ? undefined
    : changeTone(value);
}
