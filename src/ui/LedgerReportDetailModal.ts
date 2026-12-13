import type { App } from "obsidian";
import { reportSignedAmount } from "../domain/ledgerReport";
import { sum } from "../domain/money";
import { money } from "../domain/moneyFormat";
import { businessLabel, t } from "../i18n";
import type { Transaction } from "../types/transactions";
import { ManagedModal } from "./ManagedModal";

export type ReportMeasure = "count" | "net" | "income" | "day";

const formatAmount = (amount: number) => money(amount, "neutral", 2);
const countLabel = (count: number) => t(`${count} 笔`, `${count} entries`);

export class LedgerReportDetailModal extends ManagedModal {
  constructor(app: App, private readonly heading: string, private readonly entries: Transaction[],
    private readonly measure: ReportMeasure, private readonly period?: string) {
    super(app);
  }

  onOpen(): void {
    this.installInteraction();
    this.modalEl.addClass("asset-track-native-modal", "asset-track-analysis-transactions-modal", "asset-track-report-detail");
    this.setTitle(this.heading);
    const count = this.entries.length;
    const total = sum(this.entries.map(reportSignedAmount));
    const expenses = this.entries.filter(row => row.type === "支出").length;
    const highlights = this.measure === "net"
      ? [t("净支出", "Net spending"), formatAmount(total)]
      : this.measure === "income"
        ? [t("收入合计", "Total income"), formatAmount(total)]
        : this.measure === "day"
          ? [t("支出笔数", "Expense count"), countLabel(expenses)]
          : [t("支出合计", "Total expenses"), formatAmount(total)];
    const overview = this.contentEl.createDiv({ cls: "asset-track-report-detail-overview" });
    for (const [label, value] of [
      highlights,
      [t("记录数", "Records"), countLabel(count)],
      [t("统计期间", "Period"), this.period ?? "—"]
    ]) {
      const metric = overview.createDiv({ cls: "asset-track-report-detail-metric" });
      metric.createSpan({ text: label });
      metric.createEl("strong", { text: value });
    }
    if (!count) {
      this.contentEl.createEl("p", { text: t("此范围内没有相关流水。", "No matching transactions in this period."),
        cls: "asset-track-report-detail-note" });
      return;
    }

    const months = new Map<string, Transaction[]>();
    for (const row of this.entries) {
      const month = row.transaction_date.slice(0, 7);
      const entries = months.get(month) ?? [];
      entries.push(row);
      months.set(month, entries);
    }
    const region = this.contentEl.createDiv({ cls: "asset-track-report-detail-list", attr: {
      role: "region", "aria-label": t("逐笔流水", "Transactions"), tabindex: "0"
    } });
    const table = region.createEl("table", { cls: "asset-track-drilldown-table" });
    const header = table.createEl("thead").createEl("tr");
    const columns = [
      { label: t("日期", "Date"), key: "date" }, { label: t("收支", "Type"), key: "type" },
      { label: t("原商品", "Original item"), key: "item" }, { label: t("交易对手", "Counterparty"), key: "counterparty" },
      { label: t("项目", "Project"), key: "project" }, { label: t("分类", "Category"), key: "category" },
      { label: t("金额", "Amount"), key: "amount" }
    ];
    for (const column of columns) header.createEl("th", {
      text: column.label, attr: { scope: "col", "data-column": column.key }
    });

    for (const [month, entries] of months) {
      const body = table.createEl("tbody");
      const children: HTMLTableRowElement[] = [];
      if (months.size > 1) {
        const group = body.createEl("tr", { cls: "asset-track-report-detail-group" });
        const cell = group.createEl("th", { attr: { colspan: String(columns.length), scope: "rowgroup" } });
        const button = cell.createEl("button", { attr: { type: "button", "aria-expanded": "true" } });
        button.createSpan({ text: "›", cls: "asset-track-report-detail-chevron", attr: { "aria-hidden": "true" } });
        button.createSpan({ text: month });
        button.createEl("small", { text: countLabel(entries.length) });
        if (this.measure !== "day") button.createEl("strong", { text: formatAmount(sum(entries.map(reportSignedAmount))) });
        button.addEventListener("click", () => {
          const open = button.getAttribute("aria-expanded") !== "true";
          button.setAttribute("aria-expanded", String(open));
          for (const row of children) row.hidden = !open;
        });
      }
      for (const row of entries) {
        const tr = body.createEl("tr");
        children.push(tr);
        const values = [row.transaction_date, businessLabel(row.type), row.product, row.counterparty, row.unified_product_name,
          row.category, formatAmount(reportSignedAmount(row))];
        for (const [index, value] of values.entries()) {
          const cell = tr.createEl("td", { text: value || "—", attr: { "data-column": columns[index].key } });
          if (index === 2) {
            const meta = [businessLabel(row.type), row.counterparty,
              row.unified_product_name && t(`项目：${row.unified_product_name}`, `Project: ${row.unified_product_name}`),
              row.category && t(`分类：${row.category}`, `Category: ${row.category}`)].filter(Boolean).join(" · ");
            cell.createEl("small", { text: meta, cls: "asset-track-report-detail-compact-meta" });
          }
        }
      }
    }
    if (this.measure === "net") this.contentEl.createEl("p", {
      text: t("代付回款按负数计入净支出。", "Reimbursements offset net spending."), cls: "asset-track-report-detail-note"
    });
    if (this.measure === "day") this.contentEl.createEl("p", {
      text: t("日历仅按支出笔数着色；此处同时列出当天收入与代付。", "Calendar colors count only expenses. Income and reimbursements for the day are also listed here."),
      cls: "asset-track-report-detail-note"
    });
  }

  onClose(): void {
    super.onClose();
    this.contentEl.empty();
  }
}
