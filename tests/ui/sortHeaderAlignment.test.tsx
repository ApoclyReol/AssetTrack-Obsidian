// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { SortButton, type SortState } from "../../src/ui/editorPrimitives";
import { HistorySortButton } from "../../src/ui/configuration/ruleHistoryPrimitives";
import type { HistorySort } from "../../src/ui/configuration/ruleHistoryTypes";

afterEach(cleanup);

function LedgerHeaders() {
  const [sort, setSort] = useState<SortState>(null);
  return <table><thead><tr><th><SortButton label="总金额" field="amount" sort={sort} onSort={setSort} /></th></tr></thead></table>;
}

function HistoryHeaders() {
  const [sort, setSort] = useState<HistorySort>({ key: "last_date", direction: "desc" });
  return <table><thead><tr><th><HistorySortButton label="流水数" field="occurrences" sort={sort} onSort={setSort} /></th></tr></thead></table>;
}

it.each([
  { Header: LedgerHeaders, title: "总金额" },
  { Header: HistoryHeaders, title: "流水数" }
])("keeps the $title label in the same slot as an independent sort mark turns on and flips", ({ Header, title }) => {
  render(<Header />);
  const button = screen.getByRole("button", { name: new RegExp(title) });
  const label = button.querySelector(".asset-track-sort-label");
  const mark = button.querySelector(".asset-track-sort-mark");
  expect(label?.textContent).toBe(title);
  expect(mark?.textContent).toBe("");
  expect(mark?.getAttribute("aria-hidden")).toBe("true");

  fireEvent.click(button);
  expect(button.querySelector(".asset-track-sort-label")).toBe(label);
  expect(label?.textContent).toBe(title);
  expect(mark?.textContent).toBe("↑");

  fireEvent.click(button);
  expect(button.querySelector(".asset-track-sort-label")).toBe(label);
  expect(label?.textContent).toBe(title);
  expect(mark?.textContent).toBe("↓");
});
