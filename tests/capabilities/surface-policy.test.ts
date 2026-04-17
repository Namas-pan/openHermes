import { describe, it, expect } from "vitest";
import { getSurfaceExclusions, isToolExcludedBySurface } from "../../src/capabilities/surface-policy.js";

describe("surface-policy", () => {
  describe("getSurfaceExclusions", () => {
    it("panel has no exclusions", () => {
      expect(getSurfaceExclusions("panel")).toEqual([]);
    });

    it("internal has no exclusions", () => {
      expect(getSurfaceExclusions("internal")).toEqual([]);
    });

    it("cli excludes canvas and browser", () => {
      const excl = getSurfaceExclusions("cli");
      expect(excl).toContain("canvas_write");
      expect(excl).toContain("browser");
      expect(excl).not.toContain("cron");
    });

    it("channel excludes canvas, browser, cron, devices, config", () => {
      const excl = getSurfaceExclusions("channel");
      expect(excl).toContain("canvas_write");
      expect(excl).toContain("browser");
      expect(excl).toContain("cron");
      expect(excl).toContain("devices");
      expect(excl).toContain("config");
    });

    it("webhook excludes the most tools", () => {
      const excl = getSurfaceExclusions("webhook");
      expect(excl).toContain("canvas_write");
      expect(excl).toContain("browser");
      expect(excl).toContain("cron");
      expect(excl).toContain("devices");
      expect(excl).toContain("config");
      expect(excl).toContain("sessions_spawn");
    });
  });

  describe("isToolExcludedBySurface", () => {
    it("returns false for non-excluded tools", () => {
      expect(isToolExcludedBySurface("echo", "panel")).toBe(false);
      expect(isToolExcludedBySurface("exec", "channel")).toBe(false);
    });

    it("returns true for excluded tools", () => {
      expect(isToolExcludedBySurface("canvas_write", "cli")).toBe(true);
      expect(isToolExcludedBySurface("browser", "channel")).toBe(true);
      expect(isToolExcludedBySurface("sessions_spawn", "webhook")).toBe(true);
    });

    it("returns false for panel/internal surfaces", () => {
      expect(isToolExcludedBySurface("canvas_write", "panel")).toBe(false);
      expect(isToolExcludedBySurface("browser", "internal")).toBe(false);
    });
  });
});
