import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { DatabaseManager } from "../../../src/core/persistence/database.js";

describe("DatabaseManager", () => {
  let db: DatabaseManager;

  beforeAll(async () => {
    DatabaseManager.resetInstance();
    db = DatabaseManager.getInstance();
    await db.init(); // in-memory
  });

  afterAll(() => {
    db.close();
    DatabaseManager.resetInstance();
  });

  it("initializes with schema version 4", () => {
    expect(db.getVersion()).toBe(4);
  });

  it("has all required tables", () => {
    const tables = [
      "sessions", "messages", "budgets", "budget_records", "audit_log",
      "shared_knowledge", "memory_entries", "todo_items",
      "skill_versions", "pairing_requests", "approval_requests",
      "approval_rules", "paired_users", "schema_version",
    ];
    for (const t of tables) {
      expect(db.tableExists(t)).toBe(true);
    }
  });

  it("supports transactions", () => {
    const result = db.transaction(() => {
      db.getDb().run("INSERT INTO memory_entries (id, category, key, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", [
        "mem_1", "test", "k1", "hello", Date.now(), Date.now(),
      ]);
      return "ok";
    });
    expect(result).toBe("ok");

    const stmt = db.getDb().prepare("SELECT content FROM memory_entries WHERE id = ?");
    stmt.bind(["mem_1"]);
    expect(stmt.step()).toBe(true);
    const row = stmt.getAsObject() as Record<string, unknown>;
    expect(row.content).toBe("hello");
    stmt.free();
  });

  it("rolls back on error", () => {
    try {
      db.transaction(() => {
        db.getDb().run("INSERT INTO memory_entries (id, category, key, content, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)", [
          "mem_rollback", "test", "k2", "should not exist", Date.now(), Date.now(),
        ]);
        throw new Error("force rollback");
      });
    } catch { /* expected */ }

    const stmt = db.getDb().prepare("SELECT id FROM memory_entries WHERE id = ?");
    stmt.bind(["mem_rollback"]);
    expect(stmt.step()).toBe(false);
    stmt.free();
  });

  it("getVersion returns number", () => {
    const v = db.getVersion();
    expect(typeof v).toBe("number");
    expect(v).toBeGreaterThanOrEqual(4);
  });
});
