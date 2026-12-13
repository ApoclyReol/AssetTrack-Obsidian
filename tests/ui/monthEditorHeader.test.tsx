// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { MonthWorkspace } from "../../src/types/month";
import { MonthEditorHeader } from "../../src/ui/month/MonthEditorHeader";

afterEach(cleanup);

const draft: MonthWorkspace = {
  month: "2026-11",
  revision: 4,
  status: "saved",
  debt_revision: 1,
  cash_accounts: [],
  investment_accounts: [],
  transactions: [],
  debts: [],
  fixed_assets: [],
  computed: null,
  overview: { available: false }
};

function renderHeader(overrides: Record<string, unknown> = {}) {
  return render(<MonthEditorHeader
    activeSection="transactions"
    draft={draft}
    month={draft.month}
    state={{ kind: "idle" }}
    dirtySections={[]}
    monthMetrics={{ asset: 0, income: 0, expense: 0, discrepancy: 0 }}
    reconciliationTolerance={100}
    deletionPreview={null}
    deleteConfirm=""
    showDeleteConfirm={false}
    onOpenImport={vi.fn()}
    onApplyRules={vi.fn()}
    canApplyRules={true}
    onReload={vi.fn(async () => undefined)}
    onSave={vi.fn(async () => undefined)}
    onLoad={vi.fn(async () => undefined)}
    onRequestDelete={vi.fn()}
    onDelete={vi.fn(async () => undefined)}
    onDeleteConfirmChange={vi.fn()}
    onCancelDelete={vi.fn()}
    {...overrides}
  />);
}

describe("month editor rule application action", () => {
  it("exposes the action and invokes the direct-application handler", () => {
    const onApplyRules = vi.fn();
    renderHeader({ onApplyRules, canApplyRules: true });

    fireEvent.click(screen.getByRole("button", { name: "应用规则" }));

    expect(onApplyRules).toHaveBeenCalledOnce();
  });

  it("disables application while edits are unsaved or no rules are loaded", () => {
    const onApplyRules = vi.fn();
    const { rerender } = renderHeader({ onApplyRules, dirtySections: ["transactions"] });
    expect(screen.getByRole("button", { name: "应用规则" })).toHaveProperty("disabled", true);

    rerender(<MonthEditorHeader
      activeSection="transactions"
      draft={draft}
      month={draft.month}
      state={{ kind: "idle" }}
      dirtySections={[]}
      monthMetrics={{ asset: 0, income: 0, expense: 0, discrepancy: 0 }}
      reconciliationTolerance={100}
      deletionPreview={null}
      deleteConfirm=""
      showDeleteConfirm={false}
      onOpenImport={vi.fn()}
      onApplyRules={onApplyRules}
      canApplyRules={false}
      onReload={vi.fn(async () => undefined)}
      onSave={vi.fn(async () => undefined)}
      onLoad={vi.fn(async () => undefined)}
      onRequestDelete={vi.fn()}
      onDelete={vi.fn(async () => undefined)}
      onDeleteConfirmChange={vi.fn()}
      onCancelDelete={vi.fn()}
    />);
    expect(screen.getByRole("button", { name: "应用规则" })).toHaveProperty("disabled", true);
  });

  it("does not expose the internal month revision in the header", () => {
    const { container } = renderHeader({ activeSection: undefined });

    expect(container.textContent).not.toMatch(/revision\s*4/i);
  });
});


describe("month deletion impact", () => {
  const preview = { revision: 4, debt_impact_revision: 5, loans: 1, repayments: 2,
    affected_loans: 1, legacy_settlements: 0, dependent_months: [], locked: false };
  it("shows counts and requires typing the month before permitting deletion", () => {
    const onDelete = vi.fn(async () => undefined);
    renderHeader({ showDeleteConfirm: true, deletionPreview: preview, deleteConfirm: draft.month, onDelete });
    expect(screen.getByText(/本月借款 1 笔，偿还／收回 2 笔/)).toBeTruthy();
    expect(screen.getByText(/会保留其他月份发起的借款/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "确认删除 2026-11" }));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
  it("lists dependency months and hides the destructive confirmation", () => {
    const onDelete = vi.fn(async () => undefined);
    renderHeader({ showDeleteConfirm: true, deletionPreview: { ...preview, dependent_months: ["2026-12"] },
      deleteConfirm: draft.month, onDelete });
    expect(screen.getByRole("alert").textContent).toContain("2026-12");
    expect(screen.queryByRole("button", { name: "确认删除 2026-11" })).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
  });
});
