import type { MonthWorkspace } from "./month";

export const DEBT_TYPES = ["借入", "借出", "偿还", "收回"] as const;
export const STATEMENT_TYPES = ["支出", "收入", "代付", "加仓", "提现", ...DEBT_TYPES] as const;
export const STATEMENT_REQUIRED_COLUMNS = ["日期", "收支", "金额", "商品", "交易对方"] as const;
export const STATEMENT_OPTIONAL_COLUMNS = ["分类", "标签", "项目"] as const;
export const STATEMENT_COLUMN_ALIASES = [
  ["日期", "交易日期", "交易时间"],
  ["收支", "交易类型"],
  ["金额", "交易金额"],
  ["商品", "商品名称"],
  ["交易对方", "交易对手"],
  ["项目", "项目名"]
] as const;
export const STATEMENT_SAMPLE_ROWS = [
  ["2026-11-03", "支出", "18.00", "和朋友吃午餐", "街角食堂", "", "午餐 工作日", "聚餐"],
  ["2026-11-07", "加仓", "1000.00", "", "", "", "", ""],
  ["2026-11-18", "借出", "500.00", "临时周转", "小林", "", "", ""]
] as const;
export type DebtMovementType = typeof DEBT_TYPES[number];
export type StatementType = typeof STATEMENT_TYPES[number];

export interface StatementRow {
  row: number;
  date: string;
  type: StatementType;
  amount: number;
  product: string;
  counterparty: string;
  category: string;
  tags: string[];
  project: string;
}

export interface StatementResult {
  month: string;
  duplicate: boolean;
  rows: number;
  summary: Partial<Record<StatementType, { rows: number; amount: number }>>;
  unclassified: number;
  warnings: string[];
  workspace: MonthWorkspace;
}
