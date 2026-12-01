import { ManagedModal } from "./ManagedModal";
import { type App } from "obsidian";
import type { EditorShellPort } from "../services/ports";
import type { TransactionAnalysisDrilldown } from "../types/analysis";
import { t } from "../i18n";
import { LEGACY_CATEGORY_ALIASES } from "../domain/calculator";
import { projectGroupingLabel } from "../domain/transactionLabels";
import { sum } from "../domain/money";
import type { Transaction } from "../types/transactions";
import { money } from "../domain/moneyFormat";
import { messageFor } from "./editorPrimitives";

export class AnalysisTransactionsModal extends ManagedModal {
  private closed = false;

  constructor(app: App, private readonly api: EditorShellPort,
    private readonly month: string, private readonly drilldown: TransactionAnalysisDrilldown) {
    super(app);
  }

  onOpen(): void {
    this.installInteraction();
    this.modalEl.addClass("asset-track-native-modal", "asset-track-analysis-transactions-modal");
    const month = this.month?.trim() || t("当前月份", "Current month");
    const label = this.drilldown.label?.trim() || this.drilldown.key?.trim() || t("相关流水", "Related transactions");
    const months = this.drilldown.months?.length ? [...new Set(this.drilldown.months)].sort() : [this.month];
    const period = months.length > 1 ? `${months[0]} → ${months.at(-1)}` : month;
    this.setTitle(`${period} · ${label}`);
    const status = this.contentEl.createEl("p", { text: t("正在加载流水…", "Loading transactions…") });
    const actions = this.contentEl.createDiv({ cls: "asset-track-analysis-detail-actions" });
    actions.createEl("button", { text: t("关闭", "Close"), attr: { type: "button" } })
      .addEventListener("click", () => this.close());
    void Promise.all([Promise.all(months.map((value) => this.api.month(value))), this.api.categories()]).then(([workspaces, categoryResult]) => {
      if (this.closed) return;
      const categories = categoryResult.rows;
      const income = this.drilldown.flow === "income";
      const canonicalName = (row: Transaction): string => {
        const name = LEGACY_CATEGORY_ALIASES[row.category] ?? row.category;
        const definition = row.category_key
          ? categories.find((item) => item.category_key === row.category_key)
          : categories.find((item) => item.name === name);
        return definition?.name ?? name;
      };
      const entries = workspaces.flatMap((workspace) => workspace.transactions).filter((row) => {
        if (income) return row.type === "收入" && canonicalName(row) === this.drilldown.key;
        if (row.type !== "支出" && row.type !== "代付") return false;
        if (this.drilldown.dimension === "tag") return row.tag_keys?.includes(this.drilldown.key);
        if (this.drilldown.dimension === "attribute") {
          const category = categories.find((item) => item.category_key === row.category_key)
            ?? categories.find((item) => item.name === row.category);
          return category?.attribute_keys?.includes(this.drilldown.key);
        }
        return canonicalName(row) === this.drilldown.key;
      }).sort((left, right) => right.transaction_date.localeCompare(left.transaction_date));
      const net = (row: Transaction) => row.type === "代付" ? -row.amount : row.amount;
      const grouped = new Map<string, { name: string; entries: Transaction[] }>();
      entries.forEach((row, index) => {
        const name = row.unified_product_name?.trim() || row.product.trim();
        const project = projectGroupingLabel(name);
        const key = project ? JSON.stringify(["project", canonicalName(row), project]) : JSON.stringify(["entry", index]);
        const group = grouped.get(key) ?? { name: name || t("未填写商品", "Item not specified"), entries: [] };
        group.entries.push(row);
        grouped.set(key, group);
      });
      const total = money(sum(entries.map(net)));
      status.setText(income
        ? t(`${entries.length} 笔 · 收入合计 ${total}`, `${entries.length} transactions · Total income ${total}`)
        : t(`${entries.length} 笔 · 净额 ${total} · 代付按负数计入`,
          `${entries.length} transactions · Net ${total} · Paid on behalf counts as negative`));
      const scroller = this.contentEl.createDiv({ cls: "asset-track-analysis-projects" });
      this.contentEl.append(actions);
      for (const group of grouped.values()) {
        const details = scroller.createEl("details");
        const summary = details.createEl("summary");
        summary.createSpan({ text: group.name });
        summary.createEl("strong", {
          text: t(`${group.entries.length} 笔 · ${money(sum(group.entries.map(net)))}`,
            `${group.entries.length} entries · ${money(sum(group.entries.map(net)))}`)
        });
        const table = details.createDiv({ cls: "asset-track-table-scroll" }).createEl("table");
        const header = table.createEl("thead").createEl("tr");
        [t("日期", "Date"), t("原商品", "Original item"), t("交易对手", "Counterparty"), t("分类", "Category"), t("金额", "Amount")]
          .forEach((heading) => header.createEl("th", { text: heading }));
        const body = table.createEl("tbody");
        group.entries.forEach((row) => {
          const tr = body.createEl("tr");
          [row.transaction_date || "—", row.product || "—", row.counterparty || "—",
            canonicalName(row) || t("未分类", "Uncategorized"), money(net(row))]
            .forEach((value) => tr.createEl("td", { text: value }));
        });
      }
    }).catch((error: unknown) => {
      if (!this.closed) status.setText(messageFor(error));
    });
  }

  onClose(): void {
    super.onClose();
    this.closed = true;
    this.contentEl.empty();
  }
}
