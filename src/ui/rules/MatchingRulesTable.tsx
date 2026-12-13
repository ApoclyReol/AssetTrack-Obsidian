import { Fragment, useState } from "react";
import type { App } from "obsidian";
import type { ReadWindow } from "../../types/readWindows";
import type { CategoryDefinition } from "../../types/configuration";
import type { SavedRule } from "../../types/rules";
import type { Transaction } from "../../types/transactions";
import { ruleAmountBounds } from "../../domain/ruleAmounts";
import { formatRuleAmount } from "../ruleAmountFormat";
import { businessLabel, t } from "../../i18n";
import { RuleCreationModal, type RuleCreationModalOptions } from "../RuleCreationModal";
import { EmptyState, Section, SortButton, sortRows, type OperationState, type SortState } from "../editorPrimitives";
import { ActionTableHeader } from "../TablePrimitives";
import { groupMatchingRules, matchingRuleKeyword as keyword, projectTargets } from "./matchingRuleGroups";

export interface MatchingRulesTableProps {
  app?: App;
  rules: SavedRule[];
  categories: CategoryDefinition[];
  loadSampleRows?: () => Promise<readonly Transaction[]>;
  sort: SortState;
  onSort: (next: SortState) => void;
  onChange: (rules: SavedRule[]) => void;
  onRemove?: (index: number, rule: SavedRule) => void | Promise<void>;
  onRemoveProject?: (project: string, rules: readonly SavedRule[]) => void | Promise<void>;
  showSectionActions: boolean;
  dirty: boolean;
  pageState: OperationState;
  saveState: OperationState;
  onReload: () => Promise<void>;
  onSave: () => Promise<void>;
  readWindow?: ReadWindow | null;
  sectionRef: { current: HTMLElement | null };
}

export function MatchingRulesTable({ app, rules, categories, loadSampleRows, sort, onSort, onChange, onRemove, onRemoveProject,
  showSectionActions, dirty, pageState, saveState, onReload, onSave, sectionRef }: MatchingRulesTableProps) {
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const [detailSort, setDetailSort] = useState<SortState>({ key: "id", direction: "asc" });
  const summarySort = sort ?? { key: "count", direction: "desc" };
  const query = search.trim().toLocaleLowerCase();
  const groups = groupMatchingRules(rules);
  const matchingGroups = [...groups].map(([key, group]) => ({
    key, ...group, count: group.entries.length,
    category: [...new Set(group.entries.map(({ row }) => row.category).filter(Boolean))].join("、"),
    matching: group.entries.filter(({ row }) => !query || group.project.toLocaleLowerCase().includes(query)
      || [keyword(row), row.category, row.rewrite_product ?? "", String(row.id ?? "")].some(value => value.toLocaleLowerCase().includes(query)))
  })).filter(group => group.matching.length > 0);
  const visible = sortRows(matchingGroups, summarySort, (group, field) => group[field as "label" | "count" | "category"]);
  const pending = pageState.kind === "pending" || saveState.kind === "pending";
  const edit = (initial?: RuleCreationModalOptions["initial"], index?: number) => {
    if (!app) return;
    new RuleCreationModal({ app, categories, rules, loadSampleRows, initial: initial ?? { transaction_type: "支出", product: "", category_key: "", category: "" },
      confirmLabel: t("应用到草稿", "Apply to draft"),
      onConfirm: next => onChange(index === undefined ? [...rules, next] : rules.map((item, position) => position === index ? next : item))
    }).open();
  };
  const ruleActions = (row: SavedRule, index: number) => <>
    <button type="button" disabled={pending} onClick={() => edit(row, index)}>{t("编辑", "Edit")}</button>
    <button type="button" disabled={pending} onClick={() => {
      if (onRemove) void onRemove(index, row);
      else onChange(rules.filter((_row, position) => position !== index));
    }}>{t("删除", "Delete")}</button>
  </>;
  const detailValue = (row: SavedRule, field: string) => {
    if (field === "keyword") return keyword(row);
    if (field === "amount") {
      const bounds = ruleAmountBounds(row);
      return bounds?.min || bounds?.max || 0;
    }
    return row[field as keyof SavedRule];
  };
  return <Section className="asset-track-scroll-panel asset-track-rule-groups-panel" title={t("匹配规则", "Matching rules")} sectionRef={sectionRef}>
    <p className="asset-track-rule-group-hint">{t("相同项目自动合并。", "Rules with the same project are grouped automatically.")}</p>
    <div className="asset-track-rule-toolbar">
      <input className="asset-track-rule-search" type="search" value={search} placeholder={t("查找关键词、分类或项目", "Find a keyword, category, or project")}
        aria-label={t("查找规则", "Find rules")} onChange={event => { setSearch(event.target.value); setExpanded(new Map()); }} />
      <div className="asset-track-rule-row-actions">
        <button type="button" aria-label={t("新建规则", "New rule")} onClick={() => edit()} disabled={pending}>{t("新建", "New")}</button>
        {showSectionActions && <>
          <button type="button" onClick={() => void onReload()} disabled={pending}>{t("重载", "Reload")}</button>
          <button type="button" className="mod-cta" aria-label={t("保存规则", "Save rules")}
            onClick={() => void onSave()} disabled={pending || !dirty}>{t("保存", "Save")}</button>
        </>}
      </div>
    </div>
    {visible.length ? <div className="asset-track-table-scroll asset-track-ledger-scroll asset-track-rule-group-scroll">
      <table className="asset-track-ledger-table asset-track-ledger-summary asset-track-rule-groups"
        aria-label={t("规则汇总", "Rule summary")}>
        <colgroup><col className="asset-track-rule-label-col" /><col className="asset-track-rule-count-col" /><col />
          <col className="asset-track-rule-actions-col" /></colgroup>
        <thead><tr>
          {[
            ["label", t("项目/关键词", "Project/keyword")], ["count", t("规则数量", "Rule count")], ["category", t("分类", "Category")]
          ].map(([field, label]) => <th scope="col" key={field}><SortButton field={field} label={label} sort={summarySort} onSort={onSort} /></th>)}
          <ActionTableHeader />
        </tr></thead>
        <tbody>{visible.map(({ row: group }) => {
          const opened = expanded.get(group.key) ?? Boolean(query && group.project);
          const members = group.entries.map(({ row }) => row);
          const targets = projectTargets(group.project ? members : []);
          const conflictTypes = [...targets].filter(([, categories]) => categories.size > 1)
            .map(([type]) => businessLabel(type));
          const type = members.some(rule => rule.transaction_type === "支出") ? "支出" : members[0].transaction_type;
          const typeTargets = targets.get(type);
          const target = typeTargets?.size === 1 ? typeTargets.values().next().value : undefined;
          const first = group.entries[0];
          return <Fragment key={group.key}>
            <tr className={opened ? "is-open" : undefined}>
              <td className="asset-track-rule-label">{group.label || "—"}</td>
              <td className="asset-track-ledger-count">{group.count}
                {group.matching.length < group.count && <small className="asset-track-ledger-full-count">
                  {t(`（匹配 ${group.matching.length}）`, ` (${group.matching.length} found)`)}</small>}
              </td>
              <td className="asset-track-rule-category">{group.category || "—"}
                {conflictTypes.length > 0 && <small className="asset-track-rule-project-conflict">
                  {t(`${conflictTypes.join("、")}关联多个分类`, `Several categories for ${conflictTypes.join(", ")}`)}
                </small>}
              </td>
              <td><div className="asset-track-rule-row-actions">
                <button type="button" aria-expanded={opened} onClick={() =>
                  setExpanded(previous => new Map(previous).set(group.key, !opened))}>
                  {opened ? t("收起", "Collapse") : t("展开", "Expand")}
                </button>
                {group.project ? <>
                  <button type="button" aria-label={t("新建规则", "New rule")} disabled={pending || !app}
                    onClick={() => edit({ transaction_type: type, product: "", category_key: target?.category_key ?? "",
                      category: target?.category ?? "", rewrite_product: group.project })}>{t("新建", "New")}</button>
                  {onRemoveProject && <button type="button" disabled={pending}
                    onClick={() => void onRemoveProject(group.project, members)}>{t("删除", "Delete")}</button>}
                </> : ruleActions(first.row, first.originalIndex)}
              </div></td>
            </tr>
            {opened && <tr className="asset-track-ledger-details"><td colSpan={4}>
              <table className="asset-track-ledger-table asset-track-ledger-detail-table asset-track-rule-details"
                aria-label={t(`${group.label}规则明细`, `Rules for ${group.label}`)}>
                <colgroup><col className="asset-track-rule-id-col" /><col className="asset-track-rule-type-col" /><col />
                  <col className="asset-track-rule-amount-col" /><col className="asset-track-rule-actions-col" /></colgroup>
                <thead><tr>
                  {[
                    ["id", t("编号", "ID")], ["transaction_type", t("收支", "Type")], ["keyword", t("关键词", "Keyword")],
                    ["amount", t("金额条件", "Amount condition")]
                  ].map(([field, label]) => <th scope="col" key={field}><SortButton field={field} label={label}
                    sort={detailSort} onSort={setDetailSort} /></th>)}
                  <ActionTableHeader />
                </tr></thead>
                <tbody>{sortRows(group.matching, detailSort, (entry, field) => detailValue(entry.row, field))
                  .map(({ row: { row, originalIndex } }) => <tr key={row.id ?? `draft-${originalIndex}`}>
                    <td className="asset-track-ledger-count">{row.id ?? "—"}</td><td>{businessLabel(row.transaction_type)}</td>
                    <td className="asset-track-rule-keyword">{keyword(row)}</td><td className={ruleAmountBounds(row) ? "asset-track-ledger-number" : undefined}>{formatRuleAmount(row)}</td>
                    <td><div className="asset-track-ledger-detail-actions asset-track-rule-row-actions">{ruleActions(row, originalIndex)}</div></td>
                  </tr>)}</tbody>
              </table>
            </td></tr>}
          </Fragment>;
        })}</tbody>
      </table>
    </div> : <EmptyState text={t("没有匹配的规则。", "No matching rules.")} />}
  </Section>;
}
