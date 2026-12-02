import type {
  RuleCandidate
} from "../types/rules";
import type { Transaction } from "../types/transactions";
import type {
  AnalysisPort,
  BackupPort,
  ConfigurationEditorPort,
  MonthEditorPort,
  RuntimePort
} from "./ports";

/**
 * Runtime composition interface. UI components should depend on the narrow
 * capability ports instead of this aggregate implementation boundary.
 */
export interface AssetTrackService
  extends MonthEditorPort,
    ConfigurationEditorPort,
    AnalysisPort,
    BackupPort,
    RuntimePort {
  ruleCandidates(
    month: string,
    rows: Transaction[],
    minOccurrences?: number
  ): Promise<{
    month: string;
    rules_revision: number;
    min_occurrences: number;
    rows: RuleCandidate[];
  }>;
}
