import { ManagedModal } from "./ManagedModal";
import { type App } from "obsidian";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { DatabaseMigrationImpact } from "../database/DatabaseManager";
import { SCHEMA16_VERSION, SCHEMA17_VERSION } from "../database/schema";
import { t } from "../i18n";

interface UpgradeOptions {
  app: App;
  directory: string;
  impact: DatabaseMigrationImpact;
  onChoice: (upgrade: boolean) => void;
}

export function DatabaseUpgradeContent({ directory, impact, onChoice }: Omit<UpgradeOptions, "app">) {
  const isAccountsUpgrade = impact.from_schema === SCHEMA17_VERSION;
  const isKeywordUpgrade = impact.from_schema === SCHEMA16_VERSION;
  const docs = "https://github.com/ApoclyReol/AssetTrack-Obsidian/blob/main/docs/product";
  return <div className="asset-track-upgrade-content">
    <p>{isAccountsUpgrade
      ? t("现金和理财账户改为按月维护。新月份继承上一份已保存的账户清单，余额由你填写。", "Cash and investment accounts are now maintained per month. New months inherit the latest saved account list, ready for new balances.")
      : isKeywordUpgrade
      ? t("新版关键词规则支持 AND、OR 和 AND NOT。", "Keyword rules now support AND, OR, and AND NOT.")
      : t("3.0 简化了整个月结流程。按月导入标准账单，用关键词分类，按项目查看逐笔流水。借款和还款也可随账单导入。", "3.0 simplifies monthly bookkeeping. Import one standard statement, classify by keyword, and browse individual entries by project. Loan and repayment rows can be imported with the statement.")}</p>
    <p className="asset-track-modal-subtitle">{t(`数据目录：${directory}`, `Data directory: ${directory}`)}</p>
    <fieldset className="asset-track-editor-modal-section">
      <legend>{t("账本与规则会怎样变化", "What changes in your ledger and rules")}</legend>
      <p>{t(`${impact.category_count} 个分类 · ${impact.transaction_count} 笔流水`, `${impact.category_count} categories · ${impact.transaction_count} transactions`)}</p>
      <p>{t("已入账流水的金额、日期、商品、交易对方和分类保持原样。分类属性、标签、账户余额、借款及固定资产会一并保留。", "Saved amounts, dates, items, counterparties, and categories are carried forward unchanged, along with category attributes, tags, account balances, loans, and fixed assets.")}</p>
      <p>{isAccountsUpgrade
        ? t("历史账户和余额会保留。账户的增减只作用于正在编辑的月份。", "Historical accounts and balances are preserved. Account additions and removals apply to the month being edited.")
        : isKeywordUpgrade
        ? t("原关键词会转换成新语法，保留金额边界和目标分类。", "Existing keywords are converted to the new syntax with their amount bounds and target categories.")
        : t("旧规则会转换为关键词，保留目标分类、金额边界和组合条件。商品重写迁为项目名，交易对方重写和清空设置保留在旧库备份中。关键词匹配范围可能变化，请在首次导入前检查常用规则。", "Rules are converted to keywords with their target categories, amount bounds, and combined conditions. Item rewrites become project names. Counterparty rewrites and clearing settings are retained in the old ledger backup. Keyword coverage can change, so review your common rules before importing.")}</p>
      {impact.from_schema < 12 && <p>{t("旧分类属性会转换并保留。如需清除，请先选择“稍后”，再从设置中载入并选择清除。", "Legacy category attributes will be converted and preserved. To clear them instead, choose Later, then load the ledger from settings and select the clear option.")}</p>}
    </fieldset>
    <p className="asset-track-upgrade-links">
      <a href={`${docs}/upgrade-3.md`} target="_blank" rel="noreferrer">{t("3.0 升级与使用说明", "3.0 upgrade and usage guide")}</a>
      <a href={`${docs}/skills/asset-track-ledger/SKILL.md`} target="_blank" rel="noreferrer">{t("Agent 账单整理 Skill", "Agent ledger skill")}</a>
    </p>
    <p role="note">{t("确认后先创建并验证本地保护备份，再升级。选择“稍后”会保留原账本。", "Confirmation creates and verifies a local protection backup before upgrading. Choosing Later leaves the original ledger unchanged.")}</p>
    <div className="asset-track-rule-create-actions">
      <button type="button" onClick={() => onChoice(false)}>{t("稍后", "Later")}</button>
      <button type="button" className="mod-cta" onClick={() => onChoice(true)}>{t("备份并升级", "Back up and upgrade")}</button>
    </div>
  </div>;
}

export class DatabaseUpgradeModal extends ManagedModal {
  private root: Root | null = null;
  private settled = false;
  constructor(private readonly options: UpgradeOptions) { super(options.app); }

  onOpen(): void {
    this.installInteraction();
    this.setTitle(t("升级现有账本", "Upgrade existing ledger"));
    this.modalEl.addClass("asset-track-native-modal", "asset-track-confirmation-modal");
    this.root = createRoot(this.contentEl);
    this.root.render(createElement(DatabaseUpgradeContent, { ...this.options, onChoice: (choice) => this.finish(choice) }));
  }

  private finish(choice: boolean): void {
    if (this.settled) return;
    this.settled = true;
    this.options.onChoice(choice);
    this.completeClose();
  }

  onClose(): void {
    super.onClose();
    this.root?.unmount(); this.root = null; this.contentEl.empty();
    if (!this.settled) { this.settled = true; this.options.onChoice(false); }
  }
}
