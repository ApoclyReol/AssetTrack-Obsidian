import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { DatabaseManager } from "../../src/database/DatabaseManager";
import {
  categoryKey,
  createSchema,
  CURRENT_SCHEMA_VERSION,
  SCHEMA13_VERSION,
  SCHEMA18_VERSION,
  SchemaMigrationError
} from "../../src/database/schema";

function databasePath(): string {
  return join(
    mkdtempSync(join(tmpdir(), "asset-track-schema-")),
    "accounting_system.db"
  );
}

function createDatabase(path: string, legacy = false): DatabaseSync {
  const db = new DatabaseSync(path);
  createSchema(db, legacy ? SCHEMA13_VERSION : CURRENT_SCHEMA_VERSION);
  return db;
}

function downgradeToSchema9(db: DatabaseSync): void {
  db.exec(`
    DROP INDEX idx_auto_rules_match;
    ALTER TABLE category_definitions DROP COLUMN description;
    DROP TABLE auto_rules;
    DROP TABLE operation_logs;
    CREATE TABLE auto_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_type TEXT NOT NULL CHECK(transaction_type IN ('支出','收入')),
      counterparty TEXT NOT NULL DEFAULT '',
      product TEXT NOT NULL DEFAULT '',
      category_key TEXT NOT NULL,
      category TEXT NOT NULL,
      FOREIGN KEY(category_key) REFERENCES category_definitions(category_key)
    );
    CREATE INDEX idx_auto_rules_match
      ON auto_rules(transaction_type, counterparty, product);
    PRAGMA user_version=9;
  `);
}

function createSchema9Database(path: string): DatabaseSync {
  const db = createDatabase(path, true);
  downgradeToSchema9(db);
  return db;
}

function downgradeToSchema10(db: DatabaseSync): void {
  db.exec(`
    DROP INDEX idx_auto_rules_match;
    ALTER TABLE auto_rules RENAME TO auto_rules_schema11;
    CREATE TABLE auto_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_type TEXT NOT NULL CHECK(transaction_type IN ('支出','收入')),
      match_scope TEXT NOT NULL DEFAULT 'product'
        CHECK(match_scope IN ('product','merchant','merchant_product')),
      counterparty TEXT NOT NULL DEFAULT '',
      product TEXT NOT NULL DEFAULT '',
      match_counterparty_key TEXT GENERATED ALWAYS AS (
        CASE
          WHEN match_scope IN ('merchant','merchant_product')
            THEN asset_track_normalize_match_key(counterparty)
          ELSE ''
        END
      ) STORED,
      match_product_key TEXT GENERATED ALWAYS AS (
        CASE
          WHEN match_scope IN ('product','merchant_product')
            THEN asset_track_normalize_match_key(product)
          ELSE ''
        END
      ) STORED,
      rewrite_merchant TEXT NOT NULL DEFAULT '',
      rewrite_product TEXT NOT NULL DEFAULT '',
      category_key TEXT NOT NULL,
      category TEXT NOT NULL,
      CHECK(
        (match_scope='product' AND match_counterparty_key='' AND match_product_key<>'')
        OR (match_scope='merchant' AND match_counterparty_key<>'' AND match_product_key='')
        OR (match_scope='merchant_product' AND match_counterparty_key<>'' AND match_product_key<>'')
      ),
      FOREIGN KEY(category_key) REFERENCES category_definitions(category_key)
    );
    INSERT INTO auto_rules
      (id,transaction_type,match_scope,counterparty,product,
       rewrite_merchant,rewrite_product,category_key,category)
    SELECT id,transaction_type,match_scope,counterparty,product,
           rewrite_merchant,rewrite_product,category_key,category
    FROM auto_rules_schema11
    WHERE transaction_type IN ('支出','收入');
    DROP TABLE auto_rules_schema11;
    CREATE UNIQUE INDEX idx_auto_rules_match
      ON auto_rules(transaction_type, match_scope, match_counterparty_key, match_product_key);
    PRAGMA user_version=10;
  `);
}

function createSchema10Database(path: string): DatabaseSync {
  const db = createDatabase(path, true);
  downgradeToSchema10(db);
  return db;
}

function downgradeToSchema12(db: DatabaseSync): void {
  db.exec(`
    DROP INDEX idx_auto_rules_match;
    ALTER TABLE auto_rules DROP COLUMN rewrite_empty_mode;
    ALTER TABLE auto_rules DROP COLUMN match_amount_min_key;
    ALTER TABLE auto_rules DROP COLUMN match_amount_max_key;
    ALTER TABLE auto_rules DROP COLUMN match_amount_max_exclusive;
    ALTER TABLE auto_rules DROP COLUMN match_amount_min_exclusive;
    ALTER TABLE auto_rules DROP COLUMN match_amount_max_minor;
    ALTER TABLE auto_rules DROP COLUMN match_amount_min_minor;
    ALTER TABLE auto_rules DROP COLUMN match_amount_key;
    ALTER TABLE auto_rules DROP COLUMN match_amount_minor;
    CREATE UNIQUE INDEX idx_auto_rules_match ON auto_rules(transaction_type,match_scope,match_counterparty_key,match_product_key);
    PRAGMA user_version=12;
  `);
}

function createSchema11Database(path: string): DatabaseSync {
  const db = createDatabase(path, true);
  downgradeToSchema12(db);
  db.exec(`
    DROP TABLE transaction_tags;
    DROP TABLE category_attributes;
    DROP TABLE tags;
    DROP TABLE attribute_options;
    DROP TABLE attribute_groups;
    PRAGMA user_version=11;
  `);
  return db;
}

function insertLegacyRule(
  db: DatabaseSync,
  values: {
    transaction_type?: string;
    counterparty?: string;
    product?: string;
    category_key?: string;
    category?: string;
  }
): void {
  db.prepare(`
    INSERT INTO auto_rules
      (transaction_type,counterparty,product,category_key,category)
    VALUES (?,?,?,?,?)
  `).run(
    values.transaction_type ?? "支出",
    values.counterparty ?? "",
    values.product ?? "咖啡",
    values.category_key ?? categoryKey("餐饮基础"),
    values.category ?? "餐饮基础"
  );
}

describe("schema validation", () => {
  it("accepts a complete current database", () => {
    const path = databasePath();
    createDatabase(path).close();
    expect(DatabaseManager.inspect(path)).toMatchObject({
      exists: true,
      valid: true,
      validation: {
        missing_tables: [],
        missing_columns: {},
        invalid_columns: {},
        missing_indexes: [],
        invalid_indexes: [],
        missing_foreign_keys: [],
        foreign_key_violations: 0
      }
    });
    expect(DatabaseManager.inspect(path).validation?.schema_version).toBe(CURRENT_SCHEMA_VERSION);
  });

  it("marks a structurally valid schema 9 database for automatic migration without writing during inspection", () => {
    const path = databasePath();
    const db = createSchema9Database(path);
    db.close();

    expect(DatabaseManager.inspect(path)).toMatchObject({
      exists: true,
      valid: false,
      migration_required: true,
      validation: { schema_version: 9 }
    });
    const unchanged = new DatabaseSync(path, { readOnly: true });
    expect((unchanged.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)
      .toBe(9);
    unchanged.close();
  });

  it("rejects a schema with a required column removed", () => {
    const path = databasePath();
    const db = createDatabase(path);
    db.exec("ALTER TABLE transactions DROP COLUMN counterparty");
    db.close();
    const inspection = DatabaseManager.inspect(path);
    expect(inspection.valid).toBe(false);
    expect(inspection.validation?.missing_columns).toEqual({
      transactions: ["counterparty"]
    });
  });

  it("rejects a schema with a required index removed", () => {
    const path = databasePath();
    const db = createDatabase(path);
    db.exec("DROP INDEX idx_transactions_month");
    db.close();
    const inspection = DatabaseManager.inspect(path);
    expect(inspection.valid).toBe(false);
    expect(inspection.validation?.missing_indexes).toContain(
      "idx_transactions_month"
    );
  });

  it("rejects a schema with a required foreign key removed", () => {
    const path = databasePath();
    const db = createDatabase(path);
    db.exec(`
      DROP INDEX idx_auto_rules_match;
      ALTER TABLE auto_rules RENAME TO auto_rules_old;
      CREATE TABLE auto_rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        transaction_type TEXT NOT NULL,
        counterparty TEXT NOT NULL DEFAULT '',
        product TEXT NOT NULL DEFAULT '',
        category_key TEXT NOT NULL,
        category TEXT NOT NULL
      );
      DROP TABLE auto_rules_old;
      CREATE INDEX idx_auto_rules_match
        ON auto_rules(transaction_type, counterparty, product);
    `);
    db.close();
    const inspection = DatabaseManager.inspect(path);
    expect(inspection.valid).toBe(false);
    expect(inspection.validation?.missing_foreign_keys).toContain(
      "auto_rules.category_key→category_definitions.category_key"
    );
  });

  it("rejects a schema with a required primary key removed", () => {
    const path = databasePath();
    const db = createDatabase(path);
    db.exec(`
      ALTER TABLE month_status RENAME TO month_status_old;
      CREATE TABLE month_status (
        month TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'draft',
        locked_at TEXT,
        updated_at TEXT,
        fixed_assets_initialized INTEGER NOT NULL DEFAULT 0,
        revision INTEGER NOT NULL DEFAULT 0
      );
      INSERT INTO month_status
        (month,status,locked_at,updated_at,fixed_assets_initialized,revision)
      SELECT month,status,locked_at,updated_at,fixed_assets_initialized,revision
      FROM month_status_old;
      DROP TABLE month_status_old;
    `);
    db.close();
    const inspection = DatabaseManager.inspect(path);
    expect(inspection.valid).toBe(false);
    expect(inspection.validation?.invalid_primary_keys).toContain(
      "month_status(month)"
    );
  });

  it("stores one canonical keyword per flow and amount band", () => {
    const db = createDatabase(databasePath());
    const insert = db.prepare("INSERT INTO auto_rules(transaction_type,keyword,category_key) VALUES (?,?,?)");
    const food = categoryKey("餐饮基础");
    insert.run("支出", "咖啡｜商户甲", food);
    expect(() => insert.run("支出", "咖啡｜商户甲", food)).toThrow();
    expect(() => insert.run("支出", "", food)).toThrow();
    expect(db.prepare("SELECT keyword,min_minor,max_minor FROM auto_rules").get())
      .toEqual({ keyword: "咖啡｜商户甲", min_minor: 0, max_minor: Number.MAX_SAFE_INTEGER });
    db.close();
  });

  it("marks a structurally valid schema 10 database for automatic migration without writing during inspection", () => {
    const path = databasePath();
    const db = createSchema10Database(path);
    db.close();

    expect(DatabaseManager.inspect(path)).toMatchObject({
      exists: true,
      valid: false,
      migration_required: true,
      validation: { schema_version: 10 }
    });
    const unchanged = new DatabaseSync(path, { readOnly: true });
    expect((unchanged.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)
      .toBe(10);
    unchanged.close();
  });

  it("blocks schema 10 migration when a rule targets an inactive category", () => {
    const path = databasePath();
    const db = createSchema10Database(path);
    const food = categoryKey("餐饮基础");
    db.prepare("UPDATE category_definitions SET is_active=0 WHERE category_key=?").run(food);
    db.prepare(`
      INSERT INTO auto_rules
        (transaction_type,match_scope,counterparty,product,category_key,category)
      VALUES (?,?,?,?,?,?)
    `).run("支出", "product", "", "咖啡", food, "餐饮基础");
    db.close();

    const manager = new DatabaseManager(path);
    let caught: unknown;
    try {
      manager.open();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(SchemaMigrationError);
    expect((caught as SchemaMigrationError).report.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "invalid_category_reference" })])
    );
    const unchanged = new DatabaseSync(path, { readOnly: true });
    expect((unchanged.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)
      .toBe(10);
    unchanged.close();
  });

  it("reports schema 11 taxonomy impact without changing the legacy file", () => {
    const path = databasePath();
    const db = createSchema11Database(path);
    db.prepare("UPDATE category_definitions SET is_big_ticket=1 WHERE category_key=?")
      .run(categoryKey("大件大额"));
    db.close();

    expect(DatabaseManager.inspect(path)).toMatchObject({
      migration_required: true,
      migration_impact: {
        from_schema: 11,
        category_count: 15,
        transaction_count: 0,
        legacy_necessity_count: 15,
        legacy_pattern_count: 15,
        legacy_big_ticket_count: 1
      }
    });
    const unchanged = new DatabaseSync(path, { readOnly: true });
    expect((unchanged.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)
      .toBe(11);
    expect(unchanged.prepare("SELECT name FROM sqlite_master WHERE name='tags'").get()).toBeUndefined();
    unchanged.close();
  });

  it("supports explicit schema 11 migration choices for preserving or clearing attributes", () => {
    const preservedPath = databasePath();
    createSchema11Database(preservedPath).close();
    const preserveManager = new DatabaseManager(preservedPath);
    const preserveDb = preserveManager.open({ preserveLegacyAttributes: true });
    expect(preserveDb.prepare("SELECT COUNT(*) AS count FROM category_attributes").get()).toMatchObject({ count: 31 });
    expect(preserveDb.prepare("SELECT COUNT(*) AS count FROM tags").get()).toMatchObject({ count: 1 });
    preserveManager.close();

    const clearedPath = databasePath();
    createSchema11Database(clearedPath).close();
    const clearManager = new DatabaseManager(clearedPath);
    const clearDb = clearManager.open({ preserveLegacyAttributes: false });
    expect(clearDb.prepare("SELECT COUNT(*) AS count FROM category_attributes").get()).toMatchObject({ count: 0 });
    expect(clearDb.prepare("SELECT COUNT(*) AS count FROM tags").get()).toMatchObject({ count: 1 });
    expect(clearDb.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: CURRENT_SCHEMA_VERSION });
    clearManager.close();
  });

  it("preserves operation logs while schema 11 is upgraded", () => {
    const path = databasePath();
    const db = createSchema11Database(path);
    db.prepare(`
      INSERT INTO operation_logs
        (operation_id,created_at,actor,operation_type,source_page,selection_json,
         total_count,success_count,skipped_count,failure_count,details_json)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)
    `).run(
      "legacy-operation", "2026-01-31T00:00:00.000Z", "local-user",
      "bulk-edit-product", "记录/流水", "[\"id:1\"]", 1, 1, 0, 0, "{\"product\":\"旧商品\"}"
    );
    db.close();

    const manager = new DatabaseManager(path);
    const migrated = manager.open();
    expect(migrated.prepare(`
      SELECT operation_id,operation_type,selection_json,details_json
      FROM operation_logs
    `).all()).toEqual([{
      operation_id: "legacy-operation",
      operation_type: "bulk-edit-product",
      selection_json: "[\"id:1\"]",
      details_json: "{\"product\":\"旧商品\"}"
    }]);
    manager.close();
  });

  it("migrates schema 10 to current and allows paid-on-behalf rules", () => {
    const path = databasePath();
    const db = createSchema10Database(path);
    const food = categoryKey("餐饮基础");
    db.close();

    const manager = new DatabaseManager(path);
    const migrated = manager.open();
    expect(manager.validate(true).valid).toBe(true);
    expect((migrated.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)
      .toBe(CURRENT_SCHEMA_VERSION);
    expect(() => migrated.prepare("INSERT INTO auto_rules(transaction_type,keyword,category_key) VALUES ('代付','aa 回款',?)")
      .run(food)).not.toThrow();
    const backups = readdirSync(join(dirname(path), "backups"))
      .filter((name) => name.startsWith(`before-schema${CURRENT_SCHEMA_VERSION}-`) && name.endsWith(".db"));
    expect(backups).toHaveLength(1);
    const protection = new DatabaseSync(join(dirname(path), "backups", backups[0]), {
      readOnly: true
    });
    expect((protection.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)
      .toBe(10);
    protection.close();
    manager.close();
  });

  it("migrates schema 9 to current and retains a validated protection backup", () => {
    const path = databasePath();
    const db = createSchema9Database(path);
    insertLegacyRule(db, { product: "  Coffee   Beans " });
    insertLegacyRule(db, { counterparty: "商户甲", product: "" });
    insertLegacyRule(db, { counterparty: "商户甲", product: "咖啡" });
    const food = categoryKey("餐饮基础");
    db.prepare(`
      INSERT INTO transactions
        (month,transaction_date,type,category_key,category,counterparty,product,amount)
      VALUES (?,?,?,?,?,?,?,?)
    `).run("2026-01", "2026-01-03", "支出", food, "餐饮基础", "商户甲", "午餐", 25.5);
    db.prepare(
      "INSERT INTO cash_account_balances(month,account_key,balance) VALUES (?,?,?)"
    ).run("2026-01", "cash-default", 1000);
    db.prepare(
      "INSERT INTO investment_account_balances(month,account_key,principal,market_value,cash_balance) VALUES (?,?,?,?,?)"
    ).run("2026-01", "investment-default", 200, 210, 5);
    db.prepare(`
      INSERT INTO fixed_assets
        (month,asset_key,asset_name,category,purchase_date,purchase_price,status,note)
      VALUES (?,?,?,?,?,?,?,?)
    `).run("2026-01", "phone", "手机", "电子设备", "2026-01-02", 3000, "在用", "旧设备");
    db.prepare(`
      INSERT INTO debt_manager
        (description,counterparty,amount,start_date,is_paid,paid_date)
      VALUES (?,?,?,?,?,?)
    `).run("借款", "朋友", 500, "2026-01-01", 0, null);
    db.prepare(`
      INSERT INTO month_status
        (month,status,locked_at,updated_at,fixed_assets_initialized,revision)
      VALUES (?,?,?,?,?,?)
    `).run("2026-01", "saved", null, "2026-01-31T00:00:00.000Z", 1, 4);
    db.close();

    const manager = new DatabaseManager(path);
    const migrated = manager.open();
    expect(manager.validate(true).valid).toBe(true);
    expect((migrated.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)
      .toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.prepare(
      "SELECT description FROM category_definitions WHERE category_key=?"
    ).get(categoryKey("餐饮基础"))).toMatchObject({ description: "" });
    expect(migrated.prepare("SELECT id,keyword FROM auto_rules ORDER BY id").all()).toEqual([
      { id: 1, keyword: "coffee beans" },
      { id: 2, keyword: "商户甲" },
      { id: 3, keyword: '商品:"咖啡" AND 交易对方:"商户甲"' }
    ]);
    expect(migrated.prepare(`
      SELECT month,transaction_date,type,category_key,category,counterparty,product,amount
      FROM transactions
    `).all()).toEqual([{
      month: "2026-01",
      transaction_date: "2026-01-03",
      type: "支出",
      category_key: food,
      category: "餐饮基础",
      counterparty: "商户甲",
      product: "午餐",
      amount: 25.5
    }]);
    expect(migrated.prepare(
      "SELECT month,account_key,balance FROM cash_account_balances"
    ).all()).toEqual([{ month: "2026-01", account_key: "cash-default", balance: 1000 }]);
    expect(migrated.prepare(
      "SELECT month,account_key,principal,market_value,cash_balance FROM investment_account_balances"
    ).all()).toEqual([{
      month: "2026-01",
      account_key: "investment-default",
      principal: 200,
      market_value: 210,
      cash_balance: 5
    }]);
    expect(migrated.prepare(
      "SELECT month,asset_key,asset_name,category,purchase_date,purchase_price,status,note FROM fixed_assets"
    ).all()).toEqual([{
      month: "2026-01",
      asset_key: "phone",
      asset_name: "手机",
      category: "电子设备",
      purchase_date: "2026-01-02",
      purchase_price: 3000,
      status: "在用",
      note: "旧设备"
    }]);
    expect(migrated.prepare(
      "SELECT description,counterparty,amount,start_date,is_paid,paid_date FROM debt_manager"
    ).all()).toEqual([{
      description: "借款",
      counterparty: "朋友",
      amount: 500,
      start_date: "2026-01-01",
      is_paid: 0,
      paid_date: null
    }]);
    expect(migrated.prepare(
      "SELECT month,status,locked_at,updated_at,fixed_assets_initialized,revision FROM month_status"
    ).all()).toEqual([{
      month: "2026-01",
      status: "saved",
      locked_at: null,
      updated_at: "2026-01-31T00:00:00.000Z",
      fixed_assets_initialized: 1,
      revision: 4
    }]);
    const backups = readdirSync(join(dirname(path), "backups"))
      .filter((name) => name.startsWith(`before-schema${CURRENT_SCHEMA_VERSION}-`) && name.endsWith(".db"));
    expect(backups).toHaveLength(1);
    const protection = new DatabaseSync(join(dirname(path), "backups", backups[0]), {
      readOnly: true
    });
    expect((protection.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)
      .toBe(9);
    expect(protection.prepare("PRAGMA integrity_check").get()).toMatchObject({
      integrity_check: "ok"
    });
    protection.close();
    manager.close();
  });

  it.each([
    {
      name: "an ambiguous rule",
      rules: [{ product: "   ", counterparty: "\t" }],
      code: "ambiguous_rule_scope" as const
    },
    {
      name: "duplicate normalized rules",
      rules: [{ product: "Coffee" }, { product: "  coffee  " }],
      code: "duplicate_rule" as const
    }
  ])("reports and rolls back when migration contains $name", ({ rules, code }) => {
    const path = databasePath();
    const db = createSchema9Database(path);
    rules.forEach((rule) => insertLegacyRule(db, rule));
    db.close();

    const manager = new DatabaseManager(path);
    let caught: unknown;
    try {
      manager.open();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(SchemaMigrationError);
    expect((caught as SchemaMigrationError).report.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code })])
    );
    const unchanged = new DatabaseSync(path, { readOnly: true });
    expect((unchanged.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)
      .toBe(9);
    expect((unchanged.prepare("PRAGMA table_info(category_definitions)").all() as Array<{ name: string }>)
      .some((column) => column.name === "description")).toBe(false);
    expect((unchanged.prepare("PRAGMA table_info(auto_rules)").all() as Array<{ name: string }>)
      .some((column) => column.name === "match_scope")).toBe(false);
    unchanged.close();
  });

  it("blocks migration when a legacy rule targets an inactive category", () => {
    const path = databasePath();
    const db = createSchema9Database(path);
    const food = categoryKey("餐饮基础");
    db.prepare("UPDATE category_definitions SET is_active=0 WHERE category_key=?").run(food);
    insertLegacyRule(db, { category_key: food });
    db.close();

    const manager = new DatabaseManager(path);
    expect(() => manager.open()).toThrow(SchemaMigrationError);
    manager.close();
    const unchanged = new DatabaseSync(path, { readOnly: true });
    expect((unchanged.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)
      .toBe(9);
    unchanged.close();
  });

  it("blocks schema 9 migration when multiple investment accounts make legacy flows ambiguous", () => {
    const path = databasePath();
    const db = createSchema9Database(path);
    db.exec(`
      INSERT INTO account_definitions
        (account_key,name,account_type,is_active,sort_order)
      VALUES ('investment-b','第二理财账户','investment',1,2);
      INSERT INTO transactions
        (month,transaction_date,type,category_key,category,counterparty,product,amount)
      VALUES ('2026-01','2026-01-01','加仓','${categoryKey("餐饮基础")}','餐饮基础','理财','转入',100);
    `);
    db.close();

    const manager = new DatabaseManager(path);
    let caught: unknown;
    try {
      manager.open();
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(SchemaMigrationError);
    expect((caught as SchemaMigrationError).report.issues).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "ambiguous_investment_account" })])
    );
    const unchanged = new DatabaseSync(path, { readOnly: true });
    expect((unchanged.prepare("PRAGMA user_version").get() as { user_version: number }).user_version)
      .toBe(9);
    unchanged.close();
  });
});

describe("schema 13 amount migration", () => {
  it("migrates a real schema 12 with null amounts and preserves rule identities", () => {
    const path = databasePath(); const db = createDatabase(path, true);
    db.prepare("INSERT INTO auto_rules(transaction_type,match_scope,counterparty,product,category_key,category) VALUES ('支出','merchant','平台','',?,'订阅服务')").run(categoryKey("订阅服务"));
    downgradeToSchema12(db);
    db.close();
    expect(DatabaseManager.inspect(path)).toMatchObject({ migration_required: true, valid: false });
    const manager = new DatabaseManager(path); const migrated = manager.open();
    expect(manager.validate(true).valid).toBe(true);
    expect(manager.lastMigrationReport).toMatchObject({ from_version: 12, to_version: CURRENT_SCHEMA_VERSION });
    expect(migrated.prepare("SELECT id,keyword,min_minor,max_minor FROM auto_rules").get())
      .toEqual({ id: 1, keyword: "平台", min_minor: 0, max_minor: Number.MAX_SAFE_INTEGER });
    expect(() => migrated.exec("UPDATE auto_rules SET min_minor=-1")).toThrow();
    expect(() => migrated.exec("UPDATE auto_rules SET max_minor=-1")).toThrow();
    expect(readdirSync(join(dirname(path), "backups")).some((name) => name.startsWith(`before-schema${CURRENT_SCHEMA_VERSION}-`))).toBe(true);
    manager.close();
  });

  it("rolls back an upgrade with broken references and retains the schema 12 protection backup", () => {
    const path = databasePath(); const db = createDatabase(path, true);
    downgradeToSchema12(db);
    db.exec("PRAGMA foreign_keys=OFF");
    db.prepare("INSERT INTO auto_rules(transaction_type,match_scope,product,category_key,category) VALUES ('支出','product','孤立规则','missing-category','缺失分类')").run();
    const before = db.prepare("SELECT * FROM auto_rules").all();
    db.close();

    const manager = new DatabaseManager(path);
    expect(() => manager.open()).toThrow("database.migration_validation_failed");
    expect(manager.isOpen).toBe(false);
    const snapshots = readdirSync(join(dirname(path), "backups"));
    expect(snapshots).toHaveLength(1);
    for (const copyPath of [path, join(dirname(path), "backups", snapshots[0])]) {
      const copy = new DatabaseSync(copyPath, { readOnly: true });
      expect(copy.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 12 });
      expect(copy.prepare("SELECT * FROM auto_rules").all()).toEqual(before);
      expect((copy.prepare("PRAGMA table_xinfo(auto_rules)").all() as Array<{ name: string }>).map((column) => column.name))
        .not.toContain("match_amount_minor");
      copy.close();
    }
    expect(existsSync(`${path}-wal`)).toBe(false);
  });
});

describe("schema 14 range migration", () => {
  it("recognizes full unpublished schema 15 and preserves all rule settings when normalizing to current", () => {
    const path = databasePath(); const db = createDatabase(path, true);
    db.prepare("INSERT INTO auto_rules(transaction_type,match_scope,product,category_key,category,match_amount_min_minor,match_amount_max_minor,match_amount_min_exclusive,rewrite_product,rewrite_empty_mode) VALUES ('支出','product','会员',?,'订阅服务',200,5000,1,'月费','clear')").run(categoryKey("订阅服务"));
    db.exec("PRAGMA user_version=15"); db.close();
    const unchanged = readFileSync(path);
    expect(DatabaseManager.inspect(path)).toMatchObject({ migration_required: true, validation: { schema_version: 15 } });
    expect(readFileSync(path)).toEqual(unchanged);
    const manager = new DatabaseManager(path); const normalized = manager.open();
    expect(manager.validate(true)).toMatchObject({ valid: true, schema_version: CURRENT_SCHEMA_VERSION });
    expect(manager.lastMigrationReport).toMatchObject({ from_version: 15, to_version: CURRENT_SCHEMA_VERSION });
    expect(normalized.prepare("SELECT keyword,min_minor,max_minor,unified_product_name FROM auto_rules").get())
      .toEqual({ keyword: "会员", min_minor: 201, max_minor: 5000, unified_product_name: "月费" });
    manager.close();
    const snapshots = readdirSync(join(dirname(path), "backups"));
    expect(snapshots).toHaveLength(1);
    expect(DatabaseManager.inspect(path)).toMatchObject({ valid: true, migration_required: false });
    manager.open(); manager.close();
    expect(readdirSync(join(dirname(path), "backups"))).toEqual(snapshots);
  });
  it("rejects incomplete current-schema layouts instead of treating them as an exact-only development database", () => {
    const path = databasePath(); const db = createDatabase(path);
    db.exec("DROP INDEX idx_auto_rules_match; ALTER TABLE auto_rules DROP COLUMN unified_product_name;"); db.close();
    const before = readFileSync(path);
    expect(DatabaseManager.inspect(path)).toMatchObject({ valid: false, migration_required: false });
    const manager = new DatabaseManager(path);
    expect(() => manager.open()).toThrow();
    expect(readFileSync(path)).toEqual(before);
    expect(existsSync(join(dirname(path), "backups"))).toBe(false);
  });
  it("normalizes unpublished schema 14 to current schema with preserved rewrite behavior and a safety snapshot", () => {
    const path = databasePath(); const db = createDatabase(path, true);
    db.prepare("INSERT INTO auto_rules(transaction_type,match_scope,product,category_key,category,match_amount_min_minor,match_amount_max_minor) VALUES ('支出','product','会员',?,'订阅服务',200,5000)").run(categoryKey("订阅服务"));
    db.exec("ALTER TABLE auto_rules DROP COLUMN rewrite_empty_mode; PRAGMA user_version=14;"); db.close();
    expect(DatabaseManager.inspect(path)).toMatchObject({ valid: false, migration_required: true, validation: { schema_version: 14 } });
    const unchanged = new DatabaseSync(path, { readOnly: true });
    expect(unchanged.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 14 }); unchanged.close();
    const manager = new DatabaseManager(path); const migrated = manager.open();
    expect(manager.validate(true).valid).toBe(true);
    expect(migrated.prepare("SELECT id,keyword,min_minor,max_minor FROM auto_rules").get())
      .toEqual({ id: 1, keyword: "会员", min_minor: 200, max_minor: 5000 });
    const snapshot = readdirSync(join(dirname(path), "backups")).find((name) => name.startsWith(`before-schema${CURRENT_SCHEMA_VERSION}-`));
    const protection = new DatabaseSync(join(dirname(path), "backups", snapshot!), { readOnly: true });
    expect(protection.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 14 });
    protection.close(); manager.close();
  });
  it("inspects a genuine schema 13 without writing, then preserves exact, zero and unrestricted rules", () => {
    const path = databasePath();
    const db = createDatabase(path, true);
    const insert = db.prepare("INSERT INTO auto_rules(transaction_type,match_scope,counterparty,product,category_key,category,match_amount_minor) VALUES ('支出','merchant','平台','',?,'订阅服务',?)");
    [null, 0, 1990].forEach((amount) => insert.run(categoryKey("订阅服务"), amount));
    db.exec(`DROP INDEX idx_auto_rules_match;
      ALTER TABLE auto_rules DROP COLUMN rewrite_empty_mode;
    ALTER TABLE auto_rules DROP COLUMN match_amount_min_key;
      ALTER TABLE auto_rules DROP COLUMN match_amount_max_key;
      ALTER TABLE auto_rules DROP COLUMN match_amount_max_exclusive;
      ALTER TABLE auto_rules DROP COLUMN match_amount_min_exclusive;
      ALTER TABLE auto_rules DROP COLUMN match_amount_max_minor;
      ALTER TABLE auto_rules DROP COLUMN match_amount_min_minor;
      CREATE UNIQUE INDEX idx_auto_rules_match ON auto_rules(transaction_type,match_scope,match_counterparty_key,match_product_key,match_amount_key);
      PRAGMA user_version=13;`);
    db.close();
    expect(DatabaseManager.inspect(path)).toMatchObject({ migration_required: true, valid: false, validation: { schema_version: 13 } });
    const unchanged = new DatabaseSync(path, { readOnly: true });
    expect(unchanged.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 13 });
    unchanged.close();
    const manager = new DatabaseManager(path);
    const migrated = manager.open();
    expect(manager.validate(true).valid).toBe(true);
    expect(migrated.prepare("SELECT id,min_minor,max_minor FROM auto_rules ORDER BY id").all()).toEqual([
      { id: 1, min_minor: 0, max_minor: Number.MAX_SAFE_INTEGER },
      { id: 2, min_minor: 0, max_minor: 0 },
      { id: 3, min_minor: 1990, max_minor: 1990 }
    ]);
    const backupName = readdirSync(join(dirname(path), "backups")).find((name) => name.startsWith(`before-schema${CURRENT_SCHEMA_VERSION}-`));
    expect(backupName).toBeTruthy();
    const protection = new DatabaseSync(join(dirname(path), "backups", backupName!), { readOnly: true });
    expect(protection.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 13 });
    expect(protection.prepare("SELECT COUNT(*) AS count FROM auto_rules").get()).toMatchObject({ count: 3 });
    protection.close(); manager.close();
  });

  it("migrates schema 18 by removing legacy category columns without losing data or audit history", () => {
    const path = databasePath();
    const db = new DatabaseSync(path);
    createSchema(db, SCHEMA18_VERSION);
    const category = categoryKey("餐饮基础");
    const attributesBefore = db.prepare("SELECT category_key,attribute_key FROM category_attributes ORDER BY category_key,attribute_key").all();
    db.prepare(`INSERT INTO transactions
      (month,transaction_date,type,category_key,category,counterparty,product,amount,unified_product_name)
      VALUES ('2026-01','2026-01-02','支出',?,'餐饮基础','旧商户','旧商品',12.5,'项目甲')`).run(category);
    db.prepare(`INSERT INTO auto_rules
      (transaction_type,keyword,category_key,unified_product_name,min_minor,max_minor)
      VALUES ('支出','旧商品',?,'项目甲',0,9007199254740991)`).run(category);
    db.prepare(`INSERT INTO operation_logs
      (operation_id,created_at,actor,operation_type,source_page,selection_json,
       total_count,success_count,skipped_count,failure_count,details_json)
      VALUES ('legacy-merge','2026-01-03T00:00:00.000Z','local-user','merge-transactions',
       '记录/流水','[]',2,1,0,0,'{}')`).run();
    db.close();

    expect(DatabaseManager.inspect(path)).toMatchObject({
      valid: false,
      migration_required: true,
      validation: { schema_version: SCHEMA18_VERSION }
    });
    const manager = new DatabaseManager(path);
    const migrated = manager.open();
    const categoryColumns = (migrated.prepare("PRAGMA table_xinfo(category_definitions)").all() as Array<{ name: string }>).map((column) => column.name);
    expect(categoryColumns).not.toEqual(expect.arrayContaining(["necessity", "pattern", "is_big_ticket"]));
    expect(migrated.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: CURRENT_SCHEMA_VERSION });
    expect(migrated.prepare("SELECT product,unified_product_name,amount FROM transactions").get())
      .toEqual({ product: "旧商品", unified_product_name: "项目甲", amount: 12.5 });
    expect(migrated.prepare("SELECT keyword,unified_product_name FROM auto_rules").get())
      .toEqual({ keyword: "旧商品", unified_product_name: "项目甲" });
    expect(migrated.prepare("SELECT operation_type FROM operation_logs").get())
      .toEqual({ operation_type: "merge-transactions" });
    expect(migrated.prepare("SELECT category_key,attribute_key FROM category_attributes ORDER BY category_key,attribute_key").all())
      .toEqual(attributesBefore);
    expect(manager.validate(true)).toMatchObject({ valid: true, schema_version: CURRENT_SCHEMA_VERSION });
    expect(manager.lastMigrationReport).toMatchObject({ from_version: SCHEMA18_VERSION, to_version: CURRENT_SCHEMA_VERSION });

    const snapshotName = readdirSync(join(dirname(path), "backups"))
      .find((name) => name.startsWith(`before-schema${CURRENT_SCHEMA_VERSION}-`) && name.endsWith(".db"));
    expect(snapshotName).toBeTruthy();
    const snapshot = new DatabaseSync(join(dirname(path), "backups", snapshotName!), { readOnly: true });
    expect(snapshot.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: SCHEMA18_VERSION });
    expect(snapshot.prepare("SELECT necessity,pattern,is_big_ticket FROM category_definitions WHERE category_key=?").get(category))
      .toMatchObject({ necessity: "必要", pattern: "日常", is_big_ticket: 0 });
    snapshot.close();
    manager.close();
  });
});
