// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { App } from "obsidian";
import { afterEach, expect, it, vi } from "vitest";
import type { EditorShellPort } from "../../src/services/ports";
import type { TransactionAnalysisDrilldown } from "../../src/types/analysis";
import type { Transaction } from "../../src/types/transactions";
import { SpendingAnalysis } from "../../src/ui/AnalysisDimensions";
import { AnalysisTransactionsModal } from "../../src/ui/AnalysisTransactionsModal";
import { LedgerReportDetailModal } from "../../src/ui/LedgerReportDetailModal";

afterEach(cleanup);

it("uses one readable dimension affordance and sends prior-only rows to the prior period", () => {
  const onOpenTransactions = vi.fn<(drilldown: TransactionAnalysisDrilldown) => void>();
  render(<SpendingAnalysis annual months={["2026-01", "2026-03"]} onOpenTransactions={onOpenTransactions}
    comparison={{
      current: { category: [{ key: "current", label: "本期分类", amount: 150 }], attribute: [], tag: [] },
      previous: { category: [{ key: "prior", label: "上年同期分类", amount: 100 }], attribute: [], tag: [] },
      previousMonths: ["2025-01", "2025-03"]
    }} />);
  const current = screen.getByRole("button", { name: "本期分类" });
  const prior = screen.getByRole("button", { name: "上年同期分类" });
  expect(current.classList.contains("asset-track-analysis-drilldown")).toBe(true);
  expect(prior.classList.contains("asset-track-analysis-drilldown")).toBe(true);
  fireEvent.click(current);
  fireEvent.click(prior);
  expect(onOpenTransactions.mock.calls.map(([input]) => input.months))
    .toEqual([["2026-01", "2026-03"], ["2025-01", "2025-03"]]);
  expect(screen.getByRole("columnheader", { name: "上年同期" })).toBeTruthy();
});

function nativeElements() {
  const proto = HTMLElement.prototype;
  type NativeOptions = { text?: string; cls?: string; attr?: Record<string, string> };
  const methods = {
    addClass(this: HTMLElement, ...names: string[]) { this.classList.add(...names); },
    setText(this: HTMLElement, text: string) { this.textContent = text; },
    empty(this: HTMLElement) { this.replaceChildren(); },
    createEl(this: HTMLElement, tag: string, options?: NativeOptions): HTMLElement {
      const child = this.ownerDocument.createElementNS("http://www.w3.org/1999/xhtml", tag);
      if (options?.text) child.textContent = options.text;
      if (options?.cls) child.className = options.cls;
      for (const [key, value] of Object.entries(options?.attr ?? {})) child.setAttribute(key, value);
      this.append(child);
      return child;
    },
    createDiv(this: HTMLElement, options?: NativeOptions) { return methods.createEl.call(this, "div", options); },
    createSpan(this: HTMLElement, options?: NativeOptions) { return methods.createEl.call(this, "span", options); }
  };
  const backup = Object.fromEntries(Object.keys(methods).map(name => [name, Object.getOwnPropertyDescriptor(proto, name)]));
  for (const [name, value] of Object.entries(methods)) Object.defineProperty(proto, name, { configurable: true, value });
  return () => {
    for (const [name, descriptor] of Object.entries(backup)) {
      if (descriptor) Object.defineProperty(proto, name, descriptor);
      else Reflect.deleteProperty(proto, name);
    }
  };
}

it("shows annual and monthly details with the same layout, signs and keyboard-operable group disclosure", async () => {
  const restore = nativeElements();
  try {
    const purchase: Transaction = { type: "支出", category: "餐饮", product: "工作餐", transaction_date: "2026-01-10", amount: 120 };
    const repayment: Transaction = { ...purchase, type: "代付", transaction_date: "2026-03-15", amount: 40 };
    const item: Transaction = { ...purchase, product: "咖啡", transaction_date: "2026-01-11", amount: 20 };
    const api = {
      month: vi.fn(async (month: string) => ({ transactions: month === "2026-01" ? [purchase, item] : [repayment] })),
      categories: async () => ({ rows: [] })
    } as unknown as EditorShellPort;
    const monthlyDrilldown = { dimension: "category", key: "餐饮", label: "餐饮", months: ["2026-01"] } as const;
    for (const mode of ["annual", "monthly"] as const) {
      const months = mode === "annual" ? ["2026-03", "2026-01", "2026-01"] : [...monthlyDrilldown.months];
      const modal = new AnalysisTransactionsModal({} as App, api, "2026-12", { ...monthlyDrilldown, months }, mode);
      const title = vi.spyOn(modal, "setTitle");
      const modalEl = document.createRange().createContextualFragment("<div></div>").firstElementChild as HTMLDivElement;
      const contentEl = modalEl.createDiv();
      Object.assign(modal, { modalEl, contentEl });
      modal.onOpen();
      await waitFor(() => expect(contentEl.querySelector("table")).toBeTruthy());
      expect(title).toHaveBeenCalledWith("餐饮 · 流水明细");
      expect(modalEl.classList.contains("asset-track-analysis-detail")).toBe(true);
      const metrics = Array.from(contentEl.querySelectorAll(".asset-track-analysis-detail-metric strong"))
        .map(node => node.textContent);
      expect(metrics).toEqual(mode === "annual"
        ? ["¥100.0", "3 笔", "2026-01 → 2026-03 · 2 个有数据月"] : ["¥140.0", "2 笔", "2026-01"]);
      expect(detailColumns(contentEl)).toEqual(["date", "item", "counterparty", "category", "amount"]);
      expect(contentEl.textContent).toContain("代付回款按负数计入净支出。");
      if (mode === "annual") {
        const group = contentEl.querySelector<HTMLButtonElement>(".asset-track-analysis-detail-group button")!;
        expect(group.getAttribute("aria-expanded")).toBe("true");
        expect(contentEl.querySelectorAll(".asset-track-analysis-detail-group-entry")).toHaveLength(2);
        expect(contentEl.querySelector(".asset-track-analysis-detail-group-entry")?.textContent).toContain("-¥40.0");
        fireEvent.click(group);
        expect(group.getAttribute("aria-expanded")).toBe("false");
        expect(contentEl.querySelectorAll(".asset-track-analysis-detail-group-entry[hidden]")).toHaveLength(2);
      }
      modal.onClose();
    }
  } finally { restore(); }
});

function detailColumns(content: HTMLElement): Array<string | undefined> {
  const table = content.querySelector<HTMLTableElement>("table.asset-track-drilldown-table")!;
  const keys = Array.from(table.querySelectorAll<HTMLElement>("thead th[scope=col]")).map(cell => cell.dataset.column);
  for (const row of Array.from(table.querySelectorAll("tbody tr"))) {
    const cells = Array.from(row.querySelectorAll<HTMLElement>("td[data-column]"));
    if (cells.length) expect(cells.map(cell => cell.dataset.column)).toEqual(keys);
  }
  return keys;
}

it("keeps report headings and rows on the same semantic columns, including collapsed groups", () => {
  const restore = nativeElements();
  try {
    const purchase: Transaction = { type: "支出", category: "餐饮", product: "午餐", counterparty: "食堂",
      unified_product_name: "工作餐", transaction_date: "2026-01-10", amount: 120.25 };
    const repayment: Transaction = { ...purchase, type: "代付", amount: 40, transaction_date: "2026-02-11" };
    const modal = new LedgerReportDetailModal({} as App, "报告逐笔", [purchase, repayment], "net", "2026");
    const modalEl = document.createRange().createContextualFragment("<div></div>").firstElementChild as HTMLDivElement;
    const contentEl = modalEl.createDiv();
    Object.assign(modal, { modalEl, contentEl });
    modal.onOpen();
    expect(detailColumns(contentEl)).toEqual(["date", "type", "item", "counterparty", "project", "category", "amount"]);
    expect(Array.from(contentEl.querySelectorAll("td[data-column=amount]")).map(cell => cell.textContent))
      .toEqual(["¥120.25", "-¥40.00"]);
    expect(contentEl.querySelector("td[data-column=item] small")?.textContent).toContain("项目：工作餐");
    const group = contentEl.querySelector<HTMLButtonElement>("tbody button")!;
    expect(group.closest("th")?.colSpan).toBe(7);
    fireEvent.click(group);
    expect(group.getAttribute("aria-expanded")).toBe("false");
    expect(contentEl.querySelectorAll("tbody tr[hidden]")).toHaveLength(1);
    modal.onClose();
  } finally { restore(); }
});
