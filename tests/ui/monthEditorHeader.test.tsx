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
    emptyMonth={true}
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
      emptyMonth={true}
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
