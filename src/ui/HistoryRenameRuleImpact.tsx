import { businessLabel, t } from "../i18n";
import type { HistoryRuleRenameImpact } from "../types/history";

export function HistoryRenameRuleImpact({ impact, checked, disabled, onChange }: {
  impact: HistoryRuleRenameImpact;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const eligible = impact.affected.filter(rule => rule.replacement !== null);
  const manualCount = impact.affected.length - eligible.length;
  return <section aria-label={t("匹配规则影响", "Matching-rule impact")}>
    <p>{t(`匹配规则影响：${impact.affected.length} 条。默认只修改历史流水。`,
      `Matching-rule impact: ${impact.affected.length}. Only historical transactions change by default.`)}</p>
    {impact.affected.length > 0 && <details>
      <summary>{t("查看受影响的规则", "View affected rules")}</summary>
      <ul>{impact.affected.map(rule => <li key={rule.id}>
        #{rule.id} · {businessLabel(rule.transaction_type)} · {rule.category} · <code>{rule.keyword}</code>
        {rule.replacement !== null ? <> → <code>{rule.replacement}</code>
          {rule.shared && <> · {t("未限定字段，商品和交易对手均可能匹配", "Unscoped: matches items and counterparties")}</>}
        </> : <> · {t("仅部分命中关键词，需手动核对", "Partial keyword match; review manually")}</>}
      </li>)}</ul>
    </details>}
    {impact.conflicts.length > 0 && <div role="alert">
      <p>{t("新名称会造成以下匹配规则条件冲突。可只修改历史流水，规则请在配置中核对。", "The new name would cause these rule conflicts. You can edit the history only and review the rules in Configuration.")}</p>
      <ul>{impact.conflicts.map((conflict, index) => <li key={index}>
        {conflict.kind === "amount-overlap" ? t("金额区间重叠", "Overlapping amount ranges") : conflict.kind === "match-tie" ? t("所选流水命中冲突", "Conflicting match on selected transactions") : t("条件相同", "Same condition")}：
        {conflict.rules.map(rule => `#${rule.id} ${rule.keyword}`).join("；")}
      </li>)}</ul>
    </div>}
    {manualCount > 0 && <p>{t(`另有 ${manualCount} 条部分命中的规则需手动核对，不会同步更改。`,
      `${manualCount} partially matching rules need manual review and will not be changed.`)}</p>}
    {eligible.some(rule => rule.shared) && <p>{t("同步包含未限定字段的关键词，商品和交易对手的匹配都可能改变。",
      "Sync includes unscoped keywords and can change matching for both items and counterparties.")}</p>}
    {eligible.length > 0 && <label>
      <input type="checkbox" checked={checked} disabled={disabled || impact.conflicts.length > 0}
        onChange={event => onChange(event.target.checked)} />
      {t(`同时更新 ${eligible.length} 条匹配规则（影响之后的匹配，不限于所选月份）`,
        `Also update ${eligible.length} matching rules (affects future matching across months)`)}
    </label>}
  </section>;
}
