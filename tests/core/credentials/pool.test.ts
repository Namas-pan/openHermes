import { describe, it, expect, beforeEach } from "vitest";
import { CredentialPool } from "../../../src/core/credentials/pool.js";
import type { PooledCredential } from "../../../src/core/credentials/types.js";

function makeCredential(id: string, priority = 0): Omit<PooledCredential, "status" | "lastStatusAt" | "requestCount"> {
  return {
    id,
    provider: "openai",
    label: `Test ${id}`,
    authType: "api_key",
    priority,
    source: "test",
    accessToken: `key-${id}`,
  };
}

describe("CredentialPool", () => {
  let pool: CredentialPool;

  beforeEach(() => {
    pool = new CredentialPool({ strategy: "fill_first" });
  });

  // ── Basic CRUD ──

  it("adds and retrieves credentials", () => {
    pool.add(makeCredential("k1", 1));
    expect(pool.size).toBe(1);
    expect(pool.get("k1")).toBeDefined();
    expect(pool.get("k1")!.accessToken).toBe("key-k1");
  });

  it("removes credentials", () => {
    pool.add(makeCredential("k1"));
    expect(pool.remove("k1")).toBe(true);
    expect(pool.size).toBe(0);
    expect(pool.get("k1")).toBeUndefined();
  });

  // ── Fill-first strategy ──

  it("selects highest priority (lowest number) with fill_first", () => {
    pool.add(makeCredential("k1", 2));
    pool.add(makeCredential("k2", 1));
    pool.add(makeCredential("k3", 3));

    const selected = pool.select();
    expect(selected!.id).toBe("k2");
  });

  // ── Round-robin strategy ──

  it("rotates through credentials with round_robin", () => {
    const rrPool = new CredentialPool({ strategy: "round_robin" });
    rrPool.add(makeCredential("k1", 1));
    rrPool.add(makeCredential("k2", 2));
    rrPool.add(makeCredential("k3", 3));

    // First add sets currentId=k1, so first select skips to k2
    const first = rrPool.select()!;
    const second = rrPool.select()!;
    const third = rrPool.select()!;

    expect(first.id).toBe("k2");
    expect(second.id).toBe("k3");
    expect(third.id).toBe("k1");
  });

  // ── Least-used strategy ──

  it("selects least-used credential", () => {
    const luPool = new CredentialPool({ strategy: "least_used" });
    luPool.add(makeCredential("k1", 1));
    luPool.add(makeCredential("k2", 2));

    // Both start at 0 uses → picks k1 (lower priority number)
    luPool.select(); // k1 (both 0, priority tiebreaker)
    expect(luPool.get("k1")!.requestCount).toBe(1);

    // k2 has 0 uses, k1 has 1 → picks k2
    luPool.select(); // k2 (fewer uses)
    expect(luPool.get("k2")!.requestCount).toBe(1);

    // Both at 1 use → picks k1 (priority tiebreaker)
    const selected = luPool.select();
    expect(selected!.id).toBe("k1");
  });

  // ── Health tracking ──

  it("marks credential as exhausted and rotates", () => {
    pool.add(makeCredential("k1", 1));
    pool.add(makeCredential("k2", 2));

    pool.select(); // selects k1
    const next = pool.markExhaustedAndRotate(429, "rate_limit", "Too many requests");

    expect(next!.id).toBe("k2");
    expect(pool.get("k1")!.status).toBe("exhausted");
  });

  it("returns null when all credentials are exhausted", () => {
    pool.add(makeCredential("k1", 1));
    pool.select();
    const next = pool.markExhaustedAndRotate(429);
    expect(next).toBeNull();
  });

  it("recovers exhausted credential after cooldown", () => {
    pool.add(makeCredential("k1", 1));
    pool.select();

    // Mark with very short reset time (already passed)
    pool.markExhaustedAndRotate(429, "rate_limit", "rl", Date.now() - 1000);

    // Should recover
    const recovered = pool.select();
    expect(recovered).not.toBeNull();
    expect(recovered!.id).toBe("k1");
    expect(recovered!.status).toBe("ok");
  });

  // ── Lease mechanism ──

  it("acquires and releases leases", () => {
    pool.add(makeCredential("k1", 1));
    pool.add(makeCredential("k2", 2));

    const lease1 = pool.acquireLease();
    expect(lease1).not.toBeNull();

    const lease2 = pool.acquireLease();
    expect(lease2).not.toBeNull();

    // Both should be leased
    pool.releaseLease(lease1!.id);
    pool.releaseLease(lease2!.id);
  });

  // ── Edge cases ──

  it("returns null when selecting from empty pool", () => {
    expect(pool.select()).toBeNull();
  });

  it("tracks request count", () => {
    pool.add(makeCredential("k1", 1));
    pool.select();
    pool.select();
    expect(pool.get("k1")!.requestCount).toBe(2);
  });
});
