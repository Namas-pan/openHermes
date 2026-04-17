import { describe, it, expect } from "vitest";
import { BaseChannelAdapter } from "../../src/channels/base.js";
import type { ChannelAdapter, ChannelEvent, ChannelMessage, ChannelReply } from "../../src/channels/base.js";

/** Concrete test adapter extending BaseChannelAdapter. */
class TestChannelAdapter extends BaseChannelAdapter {
  readonly id = "test-channel";
  readonly platform = "test";

  private events: ChannelEvent[] = [];

  async start(handler: (event: ChannelEvent) => void): Promise<void> {
    this.handler = handler;
    this.connected = true;
  }

  async stop(): Promise<void> {
    this.connected = false;
  }

  async reply(_originalMessage: ChannelMessage, _reply: ChannelReply): Promise<void> {
    // no-op for test
  }

  /** Simulate receiving a message. */
  simulateMessage(content: string, userId = "user1"): void {
    this.emit({
      type: "message",
      message: {
        id: "msg-1",
        userId,
        content,
        timestamp: new Date(),
      },
    });
  }

  /** Get collected events. */
  getEvents(): ChannelEvent[] {
    return this.events;
  }
}

describe("Channel Adapters", () => {
  it("BaseChannelAdapter tracks connection state", async () => {
    const adapter = new TestChannelAdapter();
    expect(adapter.isConnected()).toBe(false);

    await adapter.start(() => {});
    expect(adapter.isConnected()).toBe(true);

    await adapter.stop();
    expect(adapter.isConnected()).toBe(false);
  });

  it("emits message events to handler", async () => {
    const adapter = new TestChannelAdapter();
    const received: ChannelEvent[] = [];

    await adapter.start((event) => received.push(event));
    adapter.simulateMessage("Hello!");

    expect(received).toHaveLength(1);
    expect(received[0]!.type).toBe("message");
    if (received[0]!.type === "message") {
      expect(received[0]!.message.content).toBe("Hello!");
      expect(received[0]!.message.userId).toBe("user1");
    }
  });

  it("ChannelMessage has correct structure", async () => {
    const adapter = new TestChannelAdapter();
    let capturedMsg: ChannelMessage | undefined;

    await adapter.start((event) => {
      if (event.type === "message") capturedMsg = event.message;
    });

    adapter.simulateMessage("test content", "user42");

    expect(capturedMsg).toBeDefined();
    expect(capturedMsg!.id).toBe("msg-1");
    expect(capturedMsg!.userId).toBe("user42");
    expect(capturedMsg!.content).toBe("test content");
    expect(capturedMsg!.timestamp).toBeInstanceOf(Date);
  });

  it("does not emit events after stop", async () => {
    const adapter = new TestChannelAdapter();
    const received: ChannelEvent[] = [];

    await adapter.start((event) => received.push(event));
    adapter.simulateMessage("before stop");

    await adapter.stop();
    adapter.simulateMessage("after stop");

    expect(received).toHaveLength(1);
  });

  it("ChannelAdapter interface is satisfied by TestChannelAdapter", () => {
    const adapter: ChannelAdapter = new TestChannelAdapter();
    expect(adapter.id).toBe("test-channel");
    expect(adapter.platform).toBe("test");
    expect(typeof adapter.start).toBe("function");
    expect(typeof adapter.stop).toBe("function");
    expect(typeof adapter.reply).toBe("function");
    expect(typeof adapter.isConnected).toBe("function");
  });
});
