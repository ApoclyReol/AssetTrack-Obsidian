export interface ProjectRenameQuery {
  source_project: string;
  target_project: string;
}

export interface ProjectRuleReference {
  id: number;
  keyword: string;
  transaction_type: string;
  category: string;
  category_key: string;
}

export interface ProjectRenamePreview extends ProjectRenameQuery {
  mode: "rename" | "merge";
  revision: number;
  transaction_count: number;
  target_transaction_count: number;
  months: Array<{ month: string; count: number; writable: boolean }>;
  source_rules: ProjectRuleReference[];
  target_rules: ProjectRuleReference[];
  rule_conflict_types: string[];
}

export interface ProjectRenameRequest extends ProjectRenameQuery {
  expected_revision: number;
  mode: ProjectRenamePreview["mode"];
  update_rules: boolean;
}

export interface ProjectRenameResult {
  updated_count: number;
  updated_rule_count: number;
}
