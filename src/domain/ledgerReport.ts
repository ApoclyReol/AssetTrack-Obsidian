import { monthEnd } from "./dates";
import { sum } from "./money";
import { normalizeProductKey } from "./rules";
import { projectNameKey } from "./transactionLabels";
import type { LedgerReportData } from "../types/analysis";
import type { Transaction } from "../types/transactions";

export function reportSignedAmount(row: Transaction): number {
  return row.type === "代付" ? -row.amount : row.amount;
}

export interface ReportGroup {
  name: string;
  entries: Transaction[];
  months: number;
  net: number;
}

function groupRows(entries: Transaction[], nameOf: (row: Transaction) => string,
  normalize = normalizeProductKey): ReportGroup[] {
  const groups = new Map<string, { name: string; entries: Transaction[] }>();
  for (const row of entries) {
    const name = nameOf(row).trim();
    const key = normalize(name);
    if (!key) continue;
    const group = groups.get(key) ?? { name, entries: [] };
    group.entries.push(row);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => ({
    ...group,
    months: new Set(group.entries.map((row) => row.transaction_date.slice(0, 7))).size,
    net: sum(group.entries.map(reportSignedAmount))
  }));
}

function byNet(left: ReportGroup, right: ReportGroup): number {
  return right.net - left.net || left.name.localeCompare(right.name);
}

export function buildLedgerReport(period: string, data: LedgerReportData) {
  const annual = period.length === 4;
  const months = annual
    ? Array.from({ length: 12 }, (_, index) => `${period}-${String(index + 1).padStart(2, "0")}`)
    : [period];
  const storedPeriods = new Set(data.recordedMonths);
  const recordedMonths = months.filter(month => storedPeriods.has(month));
  const recorded = new Set(recordedMonths);
  const transactions = data.transactions.filter(row => recorded.has(row.transaction_date.slice(0, 7))
    && (row.type === "收入" || row.type === "支出" || row.type === "代付"));
  const income = transactions.filter((row) => row.type === "收入");
  const consumption = transactions.filter((row) => row.type === "支出" || row.type === "代付");
  const expenses = consumption.filter((row) => row.type === "支出");
  const days = new Map<string, Transaction[]>();
  const monthConsumption = new Map<string, Transaction[]>();
  for (const row of transactions) {
    const date = row.transaction_date;
    const day = days.get(date) ?? [];
    day.push(row);
    days.set(date, day);
    if (row.type === "收入") continue;
    const month = date.slice(0, 7);
    const entries = monthConsumption.get(month) ?? [];
    entries.push(row);
    monthConsumption.set(month, entries);
  }
  const projectName = (row: Transaction) => row.unified_product_name ?? "";
  const projects = groupRows(consumption, projectName, projectNameKey).sort(byNet);
  const noProject = consumption.filter(row => !projectNameKey(projectName(row)));
  const products = groupRows(expenses, (row) => row.product).sort((left, right) =>
    right.entries.length - left.entries.length || left.name.localeCompare(right.name));
  const productsByMonth = [...products].sort((left, right) =>
    right.months - left.months || right.entries.length - left.entries.length || left.name.localeCompare(right.name));
  const calendar = months.map((month) => {
    const hasData = recorded.has(month);
    const representative = groupRows(monthConsumption.get(month) ?? [], projectName, projectNameKey).sort(byNet)[0];
    return {
      month,
      recorded: hasData,
      expenseCount: (monthConsumption.get(month) ?? []).filter(row => row.type === "支出").length,
      representative: representative && representative.net > 0 ? representative : undefined,
      days: Array.from({ length: Number(monthEnd(month).slice(-2)) }, (_, index) => {
        const date = `${month}-${String(index + 1).padStart(2, "0")}`;
        const entries = days.get(date) ?? [];
        return { date, entries, expenseCount: entries.filter((row) => row.type === "支出").length };
      })
    };
  });
  return { annual, calendar, income, consumption, expenses, projects, noProject, products, productsByMonth, recordedMonths };
}
