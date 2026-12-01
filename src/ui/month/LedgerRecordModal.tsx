import type { App } from "obsidian";
import { useRef, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { localMonth, monthEnd } from "../../domain/dates";
import { t } from "../../i18n";
import { messageFor } from "../editorPrimitives";
import { ManagedModal } from "../ManagedModal";

export function ledgerDate(month: string): string {
  if (localMonth() !== month) return `${month}-01`;
  return `${month}-${String(new Date().getDate()).padStart(2, "0")}`;
}

export function LedgerDateField({ month, date, onChange, min }: {
  month: string; date: string; onChange: (date: string) => void; min?: string;
}) {
  return <label>{t("日期", "Date")}<input type="date" required value={date}
    min={min && min > `${month}-01` ? min : `${month}-01`} max={monthEnd(month)}
    onChange={(event) => onChange(event.target.value)} /></label>;
}

export function LedgerAmountField({ amount, onChange, max }: {
  amount: string; onChange: (amount: string) => void; max?: number;
}) {
  return <label>{t("金额", "Amount")}<input type="number" step="0.01" min="0.01" max={max}
    required value={amount} onChange={(event) => onChange(event.target.value)} /></label>;
}

export function LedgerForm({ children, onSave, onClose, remove, saveText, deleteText, deleteMessage }: {
  children: ReactNode;
  onSave: () => Promise<void | (() => void)>;
  onClose: () => void;
  remove?: () => Promise<void>;
  saveText: string;
  deleteText?: string;
  deleteMessage?: string;
}) {
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const submit = async (action: () => Promise<void | (() => void)>) => {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      const followUp = await action();
      onClose();
      followUp?.();
    } catch (reason) {
      setError(messageFor(reason));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };
  return <form className="asset-track-ledger-form" data-asset-track-busy={saving}
    onSubmit={(event) => {
      event.preventDefault();
      if (!confirming) void submit(onSave);
    }}>
    <fieldset disabled={saving || confirming}>
      {children}
    </fieldset>
    {error && <p className="asset-track-ledger-error" role="alert">{error}</p>}
    {confirming && <p role="alert">{deleteMessage}</p>}
    <div className="asset-track-rule-create-actions">
      {remove && !confirming && <button type="button" className="mod-warning asset-track-ledger-remove"
        disabled={saving} onClick={() => { setError(""); setConfirming(true); }}>{deleteText}</button>}
      {confirming && remove ? <>
        <button type="button" disabled={saving} onClick={() => { setError(""); setConfirming(false); }}>{t("返回编辑", "Back to edit")}</button>
        <button type="button" className="mod-warning" disabled={saving} onClick={() => void submit(remove)}>
          {t("确认删除", "Confirm deletion")}
        </button>
      </> : <>
        <button type="button" disabled={saving} onClick={onClose}>{t("取消", "Cancel")}</button>
        <button type="submit" className="mod-cta" disabled={saving}>{saveText}</button>
      </>}
    </div>
  </form>;
}

export class LedgerRecordModal extends ManagedModal {
  private root?: Root;

  constructor(app: App, title: string, private readonly renderContent: (close: () => void) => ReactNode) {
    super(app);
    this.setTitle(title);
  }

  onOpen(): void {
    this.modalEl.addClass("asset-track-ledger-modal");
    this.root = createRoot(this.contentEl);
    this.root.render(this.renderContent(() => this.completeClose()));
  }

  onClose(): void {
    super.onClose();
    this.root?.unmount();
    this.root = undefined;
    this.contentEl.empty();
  }
}
