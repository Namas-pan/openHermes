import { describe, it, expect } from "vitest";
import { AgentWorkerPool } from "../../src/agent/worker-pool.js";

describe("AgentWorkerPool", () => {
  it("creates with default maxWorkers", () => {
    const pool = new AgentWorkerPool();
    expect(pool.size).toBe(0);
  });

  it("creates with custom maxWorkers", () => {
    const pool = new AgentWorkerPool(3);
    expect(pool.size).toBe(0);
  });

  it("list returns empty when no workers", () => {
    const pool = new AgentWorkerPool();
    expect(pool.list()).toEqual([]);
  });

  it("cleanup returns 0 when empty", () => {
    const pool = new AgentWorkerPool();
    expect(pool.cleanup()).toBe(0);
  });

  it("killAll on empty pool does nothing", async () => {
    const pool = new AgentWorkerPool();
    await pool.killAll();
    expect(pool.size).toBe(0);
  });

  it("getStatus returns null for unknown worker", () => {
    const pool = new AgentWorkerPool();
    expect(pool.getStatus("nonexistent")).toBeNull();
  });

  it("getResult returns undefined for unknown worker", () => {
    const pool = new AgentWorkerPool();
    expect(pool.getResult("nonexistent")).toBeUndefined();
  });
});
