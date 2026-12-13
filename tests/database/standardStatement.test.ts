import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { createSchema, CURRENT_SCHEMA_VERSION, SCHEMA13_VERSION, SCHEMA16_VERSION, SCHEMA17_VERSION, categoryKey } from "../../src/database/schema";
import { LocalAssetTrackService } from "../../src/services/LocalAssetTrackService";
import { DatabaseManager } from "../../src/database/DatabaseManager";
import { readStandardStatement } from "../../src/domain/csv";

const header = "日期,收支,金额,商品,交易对方,分类,标签\n";

function statement(...body: string[]) {
  return new TextEncoder().encode(header + body.join("\n")).buffer;
}

describe("standard statement upgrade and import", () => {
  it("accepts common dates and compatible column names while still validating the required fields", async () => {
    const parse = (body: string) => readStandardStatement("账单.csv", Buffer.from(body));
    const aliases = "交易时间,交易类型,交易金额,商品名称,交易对手,分类,标签,项目名\n";
    expect((await parse(aliases + [
      "2026/1/3 12:31:40,支出,18.50,午餐,食堂,餐饮基础,午餐 工作日,聚餐",
      "2026年1月4日,支出,5,饭团,便利店,,,",
      "20260105,支出,25,套餐,食堂,,,"
    ].join("\n"))).map(row => [row.date, row.project, row.tags])).toEqual([
      ["2026-01-03", "聚餐", ["午餐", "工作日"]], ["2026-01-04", "", []], ["2026-01-05", "", []]
    ]);
    await expect(parse("日期," + aliases + "2026-01-03,2026-01-03,支出,18,午餐,食堂,,,"))
      .rejects.toThrow("请合并重复的列：日期");
    await expect(parse(aliases + "2026/1,付款,-2.003,午餐,食堂,,,"))
      .rejects.toThrow("2 行：日期、收支、金额");
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ["日期", "收支", "金额", "商品", "交易对方"],
      [new Date(2026, 0, 6, 13, 15), "支出", 9, "橙汁", "食堂"],
      [46029, "支出", 4, "柠檬水", "食堂"]
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, "账单");
    const file = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
    expect((await readStandardStatement("账单.xlsx", file)).map(row => row.date)).toEqual(["2026-01-06", "2026-01-07"]);
  });

  it("prefers the explicit project column and rejects undefined categories atomically", async () => {
    const directory = mkdtempSync(join(tmpdir(), "asset-track-explicit-project-"));
    const manager = new DatabaseManager(join(directory, "accounting_system.db"));
    const service = new LocalAssetTrackService(manager, directory, "2.4.0");
    const makeFile = (...entries: string[]) => new TextEncoder().encode(header.trimEnd() + ",项目\n" + entries.join("\n")).buffer;
    try {
      const shell = await service.ruleWorkspaceShell();
      await service.saveRules(shell.rules_revision, [{ transaction_type: "支出", keyword: "午餐",
        category_key: categoryKey("餐饮基础"), rewrite_product: "工作餐" }]);
      await expect(service.importStatement("", "分类不对.csv", makeFile(
        "2026-01-01,支出,18,工作日午餐,食堂,,,聚餐",
        "2026-01-02,支出,19,工作日午餐,食堂,拼错的分类,,"
      ))).rejects.toThrow(/第 3 行的分类「拼错的分类」/u);
      expect(await service.statementFile(1)).toBeNull();
      const result = await service.importStatement("", "项目.csv", makeFile(
        "2026-01-01,支出,18,工作日午餐,食堂,,,聚餐",
        "2026-01-02,支出,19,周末午餐,食堂,餐饮基础,,"
      ));
      const [first, second] = result.workspace.transactions;
      expect(first).toMatchObject({ product: "工作日午餐", unified_product_name: "聚餐", category: "餐饮基础" });
      expect(second).toMatchObject({ product: "周末午餐", unified_product_name: "工作餐", category: "餐饮基础" });
      expect(await service.statementRuleSource(first.import_id!, first.source_row!))
        .toEqual({ product: "工作日午餐", counterparty: "食堂", amount: 18, unified_product_name: "聚餐" });
    } finally {
      manager.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("classifies statement project aliases after direct matches and keeps constrained or ambiguous projects unresolved", async () => {
    const directory = mkdtempSync(join(tmpdir(), "asset-track-rule-project-alias-"));
    const manager = new DatabaseManager(join(directory, "accounting_system.db"));
    const service = new LocalAssetTrackService(manager, directory, "2.4.1");
    const basics = categoryKey("餐饮基础");
    const dining = categoryKey("餐饮改善");
    const makeRule = (keyword: string, key: string, project = "") =>
      ({ transaction_type: "支出", keyword, category_key: key, rewrite_product: project });
    try {
      const shell = await service.ruleWorkspaceShell();
      const saved = await service.saveRules(shell.rules_revision, [
        makeRule("火锅", basics, "聚餐"),
        { ...makeRule("项目:聚餐 AND 交易对方:夜市", dining), match_amount_max_minor: 5000 },
        { ...makeRule("水壶", basics, "用品"), match_amount_max_minor: 5000 },
        makeRule("夜宵 AND NOT 券", dining, "宵夜"),
        makeRule("咖啡", basics, "饮品"),
        makeRule("奶茶", dining, "饮品")
      ]);
      const file = new TextEncoder().encode(header.trimEnd() + ",项目\n" + [
        "2026-01-01,支出,30,朋友晚饭,夜市,,,聚餐",
        "2026-01-02,支出,60,朋友晚饭,夜市,,,聚餐",
        "2026-01-03,支出,30,火锅,夜市,,,",
        "2026-01-04,支出,41,聚餐,朋友,,,",
        "2026-01-05,支出,55,聚餐套餐,朋友,,,",
        "2026-01-06,支出,40,玻璃罐,商场,,,用品",
        "2026-01-07,支出,20,朋友用餐,小店,,,宵夜",
        "2026-01-08,支出,26,果汁,小店,,,饮品",
        "2026-01-09,支出,31,朋友晚饭,夜市,其他支出,,聚餐",
        "2026-01-10,代付,31,晚饭退款,小张,,,聚餐",
        "2026-01-11,支出,12,咖啡,便利店,,,饮品"
      ].join("\n")).buffer;
      const result = await service.importStatement("", "项目规则.csv", file);
      expect(result.workspace.transactions.map(row => row.category_key)).toEqual([
        dining, basics, basics, basics, null, null, null, null, categoryKey("其他支出"), null, basics
      ]);
      expect(result.workspace.transactions[2]).toMatchObject({ product: "火锅", unified_product_name: "聚餐" });
      expect(result.workspace.transactions[3]).toMatchObject({ product: "聚餐", unified_product_name: "聚餐" });
      expect(result.workspace.transactions[8]).toMatchObject({ product: "朋友晚饭", unified_product_name: "聚餐" });
      expect(result.warnings).toEqual([
        `第 9 行项目「饮品」关联多个分类（规则 #${saved.rows[4].id}、#${saved.rows[5].id}）`
      ]);
      const archivedEntry = result.workspace.transactions[2];
      expect(await service.statementRuleSource(archivedEntry.import_id!, archivedEntry.source_row!))
        .toMatchObject({ unified_product_name: null });
    } finally {
      manager.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
  it("converts trial keywords with a protection backup and applies boolean rules during subsequent imports", async () => {
    const directory = mkdtempSync(join(tmpdir(), "asset-track-boolean-migration-"));
    const database = join(directory, "accounting_system.db");
    const legacy = new DatabaseSync(database);
    createSchema(legacy, SCHEMA16_VERSION);
    const food = categoryKey("餐饮基础");
    const other = categoryKey("其他支出");
    const insert = legacy.prepare(`INSERT INTO auto_rules
      (id,transaction_type,keyword,category_key,unified_product_name,min_minor,max_minor) VALUES (?,?,?,?,?,?,?)`);
    insert.run(1, "支出", "午餐｜食堂", food, "工作餐", 200, 5000);
    insert.run(2, "支出", "coffee and tea", other, "", 0, Number.MAX_SAFE_INTEGER);
    legacy.close();
    const manager = new DatabaseManager(database);
    const service = new LocalAssetTrackService(manager, directory, "2.4.0");
    try {
      expect(DatabaseManager.inspect(database)).toMatchObject({ migration_required: true, validation: { schema_version: SCHEMA16_VERSION } });
      const workspace = await service.ruleWorkspaceShell();
      expect(workspace.rules.map(rule => rule.keyword)).toEqual(['商品:"午餐" AND 交易对方:"食堂"', '"coffee and tea"']);
      expect(manager.lastMigrationReport).toMatchObject({ from_version: SCHEMA16_VERSION, to_version: CURRENT_SCHEMA_VERSION, rule_count: 2 });
      const protection = new DatabaseSync(manager.lastMigrationReport!.protection_backup_path!, { readOnly: true });
      try {
        expect(protection.prepare("SELECT keyword FROM auto_rules WHERE id=1").get()).toMatchObject({ keyword: "午餐｜食堂" });
      } finally {
        protection.close();
      }
      await service.saveRules(workspace.rules_revision, [...workspace.rules.map(rule => ({ ...rule })), {
        transaction_type: "支出", keyword: "(瑞幸 OR 蜜雪冰城) AND NOT 储值", category_key: food, rewrite_product: "奶茶咖啡"
      }]);
      const result = await service.importStatement("2026-01", "组合关键词.csv", statement(
        "2026-01-01,支出,2,午餐,街角食堂,,",
        "2026-01-02,支出,18,食堂,午餐,,",
        "2026-01-03,支出,18,Coffee and tea,门店,,",
        "2026-01-04,支出,18,Coffee,Tea shop,,",
        "2026-01-05,支出,20,冰拿铁,瑞幸咖啡,,",
        "2026-01-06,支出,50,储值券,瑞幸咖啡,,"
      ));
      expect(result.workspace.transactions.map(row => row.category_key)).toEqual([food, null, other, null, food, null]);
      expect(result.workspace.transactions[4].unified_product_name).toBe("奶茶咖啡");
    } finally {
      manager.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("converts legacy conditions once and imports all nine types without duplicate writes", async () => {
    const directory = mkdtempSync(join(tmpdir(), "asset-track-standard-statement-"));
    const database = join(directory, "accounting_system.db");
    const legacy = new DatabaseSync(database);
    createSchema(legacy, SCHEMA13_VERSION);
    legacy.prepare(`INSERT INTO auto_rules(transaction_type,match_scope,product,counterparty,
      category_key,category,rewrite_product) VALUES (?,?,?,?,?,?,?)`)
      .run("支出", "merchant_product", "午餐", "食堂", categoryKey("餐饮基础"), "餐饮基础", "工作餐");
    legacy.close();
    const manager = new DatabaseManager(database);
    const service = new LocalAssetTrackService(manager, directory, "2.4.0");
    try {
      expect(DatabaseManager.inspect(database).migration_required).toBe(true);
      const imported = statement(
        "2026-01-01,借入,800,短期周转,小林,,",
        "2026-01-02,借出,500,周转借款,小王,,",
        "2026-01-03,支出,18,工作日午餐 订单01234,街角食堂,,",
        "2026-01-04,支出,20,午餐,不同店,,",
        "2026-01-05,收入,9500,工资,公司,,",
        "2026-01-06,代付,42,聚餐,小陈,,",
        "2026-01-07,加仓,1000,,,,",
        "2026-01-08,提现,200,,,,",
        "2026-01-09,偿还,800,短期周转,小林,,",
        "2026-01-10,收回,200,周转借款,小王,,"
      );
      const result = await service.importStatement("", "月度账单.csv", imported);
      expect(result.month).toBe("2026-01");
      expect(Object.keys(result.summary)).toHaveLength(9);
      expect(result.workspace.transactions).toHaveLength(6);
      expect(result.workspace.transactions[0]).toMatchObject({
        product: "工作日午餐 订单01234", unified_product_name: "工作餐", category: "餐饮基础", source_row: 4
      });
      expect(result.workspace.transactions[1].category_key).toBeNull();
      expect(result.workspace.debts.find(debt => debt.amount === -500)).toMatchObject({ remaining_amount: 300 });
      expect(result.workspace.debts.find(debt => debt.amount === 800)).toMatchObject({ remaining_amount: 0 });
      const record = result.workspace.transactions[0];
      expect(await service.statementFile(record.import_id!)).toMatchObject({ filename: "月度账单.csv" });
      expect((await service.importStatement("2026-01", "同一账单.csv", imported)).duplicate).toBe(true);
      await expect(service.importStatement("2026-01", "重叠.csv",
        statement("2026-01-04,支出,20,午餐,不同店,,"), true)).rejects.toMatchObject({ code: "statement.row_overlap" });
      expect((await service.month("2026-01")).transactions).toHaveLength(6);
      expect(DatabaseManager.inspect(database).validation?.schema_version).toBe(CURRENT_SCHEMA_VERSION);
    } finally {
      manager.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("preserves schema 17 balances and seeds the month created by import", async () => {
    const directory = mkdtempSync(join(tmpdir(), "asset-track-account-roster-"));
    const database = join(directory, "accounting_system.db");
    const legacy = new DatabaseSync(database);
    createSchema(legacy, SCHEMA17_VERSION);
    legacy.exec(`
      INSERT INTO month_status (month,status) VALUES ('2026-01','saved');
      INSERT INTO cash_account_balances (month,account_key,balance) VALUES ('2026-01','cash-default',820);
    `);
    legacy.close();
    const manager = new DatabaseManager(database);
    const service = new LocalAssetTrackService(manager, directory, "3.0.0-pre.1");
    try {
      expect(DatabaseManager.inspect(database).migration_required).toBe(true);
      const imported = await service.importStatement("", "三月.csv", statement("2026-03-01,支出,2,早餐,店铺,,"));
      expect(imported.workspace.cash_accounts[0]).toMatchObject({ account_key: "cash-default", balance: 0 });
      expect(imported.workspace.investment_accounts).toEqual([]);
      expect((await service.month("2026-01")).cash_accounts[0].balance).toBe(820);
      const connection = manager.connection();
      expect(connection.prepare("SELECT COUNT(*) AS total FROM cash_account_balances WHERE month='2026-03'").get()).toEqual({ total: 0 });
      expect(connection.prepare("SELECT asset_balances_saved FROM month_status WHERE month='2026-03'").get())
        .toEqual({ asset_balances_saved: 0 });
      expect(manager.lastMigrationReport).toMatchObject({ from_version: SCHEMA17_VERSION, to_version: CURRENT_SCHEMA_VERSION });
    } finally {
      manager.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("rolls back the whole file when a repayment has no corresponding loan", async () => {
    const directory = mkdtempSync(join(tmpdir(), "asset-track-invalid-statement-"));
    const manager = new DatabaseManager(join(directory, "accounting_system.db"));
    const service = new LocalAssetTrackService(manager, directory, "2.4.0");
    try {
      await expect(service.importStatement("", "未匹配.csv", statement(
        "2026-01-01,支出,10,午餐,食堂,,",
        "2026-01-02,收回,50,借款,没有对应的往来人,,"
      ))).rejects.toMatchObject({ code: "statement.debt_match" });
      expect((await service.month("2026-01")).transactions).toHaveLength(0);
      expect(await service.statementFile(1)).toBeNull();
    } finally {
      manager.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("edits and deletes just one imported transaction while preserving the archived statement", async () => {
    const directory = mkdtempSync(join(tmpdir(), "asset-track-single-transaction-"));
    const manager = new DatabaseManager(join(directory, "accounting_system.db"));
    const service = new LocalAssetTrackService(manager, directory, "2.4.0");
    try {
      const month = "2026-01";
      const { workspace } = await service.importStatement(month, "账单.csv", statement(
        "2026-01-01,支出,10,原商品,食堂,,",
        "2026-01-02,支出,20,保留商品,车站,,"
      ));
      const [original, untouched] = workspace.transactions;
      const saved = await service.editTransaction(month, workspace.revision, { action: "save", row: {
        ...original, transaction_date: "2026-01-03", product: "补充说明", amount: 11.25, source_row: null
      } });
      expect(saved.transactions).toEqual([{
        ...original, transaction_date: "2026-01-03", product: "补充说明", amount: 11.25
      }, untouched]);
      await expect(service.editTransaction(month, workspace.revision, { action: "delete", id: untouched.id! }))
        .rejects.toMatchObject({ code: "revision_conflict" });
      const deleted = await service.editTransaction(month, saved.revision, { action: "delete", id: original.id! });
      expect(deleted.transactions).toEqual([untouched]);
      const empty = await service.editTransaction(month, deleted.revision, { action: "delete", id: untouched.id! });
      expect(empty.statement_files).toEqual([{ id: original.import_id, filename: "账单.csv" }]);
      const archive = await service.statementFile(original.import_id!);
      expect(Buffer.from(archive!.content, "base64").toString("utf8")).toContain("原商品");
      const added = await service.editTransaction(month, empty.revision, { action: "save", row: {
        type: "加仓", transaction_date: "2026-01-05", product: "理财投入", counterparty: "平台",
        category: "", amount: 5.12
      } });
      expect(added.transactions).toMatchObject([{ product: "理财投入", counterparty: "平台", account_key: null, amount: 5.12 }]);
      await expect(service.editTransaction(month, added.revision, { action: "save", row: {
        ...added.transactions[0], transaction_date: "2026-02-01"
      } })).rejects.toMatchObject({ code: "transaction.single_date" });
    } finally {
      manager.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("edits a whole project atomically while retaining entry names, tags, and archive links", async () => {
    const directory = mkdtempSync(join(tmpdir(), "asset-track-project-"));
    const manager = new DatabaseManager(join(directory, "accounting_system.db"));
    const service = new LocalAssetTrackService(manager, directory, "2.4.0");
    try {
      const month = "2026-01";
      const { workspace } = await service.importStatement(month, "月账单.csv", statement(
        "2026-01-01,支出,20,午餐,食堂,,",
        "2026-01-02,支出,30,午餐,食堂,,",
        "2026-01-03,支出,25,午餐,咖啡馆,,",
        "2026-01-04,收入,35,午餐,食堂,,"
      ));
      const [first, second, otherParty, income] = workspace.transactions;
      const category = categoryKey("餐饮基础");
      const classified = await service.editTransaction(month, workspace.revision, {
        action: "edit-project", id: first.id!, field: "category", value: category
      });
      expect(classified.transactions.slice(0, 3).map(row => [row.category_key, row.unified_product_name]))
        .toEqual([[category, null], [category, null], [category, null]]);
      const renamed = await service.editTransaction(month, classified.revision, {
        action: "edit-project", id: second.id!, field: "project", value: "工作餐"
      });
      expect(renamed.transactions).toEqual([...[first, second, otherParty].map(row => ({
        ...row, category_key: category, category: "餐饮基础", unified_product_name: "工作餐"
      })), income]);
      await expect(service.editTransaction(month, workspace.revision, {
        action: "edit-project", id: first.id!, field: "project", value: "旧版本改名"
      })).rejects.toMatchObject({ code: "revision_conflict" });
      await expect(service.editTransaction(month, renamed.revision, {
        action: "edit-project", id: first.id!, field: "category", value: categoryKey("工资收入")
      })).rejects.toMatchObject({ code: "transaction.project_category_invalid" });
      const edited = await service.editTransaction(month, renamed.revision, {
        action: "save", row: { ...renamed.transactions[0], product: "蔬菜午餐", amount: 20.5 }
      });
      expect(edited.transactions[0]).toMatchObject({ product: "蔬菜午餐", unified_product_name: "工作餐", import_id: first.import_id, source_row: first.source_row });
      expect(edited.transactions[1]).toEqual(renamed.transactions[1]);
      expect(await service.statementFile(first.import_id!)).not.toBeNull();
    } finally {
      manager.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("previews imported loan dependencies and reverses the settlement month without deleting the earlier source file", async () => {
    const directory = mkdtempSync(join(tmpdir(), "asset-track-imported-deletion-"));
    const manager = new DatabaseManager(join(directory, "accounting_system.db"));
    const service = new LocalAssetTrackService(manager, directory, "2.4.0");
    try {
      const january = "2026-01";
      const february = "2026-02";
      const opening = await service.importStatement(january, "借款.csv", statement(
        "2026-01-08,借入,100,短期周转,朋友,,"
      ));
      const closing = await service.importStatement(february, "还款.csv", statement(
        "2026-02-14,偿还,40,短期周转,朋友,,"
      ));
      const sourceId = opening.workspace.statement_files![0].id;
      const repayment = closing.workspace.debts[0].repayments![0];
      expect(await service.previewMonthDeletion(january)).toMatchObject({ loans: 1, dependent_months: [february] });
      await expect(service.deleteMonth(january, opening.workspace.revision)).rejects.toMatchObject({
        code: "month.debt_dependency"
      });
      const edited = await service.editDebt(february, closing.workspace.revision, closing.workspace.debt_revision, {
        action: "edit-settlement", id: closing.workspace.debts[0].id!, repayment_id: repayment.id,
        date: "2026-02-14", amount: 30
      });
      expect(edited.debts[0].repayments?.[0].import_id).toBe(repayment.import_id);
      expect(edited.debts[0].remaining_amount).toBe(70);
      expect(await service.statementFile(repayment.import_id!)).not.toBeNull();
      const preview = await service.previewMonthDeletion(february);
      expect(preview).toMatchObject({ repayments: 1, affected_loans: 1 });
      await service.deleteMonth(february, preview.revision, preview.debt_impact_revision);
      expect((await service.month(january)).debts[0].remaining_amount).toBe(100);
      expect(await service.statementFile(sourceId)).not.toBeNull();
      expect(await service.statementFile(repayment.import_id!)).toBeNull();
    } finally {
      manager.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("records manual loans and partial settlements by ID and rejects overlapping statement rows", async () => {
    const directory = mkdtempSync(join(tmpdir(), "asset-track-debt-ledger-"));
    const manager = new DatabaseManager(join(directory, "accounting_system.db"));
    const service = new LocalAssetTrackService(manager, directory, "2.4.0");
    try {
      const january = "2026-01";
      const workspace = await service.month(january);
      const opening = await service.editDebt(january, workspace.revision, workspace.debt_revision, {
        action: "save", type: "借入", date: "2026-01-08", amount: 100, counterparty: "朋友", description: ""
      });
      const lent = await service.editDebt(january, opening.revision, opening.debt_revision, {
        action: "save", type: "借出", date: "2026-01-09", amount: 120, counterparty: "朋友", description: "短期周转"
      });
      const borrowedId = lent.debts.find(row => row.amount > 0)!.id!;
      const lentId = lent.debts.find(row => row.amount < 0)!.id!;
      const repaid = await service.editDebt(january, lent.revision, lent.debt_revision, {
        action: "settle", id: borrowedId, date: "2026-01-14", amount: 25.53
      });
      expect(repaid.debts.find(row => row.id === borrowedId)).toMatchObject({
        remaining_amount: 74.47, repayments: [{ date: "2026-01-14", amount: 25.53 }]
      });
      expect(repaid.debts.find(row => row.id === lentId)).toMatchObject({ remaining_amount: 120 });
      expect(repaid.transactions).toEqual([]);
      await expect(service.importStatement(january, "已录过的账单.csv", statement(
        "2026-01-08,借入,100,补充说明,朋友,,",
        "2026-01-14,偿还,25.53,账单里不同的说明,朋友,,"
      ), true)).rejects.toThrow(/第 2、3 行疑似已经入账/u);
      await expect(service.editDebt(january, repaid.revision, repaid.debt_revision, { action: "delete", id: borrowedId }))
        .rejects.toMatchObject({ code: "debt.ledger.has_history" });
      const february = "2026-02";
      const later = await service.month(february);
      const recovered = await service.editDebt(february, later.revision, later.debt_revision, {
        action: "settle", id: lentId, date: "2026-02-02", amount: 120
      });
      expect(recovered.debts.find(row => row.id === lentId)).toMatchObject({
        remaining_amount: 0, is_paid: true, paid_date: "2026-02-02"
      });
      const past = await service.month(january);
      expect(past.debts.find(row => row.id === lentId)).toMatchObject({
        remaining_amount: 120, is_paid: false, has_repayments: true
      });
      await expect(service.editDebt(january, past.revision, past.debt_revision, {
        action: "settle", id: lentId, date: "2026-01-10", amount: 1
      })).rejects.toMatchObject({ code: "debt.ledger.overpayment" });
    } finally {
      manager.close();
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
