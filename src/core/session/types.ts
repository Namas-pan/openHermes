/** Session store types. */

export interface Session {
  id: string;
  source: string;
  userId: string | null;
  model: string | null;
  parentSessionId: string | null;
  agentId: string | null;
  budgetId: string | null;
  approvalRequired: boolean;
  title: string | null;
  startedAt: number;
  endedAt: number | null;
  endReason: string | null;
  messageCount: number;
  toolCallCount: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  reasoningTokens: number;
  billingProvider: string | null;
  billingBaseUrl: string | null;
  estimatedCostUsd: number | null;
}

export interface Message {
  id: number;
  sessionId: string;
  role: string;
  content: string | null;
  toolCallId: string | null;
  toolCalls: string | null;
  toolName: string | null;
  timestamp: number;
  tokenCount: number | null;
  finishReason: string | null;
  reasoning: string | null;
}

export interface SessionCreateInput {
  id: string;
  source: string;
  userId?: string;
  model?: string;
  parentSessionId?: string;
  agentId?: string;
  budgetId?: string;
  title?: string;
}

export interface MessageAppendInput {
  role: string;
  content?: string;
  toolCallId?: string;
  toolCalls?: string;
  toolName?: string;
  reasoning?: string;
  tokenCount?: number;
  finishReason?: string;
}

export interface SessionEndInput {
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
  billingProvider?: string;
  billingBaseUrl?: string;
  estimatedCostUsd?: number;
  endReason?: string;
}

export interface SearchResult {
  sessionId: string;
  messageId: number;
  role: string;
  contentSnippet: string;
  timestamp: number;
}
