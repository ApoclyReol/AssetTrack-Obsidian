// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { App } from "obsidian";
import { afterEach, expect, it, vi } from "vitest";
import type { EditorShellPort } from "../../src/services/ports";
import type { LedgerReportData } from "../../src/types/analysis";
import { AnalysisView } from "../../src/ui/AnalysisView";
import { LedgerReportDetailModal } from "../../src/ui/LedgerReportDetailModal";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("loads the report only on entry, handles read errors, and passes the measured rows to drilldown", async () => {
  const data: LedgerReportData = {
    recordedMonths: ["2026-01"],
    transactions: [
      { type: "代付", transaction_date: "2026-01-04", category: "", product: "返款", unified_product_name: "日用品", amount: 9 },
      { type: "支出", transaction_date: "2026-01-03", category: "", product: "文具", unified_product_name: "日用品", amount: 3 }
    ]
  };
  const ledgerReport = vi.fn().mockRejectedValueOnce(new Error("读取失败")).mockResolvedValue(data);
  const reportApi = { ledgerReport };
  const open = vi.spyOn(LedgerReportDetailModal.prototype, "open").mockImplementation(() => {});
  const { rerender } = render(<AnalysisView app={{} as App} api={{} as EditorShellPort} month="2026-01" year="2026" mode="annual"
    annualState={{ kind: "loading" }} monthlyState={{ kind: "loading" }} reconciliationTolerance={100} reportApi={reportApi} />);

  expect(ledgerReport).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "年度报告书" }));
  await screen.findByRole("alert");
  fireEvent.click(screen.getByRole("button", { name: "重试" }));
  await screen.findByRole("heading", { name: "消费日历" });
  expect(ledgerReport).toHaveBeenNthCalledWith(2, "2026");
  expect(screen.queryByRole("button", { name: "2026-02-03 · 0 笔支出" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "2026-01-04 · 0 笔支出" }));
  expect(open.mock.instances.at(-1)).toMatchObject({ entries: [data.transactions[0]], measure: "day" });
  fireEvent.click(screen.getByRole("button", { name: /日用品.*6.00/ }));
  expect(open.mock.instances.at(-1)).toMatchObject({ entries: data.transactions, measure: "net" });
  fireEvent.click(screen.getByRole("button", { name: /文具.*1 笔/ }));
  expect(open.mock.instances.at(-1)).toMatchObject({ entries: [data.transactions[1]], measure: "count" });
  rerender(<AnalysisView app={{} as App} api={{} as EditorShellPort} month="2026-01" year="2026" mode="monthly"
    annualState={{ kind: "loading" }} monthlyState={{ kind: "loading" }} reconciliationTolerance={100} reportApi={reportApi} />);
  await screen.findByRole("heading", { name: "当月代表项目" });
  expect(ledgerReport).toHaveBeenLastCalledWith("2026-01");
});

it("distinguishes saved zero-spend periods from missing periods and exposes unassigned spending separately", async () => {
  const app = {} as App;
  const data: LedgerReportData = {
    recordedMonths: ["2026-01", "2026-03"],
    transactions: [
      { type: "支出", transaction_date: "2026-01-03", category: "", product: "面包", amount: 12 },
      { type: "收入", transaction_date: "2026-03-02", category: "", product: "退款", amount: 5 }
    ]
  };
  const reportApi = { ledgerReport: vi.fn().mockResolvedValue(data) };
  const open = vi.spyOn(LedgerReportDetailModal.prototype, "open").mockImplementation(() => {});
  render(<AnalysisView app={app} api={{} as EditorShellPort} month="2026-01" year="2026" mode="annual"
    annualState={{ kind: "loading" }} monthlyState={{ kind: "loading" }} reconciliationTolerance={100} reportApi={reportApi} />);
  fireEvent.click(screen.getByRole("button", { name: "年度报告书" }));
  await screen.findByRole("heading", { name: "消费日历" });
  const calendar = screen.getByRole("heading", { name: "消费日历" }).closest("section")!;
  expect(within(calendar).getAllByRole("region")).toHaveLength(12);
  expect(within(within(calendar).getByRole("region", { name: "2026-02" })).getByText("无记录")).toBeTruthy();
  expect(within(within(calendar).getByRole("region", { name: "2026-03" })).getByText("0 笔支出")).toBeTruthy();
  fireEvent.click(within(calendar).getByRole("button", { name: "2026-03-02 · 0 笔支出" }));
  expect(open.mock.instances.at(-1)).toMatchObject({ entries: [data.transactions[1]], measure: "day", period: "2026-03-02" });
  fireEvent.click(screen.getByRole("button", { name: /未设项目 · 1 笔/ }));
  expect(open.mock.instances.at(-1)).toMatchObject({ entries: [data.transactions[0]], measure: "net", period: "2026" });
});
