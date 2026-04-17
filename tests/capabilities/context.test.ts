import { describe, it, expect } from "vitest";
import { createRequestContext, createInternalContext } from "../../src/capabilities/context.js";

describe("RequestContext", () => {
  describe("createInternalContext", () => {
    it("returns admin/internal context", () => {
      const ctx = createInternalContext();
      expect(ctx.surface).toBe("internal");
      expect(ctx.role).toBe("admin");
      expect(ctx.isTrusted).toBe(true);
    });
  });

  describe("createRequestContext", () => {
    it("defaults to panel/admin when no surface given", () => {
      const ctx = createRequestContext({});
      expect(ctx.surface).toBe("panel");
      expect(ctx.role).toBe("admin");
      expect(ctx.isTrusted).toBe(true);
    });

    it("panel surface defaults to admin role", () => {
      const ctx = createRequestContext({ surface: "panel" });
      expect(ctx.role).toBe("admin");
      expect(ctx.isTrusted).toBe(true);
    });

    it("cli surface defaults to admin role and is trusted", () => {
      const ctx = createRequestContext({ surface: "cli" });
      expect(ctx.role).toBe("admin");
      expect(ctx.isTrusted).toBe(true);
    });

    it("channel surface defaults to user role and is not trusted", () => {
      const ctx = createRequestContext({ surface: "channel" });
      expect(ctx.role).toBe("user");
      expect(ctx.isTrusted).toBe(false);
    });

    it("webhook surface defaults to user role and is not trusted", () => {
      const ctx = createRequestContext({ surface: "webhook" });
      expect(ctx.role).toBe("user");
      expect(ctx.isTrusted).toBe(false);
    });

    it("internal surface is trusted", () => {
      const ctx = createRequestContext({ surface: "internal" });
      expect(ctx.role).toBe("admin");
      expect(ctx.isTrusted).toBe(true);
    });

    it("allows explicit role override", () => {
      const ctx = createRequestContext({ surface: "panel", role: "guest" });
      expect(ctx.role).toBe("guest");
    });

    it("carries optional fields", () => {
      const ctx = createRequestContext({
        surface: "channel",
        userId: "u1",
        channelId: "telegram",
        sessionId: "s1",
        model: "gpt-4o",
      });
      expect(ctx.userId).toBe("u1");
      expect(ctx.channelId).toBe("telegram");
      expect(ctx.sessionId).toBe("s1");
      expect(ctx.model).toBe("gpt-4o");
    });
  });
});
