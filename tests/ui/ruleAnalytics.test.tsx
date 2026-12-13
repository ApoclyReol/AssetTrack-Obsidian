// @vitest-environment jsdom
import { useRef, useState } from "react";
import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { ConfigurationEditorPort } from "../../src/services/ports";
import type { RuleWorkspace, RuleWorkspaceAnalytics } from "../../src/types/rules";
import { useRuleAnalytics } from "../../src/ui/rules/useRuleAnalytics";

function snapshot(revision: number): RuleWorkspaceAnalytics {
  return {
    categories_revision: revision, rules_revision: revision,
    categories: [], rules: [], recommendations: [], historical_products: [], rule_conflicts: [],
    summary: {} as RuleWorkspaceAnalytics["summary"]
  };
}

it("accepts a numerically smaller fresh content hash and discards an older request", async () => {
  let finishOld!: (result: RuleWorkspaceAnalytics) => void;
  const old = new Promise<RuleWorkspaceAnalytics>((resolve) => { finishOld = resolve; });
  const load = vi.fn().mockReturnValueOnce(old).mockResolvedValueOnce(snapshot(12));
  const api = { ruleWorkspaceAnalytics: load } as unknown as ConfigurationEditorPort;
  const { result } = renderHook(() => {
    const [workspace, setWorkspace] = useState<RuleWorkspace | null>(snapshot(80));
    const dirtyFlagsRef = useRef({ category: false, rule: false });
    const state = useRuleAnalytics({ api, hostWindow: window, setWorkspace, dirtyFlagsRef,
      initialAnalyticsReady: false, onError: vi.fn() });
    return { workspace, ...state };
  });
  let first!: Promise<void>;
  act(() => { first = result.current.loadAnalytics(); });
  await act(async () => { await result.current.loadAnalytics(); });
  expect(result.current.workspace?.rules_revision).toBe(12);
  await act(async () => { finishOld(snapshot(900)); await first; });
  expect(result.current.workspace?.rules_revision).toBe(12);
});
