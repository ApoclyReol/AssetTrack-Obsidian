// @vitest-environment jsdom

import { useState } from "react";
import userEvent from "@testing-library/user-event";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AssetTrackError } from "../../src/application/errors";
import {
  NumberField,
  messageFor,
  number
} from "../../src/ui/editorPrimitives";
import type { Transaction } from "../../src/types/transactions";
import { ActionTableHeader, StaticTableHeader } from "../../src/ui/TablePrimitives";
import {
  groupTransactions
} from "../../src/ui/transactionGrouping";
import { normalizeTransactionLabel } from "../../src/domain/transactionLabels";
import { setTestLanguage } from "../mocks/obsidian";

afterEach(() => {
  cleanup();
  setTestLanguage("zh-CN");
});

it("allows a zero balance to start blank and keeps decimals editable", async () => {
  const user = userEvent.setup();
  function AccountBalance() {
    const [value, setValue] = useState(0);
    return <><NumberField label="账户余额" value={value} onChange={(next) => setValue(number(next))} />
      <output aria-label="当前金额">{value}</output></>;
  }
  render(<AccountBalance />);
  const balance = screen.getByRole<HTMLInputElement>("spinbutton", { name: "账户余额" });
  expect(balance.value).toBe("");
  await user.type(balance, "0.25");
  expect(balance.valueAsNumber).toBe(0.25);
  expect(screen.getByLabelText("当前金额").textContent).toBe("0.25");
  await user.clear(balance);
  expect(balance.value).toBe("");
  await user.tab();
  expect(balance.value).toBe("");
  expect(screen.getByLabelText("当前金额").textContent).toBe("0");
});

describe("editor issue presentation", () => {
  it("keeps month-state errors on the stable localized message path", () => {
    expect(messageFor(new AssetTrackError({
      code: "month.locked",
      status: 409,
      params: { month: "2026-01" }
    }))).toContain("已锁定");
  });
});

describe("table header primitives", () => {
  it("renders non-sortable headers with the uniform button treatment", () => {
    render(
      <table>
        <thead>
          <tr>
            <StaticTableHeader label="状态" />
          </tr>
        </thead>
      </table>
    );

    const header = screen.getByRole("columnheader");
    const button = screen.getByRole("button", { name: "状态" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("tabindex")).toBe("-1");
    expect(header.textContent?.trim()).toBe("状态");
    expect(header.querySelector(".asset-track-sort-static")).toBeTruthy();
  });

  it("uses the uniform button treatment for the operation header", () => {
    render(
      <table>
        <thead>
          <tr>
            <ActionTableHeader />
          </tr>
        </thead>
      </table>
    );

    const header = screen.getByRole("columnheader");
    const button = screen.getByRole("button", { name: "操作" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("tabindex")).toBe("-1");
    expect(header.textContent?.trim()).toBe("操作");
    expect(header.classList.contains("asset-track-actions-heading")).toBe(true);
  });
});

function groupedRow(overrides: Partial<Transaction>): Transaction {
  return {
    transaction_date: "2026-01-01",
    type: "支出",
    category: "餐饮基础",
    product: "咖啡",
    amount: 10,
    ...overrides
  };
}

describe("transaction grouping", () => {
  it("groups equivalent product labels for display without removing source rows", () => {
    const rows = [
      groupedRow({ id: 1, product: "咖啡", unified_product_name: "饮品", amount: 10 }),
      groupedRow({ id: 2, product: "茶", unified_product_name: "饮品", amount: 12, transaction_date: "2026-01-03" }),
      groupedRow({ type: "收入", product: "咖啡", unified_product_name: "饮品", amount: 20 })
    ];

    const groups = groupTransactions(rows);

    expect(rows).toHaveLength(3);
    expect(groups).toHaveLength(2);
    expect(groups[0]).toMatchObject({
      count: 2,
      amount: 22,
      indexes: [0, 1],
      label: "饮品",
      transactionKeys: [1, 2]
    });
  });

  it("normalizes width, case, spaces and punctuation conservatively", () => {
    expect(normalizeTransactionLabel(" Ａb C！")).toBe("abc");
  });

  it("keeps project groups scoped to their month, category, and transaction type", () => {
    const base = groupedRow({ id: 1, unified_product_name: "咖啡与茶" });
    const groups = groupTransactions([
      base, { ...base, id: 2, unified_product_name: "咖啡与茶" },
      { ...base, id: 3, transaction_date: "2026-02-01" },
      { ...base, id: 4, category: "其他" },
      { ...base, id: 5, type: "收入" },
      { ...base, id: 6, product: "", unified_product_name: "" },
      { ...base, id: 7, product: "", unified_product_name: "" }
    ]);
    expect(groups.map(group => group.transactionKeys)).toEqual([[1, 2], [3], [4], [5], [6], [7]]);
    expect(groups[0]?.amount).toBe(20);
  });
});
