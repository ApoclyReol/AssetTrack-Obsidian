import { useRef, useState } from "react";
import type { RuleAmountFields } from "../types/rules";
import { EMPTY_RULE_AMOUNT, ruleAmountBounds, ruleAmountSpecificity } from "../domain/ruleAmounts";
import { RuleAmountInput } from "./RuleAmountInput";
import { formatRuleAmount } from "./ruleAmountFormat";
import { t } from "../i18n";

export function includedAmountBounds(value: RuleAmountFields): RuleAmountFields {
  const bounds = ruleAmountBounds(value);
  if (!bounds || !ruleAmountSpecificity(value)) return { ...EMPTY_RULE_AMOUNT };
  return bounds.min === bounds.max
    ? { ...EMPTY_RULE_AMOUNT, match_amount_minor: bounds.min }
    : { ...EMPTY_RULE_AMOUNT, match_amount_min_minor: bounds.min || null, match_amount_max_minor: bounds.max };
}

export function RuleAmountConditionInput({ value, onChange, label, disabled }: {
  value: RuleAmountFields;
  onChange: (value: RuleAmountFields) => void;
  label: string;
  disabled?: boolean;
}) {
  const [limited, setLimited] = useState(() => ruleAmountSpecificity(value) > 0);
  const [mode, setMode] = useState<"range" | "single">(() => value.match_amount_minor == null ? "range" : "single");
  const saved = useRef({
    range: value.match_amount_minor == null ? value : { ...EMPTY_RULE_AMOUNT },
    single: value.match_amount_minor == null ? { ...EMPTY_RULE_AMOUNT, match_amount_minor: -2 } : value
  });
  const lower = value.match_amount_min_minor;
  const upper = value.match_amount_max_minor;
  const exact = value.match_amount_minor;
  const update = (next: RuleAmountFields) => {
    saved.current[mode] = next;
    onChange(next);
  };
  const changeMode = (next: typeof mode) => {
    if (next === mode) return;
    setMode(next);
    onChange(saved.current[next]);
  };
  return <div className="asset-track-keyword-amount">
    <div className="asset-track-keyword-amount-heading">
      <label><input type="checkbox" checked={limited} disabled={disabled} onChange={(event) => {
        const checked = event.target.checked;
        setLimited(checked);
        onChange(checked ? saved.current[mode] : { ...EMPTY_RULE_AMOUNT });
      }} />{t("限制金额", "Limit by amount")}</label>
      <small>{formatRuleAmount(value)}</small>
    </div>
    <div className="asset-track-keyword-amount-body">
      {limited && <>
        <div className="asset-track-keyword-amount-modes" aria-label={label}>
          <button type="button" disabled={disabled} aria-pressed={mode === "range"} onClick={() => changeMode("range")}>{t("区间", "Range")}</button>
          <button type="button" disabled={disabled} aria-pressed={mode === "single"} onClick={() => changeMode("single")}>{t("单值", "Exact")}</button>
        </div>
        {mode === "range" ? <div className="asset-track-keyword-amount-bounds">
          <RuleAmountInput key="lower" value={lower} label={t("下限", "Lower bound")} disabled={disabled}
            placeholder={t("下限（可空）", "Optional lower bound")}
            onChange={number => update({ ...value, match_amount_min_minor: number })} />
          <span aria-hidden="true">–</span>
          <RuleAmountInput key="upper" value={upper} label={t("上限", "Upper bound")} disabled={disabled}
            placeholder={t("上限（可空）", "Optional upper bound")}
            onChange={number => update({ ...value, match_amount_max_minor: number })} />
        </div> : <RuleAmountInput key="single" value={exact} label={t("单值金额", "Exact amount")} disabled={disabled}
          placeholder={t("输入金额", "Enter amount")}
          onChange={number => update({ ...value, match_amount_minor: number ?? -2 })} />}
        {mode === "range" && lower != null && upper != null && lower >= 0 && upper >= 0 && lower > upper
          && <small role="alert">{t("下限不能大于上限。", "The lower bound must not exceed the upper bound.")}</small>}
      </>}
    </div>
  </div>;
}
