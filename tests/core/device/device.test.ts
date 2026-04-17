import { describe, it, expect } from "vitest";
import {
  WebDeviceProvider, NodeDeviceProvider, createDeviceProvider,
  type DeviceProvider, type DevicePlatform,
} from "../../../src/core/device/node.js";

describe("Device Nodes", () => {
  describe("WebDeviceProvider", () => {
    let provider: DeviceProvider;

    beforeAll(() => {
      provider = new WebDeviceProvider();
    });

    it("has web platform", () => {
      expect(provider.platform).toBe("web");
    });

    it("returns device info", async () => {
      const info = await provider.getDeviceInfo();
      expect(info.platform).toBe("web");
      expect(typeof info.model).toBe("string");
      expect(info.screen.width).toBeGreaterThan(0);
    });

    it("reports camera unavailable in Node", async () => {
      const available = await provider.isCameraAvailable();
      expect(available).toBe(false);
    });

    it("throws for capturePhoto", async () => {
      await expect(provider.capturePhoto()).rejects.toThrow("browser runtime");
    });

    it("throws for captureScreen", async () => {
      await expect(provider.captureScreen()).rejects.toThrow("browser runtime");
    });

    it("throws for getCurrentLocation", async () => {
      await expect(provider.getCurrentLocation()).rejects.toThrow("browser runtime");
    });

    it("returns false for notification permission", async () => {
      const ok = await provider.requestNotificationPermission();
      expect(ok).toBe(false);
    });

    it("returns empty clipboard text", async () => {
      const text = await provider.getClipboardText();
      expect(text).toBe("");
    });

    it("setClipboardText does not throw", async () => {
      await expect(provider.setClipboardText("test")).resolves.toBeUndefined();
    });

    it("sendNotification does not throw", async () => {
      await expect(provider.sendNotification({ title: "t", body: "b" })).resolves.toBeUndefined();
    });
  });

  describe("NodeDeviceProvider", () => {
    let provider: NodeDeviceProvider;

    beforeAll(() => {
      provider = new NodeDeviceProvider("macos");
    });

    it("has correct platform", () => {
      expect(provider.platform).toBe("macos");
    });

    it("returns device info", async () => {
      const info = await provider.getDeviceInfo();
      expect(info.platform).toBe("macos");
      expect(typeof info.model).toBe("string");
      expect(typeof info.osVersion).toBe("string");
    });

    it("startRecording and stopRecording work", async () => {
      await provider.startRecording();
      const result = await provider.stopRecording();
      expect(result.data).toBeInstanceOf(Buffer);
      expect(result.format).toBe("wav");
    });

    it("can read and write files", async () => {
      const fs = await import("node:fs/promises");
      const path = `/tmp/oh-test-${Date.now()}.txt`;
      const data = Buffer.from("hello device node");

      await provider.writeFile(path, data);
      const read = await provider.readFile(path);
      expect(read.toString()).toBe("hello device node");

      await fs.unlink(path);
    });

    it("lists files in a directory", async () => {
      const files = await provider.listFiles("/tmp");
      expect(Array.isArray(files)).toBe(true);
    });
  });

  describe("createDeviceProvider", () => {
    it("creates NodeDeviceProvider in Node.js", () => {
      const provider = createDeviceProvider();
      expect(provider).toBeInstanceOf(NodeDeviceProvider);
    });

    it("creates with specific platform", () => {
      const provider = createDeviceProvider("android");
      expect(provider.platform).toBe("android");
    });
  });
});
