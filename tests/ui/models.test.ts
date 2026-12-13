import { describe, expect, it } from "vitest";
import { ANALYSIS_MODES, EDITOR_MODES } from "../../src/constants";
import { explainReconciliation } from "../../src/domain/calculator";
import {
  changeTone,
  INFLOW_COLOR,
  OUTFLOW_COLOR,
  reconciliationStatus,
  reconciliationTone,
  savingsColor
} from "../../src/ui/analysisModel";

describe("real-time analysis model", () => {
  it("keeps the editor and analysis modes stable", () => {
    expect(EDITOR_MODES).toEqual(["analysis", "transactions", "rules"]);
    expect(ANALYSIS_MODES).toEqual(["annual", "monthly"]);
  });

  it("uses original App red-growth and green-decline semantics", () => {
    expect(changeTone(1)).toBe("inflow");
    expect(changeTone(-1)).toBe("outflow");
    expect(changeTone(0)).toBeUndefined();
    expect(savingsColor(20)).toBe("var(--asset-track-inflow)");
    expect(savingsColor(-20)).toBe("var(--asset-track-outflow)");
    expect(INFLOW_COLOR).toContain("inflow");
    expect(OUTFLOW_COLOR).toContain("outflow");
    expect(reconciliationStatus(0.6)).toBe("平账");
    expect(reconciliationStatus(-99.99)).toBe("平账");
    expect(reconciliationStatus(100)).toBe("平账");
    expect(reconciliationStatus(-100)).toBe("平账");
    expect(reconciliationStatus(100.01)).toBe("少收入");
    expect(reconciliationStatus(-100.01)).toBe("少支出");
    expect(reconciliationStatus(0)).toBe("平账");
    expect(reconciliationStatus(null)).toBe("");
    expect(reconciliationTone(-40)).toBeUndefined();
    expect(reconciliationTone(248)).toBe("inflow");
    expect(reconciliationTone(-248)).toBe("outflow");
  });

  it("keeps reconciliation explanations aligned with the difference sign", () => {
    const positive = explainReconciliation(100.01);
    const negative = explainReconciliation(-100.01);
    expect(positive.causes[1]).toContain("现金快照偏高");
    expect(positive.suggestions[2]).toContain("多填了");
    expect(negative.causes[1]).toContain("现金快照偏低");
    expect(negative.suggestions[2]).toContain("少填了");
  });

});
