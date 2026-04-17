/** Memory provider types. */

export interface MemoryEntry {
  id: string;
  sessionId?: string;
  key: string;
  value: string;
  tags?: string[];
  createdAt: number;
  updatedAt: number;
}

export interface MemorySearchResult {
  entry: MemoryEntry;
  relevance: number;
}

export interface MemoryProvider {
  /** Provider name */
  readonly name: string;

  /** Initialize the provider */
  initialize?(config?: Record<string, unknown>): Promise<void>;

  /** Write a memory entry */
  write(entry: Omit<MemoryEntry, "id" | "createdAt" | "updatedAt">): Promise<MemoryEntry>;

  /** Read a specific memory entry */
  read(id: string): Promise<MemoryEntry | null>;

  /** Search memories by query */
  search(query: string, limit?: number): Promise<MemorySearchResult[]>;

  /** List memories with optional tag filter */
  list(options?: { tags?: string[]; limit?: number; offset?: number }): Promise<MemoryEntry[]>;

  /** Delete a memory entry */
  delete(id: string): Promise<boolean>;

  /** Build system prompt section from relevant memories */
  buildPromptSection(query?: string): Promise<string>;

  /** Get tool schemas for this provider */
  getToolSchemas?(): Array<Record<string, unknown>>;

  /** Shutdown the provider */
  shutdown?(): Promise<void>;
}
