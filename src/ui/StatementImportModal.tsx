import { Modal, type App } from "obsidian";
import { createRoot, type Root } from "react-dom/client";
import { t } from "../i18n";
import {
  STATEMENT_COLUMN_ALIASES,
  STATEMENT_OPTIONAL_COLUMNS,
  STATEMENT_REQUIRED_COLUMNS,
  STATEMENT_SAMPLE_ROWS,
  STATEMENT_TYPES
} from "../types/statement";

const columns = [...STATEMENT_REQUIRED_COLUMNS, ...STATEMENT_OPTIONAL_COLUMNS];

function downloadSample(document: Document): void {
  const csv = [columns, ...STATEMENT_SAMPLE_ROWS].map(row => row.join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv, "\r\n"], { type: "text/csv;charset=utf-8" }));
  const anchor = document.body.createEl("a");
  anchor.href = url;
  anchor.download = t("AssetTrack-标准账单示例.csv", "AssetTrack-statement-example.csv");
  anchor.click();
  anchor.remove();
  document.defaultView?.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export function StatementImportGuide({ onChoose, onClose }: { onChoose: () => void; onClose: () => void }) {
  return <div className="asset-track-statement-guide">
    <p>{t("支持 CSV、XLSX、XLS。每份账单一个月、一个工作表，首行为列名，每行一笔。",
      "Use CSV, XLSX, or XLS. One month and one sheet per file, with headers in the first row and one entry per row.")}</p>
    <div className="asset-track-statement-example" tabIndex={0} role="region"
      aria-label={t("标准账单示例", "Statement example")}>
      <table>
        <thead><tr>{columns.map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
        <tbody>{STATEMENT_SAMPLE_ROWS.map(row => <tr key={row[0]}>
          {row.map((value, index) => <td key={columns[index]}>{value}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <dl>
      <dt>{t("收支", "Type")}</dt><dd>{STATEMENT_TYPES.join("、")}</dd>
      <dt>{t("日期", "Date")}</dt><dd>{t("支持常见日期、带时间的日期及 Excel 日期，如 2026-11-03、2026/11/3、2026年11月3日。",
        "Common date formats, date-times, and Excel dates are supported, e.g. 2026-11-03 or 2026/11/3.")}</dd>
      <dt>{t("金额", "Amount")}</dt><dd>{t("正数，最多两位小数。", "Positive, with up to two decimal places.")}</dd>
      <dt>{t("可选列", "Optional columns")}</dt><dd>{t("分类（配置中已定义）、标签（多个用空格分隔）、项目（同类商品的名称，如聚餐）。",
        "分类 (a category defined in settings), 标签 (space-separated tags), 项目 (a name for related items).")}</dd>
      <dt>{t("兼容列名", "Column aliases")}</dt><dd>{STATEMENT_COLUMN_ALIASES.map(group => group.join("／")).join("，")}</dd>
    </dl>
    <div className="asset-track-rule-create-actions">
      <button type="button" className="asset-track-statement-download" onClick={event => downloadSample(event.currentTarget.ownerDocument)}>
        {t("下载示例账单", "Download example")}
      </button>
      <button type="button" onClick={onClose}>{t("取消", "Cancel")}</button>
      <button type="button" className="mod-cta" onClick={onChoose}>{t("选择文件", "Choose file")}</button>
    </div>
  </div>;
}

export class StatementImportModal extends Modal {
  private root?: Root;

  constructor(app: App, private readonly chooseFile: () => void) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(t("导入账单", "Import statement"));
    this.modalEl.addClass("asset-track-native-modal", "asset-track-statement-modal");
    this.root = createRoot(this.contentEl);
    this.root.render(<StatementImportGuide onClose={() => this.close()} onChoose={() => {
      this.close();
      this.chooseFile();
    }} />);
  }

  onClose(): void {
    this.root?.unmount();
    this.root = undefined;
    this.contentEl.empty();
  }
}
