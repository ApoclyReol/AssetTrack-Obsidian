import type {
  AssetTrackSettings
} from "../types/settings";
import { normalizeDataDirectory } from "./workspacePath";
import { isCurrencyCode } from "../domain/moneyFormat";
import { displayError } from "../i18n";

export interface SettingsParseResult {
  settings: AssetTrackSettings;
  issues: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseAssetTrackSettings(value: unknown): SettingsParseResult {
  const issues: string[] = [];
  const source = isRecord(value) ? value : {};
  let dataDirectory = "";
  if (typeof source.dataDirectory === "string") {
    try {
      dataDirectory = normalizeDataDirectory(source.dataDirectory);
    } catch (error) {
      issues.push(
        `已忽略无效数据目录：${
          displayError(error)
        }`
      );
    }
  } else if (source.dataDirectory !== undefined) {
    issues.push("已忽略非文本数据目录");
  }

  const baseCurrency = typeof source.baseCurrency === "string"
    && isCurrencyCode(source.baseCurrency.toUpperCase())
    ? source.baseCurrency.toUpperCase()
    : "CNY";
  if (source.baseCurrency !== undefined && baseCurrency === "CNY" && source.baseCurrency !== "CNY") {
    issues.push("已忽略无效基础货币");
  }
  const currencyFormat = source.currencyFormat === "accounting"
    ? "accounting" : "standard";
  const reconciliationTolerance = typeof source.reconciliationTolerance === "number"
    && Number.isFinite(source.reconciliationTolerance)
    && source.reconciliationTolerance >= 0
    ? source.reconciliationTolerance : 100;
  return {
    settings: {
      dataDirectory,
      baseCurrency,
      currencyFormat,
      reconciliationTolerance
    },
    issues
  };
}
