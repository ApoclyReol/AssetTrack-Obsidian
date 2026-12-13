import { DatabaseUpgradeModal } from "./ui/DatabaseUpgradeModal";
import {
  App,
  Notice,
  PluginSettingTab,
  Setting,
  type SettingDefinitionItem
} from "obsidian";
import { RECOMMENDED_WORKSPACE } from "./constants";
import type { DatabaseInspection } from "./database/DatabaseManager";
import type AssetTrackPlugin from "./main";
import type {
  AssetTrackSettings
} from "./types/settings";
import { normalizeDataDirectory } from "./services/workspacePath";
import {
  chooseBackupDirectory,
  chooseBackupFile
} from "./services/nativeDialogs";
import { isCurrencyCode } from "./domain/moneyFormat";
import { scalarText } from "./domain/text";
import { confirmAction } from "./ui/ConfirmModal";
import { displayError, t } from "./i18n";
import { AssetTrackError } from "./application/errors";
import type { BackupValidation } from "./types/backup";

export const DEFAULT_SETTINGS: AssetTrackSettings = {
  dataDirectory: "",
  baseCurrency: "CNY",
  currencyFormat: "standard",
  reconciliationTolerance: 100
};

const AGENT_SKILLS_REPOSITORY = "https://github.com/ApoclyReol/AssetTrack-Obsidian";

function agentSkillsUrl(version: string): string {
  return `${AGENT_SKILLS_REPOSITORY}/tree/${encodeURIComponent(version)}/docs/product/skills`;
}

const COMMON_CURRENCIES = [
  ["CNY", "人民币", "Chinese yuan"],
  ["USD", "美元", "US dollar"],
  ["EUR", "欧元", "Euro"],
  ["JPY", "日元", "Japanese yen"],
  ["HKD", "港元", "Hong Kong dollar"],
  ["TWD", "新台币", "New Taiwan dollar"],
  ["KRW", "韩元", "South Korean won"],
  ["SGD", "新加坡元", "Singapore dollar"],
  ["GBP", "英镑", "British pound"],
  ["AUD", "澳元", "Australian dollar"],
  ["CAD", "加拿大元", "Canadian dollar"],
  ["NZD", "新西兰元", "New Zealand dollar"],
  ["CHF", "瑞士法郎", "Swiss franc"],
  ["THB", "泰铢", "Thai baht"],
  ["MYR", "马来西亚林吉特", "Malaysian ringgit"],
  ["IDR", "印度尼西亚卢比", "Indonesian rupiah"],
  ["INR", "印度卢比", "Indian rupee"]
] as const;

function currencyOptions(current: string): Record<string, string> {
  const options = Object.fromEntries(COMMON_CURRENCIES.map(([code, zh, en]) => [code, `${t(zh, en)} (${code})`]));
  if (!Object.hasOwn(options, current) && isCurrencyCode(current)) {
    options[current] = t(`${current}（当前币种）`, `${current} (current)`);
  }
  return options;
}

function message(error: unknown): string {
  return displayError(error);
}

export class AssetTrackSettingTab extends PluginSettingTab {
  private dataDirectoryDraft = "";
  private changingDirectory = false;
  private directoryInspection: DatabaseInspection | null = null;
  private directoryInspectionText = "";
  private inspectionSequence = 0;
  private databaseActionBusy = false;
  private backupActionBusy = false;

  constructor(app: App, private readonly plugin: AssetTrackPlugin) {
    super(app, plugin);
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        type: "group",
        heading: t("数据存储", "Data storage"),
        cls: "asset-track-settings asset-track-settings-compact",
        items: [
          {
            name: t("账本目录", "Ledger folder"),
            render: (setting) => this.renderDirectorySummary(setting)
          },
          {
            name: t("目标目录", "Destination folder"),
            visible: () => this.changingDirectory || !this.plugin.isDatabaseReady(),
            control: {
              type: "folder",
              key: "dataDirectoryDraft",
              placeholder: RECOMMENDED_WORKSPACE,
              includeRoot: false,
              validate: (value: string) => this.validateDataDirectory(value)
            }
          },
          {
            name: t("更改账本目录", "Change ledger folder"),
            searchable: false,
            visible: () => Boolean(this.dataDirectoryDraft) && (this.changingDirectory || !this.plugin.isDatabaseReady()),
            render: (setting) => this.renderDirectoryActions(setting)
          },
          {
            name: t("高级选项", "Advanced options"),
            searchable: false,
            visible: () => this.canClearLegacyAttributes(),
            render: (setting) => this.renderLegacyOptions(setting)
          },
          {
            name: t("设置校验提示", "Settings validation warning"),
            searchable: false,
            visible: () => this.plugin.settingsIssues.length > 0,
            render: (setting) => {
              setting.setClass("asset-track-settings-warning");
              setting.setDesc(this.plugin.settingsIssues.map(displayError).join(t("；", "; ")));
              setting.descEl.setAttr("role", "alert");
            }
          }
        ]
      },
      {
        type: "group",
        heading: t("备份与恢复", "Backup and restore"),
        cls: "asset-track-settings asset-track-settings-compact",
        visible: () => this.plugin.isDatabaseReady(),
        items: [{
          name: t("账本备份", "Ledger backup"),
          render: (setting) => this.renderBackupActions(setting)
        }]
      },
      {
        type: "group",
        heading: t("显示与分析", "Display and analysis"),
        cls: "asset-track-settings asset-track-settings-compact",
        visible: () => this.plugin.isDatabaseReady(),
        items: [
          {
            name: t("基础货币", "Base currency"),
            control: {
              type: "dropdown",
              key: "baseCurrency",
              options: currencyOptions(this.plugin.settings.baseCurrency)
            }
          },
          {
            name: t("金额格式", "Amount format"),
            control: {
              type: "dropdown",
              key: "currencyFormat",
              options: {
                standard: t("标准货币格式", "Standard currency format"),
                accounting: t("会计格式", "Accounting format")
              }
            }
          },
          {
            name: t("平账容差", "Reconciliation tolerance"),
            desc: t(
              "差额在此范围内视为平账。",
              "Differences within this amount are treated as reconciled."
            ),
            control: {
              type: "number",
              key: "reconciliationTolerance",
              min: 0,
              step: "any",
              validate: (value: number) => this.validateNonNegative(value)
            }
          },
        ]
      },
      {
        type: "group",
        heading: t("Agent 协作", "Agent workflows"),
        cls: "asset-track-settings asset-track-settings-compact",
        items: [{
          name: t("Agent Skills", "Agent skills"),
          desc: t("账单整理、导入与规则维护。只打开 GitHub 下载页，不会上传账本。",
            "Prepare statements, import entries, and maintain rules. Opens GitHub without sending ledger data."),
          render: (setting) => {
            setting.controlEl.createEl("a", {
              cls: "external-link",
              text: t("获取 Skills", "Get skills"),
              attr: { href: agentSkillsUrl(this.plugin.manifest.version), target: "_blank", rel: "noopener noreferrer" }
            });
          }
        }]
      },
    ];
  }

  getControlValue(key: string): unknown {
    if (key === "dataDirectoryDraft") return this.dataDirectoryDraft;
    return super.getControlValue(key);
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    if (key === "dataDirectoryDraft") {
      const raw = typeof value === "string" ? value : "";
      try {
        this.dataDirectoryDraft = normalizeDataDirectory(raw);
      } catch {
        this.dataDirectoryDraft = raw;
      }
      this.startDirectoryInspection(this.dataDirectoryDraft);
      return;
    }

    if (key === "baseCurrency") {
      const currency = typeof value === "string" ? value : "";
      if (!Object.hasOwn(currencyOptions(this.plugin.settings.baseCurrency), currency)) return;
      await this.plugin.updateSettings((settings) => {
        settings.baseCurrency = currency;
      });
      await this.plugin.refreshViews();
      return;
    }

    if (key === "currencyFormat") {
      await this.plugin.updateSettings((settings) => {
        settings.currencyFormat = value === "accounting"
          ? "accounting"
          : "standard";
      });
      await this.plugin.refreshViews();
      return;
    }

    if (key === "reconciliationTolerance") {
      await this.plugin.updateSettings((settings) => {
        settings.reconciliationTolerance = Number(value);
      });
      this.plugin.updateRuntimeSettings();
      await this.plugin.refreshViews();
      return;
    }

    await super.setControlValue(key, value);
  }

  hide(): void {
    this.resetDirectoryDraft();
    super.hide();
  }

  private resetDirectoryDraft(): void {
    this.inspectionSequence += 1;
    this.changingDirectory = false;
    this.dataDirectoryDraft = "";
    this.directoryInspection = null;
    this.directoryInspectionText = "";
  }

  private validateDataDirectory(value: string): string | void {
    if (!value.trim()) return;
    try {
      normalizeDataDirectory(value);
    } catch (error) {
      return message(error);
    }
  }

  private validateNonNegative(value: number): string | void {
    if (Number.isFinite(value) && value >= 0) return;
    return t("请输入不小于 0 的有限数字。", "Enter a finite number that is at least 0.");
  }

  private startDirectoryInspection(directory: string): void {
    const sequence = ++this.inspectionSequence;
    this.directoryInspection = null;
    this.directoryInspectionText = directory ? t("正在检查目标目录…", "Checking the destination…") : "";
    this.update();
    if (!directory) return;
    if (this.plugin.isDatabaseReady() && directory === this.plugin.settings.dataDirectory) {
      this.directoryInspectionText = t("这就是当前账本目录。", "This is the current ledger folder.");
      this.update();
      return;
    }
    void this.plugin.inspectDataDirectory(directory).then((inspection) => {
      if (sequence !== this.inspectionSequence) return;
      this.directoryInspection = inspection;
      this.directoryInspectionText = this.describeDirectory(inspection);
      this.update();
    }, (error: unknown) => {
      if (sequence !== this.inspectionSequence) return;
      this.directoryInspectionText = message(error);
      this.update();
    });
  }

  private renderDirectorySummary(setting: Setting): void {
    if (!this.plugin.isDatabaseReady()) {
      setting.setDesc(this.plugin.databaseError
        ? t(`账本未载入：${displayError(this.plugin.databaseError)}`, `Ledger not loaded: ${displayError(this.plugin.databaseError)}`)
        : t("选择目录后创建或载入账本。", "Choose a folder to create or load a ledger."));
      return;
    }
    setting.setDesc(this.plugin.settings.dataDirectory);
    setting.addButton((button) => button.setButtonText(t("打开目录", "Open folder")).onClick(async () => {
      try { await this.plugin.openDataDirectory(); }
      catch (error) { new Notice(message(error)); }
    }));
    setting.addButton((button) => button
      .setDisabled(this.databaseActionBusy)
      .setButtonText(this.changingDirectory ? t("取消更改", "Cancel change") : t("更改目录", "Change folder"))
      .onClick(() => {
        if (this.changingDirectory) this.resetDirectoryDraft();
        else this.changingDirectory = true;
        this.update();
      }));
  }

  private describeDirectory(inspection: DatabaseInspection): string {
    if (inspection.recovery_available) return t("发现未完成的恢复，载入时会先恢复有效文件。", "Loading will first recover the valid file from an unfinished restore.");
    if (inspection.migration_required) return t("这是旧版账本，载入前会先确认升级。", "This ledger needs an upgrade before loading.");
    if (inspection.valid) return t("已找到可载入的账本。", "A ledger is ready to load.");
    if (!inspection.exists) return this.plugin.isDatabaseReady()
      ? t("目标目录没有账本，可以迁入当前账本。", "No ledger found. You can move the current ledger here.")
      : t("目标目录没有账本，可以创建新账本。", "No ledger found. You can create a new ledger here.");
    return t(`账本校验失败：${displayError(inspection.error ?? "未知错误")}`,
      `Ledger validation failed: ${displayError(inspection.error ?? "Unknown error")}`);
  }

  private renderDirectoryActions(setting: Setting): void {
    setting.setDesc(this.directoryInspectionText);
    setting.descEl.setAttr("role", "status");
    const inspection = this.directoryInspection;
    if (!inspection) return;
    const directory = this.dataDirectoryDraft;
    const inUse = this.plugin.isDatabaseReady();
    const canLoad = inspection.valid || inspection.migration_required || inspection.recovery_available;
    if (!canLoad && inspection.exists) return;
    const label = canLoad ? t("载入账本", "Load ledger") : inUse
      ? t("迁移当前账本", "Move current ledger") : t("创建账本", "Create ledger");
    setting.addButton((button) => button.setDisabled(this.databaseActionBusy).setCta().setButtonText(label)
      .onClick(() => void this.runDatabaseAction(async () => {
        if (inUse && (!canLoad || !inspection.migration_required)) {
          const detail = canLoad
            ? t(`将切换到「${directory}」中的账本。切换前会备份当前账本。`, `Switch to the ledger in “${directory}”. The current ledger will be backed up first.`)
            : t(`将复制当前账本到「${directory}」并切换使用。原目录保留，迁移前会创建保护备份。`, `Copy the current ledger to “${directory}” and switch to it. The original will remain, and a safety backup will be created.`);
          if (!await confirmAction(this.app, canLoad ? t("切换账本？", "Switch ledgers?") : t("迁移当前账本？", "Move the current ledger?"), detail, label)) return false;
        }
        if (canLoad) return this.loadOrSwitchDirectory(directory, "load", "preserve");
        if (inUse) return this.plugin.switchDataDirectory(directory, "migrate");
        return this.plugin.createDatabase(directory);
      })));
  }

  private canClearLegacyAttributes(): boolean {
    const impact = this.directoryInspection?.migration_impact;
    return this.directoryInspection?.migration_required === true && Boolean(impact && impact.from_schema < 12);
  }

  private renderLegacyOptions(setting: Setting): void {
    const details = setting.descEl.createEl("details");
    details.createEl("summary", { text: t("旧分类属性", "Legacy category attributes") });
    const directory = this.dataDirectoryDraft;
    details.createEl("button", { text: t("载入并清除旧属性", "Load and clear legacy attributes"), type: "button" })
      .addEventListener("click", () => void this.runDatabaseAction(() => this.loadOrSwitchDirectory(directory, "load", "clear")));
  }

  private async loadOrSwitchDirectory(
    directory: string,
    mode: "load" | "migrate",
    choice: "preserve" | "clear"
  ): Promise<boolean> {
    const inspection = await this.plugin.inspectDataDirectory(directory);
    if (inspection.migration_required && (inspection.migration_impact?.from_schema ?? 0) >= 12) {
      const impact = inspection.migration_impact;
      if (!impact) return false;
      const confirmed = await new Promise<boolean>(resolve => new DatabaseUpgradeModal({
        app: this.app, directory, impact, onChoice: resolve
      }).open());
      if (!confirmed) return false;
      choice = "preserve";
    } else if (inspection.migration_required) {
      const impact = inspection.migration_impact;
      const details = impact
        ? t(
            `将从 schema ${impact.from_schema} 升级：${impact.category_count} 个分类、${impact.transaction_count} 条流水；旧必要性 ${impact.legacy_necessity_count} 个、消费频率 ${impact.legacy_pattern_count} 个、大额分类 ${impact.legacy_big_ticket_count} 个。`,
            `Upgrade from schema ${impact.from_schema}: ${impact.category_count} categories and ${impact.transaction_count} transactions; ${impact.legacy_necessity_count} legacy necessity values, ${impact.legacy_pattern_count} frequency values, and ${impact.legacy_big_ticket_count} large-ticket categories.`
          )
        : t("将升级旧版数据库并创建保护备份。", "The older database will be upgraded and protected by a safety backup.");
      const message = choice === "preserve"
        ? t(`${details}\n旧分类属性会转换为新的属性关联。确认后才会写入。`, `${details}\nLegacy category fields will be converted to new attribute relations. Nothing is written until you confirm.`)
        : t(`${details}\n旧分类属性不会转换，新的属性关联保持为空。此选择不可自动恢复，请先确认已有保护备份。`, `${details}\nLegacy category fields will not be converted and new attribute relations will remain empty. This choice cannot be undone automatically; confirm that you have a protection backup.`);
      const confirmed = await confirmAction(
        this.app,
        choice === "preserve"
          ? t("保留旧分类属性并迁移？", "Migrate and preserve legacy category attributes?")
          : t("清除旧分类属性并迁移？", "Migrate and clear legacy category attributes?"),
        message,
        choice === "preserve" ? t("保留并迁移", "Preserve and migrate") : t("清除并迁移", "Clear and migrate")
      );
      if (!confirmed) return false;

    }
    // A ready plugin must switch through the serialized control plane. Directly
    // calling loadDatabase in that state is rejected by the lifecycle guard and
    // used to make the "载入目标库" action fail after inspection/confirmation.
    if (this.plugin.isDatabaseReady()) {
      await this.plugin.switchDataDirectory(directory, mode, choice);
    } else {
      await this.plugin.loadDatabase(directory, choice);
    }
    return true;
  }

  private async runDatabaseAction(action: () => Promise<boolean | void>): Promise<void> {
    if (this.databaseActionBusy || this.backupActionBusy) return;
    this.databaseActionBusy = true;
    this.update();
    try {
      if ((await action()) !== false) {
        this.resetDirectoryDraft();
        new Notice(t("账本目录已更新。", "Ledger folder updated."));
      }
    } catch (error) {
      this.directoryInspectionText = message(error);
      new Notice(message(error), 10_000);
    } finally {
      this.databaseActionBusy = false;
      this.update();
    }
  }

  private renderBackupActions(setting: Setting): void {
    setting.addButton((button) =>
      button.setDisabled(this.backupActionBusy || this.databaseActionBusy)
        .setButtonText(t("导出备份", "Export backup"))
        .onClick(() => void this.runBackupAction(false)));
    setting.addButton((button) =>
      button.setDisabled(this.backupActionBusy || this.databaseActionBusy)
        .setButtonText(t("从备份恢复", "Restore from backup"))
        .onClick(() => void this.runBackupAction(true)));
  }

  private async runBackupAction(restore: boolean): Promise<void> {
    if (this.backupActionBusy || this.databaseActionBusy) return;
    this.backupActionBusy = true;
    this.update();
    try {
      if (!restore) {
        const directory = await chooseBackupDirectory();
        if (!directory) return;
        const progress = new Notice(t("正在创建并校验备份…", "Creating and validating the backup…"), 0);
        try {
          const result = await this.plugin.backup(directory);
          const notice = createFragment();
          notice.append(t("备份已导出。", "Backup exported."));
          notice.createEl("button", { text: t("显示文件", "Show file"), type: "button" })
            .addEventListener("click", () => this.plugin.showPathInFinder(result.path));
          new Notice(notice, 8_000);
        } finally { progress.hide(); }
        return;
      }
      const path = await chooseBackupFile();
      if (!path) return;
      const validation = new Notice(t("正在校验备份…", "Validating the backup…"), 0);
      let result: BackupValidation;
      try { result = await this.plugin.validateBackup(path); }
      finally { validation.hide(); }
      const filename = path.split(/[\\/]/).at(-1) || path;
      const transactions = result.row_counts?.transactions;
      const summary = [
        t(`已通过校验：${filename}`, `Validated: ${filename}`),
        typeof transactions === "number" ? t(`流水 ${transactions} 条`, `${transactions} transactions`) : "",
        result.manifest?.created_at ? t(`备份时间：${scalarText(result.manifest.created_at)}`, `Created: ${scalarText(result.manifest.created_at)}`) : "",
        t("恢复会替换当前账本。写入前会自动备份当前账本。", "Restoring replaces the current ledger. A safety backup will be created first.")
      ].filter(Boolean).join("\n");
      if (!await confirmAction(this.app, t("恢复账本？", "Restore this ledger?"), summary, t("确认恢复", "Restore"))) return;
      const ensureSaved = () => {
        if (this.plugin.hasUnsavedEditorChanges()) throw new AssetTrackError({ code: "database.unsaved_changes", status: 409 });
      };
      ensureSaved();
      const progress = new Notice(t("正在恢复账本…", "Restoring the ledger…"), 0);
      try {
        await this.plugin.restoreBackup(path, ensureSaved);
        this.plugin.notifyDataChanged();
        new Notice(t("恢复完成，账本已刷新。", "Ledger restored and refreshed."));
      } finally { progress.hide(); }
    } catch (error) {
      new Notice(restore ? t(`恢复未完成：${message(error)}`, `Restore not completed: ${message(error)}`)
        : t(`备份未完成：${message(error)}`, `Backup not completed: ${message(error)}`), 10_000);
    } finally {
      this.backupActionBusy = false;
      this.update();
    }
  }
}
