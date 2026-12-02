export interface AssetTrackSettings {
  dataDirectory: string;
  baseCurrency: string;
  currencyFormat: "standard" | "accounting";
  reconciliationTolerance: number;
  /** Retained only to read old settings; large-ticket status now comes from attributes. */
  largeExpenseThreshold?: number;
}

export type AnalysisRuntimeSettings = Pick<
  AssetTrackSettings,
  "reconciliationTolerance"
>;
