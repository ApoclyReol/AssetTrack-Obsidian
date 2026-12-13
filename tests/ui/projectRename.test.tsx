// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HistoryBackfillContent } from "../../src/ui/configuration/RuleHistoryWorkspace";
import { ProjectRenameContent } from "../../src/ui/ProjectRenameModal";
import { fixture } from "../database/databaseTestFixtures";
import type { ConfigurationEditorPort } from "../../src/services/ports";

afterEach(cleanup);

describe("project-wide editing", () => {
  it("shows the cross-month action on named project rows and requires a previewed merge", async () => {
    const { repository } = fixture();
    await repository.saveMonth("2026-02", 0,
      [{ account_key: "cash-default", balance: 100 }],
      [{ account_key: "investment-default", principal: 0, market_value: 0, cash_balance: 0 }], [
        { type: "支出", category: "", product: "合成", transaction_date: "2026-02-05", amount: 1, unified_product_name: "午餐旧名" },
        { type: "支出", category: "", product: "合成", transaction_date: "2026-02-08", amount: 1, unified_product_name: "工作日午餐" },
        { type: "支出", category: "", product: "其他", transaction_date: "2026-02-08", amount: 2 }
      ], []);
    const open = vi.fn();
    const api = { productOverview: async (query) => repository.productOverview(query) } as ConfigurationEditorPort;
    render(<HistoryBackfillContent api={api} categories={[]} mode="product" overview embedded
      hostWindow={window} groupBy="project" confirmAction={vi.fn()} onSaved={vi.fn()} onDataChanged={vi.fn()}
      onOpenProjectRename={open} />);
    const source = (await screen.findByText("午餐旧名")).closest("tr")!;
    expect(within((await screen.findByText("未设项目")).closest("tr")!).queryByRole("button", { name: "跨月更名／合并" })).toBeNull();
    fireEvent.click(within(source).getByRole("button", { name: "跨月更名／合并" }));
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ product: "午餐旧名" }));
    cleanup();
    const applied = vi.fn();
    render(<ProjectRenameContent source="午餐旧名" previewRename={async query => repository.previewProjectRename(query)}
      applyRename={request => repository.applyProjectRename(request)} onApplied={applied} onClose={vi.fn()} />);
    const name = screen.getByLabelText("目标项目名称");
    fireEvent.change(name, { target: { value: "工作日午餐" } });
    expect(screen.queryByRole("button", { name: "确认合并项目" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "预览影响" }));
    await screen.findByText("合并到已有项目");
    fireEvent.change(name, { target: { value: "另一项目" } });
    expect(screen.queryByRole("button", { name: "确认合并项目" })).toBeNull();
    fireEvent.change(name, { target: { value: "工作日午餐" } });
    fireEvent.click(screen.getByRole("button", { name: "预览影响" }));
    fireEvent.click(await screen.findByRole("button", { name: "确认合并项目" }));
    await vi.waitFor(() => expect(applied).toHaveBeenCalledWith({ updated_count: 1, updated_rule_count: 0 }));
    expect((await repository.getMonth("2026-02")).transactions[0].unified_product_name).toBe("工作日午餐");
  });
});
