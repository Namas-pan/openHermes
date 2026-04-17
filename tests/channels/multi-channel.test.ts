import { describe, it, expect } from "vitest";
import {
  DiscordAdapter, SlackAdapter, WhatsAppAdapter,
  WeChatAdapter, WeComAdapter, DingTalkAdapter, FeishuAdapter,
  LineAdapter, KakaoTalkAdapter, MatrixAdapter, IrcAdapter,
  SmsAdapter, WebSocketAdapter, MattermostAdapter, RocketChatAdapter,
  TeamsAdapter, GoogleChatAdapter, ZendeskAdapter,
} from "../../src/channels/index.js";
import type { ChannelMessage } from "../../src/channels/base.js";

/** Helper: create a minimal ChannelMessage for testing. */
function makeMsg(overrides?: Partial<ChannelMessage>): ChannelMessage {
  return {
    id: "test_1",
    userId: "user_1",
    content: "Hello",
    timestamp: new Date(),
    ...overrides,
  };
}

describe("Multi-channel adapters", () => {
  describe("DiscordAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new DiscordAdapter({ botToken: "test-token" });
      expect(adapter.platform).toBe("discord");
      expect(adapter.isConnected()).toBe(false);
    });

    it("uses custom channel ID", () => {
      const adapter = new DiscordAdapter({ botToken: "t" }, "my-discord");
      expect(adapter.id).toBe("my-discord");
    });
  });

  describe("SlackAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new SlackAdapter({ botToken: "xoxb-test" });
      expect(adapter.platform).toBe("slack");
      expect(adapter.isConnected()).toBe(false);
    });
  });

  describe("WhatsAppAdapter", () => {
    it("creates for Meta provider", () => {
      const adapter = new WhatsAppAdapter({ provider: "meta", accessToken: "test" });
      expect(adapter.platform).toBe("whatsapp");
    });

    it("parses Meta webhook payload", () => {
      const adapter = new WhatsAppAdapter({ provider: "meta", accessToken: "test" });
      const msg = adapter.handleWebhook({
        entry: [{ changes: [{ value: {
          messages: [{ id: "wam_1", from: "1234567890", text: { body: "Hello" }, timestamp: "1700000000" }],
          contacts: [{ profile: { name: "John" } }],
        }}] }],
      });
      expect(msg).not.toBeNull();
      expect(msg!.content).toBe("Hello");
      expect(msg!.userId).toBe("1234567890");
      expect(msg!.username).toBe("John");
    });

    it("parses Twilio webhook payload", () => {
      const adapter = new WhatsAppAdapter({ provider: "twilio", accessToken: "sid", phone_number_id: "auth" });
      const msg = adapter.handleWebhook({ MessageSid: "SM123", From: "+1234567890", Body: "Hi there" });
      expect(msg).not.toBeNull();
      expect(msg!.content).toBe("Hi there");
    });

    it("returns null for empty payload", () => {
      const adapter = new WhatsAppAdapter({ provider: "meta", accessToken: "test" });
      expect(adapter.handleWebhook({})).toBeNull();
    });
  });

  describe("WeChatAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new WeChatAdapter({ appId: "wx123", appSecret: "secret", token: "mytoken" });
      expect(adapter.platform).toBe("wechat");
    });

    it("parses incoming XML", () => {
      const adapter = new WeChatAdapter({ appId: "wx123", appSecret: "secret", token: "mytoken" });
      const xml = `<xml>
        <MsgType><![CDATA[text]]></MsgType>
        <Content><![CDATA[你好]]></Content>
        <FromUserName><![CDATA[openId123]]></FromUserName>
        <ToUserName><![CDATA[gh_abc]]></ToUserName>
        <MsgId>123456</MsgId>
        <CreateTime>1700000000</CreateTime>
      </xml>`;
      const msg = adapter.handleIncomingXml(xml);
      expect(msg).not.toBeNull();
      expect(msg!.content).toBe("你好");
      expect(msg!.userId).toBe("openId123");
    });

    it("formats reply XML", () => {
      const xml = WeChatAdapter.formatReplyXml("user1", "gh_abc", "回复内容");
      expect(xml).toContain("<ToUserName><![CDATA[user1]]>");
      expect(xml).toContain("<Content><![CDATA[回复内容]]>");
    });

    it("verifies signature", () => {
      const adapter = new WeChatAdapter({ appId: "wx", appSecret: "s", token: "mytoken" });
      // Manual SHA1 of sorted [mytoken, 123, abc]
      const hash = adapter.verifySignature("wrong", "123", "abc");
      expect(hash).toBe(false);
    });
  });

  describe("WeComAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new WeComAdapter({ corpId: "corp1", agentId: "1001", secret: "s" });
      expect(adapter.platform).toBe("wecom");
    });

    it("parses callback XML", () => {
      const adapter = new WeComAdapter({ corpId: "c", agentId: "1", secret: "s" });
      const xml = `<xml>
        <MsgType><![CDATA[text]]></MsgType>
        <Content><![CDATA[审批请求]]></Content>
        <FromUserName><![CDATA[userId1]]></FromUserName>
        <MsgId>789</MsgId>
        <CreateTime>1700000000</CreateTime>
      </xml>`;
      const msg = adapter.handleCallback(xml);
      expect(msg).not.toBeNull();
      expect(msg!.content).toBe("审批请求");
    });
  });

  describe("DingTalkAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new DingTalkAdapter({ client_id: "dt123", client_secret: "secret" });
      expect(adapter.platform).toBe("dingtalk");
    });

    it("handles Stream event", () => {
      const adapter = new DingTalkAdapter({ client_id: "dt", client_secret: "s" });
      const msg = adapter.handleStreamEvent({
        headers: { eventId: "evt_1" },
        data: {
          text: "钉钉消息",
          conversationId: "cid_1",
          senderStaffId: "staff_1",
          senderNick: "Alice",
          createAt: Date.now(),
        },
      });
      expect(msg).not.toBeNull();
      expect(msg!.content).toBe("钉钉消息");
      expect(msg!.username).toBe("Alice");
    });

    it("returns null for empty event", () => {
      const adapter = new DingTalkAdapter({ client_id: "dt", client_secret: "s" });
      expect(adapter.handleStreamEvent({})).toBeNull();
    });
  });

  describe("FeishuAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new FeishuAdapter({ appId: "cli_1", appSecret: "secret" });
      expect(adapter.platform).toBe("feishu");
    });

    it("handles event callback", () => {
      const adapter = new FeishuAdapter({ appId: "cli_1", appSecret: "s" });
      const msg = adapter.handleEvent({
        event: {
          message: {
            message_id: "msg_1",
            content: JSON.stringify({ text: "飞书消息" }),
            chat_id: "oc_1",
            chat_type: "group",
            sender: { sender_id: { open_id: "ou_1" } },
            create_time: String(Date.now()),
          },
        },
      });
      expect(msg).not.toBeNull();
      expect(msg!.content).toBe("飞书消息");
    });
  });

  describe("LineAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new LineAdapter({ channelAccessToken: "token", channelSecret: "secret" });
      expect(adapter.platform).toBe("line");
    });

    it("handles webhook event", () => {
      const adapter = new LineAdapter({ channelAccessToken: "t", channelSecret: "s" });
      const msg = adapter.handleWebhookEvent({
        type: "message",
        replyToken: "rt_1",
        message: { type: "text", id: "msg_1", text: "LINE message" },
        source: { userId: "U123" },
        timestamp: Date.now(),
      });
      expect(msg).not.toBeNull();
      expect(msg!.content).toBe("LINE message");
      expect(msg!.metadata?.replyToken).toBe("rt_1");
    });

    it("returns null for non-text events", () => {
      const adapter = new LineAdapter({ channelAccessToken: "t", channelSecret: "s" });
      expect(adapter.handleWebhookEvent({ type: "follow" })).toBeNull();
      expect(adapter.handleWebhookEvent({ type: "message", message: { type: "image" } })).toBeNull();
    });
  });

  describe("KakaoTalkAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new KakaoTalkAdapter({ appId: "kt_1" });
      expect(adapter.platform).toBe("kakaotalk");
    });

    it("handles callback", () => {
      const adapter = new KakaoTalkAdapter({ appId: "kt_1" });
      const msg = adapter.handleCallback({
        userRequest: {
          utterance: "카카오톡",
          user: { id: "user_1", userProperties: { plusfriendUserKey: "pf_1" } },
        },
      });
      expect(msg).not.toBeNull();
      expect(msg!.content).toBe("카카오톡");
    });

    it("formats response payload", () => {
      const res = KakaoTalkAdapter.formatResponse("응답");
      expect(res).toEqual({
        version: "2.0",
        template: { outputs: [{ simpleText: { text: "응답" } }] },
      });
    });
  });

  describe("MatrixAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new MatrixAdapter({
        homeserverUrl: "https://matrix.org",
        accessToken: "token",
        userId: "@bot:matrix.org",
      });
      expect(adapter.platform).toBe("matrix");
    });
  });

  describe("IrcAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new IrcAdapter({ server: "irc.libera.chat", nick: "oh-bot", channels: ["#test"] });
      expect(adapter.platform).toBe("irc");
    });
  });

  describe("SmsAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new SmsAdapter({ provider: "twilio", accountSid: "sid", authToken: "auth", fromNumber: "+1234567890" });
      expect(adapter.platform).toBe("sms");
    });

    it("handles Twilio webhook", () => {
      const adapter = new SmsAdapter({ provider: "twilio", accountSid: "sid", authToken: "auth", fromNumber: "+123" });
      const msg = adapter.handleWebhook({ MessageSid: "SM123", From: "+987", Body: "SMS text" });
      expect(msg.content).toBe("SMS text");
      expect(msg.metadata?.from).toBe("+987");
    });
  });

  describe("WebSocketAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new WebSocketAdapter({ port: 8080 });
      expect(adapter.platform).toBe("websocket");
    });
  });

  describe("MattermostAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new MattermostAdapter({ serverUrl: "https://mm.example.com", botToken: "token" });
      expect(adapter.platform).toBe("mattermost");
    });

    it("handles post event", () => {
      const adapter = new MattermostAdapter({ serverUrl: "https://mm.example.com", botToken: "t" });
      const msg = adapter.handlePostEvent({ id: "post_1", message: "MM message", user_id: "u1", create_at: Date.now() }, "ch_1");
      expect(msg).not.toBeNull();
      expect(msg!.content).toBe("MM message");
    });
  });

  describe("RocketChatAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new RocketChatAdapter({ serverUrl: "https://rc.example.com", userId: "u1", authToken: "t" });
      expect(adapter.platform).toBe("rocketchat");
    });
  });

  describe("TeamsAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new TeamsAdapter({ appId: "ms-app", appPassword: "secret" });
      expect(adapter.platform).toBe("teams");
    });

    it("handles Bot Framework activity", () => {
      const adapter = new TeamsAdapter({ appId: "ms", appPassword: "s" });
      const msg = adapter.handleActivity({
        type: "message",
        text: "Teams message",
        id: "act_1",
        from: { id: "user_1", name: "Bob" },
        conversation: { id: "conv_1" },
        serviceUrl: "https://smba.trafficmanager.net/amer",
        timestamp: new Date().toISOString(),
      });
      expect(msg).not.toBeNull();
      expect(msg!.content).toBe("Teams message");
      expect(msg!.username).toBe("Bob");
    });
  });

  describe("GoogleChatAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new GoogleChatAdapter({ projectId: "gcp-1" });
      expect(adapter.platform).toBe("google-chat");
    });

    it("handles event", () => {
      const adapter = new GoogleChatAdapter({ projectId: "gcp-1" });
      const msg = adapter.handleEvent({
        space: { name: "spaces/abc" },
        message: {
          name: "spaces/abc/messages/1",
          argumentText: "  Google Chat message",
          sender: { name: "users/1", displayName: "Alice" },
          createTime: new Date().toISOString(),
          thread: { name: "spaces/abc/threads/1" },
        },
      });
      expect(msg).not.toBeNull();
      expect(msg!.content).toBe("Google Chat message");
    });
  });

  describe("ZendeskAdapter", () => {
    it("creates with correct platform", () => {
      const adapter = new ZendeskAdapter({ subdomain: "myco", email: "bot@myco.com", apiToken: "token" });
      expect(adapter.platform).toBe("zendesk");
    });
  });

  describe("All adapters implement ChannelAdapter interface", () => {
    const adapters = [
      new DiscordAdapter({ botToken: "t" }),
      new SlackAdapter({ botToken: "t" }),
      new WhatsAppAdapter({ provider: "meta", accessToken: "t" }),
      new WeChatAdapter({ appId: "a", appSecret: "s", token: "t" }),
      new WeComAdapter({ corpId: "c", agentId: "1", secret: "s" }),
      new DingTalkAdapter({ client_id: "d", client_secret: "s" }),
      new FeishuAdapter({ appId: "f", appSecret: "s" }),
      new LineAdapter({ channelAccessToken: "t", channelSecret: "s" }),
      new KakaoTalkAdapter({ appId: "k" }),
      new MatrixAdapter({ homeserverUrl: "https://m.org", accessToken: "t", userId: "@b:m.org" }),
      new IrcAdapter({ server: "irc.test", nick: "bot", channels: ["#test"] }),
      new SmsAdapter({ provider: "twilio", accountSid: "s", authToken: "a", fromNumber: "+1" }),
      new WebSocketAdapter({ port: 8080 }),
      new MattermostAdapter({ serverUrl: "https://mm.test", botToken: "t" }),
      new RocketChatAdapter({ serverUrl: "https://rc.test", userId: "u", authToken: "t" }),
      new TeamsAdapter({ appId: "ms", appPassword: "p" }),
      new GoogleChatAdapter({ projectId: "g" }),
      new ZendeskAdapter({ subdomain: "z", email: "e", apiToken: "t" }),
    ];

    it("all have id, platform, and required methods", () => {
      for (const adapter of adapters) {
        expect(typeof adapter.id).toBe("string");
        expect(adapter.id.length).toBeGreaterThan(0);
        expect(typeof adapter.platform).toBe("string");
        expect(adapter.platform.length).toBeGreaterThan(0);
        expect(typeof adapter.start).toBe("function");
        expect(typeof adapter.stop).toBe("function");
        expect(typeof adapter.reply).toBe("function");
        expect(typeof adapter.isConnected).toBe("function");
        expect(adapter.isConnected()).toBe(false);
      }
    });

    it("covers 18 unique platforms", () => {
      const platforms = new Set(adapters.map(a => a.platform));
      expect(platforms.size).toBe(18);
    });
  });
});
