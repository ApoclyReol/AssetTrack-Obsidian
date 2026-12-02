// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type { OperationState } from "../../src/ui/editorPrimitives";
import { MonthEditorStatusBar } from "../../src/ui/month/MonthEditorStatusBar";
import type { MonthWorkflowSummary } from "../../src/ui/monthWorkflow";

afterEach(cleanup);

const workflow: MonthWorkflowSummary = {
  status: "to-organize",
  label: "待整理",
  description: "有流水需要检查或修正；处理完成后再保存当前草稿。",
  nextAction: "处理流水问题",
  nextSection: "transactions",
  issueCount: 2,
  blockingIssueCount: 1,
  dirtySectionLabels: ["流水"]
};

const idleState: OperationState = { kind: "idle" };

function renderStatus(overrides: Partial<ComponentProps<typeof MonthEditorStatusBar>> = {}) {
  return render(
    <MonthEditorStatusBar
      state={idleState}
      workflow={workflow}
      issues={[
        { row_index: 0, field: "金额", issue: "金额无效", severity: "错误", blocking: true },
        { row_index: 1, field: "分类", issue: "分类为空", severity: "警告", blocking: false }
      ]}
      onNextStep={vi.fn(async () => undefined)}
      {...overrides}
    />
  );
}

describe("month status bar", () => {
  it("combines draft status and issue counts into one concise message", () => {
    renderStatus();

    expect(screen.getByText("草稿有错误")).toBeDefined();
    expect(screen.getByText(
      "待整理：还有 2 项待处理，其中 1 项会阻止保存。请根据行号旁的标记检查。"
    )).toBeDefined();
    expect(document.querySelector(".asset-track-import-feedback")).toBeNull();
    expect(document.querySelector(".asset-track-operation-status")).toBeNull();
  });

  it("does not label saved transaction issues as a draft", () => {
    renderStatus({ activeSection: "transactions", compact: true });

    expect(screen.getByText("流水有错误")).toBeDefined();
    expect(screen.queryByText(/草稿有/)).toBeNull();
  });

});
