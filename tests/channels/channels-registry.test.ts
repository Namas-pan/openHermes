import { describe, it, expect, vi } from "vitest";
import { ChannelRegistry } from "../../src/channels/registry.js";
import type { ChannelAdapter, ChannelMessage, ChannelEventHandler } from "../../src/channels/base.js";
import { SessionStore } from "../../src/core/session/store.js";

function createMockChannel(id: string, platform: string): ChannelAdapter {
  return {
    id,
    platform,
    start: vi.fn().mockImplementation(async (handler: ChannelEventHandler) => {
      // Store handler for simulating inbound messages
      (createMockChannel as unknown as Record<string, ChannelEventHandler>)[`${id}_handler`] = handler;
    }),
    stop: vi.fn().mockResolvedValue(undefined),
    reply: vi.fn().mockResolvedValue(undefined),
    isConnected: vi.fn().mockReturnValue(true),
  };
}

describe("ChannelRegistry", () => {
  it("registers channels", () => {
    const registry = new ChannelRegistry();
    const ch = createMockChannel("tg-1", "telegram");
    registry.register(ch);
    expect(registry.size).toBe(1);
    expect(registry.getChannelIds()).toContain("tg-1");
  });

  it("unregisters channels", () => {
    const registry = new ChannelRegistry();
    const ch = createMockChannel("tg-1", "telegram");
    registry.register(ch);
    expect(registry.unregister("tg-1")).toBe(true);
    expect(registry.size).toBe(0);
  });

  it("starts all channels", async () => {
    const registry = new ChannelRegistry();
    const ch1 = createMockChannel("tg-1", "telegram");
    const ch2 = createMockChannel("dc-1", "discord");
    registry.register(ch1);
    registry.register(ch2);

    await registry.startAll();

    expect(ch1.start).toHaveBeenCalled();
    expect(ch2.start).toHaveBeenCalled();
  });

  it("stops all channels", async () => {
    const registry = new ChannelRegistry();
    const ch = createMockChannel("tg-1", "telegram");
    registry.register(ch);
    await registry.startAll();
    await registry.stopAll();
    expect(ch.stop).toHaveBeenCalled();
  });

  it("handles duplicate start gracefully", async () => {
    const registry = new ChannelRegistry();
    await registry.startAll();
    await registry.startAll(); // Should not throw
  });

  it("sendToChannel returns false for unknown channel", async () => {
    const registry = new ChannelRegistry();
    const result = await registry.sendToChannel("nonexistent", "chat-1", "hello");
    expect(result).toBe(false);
  });

  it("sendToChannel sends through registered channel", async () => {
    const registry = new ChannelRegistry();
    const ch = createMockChannel("tg-1", "telegram");
    registry.register(ch);

    const result = await registry.sendToChannel("tg-1", "12345", "Hello!");
    expect(result).toBe(true);
    expect(ch.reply).toHaveBeenCalled();
  });

  it("retries transient reply failures and restores healthy status on success", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const registry = new ChannelRegistry({
      replyMaxRetries: 2,
      replyBackoffMs: 10,
      replyBackoffMaxMs: 20,
      replyJitter: false,
      sleep,
    });
    const ch = createMockChannel("tg-1", "telegram");
    const reply = ch.reply as ReturnType<typeof vi.fn>;
    reply
      .mockRejectedValueOnce(new Error("429 rate limit"))
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValue(undefined);

    registry.register(ch);

    const result = await registry.sendToChannel("tg-1", "12345", "Hello!");
    expect(result).toBe(true);
    expect(reply).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);

    const info = registry.listChannels()[0]!;
    expect(info.health).toBe("healthy");
    expect(info.retryCount).toBe(2);
    expect(info.failureCount).toBe(0);
    expect(info.successCount).toBe(1);
    expect(info.lastError).toBeUndefined();
    expect(info.recentErrors).toHaveLength(2);
  });

  it("marks channel degraded after retries are exhausted", async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const registry = new ChannelRegistry({
      replyMaxRetries: 1,
      replyBackoffMs: 0,
      replyBackoffMaxMs: 0,
      replyJitter: false,
      sleep,
    });
    const ch = createMockChannel("tg-1", "telegram");
    const reply = ch.reply as ReturnType<typeof vi.fn>;
    reply
      .mockRejectedValueOnce(new Error("503 temporarily unavailable"))
      .mockRejectedValueOnce(new Error("503 temporarily unavailable"));

    registry.register(ch);

    const result = await registry.sendToChannel("tg-1", "12345", "Hello!");
    expect(result).toBe(false);
    expect(reply).toHaveBeenCalledTimes(2);

    const info = registry.listChannels()[0]!;
    expect(info.health).toBe("degraded");
    expect(info.failureCount).toBe(1);
    expect(info.consecutiveFailures).toBe(1);
    expect(info.lastError).toContain("503");
    expect(info.recentErrors[0]?.phase).toBe("reply");
  });

  it("reuses the same session and injects prior history for repeated channel messages", async () => {
    const registry = new ChannelRegistry({ sessionPrefix: "test" });
    const ch = createMockChannel("tg-1", "telegram");
    const store = await SessionStore.create();
    const run = vi.fn()
      .mockResolvedValueOnce({
        content: "Hi there!",
        turns: 1,
        usage: { inputTokens: 1, outputTokens: 1 },
        toolCalls: [],
        finished: true,
        stopReason: "stop",
      })
      .mockResolvedValueOnce({
        content: "I remember the earlier message.",
        turns: 1,
        usage: { inputTokens: 1, outputTokens: 1 },
        toolCalls: [],
        finished: true,
        stopReason: "stop",
      });

    registry.register(ch);
    registry.setSessionStoreFactory(async () => store);
    registry.setAgentFactory(() => ({ run }));
    await registry.startAll();

    const handler = (createMockChannel as unknown as Record<string, ChannelEventHandler>)["tg-1_handler"];
    const firstMessage: ChannelMessage = {
      id: "m1",
      userId: "user-1",
      content: "hello",
      metadata: { chatId: "chat-1", channelId: "tg-1" },
      timestamp: new Date(),
    };
    const secondMessage: ChannelMessage = {
      id: "m2",
      userId: "user-1",
      content: "what did I say?",
      metadata: { chatId: "chat-1", channelId: "tg-1" },
      timestamp: new Date(),
    };

    handler({ type: "message", message: firstMessage });
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));

    handler({ type: "message", message: secondMessage });
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));

    const sessions = store.listSessions({ limit: 10 });
    expect(sessions).toHaveLength(1);

    const history = run.mock.calls[1]?.[1];
    expect(history).toEqual([
      { role: "user", content: "hello", toolCallId: undefined, toolCalls: undefined, toolName: undefined },
      { role: "assistant", content: "Hi there!", toolCallId: undefined, toolCalls: undefined, toolName: undefined },
    ]);

    const persisted = store.getMessages(sessions[0]!.id, 10);
    expect(persisted.map((msg) => ({ role: msg.role, content: msg.content }))).toEqual([
      { role: "user", content: "hello" },
      { role: "assistant", content: "Hi there!" },
      { role: "user", content: "what did I say?" },
      { role: "assistant", content: "I remember the earlier message." },
    ]);
  });

  it("splits channel sessions by thread scope", async () => {
    const registry = new ChannelRegistry({ sessionPrefix: "test" });
    const ch = createMockChannel("slack-1", "slack");
    const store = await SessionStore.create();
    const run = vi.fn().mockResolvedValue({
      content: "ok",
      turns: 1,
      usage: { inputTokens: 1, outputTokens: 1 },
      toolCalls: [],
      finished: true,
      stopReason: "stop",
    });

    registry.register(ch);
    registry.setSessionStoreFactory(async () => store);
    registry.setAgentFactory(() => ({ run }));
    await registry.startAll();

    const handler = (createMockChannel as unknown as Record<string, ChannelEventHandler>)["slack-1_handler"];
    handler({
      type: "message",
      message: {
        id: "m1",
        userId: "user-1",
        content: "thread one",
        metadata: { channel: "room-1", threadTs: "t-1", channelId: "slack-1" },
        timestamp: new Date(),
      },
    });
    handler({
      type: "message",
      message: {
        id: "m2",
        userId: "user-1",
        content: "thread two",
        metadata: { channel: "room-1", threadTs: "t-2", channelId: "slack-1" },
        timestamp: new Date(),
      },
    });

    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(2));
    expect(store.listSessions({ limit: 10 })).toHaveLength(2);
  });
});
