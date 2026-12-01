import { useRef, useState, type KeyboardEvent } from "react";
import { isMonth, monthEnd } from "../../domain/dates";
import { t } from "../../i18n";
import type { CategoryDefinition } from "../../types/configuration";
import { messageFor } from "../editorPrimitives";

export type LedgerField = "transaction_date" | "counterparty" | "product" | "category_key" | "amount";

export function LedgerInlineField({ value, label, options, disabled, onSave, type = "text", month,
  placeholder = "—", subdued, required }: {
  value: string;
  label: string;
  options?: CategoryDefinition[];
  disabled: boolean;
  onSave?: (value: string) => Promise<void>;
  type?: "text" | "date" | "number";
  month?: string;
  placeholder?: string;
  subdued?: boolean;
  required?: boolean;
}) {
  const [error, setError] = useState("");
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const save = (field: HTMLInputElement | HTMLSelectElement) => {
    if (!onSave || pending.current) return;
    const submitted = field.value.trim();
    if (!field.checkValidity()) {
      setError(t("请检查输入值。", "Check the entered value."));
      field.value = value;
      return;
    }
    if (submitted === value) {
      field.value = value;
      return;
    }
    setError("");
    pending.current = true;
    setSaving(true);
    void onSave(submitted).catch(reason => {
      if (field.isConnected) field.value = value;
      setError(messageFor(reason));
    }).finally(() => {
      pending.current = false;
      setSaving(false);
    });
  };
  const keyDown = (event: KeyboardEvent<HTMLInputElement | HTMLSelectElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.currentTarget.value = value;
      setError("");
      event.currentTarget.blur();
    }
    if (event.key === "Enter" && !options) {
      event.preventDefault();
      event.currentTarget.blur();
    }
  };
  const className = "asset-track-ledger-inline-input" + (subdued ? " is-subdued" : "");
  if (!onSave) return <span className={subdued ? "asset-track-ledger-subdued" : undefined}>
    {options?.find(item => item.category_key === value)?.name ?? (value || placeholder)}
  </span>;
  return <>
    {options ? <select key={value} aria-label={label} className={className} defaultValue={value}
      disabled={disabled || saving} onChange={event => save(event.currentTarget)} onKeyDown={keyDown}>
      <option value="">{placeholder}</option>
      {options.map(item => <option key={item.category_key} value={item.category_key}>{item.name}</option>)}
    </select> : <input key={value} aria-label={label} className={className} defaultValue={value}
      disabled={disabled || saving} type={type} placeholder={placeholder}
      required={required || type !== "text"}
      min={type === "date" && month ? `${month}-01` : type === "number" ? "0.01" : undefined}
      max={type === "date" && month && isMonth(month) ? monthEnd(month) : undefined}
      step={type === "number" ? "0.01" : undefined}
      onFocus={event => { if (type === "text") event.currentTarget.select(); setError(""); }}
      onBlur={event => save(event.currentTarget)} onKeyDown={keyDown} />}
    {error && <small className="asset-track-ledger-inline-error" role="alert">{error}</small>}
  </>;
}
