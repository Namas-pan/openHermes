import { describe, it, expect } from "vitest";
import { getToolTier, isToolVisible, filterVisibleTools } from "../../src/capabilities/tool-policy.js";

describe("tool-policy", () => {
  describe("getToolTier", () => {
    it("classifies core tools", () => {
      expect(getToolTier("echo")).toBe("core");
      expect(getToolTier("todo_write")).toBe("core");
      expect(getToolTier("web_search")).toBe("core");
      expect(getToolTier("feedback")).toBe("core");
      expect(getToolTier("apply_patch")).toBe("core");
    });

    it("classifies operator tools", () => {
      expect(getToolTier("exec")).toBe("operator");
      expect(getToolTier("file_read")).toBe("operator");
      expect(getToolTier("file_write")).toBe("operator");
      expect(getToolTier("file_edit")).toBe("operator");
      expect(getToolTier("process")).toBe("operator");
      expect(getToolTier("config")).toBe("operator");
    });

    it("classifies surface tools", () => {
      expect(getToolTier("canvas_write")).toBe("surface");
      expect(getToolTier("browser")).toBe("surface");
      expect(getToolTier("message")).toBe("surface");
      expect(getToolTier("cron")).toBe("surface");
      expect(getToolTier("sessions_spawn")).toBe("surface");
    });

    it("defaults unknown tools to core", () => {
      expect(getToolTier("unknown_tool_xyz")).toBe("core");
    });
  });

  describe("isToolVisible", () => {
    const adminPanel = { surface: "panel", role: "admin", isTrusted: true };
    const userChannel = { surface: "channel", role: "user", isTrusted: false };
    const guestWebhook = { surface: "webhook", role: "guest", isTrusted: false };

    it("core tools visible to admin on panel", () => {
      expect(isToolVisible("echo", adminPanel)).toBe(true);
      expect(isToolVisible("web_search", adminPanel)).toBe(true);
    });

    it("core tools hidden from guest", () => {
      expect(isToolVisible("echo", guestWebhook)).toBe(false);
    });

    it("operator tools visible to trusted surface", () => {
      expect(isToolVisible("exec", adminPanel)).toBe(true);
      expect(isToolVisible("file_read", adminPanel)).toBe(true);
    });

    it("operator tools hidden from untrusted surface", () => {
      expect(isToolVisible("exec", userChannel)).toBe(false);
    });

    it("surface tools visible to non-guest, non-webhook", () => {
      expect(isToolVisible("browser", adminPanel)).toBe(true);
      expect(isToolVisible("cron", userChannel)).toBe(true);
    });

    it("surface tools hidden from webhook", () => {
      expect(isToolVisible("browser", { surface: "webhook", role: "user", isTrusted: false })).toBe(false);
    });

    it("surface tools hidden from guest", () => {
      expect(isToolVisible("browser", guestWebhook)).toBe(false);
    });
  });

  describe("filterVisibleTools", () => {
    it("filters tools by context", () => {
      const tools = ["echo", "exec", "browser", "config"];
      const adminPanel = { surface: "panel", role: "admin", isTrusted: true };
      const result = filterVisibleTools(tools, adminPanel);
      expect(result).toContain("echo");
      expect(result).toContain("exec");
      expect(result).toContain("browser");
      expect(result).toContain("config");
    });

    it("returns empty for guest", () => {
      const tools = ["echo", "exec", "browser"];
      const guest = { surface: "webhook", role: "guest", isTrusted: false };
      expect(filterVisibleTools(tools, guest)).toEqual([]);
    });

    it("excludes operator tools for channel user", () => {
      const tools = ["echo", "exec", "browser", "config"];
      const userChannel = { surface: "channel", role: "user", isTrusted: false };
      const result = filterVisibleTools(tools, userChannel);
      expect(result).toContain("echo");
      expect(result).toContain("browser");
      expect(result).not.toContain("exec");
      expect(result).not.toContain("config");
    });
  });
});
