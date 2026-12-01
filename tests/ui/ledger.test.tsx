// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { DebtRecord } from "../../src/types/month";
import type { Transaction, TransactionEdit, TransactionProjectEdit } from "../../src/types/transactions";
import type { CategoryDefinition } from "../../src/types/configuration";
import { MonthDebtSection } from "../../src/ui/MonthDebtSection";
import { DebtRecordForm, DebtSettlementForm } from "../../src/ui/month/DebtRecordForm";
import { LedgerRecordModal } from "../../src/ui/month/LedgerRecordModal";
import { TransactionLedger } from "../../src/ui/month/TransactionLedger";
import { TransactionRecordForm, TransactionTagsForm } from "../../src/ui/month/TransactionRecordForm";
import { StatementImportGuide } from "../../src/ui/StatementImportModal";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const first: Transaction = {
  id: 1, transaction_date: "2026-01-01", type: "支出", amount: 12.1, product: "拿铁",
  counterparty: "咖啡店", category: "餐饮", category_key: "food", unified_product_name: "咖啡",
  tag_keys: ["trip"], import_id: 10, source_row: 2
};
const second = { ...first, id: 2, product: "美式", source_row: 3, amount: 10.2 };
const pending = { ...first, id: 3, product: "饮品券", category_key: null, category: "", unified_product_name: null, source_row: 4 };
const trip = { tag_key: "trip", name: "旅行", description: "", color: "#8254cc", is_active: true, sort_order: 0 };
const loan = { id: 6, start_date: "2026-01-05", counterparty: "朋友", description: "临时周转",
  amount: -120, is_paid: false, remaining_amount: 80 } satisfies DebtRecord;

it("expands a product without losing source rows and filters within the same table", () => {
  const tags = vi.fn();
  const remove = vi.fn();
  const rule = vi.fn();
  const source = vi.fn();
  render(<TransactionLedger rows={[first, second, pending]} categories={[]} tags={[trip]} tab="outgoing"
    onTabChange={vi.fn()} onTags={tags} onDelete={remove} onRule={rule} onSource={source} disabled={false}
    orphanedSources={[{ id: 11, filename: "只含借款.csv" }]} />);
  const group = within(screen.getByText("咖啡").closest("tr")!).getByRole("button", { name: "展开逐笔" });
  expect(within(group.closest("tr")!).getByText("¥22.3")).toBeTruthy();
  expect(screen.queryByRole("checkbox")).toBeNull();
  expect(screen.queryByRole("button", { name: "合并此组" })).toBeNull();
  fireEvent.click(group);
  expect(screen.getByText("拿铁")).toBeTruthy();
  expect(screen.getByText("美式")).toBeTruthy();
  expect(screen.getAllByText(/旅行/u)).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "原账单 · 第 2 行" }));
  expect(source).toHaveBeenCalledWith(10);
  const entry = within(screen.getByText("拿铁").closest("tr")!);
  expect(entry.queryByRole("button", { name: "编辑" })).toBeNull();
  fireEvent.click(entry.getByRole("button", { name: "标签" }));
  fireEvent.click(entry.getByRole("button", { name: "删除" }));
  fireEvent.click(entry.getByRole("button", { name: "规则" }));
  expect(tags).toHaveBeenCalledWith(first);
  expect(remove).toHaveBeenCalledWith(first);
  expect(rule).toHaveBeenCalledWith(first);
  fireEvent.click(screen.getByRole("button", { name: "待分类 1" }));
  expect(screen.queryByText("咖啡")).toBeNull();
  expect(within(screen.getByText("饮品券").closest("tr")!).getByRole("button", { name: "展开逐笔" })).toBeTruthy();
  fireEvent.click(screen.getByText("原账单归档"));
  fireEvent.click(screen.getByRole("button", { name: "只含借款.csv" }));
  expect(source).toHaveBeenLastCalledWith(11);
});

it("changes only the selected entry's tags and exposes the standard import columns", async () => {
  const save = vi.fn<(row: Transaction) => Promise<void>>().mockResolvedValue(undefined);
  const close = vi.fn();
  const choose = vi.fn();
  render(<><TransactionTagsForm row={first} tags={[trip]} onSave={save} onClose={close} />
    <StatementImportGuide onChoose={choose} onClose={vi.fn()} /></>);
  fireEvent.click(screen.getByRole("checkbox", { name: "旅行" }));
  fireEvent.click(screen.getByRole("button", { name: "保存标签" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(save).toHaveBeenCalledWith({ ...first, tag_keys: [] });
  expect(screen.getByRole("columnheader", { name: "项目" })).toBeTruthy();
  expect(screen.getByText(/项目／项目名/u)).toBeTruthy();
  expect(screen.getByText("支出、收入、代付、加仓、提现、借入、借出、偿还、收回")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "选择文件" }));
  expect(choose).toHaveBeenCalledOnce();
});

it("saves one edited row and confirms deletion inside its form", async () => {
  const edit = vi.fn<(change: TransactionEdit) => Promise<void>>().mockResolvedValue(undefined);
  const close = vi.fn();
  render(<TransactionRecordForm month="2026-01" tab="outgoing" row={first} categories={[]} tags={[trip]}
    onEdit={edit} onClose={close} onRemember={vi.fn()} />);
  expect(screen.getByRole<HTMLSelectElement>("combobox", { name: "类型" }).disabled).toBe(true);
  fireEvent.change(screen.getByRole("spinbutton", { name: "金额" }), { target: { value: "13.51" } });
  fireEvent.click(screen.getByRole("button", { name: "保存流水" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  const saved = edit.mock.calls[0][0];
  expect(saved.action).toBe("save");
  expect(saved.action === "save" && saved.row).toMatchObject({ id: 1, amount: 13.51, tag_keys: ["trip"] });
  fireEvent.click(screen.getByRole("button", { name: "删除流水" }));
  expect(edit).toHaveBeenCalledOnce();
  expect(screen.getByRole("alert").textContent).toContain("原账单将保留");
  fireEvent.click(screen.getByRole("button", { name: "确认删除" }));
  await waitFor(() => expect(edit).toHaveBeenLastCalledWith({ action: "delete", id: 1 }));
});

it("uses the same right-hand columns in both tables and saves inline fields on a single row", async () => {
  const save = vi.fn<(row: Transaction) => Promise<void>>().mockResolvedValue(undefined);
  render(<TransactionLedger rows={[first, second, pending]} categories={[]} tags={[trip]} tab="outgoing"
    onTabChange={vi.fn()} onSaveRecord={save} onSource={vi.fn()} disabled={false} />);
  const summary = screen.getByRole("table", { name: "项目汇总" });
  fireEvent.click(within(summary).getByRole("button", { name: /总金额排序/u }));
  expect(summary.querySelector("tbody tr")?.textContent).toContain("饮品券");
  fireEvent.click(within(summary).getByRole("button", { name: /总金额排序/u }));
  expect(summary.querySelector("tbody tr")?.textContent).toContain("咖啡");
  fireEvent.click(within(within(summary).getByText("咖啡").closest("tr")!).getByRole("button", { name: "展开逐笔" }));
  const details = screen.getByRole("table", { name: "咖啡逐笔流水" });
  const rightColumns = (table: HTMLElement) => Array.from(table.querySelectorAll(":scope > colgroup > col")).slice(-3)
    .map(col => col.className);
  expect(rightColumns(summary)).toEqual(rightColumns(details));
  expect(within(details).queryByRole("columnheader", { name: "标签" })).toBeNull();
  const product = within(details).getAllByRole<HTMLInputElement>("textbox", { name: "商品" })
    .find(input => input.value === "拿铁")!;
  expect(product.closest("td")?.textContent).toContain("旅行");
  fireEvent.change(product, { target: { value: "燕麦拿铁" } });
  fireEvent.blur(product);
  await waitFor(() => expect(save).toHaveBeenCalledWith({ ...first, product: "燕麦拿铁" }));
  expect(save).toHaveBeenCalledOnce();
});

it("keeps directly editable project fields and announces the full count under a tag filter", async () => {
  const save = vi.fn<(edit: TransactionProjectEdit) => Promise<void>>().mockResolvedValue(undefined);
  const food: CategoryDefinition = { category_key: "food", name: "餐饮", transaction_type: "支出", is_active: true,
    sort_order: 0, necessity: "不适用", pattern: "不适用", is_big_ticket: false, color: "#123456" };
  render(<TransactionLedger rows={[first, { ...second, tag_keys: [] }]} categories={[food]} tags={[trip]} tab="outgoing"
    drilldown={{ dimension: "tag", key: "trip", label: "旅行" }} onSaveProject={save}
    onSource={vi.fn()} disabled={false} />);
  expect(screen.getByText(/共 2 笔/u)).toBeTruthy();
  const name = screen.getByRole("textbox", { name: "项目 咖啡" });
  fireEvent.change(name, { target: { value: "饮品" } });
  fireEvent.blur(name);
  await waitFor(() => expect(save).toHaveBeenNthCalledWith(1, { action: "edit-project", id: 1, field: "project", value: "饮品" }));
  fireEvent.change(screen.getByRole("combobox", { name: "咖啡的项目分类" }), { target: { value: "" } });
  await waitFor(() => expect(save).toHaveBeenNthCalledWith(2, { action: "edit-project", id: 1, field: "category", value: "" }));
});

it("defaults to open loans and offers the correct action for each direction", () => {
  const modal = vi.spyOn(LedgerRecordModal.prototype, "open").mockImplementation(() => {});
  render(<MonthDebtSection app={{} as App} month="2026-01" onEdit={vi.fn()} disabled={false} rows={[
    loan, { ...loan, id: 7, amount: 120, counterparty: "银行" },
    { ...loan, id: 8, counterparty: "已结往来", is_paid: true, remaining_amount: 0 }
  ]} />);
  expect(screen.queryByText("已结往来")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "新增借款" }));
  fireEvent.click(screen.getByRole("button", { name: "偿还" }));
  fireEvent.click(screen.getByRole("button", { name: "收回" }));
  expect(modal).toHaveBeenCalledTimes(3);
  fireEvent.click(screen.getByRole("button", { name: "全部" }));
  expect(screen.getByText("已结往来")).toBeTruthy();
});

it("submits a selected direction and a partial recovery against the current loan ID", async () => {
  const edit = vi.fn().mockResolvedValue(undefined);
  const close = vi.fn();
  const { rerender } = render(<DebtRecordForm month="2026-01" onEdit={edit} onClose={close} />);
  fireEvent.change(screen.getByRole("combobox", { name: "类型" }), { target: { value: "借出" } });
  fireEvent.change(screen.getByLabelText("交易对方"), { target: { value: "朋友" } });
  fireEvent.change(screen.getByRole("spinbutton", { name: "金额" }), { target: { value: "120" } });
  fireEvent.click(screen.getByRole("button", { name: "保存借款" }));
  await waitFor(() => expect(close).toHaveBeenCalledOnce());
  expect(edit).toHaveBeenCalledWith(expect.objectContaining({ action: "save", type: "借出", amount: 120, counterparty: "朋友" }));
  rerender(<DebtSettlementForm month="2026-01" row={loan} onEdit={edit} onClose={close} />);
  const amount = screen.getByRole<HTMLInputElement>("spinbutton", { name: "金额" });
  expect(amount.value).toBe("80");
  fireEvent.change(amount, { target: { value: "20" } });
  fireEvent.click(screen.getByRole("button", { name: "记录收回" }));
  await waitFor(() => expect(close).toHaveBeenCalledTimes(2));
  expect(edit).toHaveBeenLastCalledWith({ action: "settle", id: 6, date: "2026-01-05", amount: 20 });
});
