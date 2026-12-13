// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type AssetTrackPlugin from "../../src/main";
import { AssetTrackSettingTab, DEFAULT_SETTINGS } from "../../src/settings";

const { pick, confirm } = vi.hoisted(() => ({ pick: vi.fn(), confirm: vi.fn() }));
vi.mock("../../src/services/nativeDialogs", () => ({ chooseBackupFile: pick, chooseBackupDirectory: vi.fn() }));
vi.mock("../../src/ui/ConfirmModal", async (original) => ({
  ...await original<typeof import("../../src/ui/ConfirmModal")>(),
  confirmAction: confirm
}));
vi.mock("obsidian", async (original) => ({
  ...await original<typeof import("obsidian")>(),
  Notice: class { hide() {} }
}));

function setup() {
  const validateBackup = vi.fn().mockResolvedValue({ row_counts: { transactions: 8 } });
  const restoreBackup = vi.fn().mockResolvedValue(undefined);
  const hasUnsavedEditorChanges = vi.fn(() => false);
  const notifyDataChanged = vi.fn();
  const plugin = { validateBackup, restoreBackup, hasUnsavedEditorChanges, notifyDataChanged };
  const tab = new AssetTrackSettingTab({} as App, plugin as unknown as AssetTrackPlugin);
  Object.defineProperty(tab, "update", { value: () => undefined });
  const run = () => (tab as unknown as { runBackupAction(restore: boolean): Promise<void> }).runBackupAction(true);
  return { run, validateBackup, restoreBackup, hasUnsavedEditorChanges, notifyDataChanged };
}

afterEach(() => vi.resetAllMocks());

describe("compact settings restore entry", () => {
  it("validates before prompting, and performs no restore if the user cancels", async () => {
    const { run, validateBackup, restoreBackup } = setup();
    pick.mockResolvedValue("/synthetic/reference.db");
    confirm.mockResolvedValue(false);
    await run();
    expect(validateBackup).toHaveBeenCalledWith("/synthetic/reference.db");
    expect(confirm).toHaveBeenCalledWith(expect.anything(), "恢复账本？",
      expect.stringContaining("流水 8 条"), "确认恢复");
    expect(validateBackup.mock.invocationCallOrder[0]).toBeLessThan(confirm.mock.invocationCallOrder[0]);
    expect(restoreBackup).not.toHaveBeenCalled();
  });

  it("does not offer confirmation for an invalid backup", async () => {
    const { run, validateBackup, restoreBackup } = setup();
    pick.mockResolvedValue("/synthetic/invalid.db");
    validateBackup.mockRejectedValue(new Error("校验失败"));
    await run();
    expect(confirm).not.toHaveBeenCalled();
    expect(restoreBackup).not.toHaveBeenCalled();
  });

  it("requires saved changes, and keeps the pre-commit guard after confirmation", async () => {
    const { run, restoreBackup, hasUnsavedEditorChanges, notifyDataChanged } = setup();
    pick.mockResolvedValue("/synthetic/reference.db");
    confirm.mockResolvedValue(true);
    hasUnsavedEditorChanges.mockReturnValueOnce(true);
    await run();
    expect(restoreBackup).not.toHaveBeenCalled();
    await run();
    expect(restoreBackup).toHaveBeenCalledOnce();
    expect(restoreBackup).toHaveBeenCalledWith("/synthetic/reference.db", expect.any(Function));
    expect(notifyDataChanged).toHaveBeenCalledOnce();
  });
});

describe("base currency chooser", () => {
  it("lists common currency names and retains an existing unlisted currency", async () => {
    const settings = { ...DEFAULT_SETTINGS, baseCurrency: "SEK" };
    const refreshViews = vi.fn();
    const updateSettings = vi.fn((update: (value: typeof settings) => void) => update(settings));
    const plugin = { settings, isDatabaseReady: () => true, updateSettings, refreshViews };
    const tab = new AssetTrackSettingTab({} as App, plugin as unknown as AssetTrackPlugin);
    const groups = tab.getSettingDefinitions();
    const display = groups.find(item => "heading" in item && item.heading === "显示与分析");
    if (!display || !("items" in display) || !display.items) throw new Error("Missing display settings");
    const currency = display.items.find(item => "control" in item && item.control?.key === "baseCurrency");
    if (!currency || !("control" in currency)) throw new Error("Missing currency setting");
    expect(currency.control).toMatchObject({
      type: "dropdown", key: "baseCurrency", options: {
        CNY: "人民币 (CNY)", USD: "美元 (USD)", EUR: "欧元 (EUR)", SEK: "SEK（当前币种）"
      }
    });
    expect(settings.baseCurrency).toBe("SEK");
    await tab.setControlValue("baseCurrency", "invalid");
    expect(updateSettings).not.toHaveBeenCalled();
    await tab.setControlValue("baseCurrency", "JPY");
    expect(settings.baseCurrency).toBe("JPY");
    expect(refreshViews).toHaveBeenCalledOnce();
  });
});

it("offers the versioned Agent skills link without an initialized ledger", () => {
  const plugin = { settings: DEFAULT_SETTINGS, manifest: { version: "3.0.0" }, isDatabaseReady: () => false };
  const tab = new AssetTrackSettingTab({} as App, plugin as unknown as AssetTrackPlugin);
  const group = tab.getSettingDefinitions().find(item => "heading" in item && item.heading === "Agent 协作");
  if (!group || !("items" in group) || typeof group.items === "function") throw new Error("Missing Agent settings");
  expect(group.visible).toBeUndefined();
  const row = group.items?.[0];
  if (!row || !("render" in row) || !row.render) throw new Error("Missing skills entry");
  expect(row.visible).toBeUndefined();
  const createEl = vi.fn();
  row.render({ controlEl: { createEl } } as unknown as import("obsidian").Setting, {} as import("obsidian").SettingGroup);
  expect(createEl).toHaveBeenCalledWith("a", {
    cls: "external-link", text: "获取 Skills", attr: {
      href: "https://github.com/ApoclyReol/AssetTrack-Obsidian/tree/3.0.0/docs/product/skills",
      target: "_blank", rel: "noopener noreferrer"
    }
  });
});
