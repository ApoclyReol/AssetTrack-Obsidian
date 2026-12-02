// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FixedAsset } from "../../src/types/month";
import { FixedAssetTable } from "../../src/ui/FixedAssetTable";
import { setTestLanguage } from "../mocks/obsidian";

afterEach(() => {
  cleanup();
  setTestLanguage("zh-CN");
});

describe("fixed asset table", () => {
  it("renders rows and routes single-row edits, deletion, and addition", () => {
    const asset: FixedAsset = {
      id: 7,
      asset_name: "自行车",
      category: "交通",
      purchase_date: "2026-01-01",
      purchase_price: 1200,
      status: "在用",
      note: "通勤用"
    };
    const onUpdate = vi.fn();
    const onDelete = vi.fn();
    const onAdd = vi.fn();

    render(<FixedAssetTable rows={[asset]} onUpdate={onUpdate} onDelete={onDelete} onAdd={onAdd} />);

    expect(screen.getByRole("heading", { name: "固定资产（1 项）" })).toBeTruthy();
    expect(screen.getByLabelText("自行车名称")).toBeTruthy();
    expect(screen.getByLabelText("自行车状态")).toBeTruthy();

    fireEvent.change(screen.getByLabelText("自行车名称"), { target: { value: "自行车二代" } });
    expect(onUpdate).toHaveBeenCalledWith(0, "asset_name", "自行车二代");

    fireEvent.click(screen.getByRole("button", { name: "删除" }));
    expect(onDelete).toHaveBeenCalledWith(0);

    fireEvent.click(screen.getByRole("button", { name: "新增资产" }));
    expect(onAdd).toHaveBeenCalledOnce();
  });
});
