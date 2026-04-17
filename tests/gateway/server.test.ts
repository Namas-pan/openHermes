import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GatewayServer } from "../../src/gateway/server.js";
import { createRequestContext } from "../../src/capabilities/context.js";
import type { ModelAdapter, ChatRequest, ChatResponse, StreamChunk } from "../../src/agent/adapters/base.js";
import { PluginRegistry } from "../../src/plugins/registry.js";
import { SkillLoader } from "../../src/skills/loader.js";
import { ExtensionLoader } from "../../src/extensions/loader.js";
import { VoiceManager } from "../../src/core/voice/voice.js";
import { MemoryManager } from "../../src/core/memory/manager.js";

// Mock adapter that returns canned responses
class MockAdapter implements ModelAdapter {
  readonly provider = "mock";
  readonly requests: ChatRequest[] = [];

  async chat(request: ChatRequest): Promise<ChatResponse> {
    this.requests.push(request);
    const lastMsg = request.messages[request.messages.length - 1];
    return {
      id: "resp_123",
      model: request.model,
      content: `Echo: ${lastMsg?.content}`,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
      finishReason: "stop",
    };
  }

  async chatStream(request: ChatRequest, onChunk: (chunk: StreamChunk) => void): Promise<ChatResponse> {
    this.requests.push(request);
    onChunk({ type: "content", content: "Echo: " });
    onChunk({ type: "content", content: request.messages[request.messages.length - 1]?.content ?? "" });
    onChunk({ type: "done" });
    return {
      id: "resp_123",
      model: request.model,
      content: `Echo: ${request.messages[request.messages.length - 1]?.content}`,
      usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 0, cacheWriteTokens: 0 },
      finishReason: "stop",
    };
  }

  supportsModel(): boolean {
    return true;
  }
}

class MockVoiceManager extends VoiceManager {
  constructor() {
    super({ sttProvider: "local", ttsProvider: "local", language: "zh", voiceId: "test-voice" });
  }

  override getVoices(): Array<{ id: string; name: string; language: string }> {
    return [{ id: "test-voice", name: "Test Voice", language: "zh" }];
  }

  override async synthesize(text: string) {
    return {
      audioBuffer: Buffer.from(`audio:${text}`, "utf8"),
      duration: text.length * 0.05,
      format: "mp3" as const,
    };
  }

  override async transcribe(audioBuffer: Buffer, format: string = "wav") {
    return {
      text: `decoded:${format}:${audioBuffer.toString("utf8")}`,
      language: "zh",
      confidence: 0.95,
      duration: 1,
    };
  }
}

describe("GatewayServer", () => {
  let server: GatewayServer;
  let app: ReturnType<GatewayServer["getApp"]>;
  let adapter: MockAdapter;

  beforeAll(() => {
    server = new GatewayServer({ webDistPath: "/nonexistent/web/dist" });
    adapter = new MockAdapter();
    server.setAdapter(adapter);
    app = server.getApp();
  });

  afterAll(async () => {
    await server.close();
  });

  it("returns health check", async () => {
    const res = await app.request("/health");
    expect(res.status).toBe(200);

    const body = await res.json() as Record<string, unknown>;
    expect(body.status).toBe("ok");
    expect(body.version).toBe("0.1.0");
    expect(body.services).toContain("session");
  });

  it("creates and retrieves a session", async () => {
    // Create
    const createRes = await app.request("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "gw-test-1", source: "test", model: "gpt-4o" }),
    });
    expect(createRes.status).toBe(200);
    const created = await createRes.json() as Record<string, unknown>;
    expect(created.created).toBe(true);

    // Get
    const getRes = await app.request("/api/sessions/gw-test-1");
    expect(getRes.status).toBe(200);
    const session = await getRes.json() as Record<string, unknown>;
    expect(session.id).toBe("gw-test-1");
    expect(session.model).toBe("gpt-4o");
  });

  it("returns 404 for nonexistent session", async () => {
    const res = await app.request("/api/sessions/nonexistent");
    expect(res.status).toBe(404);
  });

  it("appends and retrieves messages", async () => {
    // Create session
    await app.request("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "gw-msg-test", source: "test" }),
    });

    // Append messages
    await app.request("/api/sessions/gw-msg-test/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "user", content: "Hello" }),
    });
    await app.request("/api/sessions/gw-msg-test/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "assistant", content: "Hi!" }),
    });

    // Get messages
    const res = await app.request("/api/sessions/gw-msg-test/messages");
    expect(res.status).toBe(200);
    const messages = await res.json() as Array<Record<string, unknown>>;
    expect(messages).toHaveLength(2);
    expect(messages[0]!.role).toBe("user");
    expect(messages[1]!.role).toBe("assistant");
  });

  it("creates budgets, records spending, and returns persisted records", async () => {
    const createRes = await app.request("/api/budgets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        budgetId: "budget-gw-1",
        agentId: "agent-1",
        monthlyLimitUsd: 50,
      }),
    });
    expect(createRes.status).toBe(200);

    const recordRes = await app.request("/api/budgets/budget-gw-1/records", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: 12.5,
        description: "test spend",
        sessionId: "gw-test-1",
        model: "gpt-4o",
      }),
    });
    expect(recordRes.status).toBe(200);
    const recorded = await recordRes.json() as Record<string, unknown>;
    expect(recorded.withinLimit).toBe(true);

    const statusRes = await app.request("/api/budgets/budget-gw-1");
    expect(statusRes.status).toBe(200);
    const status = await statusRes.json() as Record<string, unknown>;
    expect(status.consumed).toBe(12.5);
    expect(status.remaining).toBe(37.5);

    const recordsRes = await app.request("/api/budgets/budget-gw-1/records");
    expect(recordsRes.status).toBe(200);
    const recordsBody = await recordsRes.json() as Record<string, unknown>;
    expect(recordsBody.count).toBe(1);
    expect(recordsBody.spendingByModel).toEqual({ "gpt-4o": 12.5 });
  });

  it("appends and queries audit entries", async () => {
    const appendRes = await app.request("/api/audit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sessionId: "gw-test-1",
        toolName: "web_search",
        toolArgs: '{"query":"hello"}',
        approvalStatus: "approved",
        costUsd: 0.02,
      }),
    });
    expect(appendRes.status).toBe(200);
    const appended = await appendRes.json() as Record<string, unknown>;
    expect(appended.toolName).toBe("web_search");

    const listRes = await app.request("/api/audit?sessionId=gw-test-1");
    expect(listRes.status).toBe(200);
    const listBody = await listRes.json() as Record<string, unknown>;
    expect(listBody.count).toBeGreaterThanOrEqual(1);

    const statsRes = await app.request("/api/audit/stats?sessionId=gw-test-1");
    expect(statsRes.status).toBe(200);
    const stats = await statsRes.json() as Record<string, unknown>;
    expect(stats.totalEntries).toBeGreaterThanOrEqual(1);
  });

  it("queues risky tool calls for approval and executes after approval", async () => {
    server.setDangerousTools(true);
    await app.request("/api/approvals");

    const tools = server.buildRequestTools(createRequestContext({
      surface: "panel",
      sessionId: "gw-approval-session",
    }));

    const pendingRaw = await tools.execute("exec", { command: "echo approval-test" });
    const pending = JSON.parse(pendingRaw) as Record<string, unknown>;
    expect(pending.approvalRequired).toBe(true);
    expect(pending.approvalStatus).toBe("pending");

    const queueRes = await app.request("/api/approvals?status=pending");
    expect(queueRes.status).toBe(200);
    const queueBody = await queueRes.json() as Record<string, unknown>;
    expect(queueBody.count).toBeGreaterThanOrEqual(1);
    const approvals = queueBody.approvals as Array<Record<string, unknown>>;
    const requestId = approvals.find((item) => item.toolName === "exec")?.id as string | undefined;
    expect(requestId).toBeDefined();

    const approveRes = await app.request(`/api/approvals/${requestId}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: "once" }),
    });
    expect(approveRes.status).toBe(200);

    const allowedRaw = await tools.execute("exec", { command: "echo approval-test" });
    const allowed = JSON.parse(allowedRaw) as Record<string, unknown>;
    expect(String(allowed.stdout ?? "")).toContain("approval-test");
    expect(allowed.exitCode).toBe(0);

    const nextRaw = await tools.execute("exec", { command: "echo approval-test" });
    const next = JSON.parse(nextRaw) as Record<string, unknown>;
    expect(next.approvalStatus).toBe("pending");
  });

  it("returns insights report from session history", async () => {
    const res = await app.request("/api/insights?limitSessions=10&limitMessagesPerSession=10");
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.overview).toBeDefined();
    expect(body.modelBreakdown).toBeDefined();
    expect(body.platformBreakdown).toBeDefined();
    expect(body.toolBreakdown).toBeDefined();
  });

  it("returns capability debug data for a simulated context", async () => {
    const res = await app.request("/api/capabilities/debug?surface=webhook&role=user");
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect((body.context as Record<string, unknown>).surface).toBe("webhook");
    expect(Array.isArray(body.visibleToolNames)).toBe(true);
    expect(Array.isArray(body.excludedByTier)).toBe(true);
    expect(Array.isArray(body.excludedBySurface)).toBe(true);
    expect(Array.isArray(body.excludedByPermission)).toBe(true);
    expect(body.visibleToolNames).not.toContain("process");
  });

  it("handles chat requests", async () => {
    const res = await app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Hello agent" }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.content).toBe("Echo: Hello agent");
    expect(body.finished).toBe(true);
    expect(body.turns).toBe(1);
  });

  it("returns and stores agent debug snapshots with memory and learning prompt sections", async () => {
    const debugServer = new GatewayServer();
    const debugAdapter = new MockAdapter();
    const memoryManager = new MemoryManager();
    debugServer.setAdapter(debugAdapter);
    debugServer.setMemoryManager(memoryManager);
    await memoryManager.write({
      key: "sky",
      value: "Remember to mention the blue sky preference.",
      tags: ["preference"],
    });
    await debugServer.initializeLearning();
    const learningLoop = (debugServer as unknown as {
      learningLoop: {
        knowledge: {
          upsert: (
            category: "tool-pattern" | "failure-pattern" | "user-preference" | "workflow" | "correction",
            domain: string,
            content: string,
            confidence: number,
            sourceSessionId: string,
          ) => void;
        };
      };
    }).learningLoop;
    learningLoop.knowledge.upsert(
      "workflow",
      "general",
      "Prefer concise agent summaries.",
      0.95,
      "seed-session",
    );

    const debugApp = debugServer.getApp();
    await debugApp.request("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "gw-debug-session", source: "test" }),
    });

    const res = await debugApp.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: "sky",
        sessionId: "gw-debug-session",
        debug: true,
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, any>;
    expect(body.debug.prompt.memorySection).toContain("sky");
    expect(body.debug.prompt.learningSection).toContain("Prefer concise agent summaries.");
    expect(body.debug.prompt.finalSystemPrompt).toContain("Remember to mention the blue sky preference.");
    expect(body.debug.prompt.finalSystemPrompt).toContain("Prefer concise agent summaries.");
    expect(body.debug.request.surface).toBe("panel");

    const latestRes = await debugApp.request("/api/agent/debug/latest?sessionId=gw-debug-session");
    expect(latestRes.status).toBe(200);
    const latest = await latestRes.json() as Record<string, any>;
    expect(latest.prompt.finalSystemPrompt).toBe(body.debug.prompt.finalSystemPrompt);

    const lastRequest = debugAdapter.requests.at(-1);
    expect(lastRequest?.systemPrompt).toContain("Remember to mention the blue sky preference.");
    expect(lastRequest?.systemPrompt).toContain("Prefer concise agent summaries.");

    await debugServer.close();
  });

  it("serves embedded web UI at GET /", async () => {
    const res = await app.request("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/html/);
    const body = await res.text();
    expect(body).toContain("<title>OpenHermes Panel</title>");
    expect(body).toContain("/api/chat");
  });

  it("returns 204 for favicon", async () => {
    const res = await app.request("/favicon.ico");
    expect(res.status).toBe(204);
  });

  it("serves web UI even when auth token is set", async () => {
    const authServer = new GatewayServer({ serviceToken: "secret", webDistPath: "/nonexistent" });
    const authApp = authServer.getApp();
    const res = await authApp.request("/");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/text\/html/);
    await authServer.close();
  });

  it("does not expose serviceToken in panel HTML (regression)", async () => {
    const authServer = new GatewayServer({ serviceToken: "super-secret-token-12345" });
    const authApp = authServer.getApp();
    const res = await authApp.request("/");
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(body).not.toContain("super-secret-token-12345");
    expect(body).not.toContain("serviceToken");
    await authServer.close();
  });

  it("GET /api/skills returns empty list without loader", async () => {
    const res = await app.request("/api/skills");
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.skills).toEqual([]);
  });

  it("GET /api/extensions returns empty list without loader", async () => {
    const res = await app.request("/api/extensions");
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.extensions).toEqual([]);
  });

  it("GET /api/plugins returns empty list without registry", async () => {
    const res = await app.request("/api/plugins");
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.plugins).toEqual([]);
  });

  it("aggregates plugins, extensions, and skills into /api/contributions", async () => {
    const root = mkdtempSync(join(tmpdir(), "oh-contrib-"));
    try {
      const skillDir = join(root, "skills");
      const extDir = join(root, "extensions");
      mkdirSync(join(skillDir, "reviewer"), { recursive: true });
      mkdirSync(join(extDir, "ext-runtime"), { recursive: true });
      writeFileSync(
        join(skillDir, "reviewer", "skill.json"),
        JSON.stringify({
          name: "reviewer",
          version: "0.1.0",
          prompt: "review carefully",
          tools: ["sessions_list"],
        }),
      );
      writeFileSync(
        join(extDir, "ext-runtime", "extension.json"),
        JSON.stringify({
          name: "ext-runtime",
          version: "0.1.0",
          entry: "./index.js",
          provides: ["tools.ext_runtime"],
        }),
      );
      writeFileSync(
        join(extDir, "ext-runtime", "index.js"),
        `export default {
          manifest: { name: "ext-runtime", version: "0.1.0", entry: "./index.js", provides: ["tools.ext_runtime"] },
          async activate() {},
        };`,
      );

      const skillLoader = new SkillLoader(skillDir);
      await skillLoader.load();
      const extLoader = new ExtensionLoader(extDir);
      await extLoader.load();
      const plugins = new PluginRegistry();
      plugins.register({
        descriptor: {
          name: "core-runtime",
          version: "1.0.0",
          provides: ["tools.core_runtime"],
        },
        async init() {},
        async start() {},
        async stop() {},
      });

      const contributionServer = new GatewayServer();
      contributionServer.setAdapter(new MockAdapter());
      contributionServer.setSkillLoader(skillLoader);
      contributionServer.setExtensionLoader(extLoader);
      contributionServer.setPluginRegistry(plugins);
      const contributionApp = contributionServer.getApp();

      const res = await contributionApp.request("/api/contributions");
      expect(res.status).toBe(200);
      const body = await res.json() as Record<string, unknown>;
      expect((body.summary as Record<string, unknown>).total).toBe(3);
      const contributions = body.contributions as Array<Record<string, unknown>>;
      expect(contributions.map((item) => (item.manifest as Record<string, unknown>).kind).sort()).toEqual([
        "extension",
        "plugin",
        "skill",
      ]);
      await contributionServer.close();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("reports voice capability availability", async () => {
    const voiceServer = new GatewayServer();
    voiceServer.setVoiceManager(new MockVoiceManager());
    const voiceApp = voiceServer.getApp();

    const res = await voiceApp.request("/api/voice/voices");
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.enabled).toBe(true);
    expect(body.ttsProvider).toBe("local");
    expect(body.voices).toEqual([{ id: "test-voice", name: "Test Voice", language: "zh" }]);

    await voiceServer.close();
  });

  it("returns synthesized audio from the voice API", async () => {
    const voiceServer = new GatewayServer();
    voiceServer.setVoiceManager(new MockVoiceManager());
    const voiceApp = voiceServer.getApp();

    const res = await voiceApp.request("/api/voice/synthesize", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "hello voice" }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("audio/mpeg");
    const body = Buffer.from(await res.arrayBuffer()).toString("utf8");
    expect(body).toBe("audio:hello voice");

    await voiceServer.close();
  });

  it("transcribes base64 audio payloads through the voice API", async () => {
    const voiceServer = new GatewayServer();
    voiceServer.setVoiceManager(new MockVoiceManager());
    const voiceApp = voiceServer.getApp();

    const res = await voiceApp.request("/api/voice/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        audioBase64: Buffer.from("voice-bytes", "utf8").toString("base64"),
        format: "ogg",
      }),
    });
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.text).toBe("decoded:ogg:voice-bytes");
    expect(body.language).toBe("zh");

    await voiceServer.close();
  });

  it("lists registered tools", async () => {
    const res = await app.request("/api/tools");
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.count).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(body.tools)).toBe(true);
  });

  it("searches messages", async () => {
    // Create session with searchable content
    await app.request("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "gw-search-test", source: "test" }),
    });
    await app.request("/api/sessions/gw-search-test/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role: "user", content: "PostgreSQL version 16" }),
    });

    const res = await app.request("/api/search?q=PostgreSQL");
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(body.total).toBeGreaterThanOrEqual(1);
  });

  it("rejects unauthorized requests when token is set", async () => {
    const authServer = new GatewayServer({ serviceToken: "secret123" });
    const authApp = authServer.getApp();

    const res = await authApp.request("/api/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: "auth-test", source: "test" }),
    });
    expect(res.status).toBe(401);
  });

  it("allows authorized requests with correct token", async () => {
    const authServer = new GatewayServer({ serviceToken: "secret123" });
    const authApp = authServer.getApp();

    const res = await authApp.request("/api/sessions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Service-Token": "secret123",
      },
      body: JSON.stringify({ id: "auth-ok", source: "test" }),
    });
    expect(res.status).toBe(200);
  });
});
