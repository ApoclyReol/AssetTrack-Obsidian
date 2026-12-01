import { useRef, useState } from "react";
import type { App } from "obsidian";
import { t } from "../i18n";
import { StatementImportModal } from "./StatementImportModal";

export function EmptyMonthGuide({
  app,
  canCreate,
  onCreate,
  onImport
}: {
  app: App;
  canCreate: boolean;
  onCreate: () => void;
  onImport?: (file: File) => Promise<void>;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <section className="asset-track-empty-month-guide">
      <h2>{t("从一个月度结算开始", "Start with a monthly close")}</h2>
      <p>{t("导入整理好的账单后，填写月末账户并查看对账。", "Import a prepared statement, then fill in account balances and check reconciliation.")}</p>
      {onImport && <>
        <button type="button" className="mod-cta" disabled={busy} onClick={() =>
          new StatementImportModal(app, () => fileInput.current?.click()).open()}>{t("导入账单", "Import statement")}</button>
        <input ref={fileInput} type="file" accept=".csv,.xlsx,.xls" hidden onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setBusy(true);
          void onImport(file).finally(() => setBusy(false));
        }} />
      </>}
      <button
        type="button"
        className="mod-cta"
        disabled={!canCreate}
        onClick={onCreate}
      >
        {t("创建第一个月份", "Create the first month")}
      </button>
    </section>
  );
}
