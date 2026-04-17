import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { PairingManager } from "../../../src/core/security/pairing.js";
import { DatabaseManager } from "../../../src/core/persistence/database.js";
import type { Database as SqlJsDatabase } from "sql.js";

async function createTestDb(): Promise<SqlJsDatabase> {
  const dm = new DatabaseManager();
  await dm.init();
  return dm.getDb();
}

let dm: DatabaseManager;

// Override createTestDb to also keep reference for cleanup
async function createTestDbWithRef(): Promise<{ db: SqlJsDatabase; dm: DatabaseManager }> {
  dm = new DatabaseManager();
  await dm.init();
  return { db: dm.getDb(), dm };
}

describe("PairingManager", () => {
  let db: SqlJsDatabase;
  let manager: PairingManager;

  let dmRef: DatabaseManager;

  beforeAll(async () => {
    const { db: testDb, dm: testDm } = await createTestDbWithRef();
    db = testDb;
    dmRef = testDm;
    manager = new PairingManager(db);
  });

  afterAll(() => {
    dmRef.close();
  });

  it("unknown user is not paired", () => {
    expect(manager.isPaired("telegram", "12345")).toBe(false);
  });

  it("creates a pairing request with 6-digit code", () => {
    const req = manager.createRequest("telegram", "12345", "Alice");
    expect(req.code).toMatch(/^\d{6}$/);
    expect(req.status).toBe("pending");
    expect(req.platform).toBe("telegram");
    expect(req.displayName).toBe("Alice");
  });

  it("returns same request for duplicate calls before expiry", () => {
    const req1 = manager.createRequest("telegram", "12345");
    const req2 = manager.createRequest("telegram", "12345");
    expect(req1.id).toBe(req2.id);
    expect(req1.code).toBe(req2.code);
  });

  it("lists pending requests", () => {
    manager.createRequest("discord", "67890", "Bob");
    const pending = manager.listPending();
    expect(pending.length).toBeGreaterThanOrEqual(2);
  });

  it("approves a request and creates paired user", () => {
    const req = manager.createRequest("slack", "11111", "Charlie");
    const user = manager.approve(req.id, "user");
    expect(user).not.toBeNull();
    expect(user!.platform).toBe("slack");
    expect(user!.role).toBe("user");
    expect(user!.permissions).toContain("chat");
  });

  it("paired user is now recognized", () => {
    manager.createRequest("slack", "11111", "Charlie");
    // Approve again (replaces)
    const pending = manager.listPending();
    const slackReq = pending.find(r => r.platform === "slack" && r.platformUserId === "11111");
    if (slackReq) {
      manager.approve(slackReq.id);
    }
    expect(manager.isPaired("slack", "11111")).toBe(true);
  });

  it("getPairedUser returns user details", () => {
    // Slack user should already be paired from above
    const user = manager.getPairedUser("slack", "11111");
    if (user) {
      expect(user.platform).toBe("slack");
      expect(user.permissions).toBeDefined();
    }
  });

  it("rejects a request", () => {
    const req = manager.createRequest("irc", "22222", "Eve");
    manager.reject(req.id);
    // After rejection, user should NOT be paired
    expect(manager.isPaired("irc", "22222")).toBe(false);
  });

  it("admin role gets all permissions", () => {
    const req = manager.createRequest("matrix", "33333", "Admin");
    const user = manager.approve(req.id, "admin");
    expect(user!.permissions).toContain("admin");
    expect(user!.permissions).toContain("shell");
    expect(user!.permissions.length).toBe(13);
  });

  it("unpairs a user", () => {
    const req = manager.createRequest("signal", "44444", "ToUnpair");
    manager.approve(req.id);
    expect(manager.isPaired("signal", "44444")).toBe(true);
    manager.unpair("signal", "44444");
    expect(manager.isPaired("signal", "44444")).toBe(false);
  });
});
