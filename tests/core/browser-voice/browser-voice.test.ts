import { describe, it, expect } from "vitest";
import { BrowserController, type BrowserConfig } from "../../../src/core/browser/cdp.js";
import { VoiceManager, type VoiceConfig } from "../../../src/core/voice/voice.js";

describe("BrowserController", () => {
  it("creates with correct config", () => {
    const config: BrowserConfig = { wsUrl: "ws://localhost:9222" };
    const browser = new BrowserController(config);
    expect(browser.connected).toBe(false);
  });

  it("accepts custom timeout", () => {
    const browser = new BrowserController({ wsUrl: "ws://localhost:9222", timeout: 5000, autoScreenshot: true });
    expect(browser).toBeDefined();
  });

  it("can connect and disconnect (no ws package)", async () => {
    const browser = new BrowserController({ wsUrl: "ws://localhost:9222", timeout: 500 });
    // Without ws package, connect falls back gracefully
    await browser.connect();
    expect(browser.connected).toBe(true);

    await browser.disconnect();
    expect(browser.connected).toBe(false);
  });

  it("navigate returns page object (no ws)", async () => {
    const browser = new BrowserController({ wsUrl: "ws://localhost:9222" });
    await browser.connect();
    const page = await browser.navigate("https://example.com");
    expect(page.url).toBe("https://example.com");
    await browser.disconnect();
  });

  it("screenshot returns result (no ws)", async () => {
    const browser = new BrowserController({ wsUrl: "ws://localhost:9222" });
    await browser.connect();
    const shot = await browser.screenshot();
    expect(typeof shot.data).toBe("string");
    expect(typeof shot.width).toBe("number");
    await browser.disconnect();
  });

  it("click returns boolean (no ws)", async () => {
    const browser = new BrowserController({ wsUrl: "ws://localhost:9222" });
    await browser.connect();
    const clicked = await browser.click("#button");
    expect(typeof clicked).toBe("boolean");
    await browser.disconnect();
  });

  it("type returns boolean (no ws)", async () => {
    const browser = new BrowserController({ wsUrl: "ws://localhost:9222" });
    await browser.connect();
    const typed = await browser.type("#input", "hello");
    expect(typeof typed).toBe("boolean");
    await browser.disconnect();
  });

  it("execute returns result (no ws)", async () => {
    const browser = new BrowserController({ wsUrl: "ws://localhost:9222" });
    await browser.connect();
    const result = await browser.execute("1 + 1");
    expect(result).toBeUndefined(); // No ws returns empty
    await browser.disconnect();
  });

  it("read returns string or null (no ws)", async () => {
    const browser = new BrowserController({ wsUrl: "ws://localhost:9222" });
    await browser.connect();
    const text = await browser.read("#content");
    expect(text).toBeNull();
    await browser.disconnect();
  });

  it("listPages returns array (no ws)", async () => {
    const browser = new BrowserController({ wsUrl: "ws://localhost:9222" });
    await browser.connect();
    const pages = await browser.listPages();
    expect(Array.isArray(pages)).toBe(true);
    await browser.disconnect();
  });

  it("emits events via EventEmitter", () => {
    const browser = new BrowserController({ wsUrl: "ws://localhost:9222" });
    let received: any = null;
    browser.on("event", (e) => { received = e; });
    browser.emit("event", { type: "navigated", data: { url: "test" } });
    expect(received).not.toBeNull();
    expect(received.type).toBe("navigated");
  });
});

describe("VoiceManager", () => {
  it("creates with default config", () => {
    const vm = new VoiceManager();
    expect(vm).toBeDefined();
  });

  it("creates with custom config", () => {
    const vm = new VoiceManager({
      sttProvider: "openai",
      ttsProvider: "elevenlabs",
      openaiApiKey: "test-key",
      elevenlabsApiKey: "el-key",
      language: "en",
      voiceId: "echo",
    });
    expect(vm).toBeDefined();
  });

  it("lists OpenAI voices", () => {
    const vm = new VoiceManager({ ttsProvider: "openai" });
    const voices = vm.getVoices();
    expect(voices.length).toBe(6);
    expect(voices[0]!.id).toBe("alloy");
  });

  it("lists default voices for unknown provider", () => {
    const vm = new VoiceManager({ ttsProvider: "local" });
    const voices = vm.getVoices();
    expect(voices.length).toBe(1);
    expect(voices[0]!.id).toBe("default");
  });

  it("detects language returns configured default", () => {
    const vm = new VoiceManager({ language: "zh" });
    const lang = vm.detectLanguage(Buffer.alloc(100));
    expect(lang).toBe("zh");
  });

  it("synthesize returns empty buffer without API key", async () => {
    const vm = new VoiceManager({ ttsProvider: "local" });
    const result = await vm.synthesize("Hello world");
    expect(result.audioBuffer.length).toBe(0);
    expect(result.format).toBe("mp3");
  });

  it("transcribe returns empty result without API key", async () => {
    const vm = new VoiceManager({ sttProvider: "local" });
    const result = await vm.transcribe(Buffer.alloc(100));
    expect(result.text).toBe("");
  });
});
