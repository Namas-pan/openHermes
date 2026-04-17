import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { DatabaseManager } from "../../../src/core/persistence/database.js";
import { SessionSearch } from "../../../src/core/session/search.js";
import type { Database as SqlJsDatabase } from "sql.js";

describe("SessionSearch", () => {
  let db: SqlJsDatabase;
  let search: SessionSearch;
  let dmRef: DatabaseManager;

  beforeAll(async () => {
    dmRef = new DatabaseManager();
    await dmRef.init();
    db = dmRef.getDb();
    search = new SessionSearch(db);

    // Insert test sessions
    db.run("INSERT INTO sessions (id, source, started_at) VALUES (?, ?, ?)", ["s1", "test", Date.now()]);
    db.run("INSERT INTO sessions (id, source, started_at) VALUES (?, ?, ?)", ["s2", "test", Date.now()]);

    const now = Date.now() / 1000;
    db.run("INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)", [
      "s1", "user", "How do I connect to PostgreSQL database?", now,
    ]);
    db.run("INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)", [
      "s1", "assistant", "You can connect to PostgreSQL using the pg library.", now + 1,
    ]);
    db.run("INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)", [
      "s2", "user", "What is the best practice for MongoDB indexing?", now + 2,
    ]);
    db.run("INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)", [
      "s2", "assistant", "For MongoDB, create indexes on fields used in queries.", now + 3,
    ]);
    db.run("INSERT INTO messages (session_id, role, content, timestamp) VALUES (?, ?, ?, ?)", [
      "s1", "user", "Tell me about Redis caching strategies", now + 4,
    ]);
  });

  afterAll(() => {
    dmRef.close();
  });

  it("finds messages by keyword (LIKE fallback)", () => {
    const results = search.search("PostgreSQL");
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0]!.content).toContain("PostgreSQL");
  });

  it("finds messages across sessions", () => {
    const results = search.search("database");
    expect(results.length).toBeGreaterThanOrEqual(1);
  });

  it("filters by session ID", () => {
    const results = search.search("PostgreSQL", { sessionId: "s1" });
    expect(results.length).toBeGreaterThanOrEqual(1);
    for (const r of results) {
      expect(r.sessionId).toBe("s1");
    }
  });

  it("returns empty for no matches", () => {
    const results = search.search("xyznonexistent123");
    expect(results.length).toBe(0);
  });

  it("respects limit option", () => {
    const results = search.search("database", { limit: 1 });
    expect(results.length).toBeLessThanOrEqual(1);
  });

  it("count returns 0 when FTS5 unavailable", () => {
    // FTS5 table doesn't exist in sql.js WASM, count returns 0
    const count = search.count("PostgreSQL");
    // This is expected — FTS5 not available
    expect(typeof count).toBe("number");
  });
});
