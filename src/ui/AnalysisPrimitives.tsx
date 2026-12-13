import { Rectangle, type BarShapeProps } from "recharts";
import { INFLOW_COLOR, OUTFLOW_COLOR, savingsColor } from "./analysisModel";
import { getLocale } from "../i18n";
import { money } from "../domain/moneyFormat";

export const INFLOW = INFLOW_COLOR;
export const OUTFLOW = OUTFLOW_COLOR;
export const PIE_COLORS = [
  "var(--asset-track-chart-1)",
  "var(--asset-track-chart-2)",
  "var(--asset-track-chart-3)",
  "var(--asset-track-chart-4)",
  "var(--asset-track-chart-5)",
  "var(--asset-track-chart-6)",
  "var(--asset-track-chart-7)",
  "var(--asset-track-chart-8)",
  "var(--asset-track-chart-9)",
  "var(--asset-track-chart-10)"
];

export type LoadState<T> =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; data: T };

export function percent(value: unknown): string {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? `${parsed.toFixed(1)}%` : "—";
}
export function tooltipMoney(value: unknown): string {
  return money(value);
}

export function tooltipPercent(value: unknown): string {
  return percent(value);
}

export function SavingsBarShape(props: BarShapeProps) {
  const value = Array.isArray(props.value) ? Number(props.value[1]) : Number(props.value);
  return (
    <Rectangle
      {...props}
      fill={savingsColor(Number.isFinite(value) ? value : null)}
    />
  );
}

export function signed(value: unknown, formatter: (input: unknown) => string): string {
  if (value === null || value === undefined || value === "") return "—";
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return "—";
  return `${parsed > 0 ? "+" : ""}${formatter(parsed)}`;
}

export function axis(value: unknown): string {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return "—";
  if (Math.abs(parsed) >= 10_000 && getLocale() === "zh-CN") return `${(parsed / 10_000).toFixed(1)}万`;
  return String(Math.round(parsed));
}

export function Cards({
  items
}: {
  items: Array<{
    label: string;
    value: string;
    tone?: "inflow" | "outflow";
    suffix?: string;
    hint?: string;
    title?: string;
    action?: { label: string; run: () => void };
  }>;
}) {
  return (
    <div className="asset-track-analysis-cards">
      {items.map((item) => (
        <div className={`asset-track-analysis-card ${item.tone ?? ""}`} key={item.label} title={item.title}>
          <span>{item.label}</span>
          <div className="asset-track-analysis-card-value">
            <strong>
              {item.value}
              {item.suffix && <small className="asset-track-analysis-card-suffix">（{item.suffix}）</small>}
            </strong>
            {item.action && <button className="asset-track-analysis-card-action" type="button" onClick={item.action.run}>{item.action.label}</button>}
          </div>
          {item.hint && <small className="asset-track-analysis-card-hint">{item.hint}</small>}
        </div>
      ))}
    </div>
  );
}

export function Empty({ text }: { text: string }) {
  return <div className="asset-track-analysis-empty">{text}</div>;
}
