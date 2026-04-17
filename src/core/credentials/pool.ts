/** Credential pool — API key rotation with health tracking.
 *
 * Ported from Hermes credential_pool.py.
 * Features: 4 rotation strategies, health tracking, soft leases.
 */

import type {
  PooledCredential,
  CredentialPoolConfig,
} from "./types.js";

const DEFAULT_CONFIG: CredentialPoolConfig = {
  strategy: "fill_first",
  maxLeasesPerCredential: 1,
  exhaustedTtlSeconds: 3600,
};

export class CredentialPool {
  private credentials: Map<string, PooledCredential> = new Map();
  private currentId: string | null = null;
  private leases: Map<string, number> = new Map();
  private config: CredentialPoolConfig;

  constructor(config?: Partial<CredentialPoolConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  // ── Credential management ──

  /** Add a credential to the pool. */
  add(credential: Omit<PooledCredential, "status" | "lastStatusAt" | "requestCount">): void {
    const entry: PooledCredential = {
      ...credential,
      status: "ok",
      lastStatusAt: 0,
      requestCount: 0,
    };
    this.credentials.set(entry.id, entry);
    if (!this.currentId) this.currentId = entry.id;
  }

  /** Remove a credential from the pool. */
  remove(id: string): boolean {
    const deleted = this.credentials.delete(id);
    if (this.currentId === id) this.currentId = null;
    return deleted;
  }

  /** Get a credential by ID. */
  get(id: string): PooledCredential | undefined {
    return this.credentials.get(id);
  }

  /** Get all credentials. */
  getAll(): PooledCredential[] {
    return Array.from(this.credentials.values());
  }

  /** Number of credentials in the pool. */
  get size(): number {
    return this.credentials.size;
  }

  // ── Selection strategies ──

  /** Select the best available credential. */
  select(): PooledCredential | null {
    const available = this.getAvailable();
    if (available.length === 0) return null;

    let selected: PooledCredential;
    switch (this.config.strategy) {
      case "fill_first":
        selected = this.selectFillFirst(available);
        break;
      case "round_robin":
        selected = this.selectRoundRobin(available);
        break;
      case "random":
        selected = available[Math.floor(Math.random() * available.length)]!;
        break;
      case "least_used":
        selected = this.selectLeastUsed(available);
        break;
    }

    this.currentId = selected.id;
    selected.requestCount++;
    return selected;
  }

  private selectFillFirst(available: PooledCredential[]): PooledCredential {
    return available.sort((a, b) => a.priority - b.priority)[0]!;
  }

  private selectRoundRobin(available: PooledCredential[]): PooledCredential {
    // Move current to lowest priority (round robin effect)
    const sorted = available.sort((a, b) => a.priority - b.priority);
    // Pick next after current
    if (this.currentId) {
      const currentIdx = sorted.findIndex((c) => c.id === this.currentId);
      if (currentIdx >= 0 && currentIdx < sorted.length - 1) {
        return sorted[currentIdx + 1]!;
      }
    }
    return sorted[0]!;
  }

  private selectLeastUsed(available: PooledCredential[]): PooledCredential {
    return available.sort((a, b) => a.requestCount - b.requestCount)[0]!;
  }

  private getAvailable(): PooledCredential[] {
    const now = Date.now();
    return Array.from(this.credentials.values()).filter((c) => {
      if (c.status === "exhausted") {
        // Check if cooldown has expired
        if (c.exhaustedUntil && now >= c.exhaustedUntil) {
          c.status = "ok";
          c.exhaustedUntil = undefined;
          return true;
        }
        return false;
      }
      return true;
    });
  }

  // ── Health tracking ──

  /** Mark current credential as exhausted and rotate to next. */
  markExhaustedAndRotate(
    errorCode?: number,
    errorReason?: string,
    errorMessage?: string,
    resetAt?: number,
  ): PooledCredential | null {
    const current = this.currentId
      ? this.credentials.get(this.currentId)
      : null;

    if (current) {
      current.status = "exhausted";
      current.lastStatusAt = Date.now();
      current.lastErrorCode = errorCode;
      current.lastErrorReason = errorReason;
      current.lastErrorMessage = errorMessage;

      // Calculate recovery time
      if (resetAt) {
        current.exhaustedUntil = resetAt;
      } else {
        current.exhaustedUntil =
          Date.now() + this.config.exhaustedTtlSeconds * 1000;
      }
    }

    this.currentId = null;
    return this.select();
  }

  // ── Soft lease mechanism ──

  /** Acquire a lease on a credential. */
  acquireLease(): PooledCredential | null {
    const available = this.getAvailable();

    // Prefer credentials below max leases
    const belowLimit = available.filter((c) => {
      const leases = this.leases.get(c.id) ?? 0;
      return leases < this.config.maxLeasesPerCredential;
    });

    const candidates = belowLimit.length > 0 ? belowLimit : available;
    if (candidates.length === 0) return null;

    // Sort by lease count (ascending), then priority
    const selected = candidates.sort((a, b) => {
      const la = this.leases.get(a.id) ?? 0;
      const lb = this.leases.get(b.id) ?? 0;
      if (la !== lb) return la - lb;
      return a.priority - b.priority;
    })[0]!;

    const currentLeases = this.leases.get(selected.id) ?? 0;
    this.leases.set(selected.id, currentLeases + 1);
    selected.requestCount++;

    return selected;
  }

  /** Release a lease on a credential. */
  releaseLease(id: string): void {
    const current = this.leases.get(id) ?? 0;
    if (current > 0) {
      this.leases.set(id, current - 1);
    }
  }
}
