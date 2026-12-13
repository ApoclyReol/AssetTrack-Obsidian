import { ManagedModal } from "./ManagedModal";
import { type App } from "obsidian";
import type { EditorShellPort } from "../services/ports";
import type { TransactionAnalysisDrilldown } from "../types/analysis";
import { t } from "../i18n";
import { LEGACY_CATEGORY_ALIASES } from "../domain/calculator";
import { transactionGroupIdentity } from "../domain/transactionLabels";
import { sum } from "../domain/money";
import type { Transaction } from "../types/transactions";
import { money } from "../domain/moneyFormat";
import { messageFor } from "./editorPrimitives";

export class AnalysisTransactionsModal extends ManagedModal {
  private closed = false;

  constructor(app: App, private readonly api: EditorShellPort,
    private readonly month: string, private readonly drilldown: TransactionAnalysisDrilldown,
    private readonly mode: "annual" | "monthly" = "monthly") {
    super(app);
  }

  onOpen(): void {
    this.closed = false;
    this.installInteraction();
    this.modalEl.addClass("asset-track-native-modal", "asset-track-analysis-transactions-modal", "asset-track-analysis-detail");
    const label = this.drilldown.label?.trim() || this.drilldown.key?.trim() || t("相关流水", "Related transactions");
    const months = this.drilldown.months?.length ? [...new Set(this.drilldown.months)].sort() : [this.month];
    const range = months.length > 1 ? `${months[0]} → ${months.at(-1)}` : months[0];
    const period = this.mode === "annual" ? t(`${range} · ${months.length} 个有数据月`,
      `${range} · ${months.length} recorded months`) : range;
    this.setTitle(t(`${label} · 流水明细`, `${label} transactions`));
    const status = this.contentEl.createEl("p", { text: t("正在加载流水…", "Loading transactions…"), attr: { role: "status" } });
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
        const identity = transactionGroupIdentity(row);
        const key = identity ? JSON.stringify([canonicalName(row), ...identity]) : JSON.stringify(["entry", index]);
        const group = grouped.get(key) ?? { name: name || t("未填写商品", "Item not specified"), entries: [] };
        group.entries.push(row);
        grouped.set(key, group);
      });
      const total = money(sum(entries.map(net)));
      this.renderDetails(period, entries, grouped, total, income, canonicalName, net);
      status.remove();
    }).catch((error: unknown) => {
      if (!this.closed) status.setText(messageFor(error));
    });
  }

  private renderDetails(
    period: string, entries: Transaction[], groups: Map<string, { name: string; entries: Transaction[] }>,
    total: string, income: boolean, category: (entry: Transaction) => string, net: (entry: Transaction) => number
  ): void {
    const overview = this.contentEl.createDiv({ cls: "asset-track-analysis-detail-overview" });
    for (const [label, value] of [
      [income ? t("收入合计", "Total income") : t("净支出", "Net spending"), total],
      [t("记录数", "Records"), t(`${entries.length} 笔`, `${entries.length} transactions`)],
      [t("统计期间", "Period"), period]
    ]) {
      const metric = overview.createDiv({ cls: "asset-track-analysis-detail-metric" });
      metric.createSpan({ text: label });
      metric.createEl("strong", { text: value });
    }
    if (!entries.length) {
      this.contentEl.createEl("p", { text: t("没有符合当前筛选的流水。", "No matching transactions."),
        cls: "asset-track-analysis-detail-note" });
      return;
    }
    const region = this.contentEl.createDiv({ cls: "asset-track-analysis-detail-list", attr: {
      role: "region", "aria-label": t("逐笔流水", "Transactions"), tabindex: "0"
    } });
    const table = region.createEl("table", { cls: "asset-track-drilldown-table" });
    const header = table.createEl("thead").createEl("tr");
    const columns = [
      { key: "date", label: t("日期", "Date") }, { key: "item", label: t("商品", "Item") },
      { key: "counterparty", label: t("交易对手", "Counterparty") }, { key: "category", label: t("分类", "Category") },
      { key: "amount", label: t("金额", "Amount") }
    ];
    for (const { key, label } of columns) header.createEl("th", { text: label, attr: { scope: "col", "data-column": key } });
    const body = table.createEl("tbody");
    const renderEntry = (entry: Transaction, inGroup: boolean): HTMLTableRowElement => {
      const tr = body.createEl("tr", { cls: inGroup ? "asset-track-analysis-detail-group-entry" : undefined });
      [entry.transaction_date || "—", entry.product || "—", entry.counterparty || "—",
        category(entry) || t("未分类", "Uncategorized"), money(net(entry))]
        .forEach((text, index) => tr.createEl("td", { text, attr: { "data-column": columns[index].key } }));
      return tr;
    };
    for (const group of groups.values()) {
      if (group.entries.length === 1) {
        renderEntry(group.entries[0], false);
        continue;
      }
      const tr = body.createEl("tr", { cls: "asset-track-analysis-detail-group" });
      const cell = tr.createEl("td", { attr: { colspan: String(columns.length) } });
      const button = cell.createEl("button", { attr: { type: "button", "aria-expanded": "true" } });
      button.createSpan({ cls: "asset-track-analysis-detail-chevron", text: "›", attr: { "aria-hidden": "true" } });
      button.createSpan({ text: group.name });
      button.createEl("small", { text: t(`${group.entries.length} 笔`, `${group.entries.length} entries`) });
      button.createEl("strong", { text: money(sum(group.entries.map(net))) });
      const children = group.entries.map((entry) => renderEntry(entry, true));
      button.addEventListener("click", () => {
        const open = button.getAttribute("aria-expanded") !== "true";
        button.setAttribute("aria-expanded", String(open));
        for (const row of children) row.hidden = !open;
      });
    }
    if (!income) this.contentEl.createEl("p", { text: t("代付回款按负数计入净支出。", "Reimbursements offset net spending."),
      cls: "asset-track-analysis-detail-note" });
  }

  onClose(): void {
    super.onClose();
    this.closed = true;
    this.contentEl.empty();
  }
}
