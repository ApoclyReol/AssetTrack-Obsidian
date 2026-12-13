import { Notice, type App } from "obsidian";
import { useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { ProjectRenamePreview, ProjectRenameQuery, ProjectRenameRequest, ProjectRenameResult } from "../types/projectRename";
import { t } from "../i18n";
import { messageFor } from "./editorPrimitives";
import { ManagedModal } from "./ManagedModal";

interface ProjectRenameContentProps {
  source: string;
  previewRename: (query: ProjectRenameQuery) => Promise<ProjectRenamePreview>;
  applyRename: (request: ProjectRenameRequest) => Promise<ProjectRenameResult>;
  onApplied: (result: ProjectRenameResult) => void;
  onClose: () => void;
}

export function ProjectRenameContent({ source, previewRename, applyRename, onApplied, onClose }: ProjectRenameContentProps) {
  const [target, setTarget] = useState("");
  const [preview, setPreview] = useState<ProjectRenamePreview | null>(null);
  const [updateRules, setUpdateRules] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const resetPreview = () => { setPreview(null); setUpdateRules(false); };
  const requestPreview = async () => {
    if (busy || !target.trim()) return;
    setBusy(true);
    setError("");
    resetPreview();
    try {
      setPreview(await previewRename({ source_project: source, target_project: target.trim() }));
    } catch (reason) {
      setError(messageFor(reason));
    } finally {
      setBusy(false);
    }
  };
  const apply = async () => {
    if (!preview || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await applyRename({
        source_project: preview.source_project,
        target_project: preview.target_project,
        expected_revision: preview.revision,
        mode: preview.mode,
        update_rules: updateRules
      });
      onApplied(result);
    } catch (reason) {
      setError(messageFor(reason));
      resetPreview();
    } finally {
      setBusy(false);
    }
  };
  const blocked = preview?.months.filter(month => !month.writable) ?? [];
  const canApply = preview && !blocked.length && (preview.transaction_count > 0 || (updateRules && preview.source_rules.length > 0));
  const merge = preview?.mode === "merge";
  return <div className="asset-track-rule-history-modal-content" data-asset-track-busy={busy} aria-busy={busy}>
    <p>{t(`当前项目：${source}`, `Current project: ${source}`)}</p>
    <p>{t("处理此项目在所有月份的相关流水，包括支出、收入和代付，不受总览筛选限制。金额、日期、分类和原商品不变。",
      "This applies to all months, including spending, income, and reimbursements. Overview filters do not limit this operation. Amounts, dates, categories and original items stay unchanged.")}</p>
    <div className="setting-item">
      <div className="setting-item-info">
        <label htmlFor="asset-track-project-rename-target">{t("目标项目名称", "Target project name")}</label>
      </div>
      <div className="setting-item-control">
        <input id="asset-track-project-rename-target" type="text" value={target} disabled={busy} onChange={event => {
          setTarget(event.currentTarget.value);
          resetPreview();
          setError("");
        }} />
      </div>
    </div>
    {error && <p role="alert">{error}</p>}
    {preview && <section className="asset-track-history-item-editor-section" aria-label={t("项目调整预览", "Project change preview")}>
      <h3>{merge ? t("合并到已有项目", "Merge into existing project") : t("重命名项目", "Rename project")}</h3>
      <p>{t(`「${preview.source_project}」→「${preview.target_project}」：${preview.months.length} 个月、${preview.transaction_count} 笔流水。`,
        `"${preview.source_project}" → "${preview.target_project}": ${preview.months.length} months, ${preview.transaction_count} entries.`)}</p>
      {merge && <p>{t(`目标项目已有 ${preview.target_transaction_count} 笔流水、${preview.target_rules.length} 条规则。目标流水不会被覆盖。`,
        `The target has ${preview.target_transaction_count} entries and ${preview.target_rules.length} rules. Target entries will not be overwritten.`)}</p>}
      {!!preview.months.length && <details>
        <summary>{t("查看各月影响", "View impact by month")}</summary>
        <ul>{preview.months.map(month => <li key={month.month}>
          {t(`${month.month}：${month.count} 笔${month.writable ? "" : "（不可修改）"}`,
            `${month.month}: ${month.count} entries${month.writable ? "" : " (not editable)"}`)}
        </li>)}</ul>
      </details>}
      {!!blocked.length && <p role="alert">{t(`以下月份不可修改：${blocked.map(month => month.month).join("、")}。无法执行跨月调整。`,
        `These months cannot be edited: ${blocked.map(month => month.month).join(", ")}. The project change cannot proceed.`)}</p>}
      {!!preview.source_rules.length && <>
        <details>
          <summary>{t(`${preview.source_rules.length} 条规则仍会写入旧项目名`, `${preview.source_rules.length} rules still assign the old project name`)}</summary>
          <ul>{preview.source_rules.map(rule => <li key={rule.id}>{rule.keyword} · {rule.transaction_type} · {rule.category}</li>)}</ul>
        </details>
        <label><input type="checkbox" checked={updateRules} disabled={busy || !!preview.rule_conflict_types.length}
          onChange={event => setUpdateRules(event.currentTarget.checked)} />
        {t("同时更新以上规则写入的项目名", "Also update the project assigned by those rules")}</label>
      </>}
      {!!preview.rule_conflict_types.length && <p role="alert">
        {t(`${preview.rule_conflict_types.join("、")}规则会把目标项目关联到不同分类，因此不能同步规则。`,
          `Rules for ${preview.rule_conflict_types.join(", ")} would associate the target with different categories. These rules cannot be updated together.`)}
      </p>}
    </section>}
    <div className="asset-track-rule-create-actions">
      <button type="button" disabled={busy} onClick={onClose}>{t("取消", "Cancel")}</button>
      <button type="button" disabled={busy || !target.trim()} className={preview ? undefined : "mod-cta"}
        onClick={() => { void requestPreview(); }}>{t("预览影响", "Preview impact")}</button>
      {preview && <button type="button" disabled={busy || !canApply} className={merge ? "mod-warning" : "mod-cta"} onClick={() => { void apply(); }}>
        {merge ? t("确认合并项目", "Confirm project merge") : t("确认重命名项目", "Confirm project rename")}
      </button>}
    </div>
  </div>;
}

export class ProjectRenameModal extends ManagedModal {
  private root: Root | null = null;
  constructor(app: App, private readonly options: Omit<ProjectRenameContentProps, "onClose">) { super(app); }

  onOpen(): void {
    this.installInteraction();
    this.modalEl.addClass("asset-track-native-modal", "asset-track-rule-history-modal");
    this.setTitle(t("跨月调整项目名称", "Rename project across months"));
    this.root = createRoot(this.contentEl);
    this.root.render(<ProjectRenameContent {...this.options} onClose={() => this.requestClose()}
      onApplied={result => {
        this.markClean();
        this.completeClose();
        new Notice(t(`已更新 ${result.updated_count} 笔流水、${result.updated_rule_count} 条规则。`,
          `Updated ${result.updated_count} entries and ${result.updated_rule_count} rules.`));
        this.options.onApplied(result);
      }} />);
  }

  onClose(): void {
    super.onClose();
    this.root?.unmount();
    this.root = null;
    this.contentEl.empty();
  }
}
