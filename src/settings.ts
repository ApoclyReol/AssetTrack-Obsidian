import { DatabaseUpgradeModal } from "./ui/DatabaseUpgradeModal";
import {
  App,
  Notice,
  PluginSettingTab,
  Setting,
  type SettingDefinitionItem
} from "obsidian";
import {
  DATABASE_NAME,
  RECOMMENDED_WORKSPACE
} from "./constants";
import type AssetTrackPlugin from "./main";
import type {
  AssetTrackSettings
} from "./types/settings";
import {
  databaseVaultPath,
  normalizeDataDirectory
} from "./services/workspacePath";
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
  csvMappings: [],
  baseCurrency: "CNY",
  currencyFormat: "standard",
  reconciliationTolerance: 100
};

function message(error: unknown): string {
  return displayError(error);
}

export class AssetTrackSettingTab extends PluginSettingTab {
  private dataDirectoryDraft = "";
  private dataDirectoryDraftDirty = false;
  private directoryInspectionPath: string | null = null;
  private directoryInspectionText = "";
  private inspectionSequence = 0;
  private databaseActionBusy = false;

  constructor(app: App, private readonly plugin: AssetTrackPlugin) {
    super(app, plugin);
    this.dataDirectoryDraft = plugin.settings.dataDirectory;
  }

  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      {
        type: "group",
        heading: t("数据库存储", "Database storage"),
        cls: "asset-track-settings",
        items: [
          {
            name: t("数据安全提示", "Data safety notice"),
            searchable: false,
            render: (setting) => {
              setting.setClass("asset-track-settings-warning");
              setting.setDesc(t(
                "本地数据库是唯一事实源。数据库若位于同步目录，请勿在多台设备并发写入。",
                "The local database is the single source of truth. If it is stored in a synced directory, do not write to it concurrently from multiple devices."
              ));
            }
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
          },
          {
            name: t("Asset-track 数据目录", "Asset Track data directory"),
            desc: t(
              "选择当前 Vault 内的目录；创建、载入或迁移成功后才会保存。",
              "Choose a directory inside the current vault. It is saved only after create, load, or migration succeeds."
            ),
            control: {
              type: "folder",
              key: "dataDirectoryDraft",
              placeholder: RECOMMENDED_WORKSPACE,
              includeRoot: false,
              validate: (value: string) => this.validateDataDirectory(value)
            }
          },
          {
            name: t("数据库状态", "Database status"),
            searchable: false,
            render: (setting) => this.renderDirectoryStatus(setting)
          },
          {
            name: t("数据库操作", "Database actions"),
            searchable: false,
            render: (setting) => this.renderDatabaseActions(setting)
          },
          {
            name: t("当前正在使用", "Currently in use"),
            searchable: false,
            visible: () => this.plugin.isDatabaseReady(),
            render: (setting) => this.renderCurrentDirectory(setting)
          },
          {
            name: t("数据库未就绪", "Database not ready"),
            searchable: false,
            visible: () => !this.plugin.isDatabaseReady(),
            render: (setting) => this.renderDatabaseNotReady(setting)
          },
          {
            name: t("备份与恢复", "Backup and restore"),
            searchable: false,
            visible: () => this.plugin.isDatabaseReady(),
            render: (setting) => {
              setting.settingEl.empty();
              setting.settingEl.addClass("asset-track-settings-backup-inline");
              this.renderBackupControls(setting.settingEl);
            }
          }
        ]
      },
      {
        type: "group",
        heading: t("显示与分析", "Display and analysis"),
        cls: "asset-track-settings",
        visible: () => this.plugin.isDatabaseReady(),
        items: [
          {
            name: t("基础货币", "Base currency"),
            desc: t(
              "使用 ISO 4217 三字母货币代码。",
              "Use a three-letter ISO 4217 currency code."
            ),
            control: {
              type: "text",
              key: "baseCurrency",
              placeholder: "CNY",
              validate: (value: string) => this.validateCurrency(value)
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
              "差额绝对值不超过该金额时视为平账。",
              "Differences up to this amount are treated as reconciled."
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
    ];
  }

  getControlValue(key: string): unknown {
    if (key === "dataDirectoryDraft") return this.currentDataDirectory();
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
      this.dataDirectoryDraftDirty = true;
      this.startDirectoryInspection(this.dataDirectoryDraft);
      return;
    }

    if (key === "baseCurrency") {
      await this.plugin.updateSettings((settings) => {
        settings.baseCurrency = String(value).trim().toUpperCase();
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
    this.inspectionSequence += 1;
    this.dataDirectoryDraft = this.plugin.settings.dataDirectory;
    this.dataDirectoryDraftDirty = false;
    this.directoryInspectionPath = null;
    this.directoryInspectionText = "";
    super.hide();
  }

  private currentDataDirectory(): string {
    return this.dataDirectoryDraftDirty
      ? this.dataDirectoryDraft
      : this.plugin.settings.dataDirectory;
  }

  private validateDataDirectory(value: string): string | void {
    if (!value.trim()) return;
    try {
      normalizeDataDirectory(value);
    } catch (error) {
      return message(error);
    }
  }

  private validateCurrency(value: string): string | void {
    if (isCurrencyCode(value.trim().toUpperCase())) return;
    return t("请输入有效的 ISO 4217 货币代码。", "Enter a valid ISO 4217 currency code.");
  }

  private validateNonNegative(value: number): string | void {
    if (Number.isFinite(value) && value >= 0) return;
    return t("请输入不小于 0 的有限数字。", "Enter a finite number that is at least 0.");
  }

  private startDirectoryInspection(directory: string): void {
    const sequence = ++this.inspectionSequence;
    this.directoryInspectionPath = directory;
    this.directoryInspectionText = directory
      ? t("正在检查目录……", "Inspecting the directory…")
      : t("请输入当前 Vault 内的数据目录。", "Enter a data directory inside the current vault.");
    this.update();
    if (!directory) return;
    void this.inspectDirectoryText(directory).then((text) => {
      if (sequence !== this.inspectionSequence) return;
      this.directoryInspectionText = text;
      this.update();
    });
  }

  private renderDirectoryStatus(setting: Setting): void {
    const directory = this.currentDataDirectory();
    const text = this.dataDirectoryDraftDirty
      && this.directoryInspectionPath === directory
      ? this.directoryInspectionText
      : this.databaseStatusText();
    setting.setClass("asset-track-settings-status");
    setting.setDesc(text);
    setting.descEl.setAttr("role", "status");
    setting.descEl.setAttr("aria-live", "polite");
    setting.descEl.setAttr("aria-atomic", "true");
  }

  private renderDatabaseActions(setting: Setting): void {
    setting.setDesc(t(
      "对上方选定目录执行显式数据库操作。",
      "Run an explicit database operation for the directory selected above."
    ));
    const directory = () => this.currentDataDirectory();
    if (this.plugin.isDatabaseReady()) {
      setting.addButton((button) =>
        button.setDisabled(this.databaseActionBusy).setButtonText(t("迁移当前库", "Migrate current database")).onClick(() =>
          void this.runDatabaseAction(() =>
            this.plugin.switchDataDirectory(directory(), "migrate")
          )
        )
      );
      setting.addButton((button) =>
        button.setDisabled(this.databaseActionBusy).setButtonText(t("载入目标库", "Load target database")).onClick(() =>
          void this.runDatabaseAction(() =>
            this.loadOrSwitchDirectory(directory(), "load", "preserve")
          )
        )
      );
      setting.addButton((button) =>
        button.setDisabled(this.databaseActionBusy).setButtonText(t("载入并清除旧属性", "Load and clear legacy attributes")).onClick(() =>
          void this.runDatabaseAction(() =>
            this.loadOrSwitchDirectory(directory(), "load", "clear")
          )
        )
      );
      return;
    }
    setting.addButton((button) =>
      button.setDisabled(this.databaseActionBusy).setButtonText(t("创建新数据库", "Create new database")).onClick(() =>
        void this.runDatabaseAction(() => this.plugin.createDatabase(directory()))
      )
    );
    setting.addButton((button) =>
      button.setDisabled(this.databaseActionBusy).setCta().setButtonText(t("载入数据库", "Load database")).onClick(() =>
        void this.runDatabaseAction(() => this.loadOrSwitchDirectory(directory(), "load", "preserve"))
      )
    );
    setting.addButton((button) =>
      button.setDisabled(this.databaseActionBusy).setButtonText(t("载入并清除旧属性", "Load and clear legacy attributes")).onClick(() =>
        void this.runDatabaseAction(() => this.loadOrSwitchDirectory(directory(), "load", "clear"))
      )
    );
  }

  private renderCurrentDirectory(setting: Setting): void {
    setting.setDesc(databaseVaultPath(this.plugin.settings.dataDirectory));
    setting.addButton((button) =>
      button.setButtonText(t("打开数据目录", "Open data directory")).onClick(async () => {
        try {
          await this.plugin.openDataDirectory();
        } catch (error) {
          new Notice(message(error));
        }
      })
    );
  }

  private renderDatabaseNotReady(setting: Setting): void {
    setting.setClass("asset-track-settings-warning");
    setting.setDesc(this.plugin.databaseError
      ? t(
          `数据库未载入，原文件未修改：${displayError(this.plugin.databaseError)}`,
          `Database not loaded; original files were not changed: ${displayError(this.plugin.databaseError)}`
        )
      : t(
          "完成创建或载入后才能管理账户和执行备份恢复。",
          "Create or load a database before managing accounts, backups, or restores."
        ));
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
    if (this.databaseActionBusy) return;
    this.databaseActionBusy = true;
    this.update();
    let succeeded = false;
    try {
      succeeded = (await action()) !== false;
      if (succeeded) new Notice(t("数据库操作完成", "Database operation complete"));
    } catch (error) {
      this.directoryInspectionPath = this.currentDataDirectory();
      this.directoryInspectionText = message(error);
      new Notice(message(error), 10_000);
    } finally {
      this.databaseActionBusy = false;
      if (succeeded) {
        this.dataDirectoryDraft = this.plugin.settings.dataDirectory;
        this.dataDirectoryDraftDirty = false;
        this.directoryInspectionPath = null;
        this.directoryInspectionText = "";
      }
      this.update();
    }
  }

  private databaseStatusText(): string {
    if (this.plugin.databaseState === "ready") {
      return t(
        "数据库已就绪。输入其他目录后可迁移当前库或载入目标库。",
        "The database is ready. Enter another directory to migrate the current database or load the target database."
      );
    }
    if (this.plugin.databaseState === "initializing") {
      return t("正在初始化数据库……", "Initializing the database…");
    }
    if (this.plugin.databaseState === "error") {
      return t(
        `数据库载入失败：${displayError(this.plugin.databaseError ?? "未知错误")}`,
        `Database load failed: ${displayError(this.plugin.databaseError ?? "Unknown error")}`
      );
    }
    return t(
      "尚未配置 Asset-track 数据目录。",
      "No Asset Track data directory is configured."
    );
  }

  private async inspectDirectoryText(directory: string): Promise<string> {
    if (!directory.trim()) return t(
      "请输入当前 Vault 内的数据目录。",
      "Enter a data directory inside the current vault."
    );
    try {
      const result = await this.plugin.inspectDataDirectory(directory);
      if (!result.exists) return t(
        result.recovery_available
          ? "发现未完成的数据库恢复残留；载入时会先恢复有效候选文件。"
          : "目录中没有数据库，可以创建新数据库。",
        result.recovery_available
          ? "An unfinished database restore was found. Loading will first recover the valid candidate file."
          : "No database was found in this directory. You can create a new one."
      );
      if (result.recovery_available) return t(
        "发现未完成的数据库恢复残留；载入时会先恢复有效候选文件。",
        "An unfinished database restore was found. Loading will first recover the valid candidate file."
      );
      if (result.migration_required) {
        const impact = result.migration_impact;
        if ((impact?.from_schema ?? 0) >= 12) return t(
          "发现待升级数据库；载入时将确认升级规则结构并创建保护备份，已有分类属性和标签保持不变。",
          "An older database was found. Loading asks to upgrade rule definitions and create a protection backup; existing attributes and tags are preserved.");
        const summary = impact
          ? t(
              `schema ${impact.from_schema}：${impact.category_count} 个分类、${impact.transaction_count} 条流水；旧属性 ${impact.legacy_necessity_count + impact.legacy_pattern_count + impact.legacy_big_ticket_count} 项。`,
              `schema ${impact.from_schema}: ${impact.category_count} categories, ${impact.transaction_count} transactions, and ${impact.legacy_necessity_count + impact.legacy_pattern_count + impact.legacy_big_ticket_count} legacy attribute values.`
            )
          : t("旧版数据库", "An older database");
        return t(
          `发现${summary}。载入前请选择保留或清除旧分类属性；取消会保持原文件不变。`,
          `${summary} Choose whether to preserve or clear legacy category attributes before loading. Cancel leaves the original file untouched.`
        );
      }
      if (result.valid) return t(
        `发现有效的 ${DATABASE_NAME}，可以载入。`,
        `A valid ${DATABASE_NAME} was found and can be loaded.`
      );
      return t(
        `发现数据库文件，但校验失败：${displayError(result.error ?? "未知错误")}`,
        `A database file was found, but validation failed: ${displayError(result.error ?? "Unknown error")}`
      );
    } catch (error) {
      return message(error);
    }
  }

  private renderBackupControls(root: HTMLElement): void {
    new Setting(root).setName(t("备份与恢复", "Backup and restore")).setHeading();
    const backupStatus = root.createEl("p", {
      text: t("尚未执行操作。", "No operation has been run."),
      cls: "asset-track-settings-status",
      attr: {
        role: "status",
        "aria-live": "polite",
        "aria-atomic": "true"
      }
    });
    let exportedPath = "";
    let revealButton: { setDisabled(value: boolean): unknown } | undefined;
    new Setting(root)
      .setName(t("立即备份", "Back up now"))
      .setDesc(t(
        "选择保存目录后生成一个完整 zip 备份。",
        "Choose a destination to create a complete ZIP backup."
      ))
      .addButton((button) =>
        button.setButtonText(t("选择目录并导出", "Choose folder and export")).onClick(async () => {
          try {
            const directory = await chooseBackupDirectory();
            if (!directory) return;
            button.setDisabled(true);
            exportedPath = "";
            revealButton?.setDisabled(true);
            backupStatus.setText(t(
              "正在创建并校验一致性 zip 备份…",
              "Creating and validating a consistent ZIP backup…"
            ));
            const result = await this.plugin.backup(directory);
            exportedPath = result.path;
            revealButton?.setDisabled(false);
            backupStatus.setText(t(
              `备份完成：${result.path}`,
              `Backup complete: ${result.path}`
            ));
          } catch (error) {
            exportedPath = "";
            revealButton?.setDisabled(true);
            backupStatus.setText(t(
              `备份失败：${message(error)}`,
              `Backup failed: ${message(error)}`
            ));
          } finally {
            button.setDisabled(false);
          }
        })
      )
      .addButton((button) => {
        revealButton = button;
        button
          .setButtonText(t("在文件管理器中显示", "Show in file manager"))
          .setDisabled(true)
          .onClick(() => {
            if (exportedPath) this.plugin.showPathInFinder(exportedPath);
          });
      });

    let restorePath = "";
    let restoreValidated = false;
    let restoreBusy = false;
    let restoreValidationSequence = 0;
    let restoreButton:
      | { setDisabled(value: boolean): unknown }
      | undefined;
    const validationSummary = (result: BackupValidation): string => {
      const rows = result.row_counts;
      const manifest = result.manifest;
      return [
        t("备份校验通过", "Backup validation passed"),
        t(
          `流水 ${rows?.transactions ?? 0} 行`,
          `${rows?.transactions ?? 0} transactions`
        ),
        manifest?.created_at
          ? t(
              `创建时间 ${scalarText(manifest.created_at)}`,
              `Created ${scalarText(manifest.created_at)}`
            )
          : t("数据库文件", "Database file"),
        restorePath
      ].join(" · ");
    };
    const selectAndValidate = async (
      picker: () => Promise<string | null>
    ): Promise<void> => {
      const sequence = ++restoreValidationSequence;
      const selected = await picker();
      if (!selected || sequence !== restoreValidationSequence) return;
      restorePath = selected;
      restoreValidated = false;
      restoreButton?.setDisabled(true);
      backupStatus.setText(t(
        "正在校验备份候选…",
        "Validating the selected backup…"
      ));
      try {
        const result = await this.plugin.validateBackup(restorePath);
        if (sequence !== restoreValidationSequence) return;
        restoreValidated = true;
        restoreButton?.setDisabled(false);
        backupStatus.setText(validationSummary(result));
      } catch (error) {
        if (sequence !== restoreValidationSequence) return;
        backupStatus.setText(t(
          `校验失败：${message(error)}`,
          `Validation failed: ${message(error)}`
        ));
      }
    };
    new Setting(root)
      .setName(t("恢复备份", "Restore backup"))
      .setDesc(t(
        "选择完整备份 zip 或数据库文件。",
        "Choose a complete backup ZIP or database file."
      ))
      .addButton((button) =>
        button.setButtonText(t("选择备份文件", "Choose backup file")).onClick(() =>
          void selectAndValidate(() => chooseBackupFile())
        )
      )
      .addButton((button) => {
        restoreButton = button;
        button.buttonEl.addClass("mod-warning");
        button
          .setButtonText(t("确认恢复", "Confirm restore"))
          .setDisabled(true)
          .onClick(async () => {
            if (restoreBusy || !restorePath || !restoreValidated) return;
            restoreBusy = true;
            button.setDisabled(true);
            const releaseRestoreBusy = () => {
              restoreBusy = false;
              button.setDisabled(!restoreValidated);
            };
            const selectedPath = restorePath;
            const selectedSequence = restoreValidationSequence;
            let confirmed = false;
            try {
              confirmed = await confirmAction(
                this.app,
                t("恢复数据库备份？", "Restore database backup?"),
                t(
                  `将恢复：${selectedPath}。恢复前会创建当前数据库一致性安全备份。`,
                  `Restore ${selectedPath}? A consistent safety backup of the current database will be created first.`
                ),
                t("确认恢复", "Confirm restore")
              );
            } catch (error) {
              backupStatus.setText(message(error));
              releaseRestoreBusy();
              return;
            }
            if (!confirmed) {
              releaseRestoreBusy();
              return;
            }
            if (selectedSequence !== restoreValidationSequence
              || restorePath !== selectedPath
              || !restoreValidated) {
              backupStatus.setText(t(
                "备份候选已改变，请重新校验后再恢复。",
                "The backup candidate changed. Validate it again before restoring."
              ));
              releaseRestoreBusy();
              return;
            }
            if (this.plugin.hasUnsavedEditorChanges()) {
              backupStatus.setText(t(
                "当前编辑器有未保存草稿，请先保存或放弃草稿后再恢复备份。",
                "The editor has unsaved drafts. Save or discard them before restoring a backup."
              ));
              releaseRestoreBusy();
              return;
            }
            backupStatus.setText(t(
              "正在 staging 恢复数据库…",
              "Staging the database restore…"
            ));
            try {
              await this.plugin.restoreBackup(selectedPath, () => {
                if (this.plugin.hasUnsavedEditorChanges()) {
                  throw new AssetTrackError({ code: "database.unsaved_changes", status: 409 });
                }
              });
              this.plugin.notifyDataChanged();
              restoreValidated = false;
              button.setDisabled(true);
              backupStatus.setText(t(
                "恢复完成；实时分析数据已刷新。",
                "Restore complete. Live analytics have been refreshed."
              ));
            } catch (error) {
              backupStatus.setText(t(
                `恢复失败：${message(error)}`,
                `Restore failed: ${message(error)}`
              ));
            } finally {
              releaseRestoreBusy();
            }
          });
      });
  }

}
