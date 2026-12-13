import type {
  CashAccountBalance,
  InvestmentAccountBalance,
  InvestmentAccountAnalysis
} from "./configuration";
import type { IncomeComparison, MonthlyCalculation, SpendingComparison } from "./analysis";
import type { Transaction } from "./transactions";
import type { AttributeGroup, AttributeOption, TagDefinition } from "./configuration";
import type { ReadWindow } from "./readWindows";

export interface FixedAsset {
  id?: number;
  client_id?: string;
  asset_key?: string;
  asset_name: string;
  category: string;
  purchase_date?: string | null;
  purchase_price: number;
  status: string;
  note: string;
}

export interface AnnualFixedAsset extends FixedAsset {
  last_seen_month: string;
  first_disposed_month?: string;
}

export interface DebtRepayment {
  id: number;
  date: string;
  amount: number;
  import_id?: number;
}

export interface MonthDeletionPreview {
  revision: number;
  debt_impact_revision: number;
  loans: number;
  repayments: number;
  affected_loans: number;
  legacy_settlements: number;
  dependent_months: string[];
  locked: boolean;
}

export interface DebtRecord {
  id?: number;
  description: string;
  counterparty: string;
  amount: number;
  start_date: string;
  is_paid: boolean;
  paid_date?: string | null;
  remaining_amount?: number;
  repayments?: DebtRepayment[];
  has_repayments?: boolean;
  legacy_settlement?: boolean;
}

export type DebtEdit =
  | { action: "save"; id?: number; type: "借入" | "借出"; date: string; amount: number; counterparty: string; description: string }
  | { action: "settle"; id: number; date: string; amount: number }
  | { action: "delete"; id: number }
  | { action: "clear-legacy-settlement"; id: number }
  | { action: "edit-settlement"; id: number; repayment_id: number; date: string; amount: number }
  | { action: "delete-settlement"; id: number; repayment_id: number };

export interface MonthWorkspace {
  month: string;
  revision: number;
  status: "draft" | "saved";
  debt_revision: number;
  cash_accounts: CashAccountBalance[];
  investment_accounts: InvestmentAccountBalance[];
  transactions: Transaction[];
  statement_files?: Array<{ id: number; filename: string }>;
  attribute_groups?: AttributeGroup[];
  attribute_options?: AttributeOption[];
  tags?: TagDefinition[];
  debts: DebtRecord[];
  fixed_assets: FixedAsset[];
  computed: MonthlyCalculation | null;
  overview: MonthOverview;
}

export interface RuleApplicationResult {
  workspace: MonthWorkspace;
  changed_count: number;
  skipped_count: number;
  conflict_count: number;
}

export type MonthSection = "assets" | "transactions" | "debts" | "fixed_assets";

export type MonthSectionSaveRequest =
  | {
      expected_revision: number;
      section: "assets";
      replace_account_list?: boolean;
      cash_accounts: CashAccountBalance[];
      investment_accounts: InvestmentAccountBalance[];
    }
  | {
      expected_revision: number;
      section: "transactions";
      transactions: Transaction[];
    }
  | {
      expected_revision: number;
      section: "debts";
      debt_revision: number;
      debts: DebtRecord[];
    }
  | {
      expected_revision: number;
      section: "fixed_assets";
      fixed_assets: FixedAsset[];
    };

export interface CurrentAsset {
  month: string | null;
  cash?: number;
  debt?: number;
  principal?: number;
  market_value?: number;
  investment_cash?: number;
  cost_assets: number;
  market_net_assets: number;
  total_assets: number;
  fixed_assets: FixedAsset[];
  fixed_assets_note?: string;
}

export interface ReconciliationExplanation {
  level: "success" | "error" | "warning" | "info";
  title: string;
  summary: string;
  causes: string[];
  suggestions: string[];
}

export interface MonthOverview {
  available: boolean;
  spending_comparison?: SpendingComparison;
  income_comparison?: IncomeComparison;
  analysis_window?: ReadWindow;
  metrics?: {
    asset_delta: number | null;
    total_income: number;
    total_expense: number;
    surplus: number;
    savings_rate: number | null;
    cost_assets: number;
    market_net_assets: number;
    total_assets: number;
  };
  cash_accounts?: Array<{
    account: string;
    balance: number;
    share_percent: number;
  }>;
  cash_total?: number;
  investment?: {
    principal: number;
    market_value: number;
    cash_balance: number;
    position: number;
    profit: number;
    roi_percent: number;
    comparison: {
      available: boolean;
      previous_position: number | null;
      amount_delta: number | null;
      percent_delta: number | null;
    };
  };
  investment_accounts?: InvestmentAccountAnalysis[];
  reconciliation?: {
    available: boolean;
    actual: { all_out: number; daifu: number; net_expense: number };
    theoretical: {
      previous_cash: number | null;
      income: number;
      debt_change: number | null;
      cash: number;
      deposit: number;
      withdraw: number;
      net_expense: number | null;
    };
    discrepancy: number | null;
    explanation: ReconciliationExplanation;
  };
  anomalies?: {
    category_changes: Array<Record<string, string | number>>;
    new_big_items: Array<Record<string, string | number>>;
    missing_periodic: Array<Record<string, string | number>>;
  };
  structure?: {
    necessary: number;
    controlled: number;
    controlled_percent: number;
    leverage: number;
    periodic: number;
    daily: number;
    occasional: number;
    necessary_categories: string[];
    controlled_categories: string[];
  };
  category_summary?: Array<{ category: string; amount: number }>;
  income_transactions?: Array<{
    id: number | null;
    transaction_date: string;
    product: string;
    counterparty: string;
    category: string;
    amount: number;
  }>;
  category_comparison?: {
    available: boolean;
    previous_month: string | null;
    rows: Array<{
      category: string;
      current: number;
      previous: number;
      delta: number;
    }>;
  };
  big_tickets?: Array<{ product: string; category: string; amount: number }>;
  attribute_summary?: Array<{
    group_key: string;
    group: string;
    attribute_key: string;
    attribute: string;
    amount: number;
    transaction_count: number;
  }>;
  tag_summary?: Array<{
    tag_key: string;
    tag: string;
    amount: number;
    transaction_count: number;
    categories: Array<{ category: string; amount: number }>;
  }>;
}
