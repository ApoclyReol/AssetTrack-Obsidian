import { type App } from "obsidian";
import { createElement, useEffect, useMemo, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { CategoryDefinition } from "../types/configuration";
import type { Transaction } from "../types/transactions";
import type { RuleAmountFields, SavedRule } from "../types/rules";
import { compileKeyword, composeKeyword, type KeywordIssue } from "../domain/keywords";
import { matchesRuleAmount, ruleAmountBounds } from "../domain/ruleAmounts";
import { findRuleConflicts, RuleMatcher, ruleCategoryType, rulePriority } from "../domain/rules";
import { businessLabel, displayError, t } from "../i18n";
import { ManagedModal } from "./ManagedModal";
import { HoverHint } from "./HoverHint";
import { includedAmountBounds, RuleAmountConditionInput } from "./RuleAmountConditionInput";

export interface RuleCreationModalOptions {
  app: App;
  categories: CategoryDefinition[];
  sampleRows?: readonly Transaction[];
  loadSampleRows?: () => Promise<readonly Transaction[]>;
  rules?: SavedRule[];
  confirmLabel?: string;
  initial: Pick<SavedRule, "transaction_type" | "product" | "category_key" | "category"> & Partial<SavedRule>;
  onConfirm: (rule: SavedRule) => void | Promise<void>;
}

function keywordIssue(issue: KeywordIssue): string {
  return {
    required: t("请输入关键词。", "Enter a keyword."),
    term: t("请检查关键词、引号或字段名。", "Check the keyword, quotation marks, or field name."),
    operator: t("请检查关键词之间的 AND 或 OR。", "Check the AND or OR between keywords."),
    parenthesis: t("请补齐左右括号。", "Check that each parenthesis has a matching pair."),
    depth: t("括号最多使用一层。", "Use only one level of parentheses."),
    limit: t("匹配式最多包含 8 个关键词。", "Use up to eight keywords.")
  }[issue];
}

export function RuleCreationContent({ categories, rules = [], initial, confirmLabel, sampleRows, loadSampleRows, onConfirm, onClose }:
  Omit<RuleCreationModalOptions, "app"> & { onClose?: () => void }) {
  const [type, setType] = useState(initial.transaction_type);
  const [keyword, setKeyword] = useState(initial.keyword || composeKeyword(initial.product, initial.counterparty ?? ""));
  const [categoryKey, setCategory] = useState(initial.category_key);
  const [product, setProduct] = useState(initial.rewrite_product ?? "");
  const [amount, setAmount] = useState<RuleAmountFields>(() => includedAmountBounds(initial));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<{ rows: readonly Transaction[] } | { error: true } | null>(null);

  useEffect(() => {
    if (!loadSampleRows || sampleRows) return;
    let active = true;
    void loadSampleRows().then(rows => {
      if (active) setPreview({ rows });
    }, () => {
      if (active) setPreview({ error: true });
    });
    return () => { active = false; };
  }, [loadSampleRows, sampleRows]);

  const typeCategories = categories.filter(item => item.is_active && item.transaction_type === ruleCategoryType(type));
  const selected = typeCategories.find(item => item.category_key === categoryKey);
  const bounds = ruleAmountBounds(amount);
  const expression = useMemo(() => compileKeyword(keyword), [keyword]);
  const availableRows = sampleRows ?? (preview && "rows" in preview ? preview.rows : undefined);
  const matched = availableRows && "score" in expression && bounds ? availableRows.filter(row => row.type === type
    && expression.score(row) !== null && matchesRuleAmount(amount, row.amount)) : [];
  const candidate: SavedRule | null = selected && bounds && "text" in expression ? {
    ...amount, ...(initial.id == null ? {} : { id: initial.id }), transaction_type: type, keyword: expression.text,
    product: expression.text, category_key: selected.category_key, category: selected.name, rewrite_product: product.trim()
  } : null;
  const existing = rules.filter(rule => rule !== initial && (initial.id == null || rule.id !== initial.id))
    .map(rule => ({ ...rule, keyword: rule.keyword || composeKeyword(rule.product, rule.counterparty ?? "") }));
  const conflicts = candidate ? findRuleConflicts([...existing, candidate])
    .find(conflict => conflict.rule_rows?.includes(existing.length + 1)) : undefined;
  const other = conflicts?.rule_rows?.find(index => index <= existing.length);
  const staticConflict = other === undefined ? undefined : existing[other - 1];
  const observedConflict = (() => {
    if (!candidate || !matched.length || !existing.length || staticConflict) return undefined;
    const matcher = new RuleMatcher(existing);
    for (const row of matched) {
      const priority = rulePriority(candidate, row);
      const competitors = matcher.matchingRules(row).map(rule => ({ rule, priority: rulePriority(rule, row) }));
      if (competitors.some(item => item.priority > priority)) continue;
      const tied = competitors.find(item => item.priority === priority && item.rule.category_key !== candidate.category_key);
      if (tied) return tied.rule;
    }
    return undefined;
  })();
  const conflictRule = staticConflict ?? observedConflict;
  const overlap = conflicts?.kind === "amount-overlap" ? conflicts : undefined;
  const price = (minor: number) => `¥${(minor / 100).toFixed(2)}`;
  const overlapText = overlap && overlap.overlap_min_minor !== undefined
    ? overlap.overlap_max_minor == null ? `≥ ${price(overlap.overlap_min_minor)}`
      : `${price(overlap.overlap_min_minor)}–${price(overlap.overlap_max_minor)}`
    : "";
  const reference = conflictRule?.id ? `#${conflictRule.id}` : t("草稿", "draft");
  const submit = async () => {
    if (!candidate || conflictRule || saving) return;
    setSaving(true);
    setError("");
    try {
      await onConfirm(candidate);
      onClose?.();
    } catch (reason) {
      setError(displayError(reason));
    } finally {
      setSaving(false);
    }
  };
  const syntaxError = "issue" in expression && expression.issue !== "required" ? keywordIssue(expression.issue) : "";
  const tooEarlyForPreview = !bounds || "issue" in expression;
  return <div className="asset-track-rule-create-content asset-track-keyword-rule" data-asset-track-busy={saving}>
    <div className="asset-track-keyword-columns">
      <section className="asset-track-keyword-column">
        <h3>{t("匹配条件", "Match conditions")}</h3>
        <label>{t("收支类型", "Transaction type")}
          <select disabled={saving} value={type} onChange={(event) => {
            setType(event.target.value as SavedRule["transaction_type"]);
            setCategory("");
          }}>
            {(["支出", "收入", "代付"] as const).map(value => <option key={value} value={value}>{businessLabel(value)}</option>)}
          </select>
        </label>
        <div className="asset-track-keyword-condition">
          <div className="asset-track-keyword-label">
            <strong>{t("关键词", "Keyword")}</strong>
            <HoverHint content={<span className="asset-track-keyword-help-copy">
              <strong>{t("关键词怎么写", "How to write keywords")}</strong>
              <span>{t("直接输入关键词，会查找商品和交易对方。", "Plain keywords search the item and counterparty.")}</span>
              <span><b>{t("任一词", "Either term")}</b><code>{t("瑞幸 OR 蜜雪冰城", "Coffee OR Tea")}</code></span>
              <span><b>{t("同时满足", "Both terms")}</b><code>{t("瑞幸 AND 拿铁", "Coffee AND Latte")}</code></span>
              <span><b>{t("排除某词", "Exclude a term")}</b><code>{t("瑞幸 AND NOT 储值", "Coffee AND NOT Voucher")}</code></span>
              <span><b>{t("指定字段", "Specific fields")}</b><br />
                <code>{t('商品:"午餐"', '商品:"Lunch"')}</code> <code>{t('交易对方:"食堂"', '交易对方:"Café"')}</code> <code>{t('项目:"聚餐"', '项目:"Dinner"')}</code>
              </span>
              <small>{t("可用一层括号组合条件，最多 8 个关键词。", "Use one level of parentheses and up to eight keywords.")}</small>
            </span>}>
              <span className="asset-track-inline-question" tabIndex={0} aria-label={t("关键词写法说明", "Keyword syntax help")}>?</span>
            </HoverHint>
          </div>
          <textarea rows={2} aria-label={t("关键词", "Keyword")} aria-invalid={Boolean(syntaxError)} value={keyword}
            disabled={saving} spellCheck={false} onChange={event => setKeyword(event.target.value)}
            placeholder={t("例如 瑞幸 OR 蜜雪冰城", "Example: Coffee OR Tea")} />
          {syntaxError && <small role="alert">{syntaxError}</small>}
        </div>
        <RuleAmountConditionInput value={amount} onChange={setAmount} disabled={saving} label={t("金额条件", "Amount condition")} />
      </section>
      <section className="asset-track-keyword-column">
        <h3>{t("分类结果", "Classification result")}</h3>
        <label>{t("目标分类", "Target category")}
          <select value={categoryKey} disabled={saving} onChange={(event) => setCategory(event.target.value)}>
            <option value="">{t("请选择分类", "Choose category")}</option>
            {typeCategories.map(item => <option key={item.category_key} value={item.category_key}>{item.name}</option>)}
          </select>
        </label>
        <div className="asset-track-keyword-condition">
          <label>{t("项目名（选填）", "Project name (optional)")}
            <input value={product} disabled={saving} onChange={event => setProduct(event.target.value)} />
          </label>
          <small>{t("用此名称汇总流水，逐笔商品名保留。", "Group matching entries under this name and keep their item names.")}</small>
        </div>
        {Boolean(sampleRows || loadSampleRows) && <div className="asset-track-keyword-preview">
          <div><strong>{t("本月命中", "Matches this month")}</strong>
            {availableRows && !tooEarlyForPreview && <small role="status">{t(`${matched.length} 笔`, `${matched.length} entries`)}</small>}
          </div>
          {availableRows && !tooEarlyForPreview && (matched.length ? <ul>
            {matched.slice(0, 3).map((row, index) => <li key={row.id ?? index}>
              <span>{row.product || "—"}{row.counterparty && <small> · {row.counterparty}</small>}</span>
              <span>{price(Math.round(row.amount * 100))}</span>
            </li>)}
          </ul> : <small>{t("本月没有命中流水。", "No matches this month.")}</small>)}
          {!availableRows && <small>{preview && "error" in preview ? t("本月流水预览暂不可用。", "Monthly preview is unavailable.")
            : t("正在读取本月流水…", "Loading this month's transactions…")}</small>}
        </div>}
      </section>
    </div>
    {conflictRule && <p className="asset-track-keyword-conflict" role="alert">
      {t(`与规则 ${reference} 冲突，${overlapText ? `在 ${overlapText} ` : ""}已归类到「${conflictRule.category}」。`,
        `Conflicts with rule ${reference}${overlapText ? ` at ${overlapText}` : ""}, categorized as “${conflictRule.category}”.`)}
    </p>}
    {error && <p className="asset-track-keyword-conflict" role="alert">{error}</p>}
    <div className="asset-track-rule-create-actions">
      {onClose && <button type="button" onClick={onClose} disabled={saving}>{t("取消", "Cancel")}</button>}
      <button type="button" className="mod-cta" onClick={() => void submit()}
        disabled={saving || !candidate || Boolean(conflictRule)}>
        {confirmLabel ?? t("确认保存规则", "Save rule")}
      </button>
    </div>
  </div>;
}

export class RuleCreationModal extends ManagedModal {
  private root: Root | null = null;

  constructor(private readonly options: RuleCreationModalOptions) {
    super(options.app);
  }

  onOpen(): void {
    this.installInteraction();
    this.setTitle(this.options.initial.id
      ? t("编辑匹配规则", "Edit matching rule")
      : t("创建匹配规则", "Create matching rule"));
    this.modalEl.addClass("asset-track-native-modal", "asset-track-rule-create-modal", "asset-track-rule-definition-modal");
    const hostWindow = this.app.workspace.containerEl.ownerDocument.defaultView;
    if (!hostWindow) return;
    this.root = createRoot(this.contentEl);
    this.root.render(createElement(RuleCreationContent, {
      categories: this.options.categories,
      rules: this.options.rules,
      sampleRows: this.options.sampleRows,
      loadSampleRows: this.options.loadSampleRows,
      confirmLabel: this.options.confirmLabel,
      initial: this.options.initial,
      onConfirm: this.options.onConfirm,
      onClose: () => this.completeClose()
    }));
  }

  onClose(): void {
    super.onClose();
    this.root?.unmount();
    this.root = null;
    this.contentEl.empty();
  }
}
