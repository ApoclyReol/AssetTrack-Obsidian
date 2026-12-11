import { AssetTrackError } from "../application/errors";
import { normalizeDate } from "./dates";
import { scalarText } from "./text";
import {
  STATEMENT_COLUMN_ALIASES,
  STATEMENT_REQUIRED_COLUMNS,
  STATEMENT_TYPES,
  type StatementRow,
  type StatementType
} from "../types/statement";

type CsvDelimiter = "," | "\t" | ";";
const statementColumnNames = new Map<string, string>(STATEMENT_COLUMN_ALIASES
  .flatMap(([name, ...aliases]) => aliases.map(alias => [alias, name] as const)));

function standardStatementDate(value: unknown): string {
  const datePart = scalarText(value).trim().split(/[Tt\s]/u, 1)[0];
  if (/^\d{4}[-/.年／．。－–—]+\d{1,2}[-/.月／．。－–—]*$/u.test(datePart)) return "";
  try {
    return normalizeDate(value);
  } catch (error) {
    if (error instanceof AssetTrackError && error.code === "date.invalid_format") return "";
    throw error;
  }
}

function decodeCsv(content: Buffer): string {
  for (const encoding of ["utf-8", "gb18030"] as const) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(content).replace(/^\ufeff/, "");
    } catch {
      // Try the next supported statement encoding.
    }
  }
  return new TextDecoder("utf-8").decode(content).replace(/^\ufeff/, "");
}

function delimiterFor(content: string): CsvDelimiter {
  const firstLine = content.split(/\r?\n/, 1)[0] ?? "";
  const candidates: CsvDelimiter[] = [",", "\t", ";"];
  return candidates.sort(
    (left, right) => firstLine.split(right).length - firstLine.split(left).length
  )[0] ?? ",";
}

function parseRows(content: string, delimiter: CsvDelimiter, preserveBlankRows: boolean): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;

  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (character === "\"") {
      if (quoted && content[index + 1] === "\"") {
        value += "\"";
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (character === delimiter && !quoted) {
      row.push(value);
      value = "";
    } else if ((character === "\n" || character === "\r") && !quoted) {
      if (character === "\r" && content[index + 1] === "\n") index += 1;
      row.push(value);
      if (preserveBlankRows || row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      value = "";
    } else {
      value += character;
    }
  }

  const trailingBreak = /(?:\r\n|\r|\n)$/.test(content);
  row.push(value);
  if (row.some((cell) => cell.trim()) || (preserveBlankRows && !trailingBreak && content.length > 0)) rows.push(row);
  return rows;
}

async function readSpreadsheetRows(content: Buffer): Promise<unknown[][]> {
  const { read, utils } = await import("xlsx");
  const workbook = read(content, { type: "buffer", cellDates: true });
  if (workbook.SheetNames.length !== 1) {
    throw new AssetTrackError({ code: "statement.single_sheet", status: 422, message: "标准账单应只包含一个工作表。" });
  }
  return utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1, raw: true, defval: "", blankrows: true });
}

export async function readStandardStatement(filename: string, content: Buffer): Promise<StatementRow[]> {
  const matrix: unknown[][] = /\.xlsx?$/i.test(filename)
    ? await readSpreadsheetRows(content)
    : (() => {
      const decoded = decodeCsv(content);
      return parseRows(decoded, delimiterFor(decoded), true);
    })();
  const asText = (value: unknown) => typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? String(value).trim() : "";
  const [first, ...data] = matrix;
  const headers = (first ?? []).map(value => {
    const header = asText(value);
    return statementColumnNames.get(header) ?? header;
  });
  const duplicates = [...new Set(headers.filter((name, index) => headers.indexOf(name) !== index))];
  if (duplicates.length) throw new AssetTrackError({ code: "statement.header", status: 422,
    message: `每个字段只能有一列。请合并重复的列：${duplicates.map(name => name || "空列名").join("、")}。` });
  const missing = STATEMENT_REQUIRED_COLUMNS.filter(key => !headers.includes(key));
  if (missing.length) {
    throw new AssetTrackError({ code: "statement.header", status: 422,
      message: `第一行缺少必填列：${missing.join("、")}。` });
  }

  const issues: string[] = [];
  const parsed: StatementRow[] = [];
  data.forEach((cells, index) => {
    if (cells.every((cell) => cell == null || cell === "")) return;
    const cell = (name: string) => cells[headers.indexOf(name)];
    const value = (name: string) => asText(cell(name));
    const row = index + 2;
    const date = standardStatementDate(cell("日期"));
    const type = value("收支");
    const amountText = value("金额");
    const amount = Number(amountText);
    const validAmount = /^\d+(?:\.\d{1,2})?$/.test(amountText) && amount > 0 && Number.isSafeInteger(Math.round(amount * 100));
    const bad = [
      date ? "" : "日期",
      STATEMENT_TYPES.includes(type as StatementType) ? "" : "收支",
      validAmount ? "" : "金额",
      cells.slice(headers.length).some((entry) => asText(entry)) ? "表头外的数据" : ""
    ].filter(Boolean);
    if (bad.length) issues.push(`${row} 行：${bad.join("、")}`);
    else parsed.push({ row, date, type: type as StatementType, amount, product: value("商品"),
      counterparty: value("交易对方"), category: value("分类"), tags: value("标签").split(/\s+/).filter(Boolean),
      project: value("项目") });
  });
  if (new Set(parsed.map((row) => row.date.slice(0, 7))).size > 1) issues.push("一份账单只能包含同一自然月的流水");
  if (!issues.length && !parsed.length) issues.push("账单没有流水");
  if (issues.length) throw new AssetTrackError({ code: "statement.rows", status: 422,
    message: issues.join("；"), params: { rows: issues.length } });
  return parsed;
}
