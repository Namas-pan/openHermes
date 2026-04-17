/** Gateway server — Hono HTTP + WebSocket.
 *
 * Unified entry point for OpenHermes.
 * REST API for session management, health checks, and agent interaction.
 */

import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { streamSSE } from "hono/streaming";
import { SessionStore } from "../core/session/store.js";
import {
  AgentEngine,
  DEFAULT_AGENT_CONFIG,
  type AgentConfig,
  type AgentDebugSnapshot,
  type AgentDebugSnapshotSeed,
} from "../agent/engine.js";
import { ToolRegistry } from "../agent/tool-registry.js";
import type { ToolHandler } from "../agent/tool-registry.js";
import { ScopedToolRegistry } from "../agent/scoped-registry.js";
import { SubagentOrchestrator } from "../agent/orchestrator.js";
import { DatabaseManager } from "../core/persistence/database.js";
import { SessionSearch } from "../core/session/search.js";
import { PairingManager } from "../core/security/pairing.js";
import { ApprovalManager } from "../core/security/approval.js";
import { PermissionManager } from "../core/security/permissions.js";
import { BudgetService } from "../core/budget/service.js";
import { AuditService } from "../core/audit/service.js";
import { InsightsEngine } from "../core/insights/engine.js";
import { AgentWorkerPool } from "../agent/worker-pool.js";
import type { ModelAdapter } from "../agent/adapters/base.js";
import type { Skill } from "../skills/types.js";
import type { SkillLoader } from "../skills/loader.js";
import type { ExtensionLoader } from "../extensions/loader.js";
import type { PluginRegistry } from "../plugins/registry.js";
import type { CredentialPool } from "../core/credentials/pool.js";
import type { ModelRouter } from "../core/routing/resolver.js";
import type { ModelsConfig } from "../config/types.js";
import { resolveModelRef, createAdapterFromProvider } from "../config/resolver.js";
import type { McpManager } from "../mcp/manager.js";
import type { ChannelRegistry } from "../channels/registry.js";
import type { CronService } from "../cron/service.js";
import type { CanvasHost } from "../canvas/host.js";
import type { BrowserService } from "../browser/service.js";
import type { VoiceManager } from "../core/voice/voice.js";
import { TodoStore } from "../agent/todo-store.js";
import { createTodoReadTool } from "../agent/tools/todo-read-tool.js";
import { createTodoWriteTool } from "../agent/tools/todo-write-tool.js";
import { createCanvasWriteTool } from "../canvas/tools/canvas-write-tool.js";
import { createShellTool } from "../agent/tools/shell-tool.js";
import { createFileReadTool } from "../agent/tools/file-read-tool.js";
import { createFileWriteTool } from "../agent/tools/file-write-tool.js";
import { createFileEditTool } from "../agent/tools/file-edit-tool.js";
import { createListDirTool } from "../agent/tools/list-dir-tool.js";
import { createWebFetchTool } from "../agent/tools/web-fetch-tool.js";
import { createSessionsListTool } from "../agent/tools/sessions-list-tool.js";
import { createSessionsHistoryTool } from "../agent/tools/sessions-history-tool.js";
import { createSessionsSendTool } from "../agent/tools/sessions-send-tool.js";
import { createMemorySearchTool } from "../agent/tools/memory-search-tool.js";
import { createMemoryGetTool } from "../agent/tools/memory-get-tool.js";
import { createMemoryWriteTool } from "../agent/tools/memory-write-tool.js";
import { createApplyPatchTool } from "../agent/tools/apply-patch-tool.js";
import { createWebSearchTool } from "../agent/tools/web-search-tool.js";
import { createCronTool } from "../agent/tools/cron-tool.js";
import { createSessionsSpawnTool } from "../agent/tools/sessions-spawn-tool.js";
import { createSessionsYieldTool } from "../agent/tools/sessions-yield-tool.js";
import { createSessionStatusTool } from "../agent/tools/session-status-tool.js";
import { createSubagentsTool } from "../agent/tools/subagents-tool.js";
import { createMessageTool } from "../agent/tools/message-tool.js";
import { createUpdatePlanTool } from "../agent/tools/update-plan-tool.js";
import { createConfigTool } from "../agent/tools/config-tool.js";
import { createDevicesTool } from "../agent/tools/devices-tool.js";
import { createAgentsListTool } from "../agent/tools/agents-list-tool.js";
import { createBrowserToolV2 } from "../browser/browser-tool-v2.js";
import { createProcessTool } from "../agent/tools/process-tool.js";
import { createFeedbackTool } from "../agent/tools/feedback-tool.js";
import { LearningLoop } from "../core/learning/loop.js";
import { ABTestFramework } from "../core/learning/ab-testing.js";
import type { KnowledgeEntry } from "../core/learning/knowledge.js";
import type { LearningConfig } from "../config/types.js";
import { renderControlPanel } from "./web/panel/app.js";
import { CapabilityResolver } from "../capabilities/resolver.js";
import { createRequestContext } from "../capabilities/context.js";
import type { RequestContext, RequestSurface } from "../capabilities/context.js";
import type { ApprovalScope } from "../core/security/approval.js";
import {
  summarizeContributions,
  type ContributionRecord,
} from "../capabilities/contributions.js";

export interface GatewayConfig {
  port: number;
  host: string;
  serviceToken?: string;
  dbPath?: string;
  agentConfig?: Partial<typeof DEFAULT_AGENT_CONFIG>;
  /** Fallback model refs (provider/model-id format) */
  fallbackModels?: string[];
  skillLoader?: SkillLoader;
  extensionLoader?: ExtensionLoader;
  pluginRegistry?: PluginRegistry;
  credentialPool?: CredentialPool;
  modelRouter?: ModelRouter;
  webhookSecret?: string;
}

const DEFAULT_GATEWAY_CONFIG: GatewayConfig = {
  port: 8787,
  host: "127.0.0.1",
};

const APPROVAL_MANAGED_TOOLS = new Set([
  "exec",
  "file_read",
  "file_write",
  "file_edit",
  "list_dir",
  "apply_patch",
  "process",
]);

export class GatewayServer {
  private app: Hono;
  private config: GatewayConfig;
  private sessionStore: SessionStore | null = null;
  private adapter: ModelAdapter | null = null;
  private toolRegistry: ToolRegistry;
  private modelsConfig: ModelsConfig | null = null;
  private mcpManager: McpManager | null = null;
  private channelRegistry: ChannelRegistry | null = null;
  private cronService: CronService | null = null;
  private canvasHost: CanvasHost | null = null;
  private memoryManager: import("../core/memory/manager.js").MemoryManager | null = null;
  private browserService: BrowserService | null = null;
  private voiceManager: VoiceManager | null = null;
  private learningLoop: LearningLoop | null = null;
  private abTestFramework: ABTestFramework | null = null;
  private budgetService: BudgetService | null = null;
  private auditService: AuditService | null = null;
  private approvalManager: ApprovalManager;
  private dangerousTools: boolean = false;
  private capabilityResolver: CapabilityResolver | null = null;
  private pluginRegistry: PluginRegistry | null = null;
  private agentDebugSnapshots: Map<string, AgentDebugSnapshot> = new Map();

  // Phase 4: Persistence & Security
  private dbManager: DatabaseManager | null = null;
  private sessionSearch: SessionSearch | null = null;
  private pairingManager: PairingManager | null = null;
  private permissionManager: PermissionManager;
  private workerPool: AgentWorkerPool;

  constructor(config?: Partial<GatewayConfig>) {
    this.config = { ...DEFAULT_GATEWAY_CONFIG, ...config };
    this.toolRegistry = new ToolRegistry();
    this.approvalManager = new ApprovalManager();
    this.permissionManager = new PermissionManager();
    this.workerPool = new AgentWorkerPool();
    this.app = this.createApp();
  }

  /** Set the model adapter. */
  setAdapter(adapter: ModelAdapter): void {
    this.adapter = adapter;
  }

  /** Get the tool registry for registering tools. */
  getToolRegistry(): ToolRegistry {
    return this.toolRegistry;
  }

  /** Set the skill loader (populates /api/skills). */
  setSkillLoader(loader: SkillLoader): void {
    this.config.skillLoader = loader;
  }

  /** Set the extension loader (populates /api/extensions). */
  setExtensionLoader(loader: ExtensionLoader): void {
    this.config.extensionLoader = loader;
  }

  /** Set the plugin registry (populates /api/plugins and /api/contributions). */
  setPluginRegistry(registry: PluginRegistry): void {
    this.pluginRegistry = registry;
    this.config.pluginRegistry = registry;
  }

  /** Set the credential pool for multi-credential routing. */
  setCredentialPool(pool: CredentialPool): void {
    this.config.credentialPool = pool;
  }

  /** Set the model router for model-to-provider resolution. */
  setModelRouter(router: ModelRouter): void {
    this.config.modelRouter = router;
  }

  /** Set the full models config for provider/model-id resolution. */
  setModelsConfig(models: ModelsConfig): void {
    this.modelsConfig = models;
  }

  /** Set the MCP manager (tools are already registered via toolRegistry). */
  setMcpManager(manager: McpManager): void {
    this.mcpManager = manager;
  }

  /** Set the channel registry. */
  setChannelRegistry(registry: ChannelRegistry): void {
    this.channelRegistry = registry;
  }

  /** Set the cron service. */
  setCronService(service: CronService): void {
    this.cronService = service;
  }

  /** Set the canvas host. */
  setCanvasHost(host: CanvasHost): void {
    this.canvasHost = host;
  }

  setMemoryManager(manager: import("../core/memory/manager.js").MemoryManager): void {
    this.memoryManager = manager;
  }

  /** Set the browser service. */
  setBrowserService(service: BrowserService): void {
    this.browserService = service;
  }

  /** Set the voice manager (TTS/STT integration). */
  setVoiceManager(manager: VoiceManager): void {
    this.voiceManager = manager;
  }

  /** Enable/disable dangerous host tools (shell, file read/write/edit). */
  setDangerousTools(enabled: boolean): void {
    this.dangerousTools = enabled;
    // Invalidate resolver cache when tool set changes
    this.capabilityResolver = null;
  }

  /** Ensure the CapabilityResolver is initialized. */
  private ensureCapabilityResolver(): CapabilityResolver {
    if (!this.capabilityResolver) {
      this.capabilityResolver = new CapabilityResolver({
        toolRegistry: this.toolRegistry,
        permissionManager: this.permissionManager,
      });
    }
    return this.capabilityResolver;
  }

  /** Set the learning loop (Phase 6). */
  setLearningLoop(loop: LearningLoop): void {
    this.learningLoop = loop;
  }

  /** Set the A/B test framework (Phase 6). */
  setABTestFramework(framework: ABTestFramework): void {
    this.abTestFramework = framework;
  }

  /** Initialize the learning system (Phase 6). */
  async initializeLearning(config?: LearningConfig): Promise<void> {
    const dm = await this.ensureDb();
    const db = dm.getDb();
    this.learningLoop = new LearningLoop(db, config);
    this.abTestFramework = new ABTestFramework(db);
  }

  /** Fire-and-forget learning cycle after a session completes. */
  private async triggerLearningCycle(
    store: SessionStore,
    sessionId: string,
    result: { turns: number; usage: { inputTokens: number; outputTokens: number }; toolCalls: unknown[]; finished: boolean; stopReason?: string },
  ): Promise<void> {
    if (!this.learningLoop) return;
    try {
      const session = store.getSession(sessionId);
      if (!session) return;
      const msgs = store.getMessages(sessionId, 200);
      if (msgs.length === 0) return;
      this.learningLoop.runCycle([{
        id: session.id,
        messageCount: session.messageCount,
        toolCallCount: session.toolCallCount,
        endReason: result.finished ? "stop" : (result.stopReason ?? "max_turns"),
        inputTokens: session.inputTokens || result.usage.inputTokens,
        outputTokens: session.outputTokens || result.usage.outputTokens,
        messages: msgs.map(m => ({ role: m.role, content: m.content ?? "" })),
      }]);
    } catch {
      // Non-fatal — learning failures should never break the user experience
    }
  }

  /** Initialize and return the session store. */
  async getSessionStore(): Promise<SessionStore> {
    if (!this.sessionStore) {
      this.sessionStore = await SessionStore.create(this.config.dbPath);
    }
    return this.sessionStore;
  }

  /** Initialize the database manager (Phase 4). */
  private async ensureDb(): Promise<DatabaseManager> {
    if (!this.dbManager) {
      const dm = DatabaseManager.getInstance();
      await dm.init(this.config.dbPath);
      const db = dm.getDb();
      this.sessionSearch = new SessionSearch(db);
      this.pairingManager = new PairingManager(db);
      this.budgetService = new BudgetService(dm);
      this.auditService = new AuditService(dm);
      this.approvalManager.attachDatabase(dm);
      this.dbManager = dm;
    }
    return this.dbManager;
  }

  /** Initialize and return the budget service. */
  private async ensureBudgetService(): Promise<BudgetService> {
    await this.ensureDb();
    if (!this.budgetService) {
      this.budgetService = new BudgetService(this.dbManager!);
    }
    return this.budgetService;
  }

  /** Initialize and return the audit service. */
  private async ensureAuditService(): Promise<AuditService> {
    await this.ensureDb();
    if (!this.auditService) {
      this.auditService = new AuditService(this.dbManager!);
    }
    return this.auditService;
  }

  /** Get the worker pool (Phase 4). */
  getWorkerPool(): AgentWorkerPool {
    return this.workerPool;
  }

  /** Get the permission manager (Phase 4). */
  getPermissionManager(): PermissionManager {
    return this.permissionManager;
  }

  /** Get the approval manager (manual queue for high-risk tools). */
  getApprovalManager(): ApprovalManager {
    return this.approvalManager;
  }

  private listContributions(): ContributionRecord[] {
    const records: ContributionRecord[] = [];
    if (this.pluginRegistry) {
      records.push(...this.pluginRegistry.listContributions());
    }
    if (this.config.extensionLoader) {
      records.push(...this.config.extensionLoader.listContributions());
    }
    if (this.config.skillLoader) {
      records.push(...this.config.skillLoader.listContributions());
    }
    return records.sort((a, b) =>
      a.manifest.kind === b.manifest.kind
        ? a.manifest.name.localeCompare(b.manifest.name)
        : a.manifest.kind.localeCompare(b.manifest.kind),
    );
  }

  private joinPromptSections(...sections: Array<string | null | undefined>): string {
    return sections
      .map((section) => section?.trim())
      .filter((section): section is string => Boolean(section))
      .join("\n\n");
  }

  private async buildPromptDebugSnapshot(
    message: string,
    agentConfig: Partial<AgentConfig>,
    skill: Skill | null,
  ): Promise<AgentDebugSnapshot["prompt"]> {
    const baseSystemPrompt =
      skill?.systemPrompt ??
      agentConfig.systemPrompt ??
      DEFAULT_AGENT_CONFIG.systemPrompt;
    const memorySection = this.memoryManager
      ? await this.memoryManager.buildPromptSection(message)
      : "";
    const learningSection = this.learningLoop?.getLearningPromptSection() ?? "";
    return {
      baseSystemPrompt,
      memorySection: memorySection || null,
      learningSection: learningSection || null,
      skillSystemPrompt: skill?.systemPrompt ?? null,
      finalSystemPrompt: this.joinPromptSections(
        baseSystemPrompt,
        memorySection,
        learningSection,
      ),
    };
  }

  private buildEffectiveAgentConfig(
    agentConfig: Partial<AgentConfig>,
    skill: Skill | null,
    promptDebug: AgentDebugSnapshot["prompt"],
  ): Partial<AgentConfig> {
    const effective: Partial<AgentConfig> = {
      ...agentConfig,
      systemPrompt: promptDebug.finalSystemPrompt,
    };
    if (skill?.manifest.model !== undefined) {
      effective.model = skill.manifest.model;
    }
    if (skill?.manifest.temperature !== undefined) {
      effective.temperature = skill.manifest.temperature;
    }
    if (skill?.manifest.maxTokens !== undefined) {
      effective.maxTokens = skill.manifest.maxTokens;
    }
    return effective;
  }

  private buildEffectiveToolRegistry(
    baseRegistry: ToolRegistry,
    skill: Skill | null,
  ): ToolRegistry {
    if (!skill?.manifest.tools?.length) {
      return baseRegistry;
    }
    return new ScopedToolRegistry(baseRegistry, skill.manifest.tools);
  }

  /** Resolve an adapter for a given model string (supports provider/model-id). */
  private resolveAdapterForModel(model?: string): ModelAdapter | null {
    if (!model || !this.modelsConfig) return this.adapter;

    try {
      const resolved = resolveModelRef(model, this.modelsConfig);
      return createAdapterFromProvider(resolved);
    } catch {
      // Fallback to default adapter
      return this.adapter;
    }
  }

  private shouldRequireApproval(toolName: string, args: Record<string, unknown>): boolean {
    if (toolName !== "process") return APPROVAL_MANAGED_TOOLS.has(toolName);
    const action = typeof args.action === "string" ? args.action : "";
    return action !== "list" && action !== "read";
  }

  private getApprovalReason(toolName: string, args: Record<string, unknown>): string {
    switch (toolName) {
      case "exec":
        return "Shell commands can execute arbitrary host operations and require operator approval.";
      case "file_read":
        return "Reading local files may expose secrets or sensitive workspace data.";
      case "file_write":
        return "Writing local files can modify or overwrite workspace state.";
      case "file_edit":
        return "Editing local files changes workspace state and requires review.";
      case "list_dir":
        return "Listing local directories may expose sensitive workspace structure.";
      case "apply_patch":
        return "Applying patches can change multiple files at once and requires review.";
      case "process": {
        const action = typeof args.action === "string" ? args.action : "start";
        return `Process action '${action}' can start or control persistent host processes.`;
      }
      default:
        return "This tool performs a high-risk host operation and requires approval.";
    }
  }

  private auditManagedToolEvent(
    ctx: RequestContext,
    toolName: string,
    toolArgs: string,
    toolResultSummary: string,
    approvalStatus: "auto_approved" | "pending" | "approved" | "denied",
    approvalBy?: string,
  ): void {
    this.auditService?.append({
      sessionId: ctx.sessionId ?? `${ctx.surface}:${ctx.userId ?? ctx.channelId ?? "anonymous"}`,
      agentId: ctx.userId,
      toolName,
      toolArgs,
      toolResultSummary: toolResultSummary.slice(0, 1000),
      approvalStatus,
      approvalBy,
      model: ctx.model,
    });
  }

  private wrapApprovalManagedTool(handler: ToolHandler, ctx: RequestContext): ToolHandler {
    if (!APPROVAL_MANAGED_TOOLS.has(handler.definition.name)) return handler;

    return {
      definition: handler.definition,
      execute: async (args: Record<string, unknown>): Promise<string> => {
        const argsJson = JSON.stringify(args);
        const requiresApproval = this.shouldRequireApproval(handler.definition.name, args);

        if (!requiresApproval) {
          try {
            const result = await handler.execute(args);
            this.auditManagedToolEvent(ctx, handler.definition.name, argsJson, result, "auto_approved", "policy");
            return result;
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            this.auditManagedToolEvent(ctx, handler.definition.name, argsJson, message, "auto_approved", "policy");
            throw err;
          }
        }

        const decision = this.approvalManager.request({
          sessionId: ctx.sessionId,
          agentId: ctx.userId,
          surface: ctx.surface,
          toolName: handler.definition.name,
          toolArgs: args,
          reason: this.getApprovalReason(handler.definition.name, args),
        });

        if (decision.outcome === "approved") {
          try {
            const result = await handler.execute(args);
            this.auditManagedToolEvent(
              ctx,
              handler.definition.name,
              decision.argsJson,
              result,
              "approved",
              decision.rule?.approvedBy,
            );
            return result;
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            this.auditManagedToolEvent(
              ctx,
              handler.definition.name,
              decision.argsJson,
              message,
              "approved",
              decision.rule?.approvedBy,
            );
            throw err;
          }
        }

        if (decision.outcome === "pending") {
          if (decision.created && decision.request) {
            this.auditManagedToolEvent(
              ctx,
              handler.definition.name,
              decision.argsJson,
              `approval_pending:${decision.request.id}`,
              "pending",
            );
          }
          return JSON.stringify({
            error: "Approval required before executing this tool",
            approvalRequired: true,
            approvalStatus: "pending",
            approvalRequestId: decision.request?.id,
            scopeOptions: ["once", "session", "always"],
            reason: decision.request?.reason,
          });
        }

        return JSON.stringify({
          error: "Approval denied for this tool request",
          approvalRequired: true,
          approvalStatus: "denied",
          approvalRequestId: decision.request?.id,
          reason: decision.request?.decisionReason ?? decision.request?.reason,
        });
      },
    };
  }

  private createContextualToolRegistry(ctx: RequestContext): ToolRegistry {
    const reg = new ToolRegistry();

    // Context-aware permission guard
    const permGuard = (toolName: string, _args: Record<string, unknown>): string | null => {
      const check = this.permissionManager.validateToolAccess(ctx.role, toolName, ctx.userId);
      if (!check.allowed) return check.reason ?? `Tool '${toolName}' denied`;
      return null;
    };
    reg.addGuard(permGuard);
    if (this.auditService) {
      reg.addListener(async (event) => {
        if (APPROVAL_MANAGED_TOOLS.has(event.name)) return;
        this.auditService!.append({
          sessionId: ctx.sessionId ?? `${ctx.surface}:${ctx.userId ?? ctx.channelId ?? "anonymous"}`,
          toolName: event.name,
          toolArgs: JSON.stringify(event.args),
          toolResultSummary: event.result.slice(0, 1000),
          approvalStatus: event.denied ? "denied" : "auto_approved",
          model: ctx.model,
        });
      });
    }

    // Forward shared tools from global registry
    for (const def of this.toolRegistry.getDefinitions()) {
      const handler = this.toolRegistry.get(def.name);
      if (handler) reg.register(handler);
    }

    // Per-request tools — always register (CapabilityResolver filters at a higher level)
    const todoStore = new TodoStore();
    reg.register(createTodoWriteTool(todoStore));
    reg.register(createTodoReadTool(todoStore));

    // Canvas (shared host, per-request write access)
    if (this.canvasHost) {
      reg.register(createCanvasWriteTool(this.canvasHost));
    }

    // Built-in operational tools — dangerous tools are opt-in
    reg.register(createWebFetchTool());
    if (this.dangerousTools) {
      reg.register(this.wrapApprovalManagedTool(createShellTool(), ctx));
      reg.register(this.wrapApprovalManagedTool(createFileReadTool(), ctx));
      reg.register(this.wrapApprovalManagedTool(createFileWriteTool(), ctx));
      reg.register(this.wrapApprovalManagedTool(createFileEditTool(), ctx));
      reg.register(this.wrapApprovalManagedTool(createListDirTool(), ctx));
    }

    // Session tools (need async store access)
    reg.register(createSessionsListTool(() => this.getSessionStore()));
    reg.register(createSessionsHistoryTool(() => this.getSessionStore()));
    reg.register(createSessionsSendTool(() => this.getSessionStore()));

    // Memory tools
    reg.register(createMemorySearchTool(() => this.memoryManager ?? null));
    reg.register(createMemoryGetTool(() => this.memoryManager ?? null));
    reg.register(createMemoryWriteTool(() => this.memoryManager));

    // Patch tool
    reg.register(this.wrapApprovalManagedTool(createApplyPatchTool(), ctx));

    // Web search tool
    reg.register(createWebSearchTool());

    // Cron tool
    reg.register(createCronTool(() => this.cronService));

    // Session management tools
    reg.register(createSessionsSpawnTool({
      getStore: () => this.getSessionStore(),
      createAgent: () => {
        if (!this.adapter) throw new Error("No model adapter configured");
        return new AgentEngine(this.adapter, this.buildRequestTools(ctx), this.config.agentConfig);
      },
    }));
    reg.register(createSessionsYieldTool());
    reg.register(createSessionStatusTool(() => this.getSessionStore()));

    // Subagent management
    reg.register(createSubagentsTool(() => this.workerPool));

    // Channel messaging
    reg.register(createMessageTool(() => this.channelRegistry));

    // Plan tracking
    reg.register(createUpdatePlanTool());

    // Config management
    reg.register(createConfigTool(this.config.dbPath?.replace(/\.db$/, "")?.replace(/[^/]+$/, "openhermes.config.json")));

    // Device/pairing management
    reg.register(createDevicesTool({ ensureDb: () => this.ensureDb() }));

    // Agent/model listing
    reg.register(createAgentsListTool(() => this.modelsConfig));

    // Browser automation (CDP + Playwright)
    reg.register(createBrowserToolV2(() => this.browserService));

    // Interactive process management
    reg.register(this.wrapApprovalManagedTool(createProcessTool(), ctx));

    // Feedback tool (learning system)
    reg.register(createFeedbackTool());

    return reg;
  }

  /** Build a per-request tool registry.
   *
   *  When no context is provided, defaults to panel/admin (backward-compatible).
   *  When a RequestContext is provided, uses CapabilityResolver to determine
   *  which tools are visible based on tier policy, surface policy, and RBAC.
   */
  buildRequestTools(context?: RequestContext): ToolRegistry {
    const ctx = context ?? createRequestContext({ surface: "panel" });
    const reg = this.createContextualToolRegistry(ctx);

    // Apply capability resolution: filter to only visible tools for this context
    const resolved = this.ensureCapabilityResolver().resolve(ctx, reg);
    const visibleSet = new Set(resolved.visibleToolNames);
    const filtered = new ToolRegistry();
    reg.copyGuardsTo(filtered);
    reg.copyListenersTo(filtered);
    for (const name of reg.listNames()) {
      if (visibleSet.has(name)) {
        const handler = reg.get(name);
        if (handler) filtered.register(handler);
      }
    }

    return filtered;
  }

  private createApp(): Hono {
    const app = new Hono();

    // Middleware
    app.use("*", cors());
    app.use("*", logger());

    // Auth middleware
    app.use("/api/*", async (c, next) => {
      if (this.config.serviceToken) {
        const token = c.req.header("X-Service-Token");
        if (token !== this.config.serviceToken) {
          return c.json({ error: "Unauthorized" }, 401);
        }
      }
      await next();
    });

    // ── Web UI ──
    // Control Panel is the default homepage
    // NOTE: Do NOT embed serviceToken in the HTML — it would leak credentials to any client.
    // Instead, require the operator to enter the token client-side if auth is needed.
    const panelHtml = () => renderControlPanel({
      apiBase: this.config.host === "0.0.0.0" || this.config.host === "127.0.0.1"
        ? `http://localhost:${this.config.port}`
        : `http://${this.config.host}:${this.config.port}`,
      serviceToken: undefined, // Never embed server token in client HTML
      version: "0.1.0",
    });

    app.get("/", (c) => c.html(panelHtml()));
    app.get("/panel", (c) => c.html(panelHtml()));

    app.get("/favicon.ico", (c) => c.body(null, 204));

    // ── Health ──
    app.get("/health", (c) => {
      return c.json({
        status: "ok",
        version: "0.1.0",
        services: ["session", "agent", "classifier", "compressor", "database", "budget", "audit", "approvals", "search", "pairing", "permissions", "workers", "learning", "plugins", "contributions", "voice"],
      });
    });

    // ── Sessions ──
    app.get("/api/sessions", async (c) => {
      const store = await this.getSessionStore();
      const sessions = store.listSessions({
        userId: c.req.query("userId") || undefined,
        limit: Number(c.req.query("limit") ?? 100),
        offset: Number(c.req.query("offset") ?? 0),
      });
      return c.json({ sessions });
    });

    app.delete("/api/sessions/:id", async (c) => {
      const store = await this.getSessionStore();
      store.deleteSession(c.req.param("id"));
      return c.json({ ok: true });
    });

    app.post("/api/sessions", async (c) => {
      const body = await c.req.json();
      if (!body.id) {
        body.id = `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      }
      if (!body.source) {
        body.source = "api";
      }
      const store = await this.getSessionStore();
      const result = store.createSession(body);
      return c.json(result);
    });

    app.get("/api/sessions/:id", async (c) => {
      const store = await this.getSessionStore();
      const session = store.getSession(c.req.param("id"));
      if (!session) return c.json({ error: "Session not found" }, 404);
      return c.json(session);
    });

    app.post("/api/sessions/:id/messages", async (c) => {
      const body = await c.req.json();
      const store = await this.getSessionStore();
      const result = store.appendMessage(c.req.param("id"), body);
      return c.json(result);
    });

    app.get("/api/sessions/:id/messages", async (c) => {
      const store = await this.getSessionStore();
      const limit = Number(c.req.query("limit") ?? 100);
      const offset = Number(c.req.query("offset") ?? 0);
      const messages = store.getMessages(c.req.param("id"), limit, offset);
      return c.json(messages);
    });

    app.post("/api/sessions/:id/end", async (c) => {
      const body = await c.req.json();
      const store = await this.getSessionStore();
      const result = store.endSession(c.req.param("id"), body);
      return c.json(result);
    });

    // ── Search (Phase 4: enhanced with SessionSearch + context) ──
    app.get("/api/search", async (c) => {
      const q = c.req.query("q") ?? "";
      const limit = Number(c.req.query("limit") ?? 20);
      const sessionId = c.req.query("sessionId");
      const context = c.req.query("context") === "true";

      // Try Phase 4 enhanced search (requires DB-backed message persistence)
      try {
        await this.ensureDb();
        if (this.sessionSearch && q) {
          const results = context
            ? this.sessionSearch.searchWithContext(q, 2)
            : this.sessionSearch.search(q, { limit, sessionId: sessionId ?? undefined });
          if (results.length > 0) {
            return c.json({ results, total: results.length, engine: "fts5+like" });
          }
        }
      } catch {
        // Fall through to SessionStore search
      }

      // Fallback: search via SessionStore (in-memory messages)
      const store = await this.getSessionStore();
      return c.json(store.search(q, limit));
    });

    // ── Pairing (Phase 4: device/user approval flow) ──
    app.post("/api/pairing/request", async (c) => {
      await this.ensureDb();
      const body = await c.req.json();
      if (!body.platform || !body.platformUserId) {
        return c.json({ error: "Missing platform and platformUserId" }, 400);
      }
      const req = this.pairingManager!.createRequest(
        body.platform, body.platformUserId, body.displayName,
      );
      return c.json(req);
    });

    app.get("/api/pairing/pending", async (c) => {
      await this.ensureDb();
      const pending = this.pairingManager!.listPending();
      return c.json({ requests: pending });
    });

    app.post("/api/pairing/approve/:id", async (c) => {
      await this.ensureDb();
      const body = await c.req.json() ?? {};
      const user = this.pairingManager!.approve(
        c.req.param("id"), body.role ?? "user", body.permissions,
      );
      if (!user) return c.json({ error: "Request not found or already processed" }, 404);
      this.auditService?.append({
        sessionId: `pairing:${c.req.param("id")}`,
        agentId: "system",
        toolName: "pairing.approve",
        toolArgs: JSON.stringify({ role: body.role ?? "user", permissions: body.permissions ?? null }),
        toolResultSummary: JSON.stringify({ userId: user.id, platform: user.platform }),
        approvalStatus: "approved",
        approvalBy: "api",
      });
      return c.json(user);
    });

    app.post("/api/pairing/reject/:id", async (c) => {
      await this.ensureDb();
      this.pairingManager!.reject(c.req.param("id"));
      this.auditService?.append({
        sessionId: `pairing:${c.req.param("id")}`,
        agentId: "system",
        toolName: "pairing.reject",
        toolArgs: "{}",
        toolResultSummary: "rejected",
        approvalStatus: "denied",
        approvalBy: "api",
      });
      return c.json({ ok: true });
    });

    app.get("/api/pairing/check", async (c) => {
      await this.ensureDb();
      const platform = c.req.query("platform") ?? "";
      const userId = c.req.query("platformUserId") ?? "";
      const paired = this.pairingManager!.isPaired(platform, userId);
      const user = paired ? this.pairingManager!.getPairedUser(platform, userId) : null;
      return c.json({ paired, user });
    });

    app.delete("/api/pairing/unpair", async (c) => {
      await this.ensureDb();
      const body = await c.req.json();
      if (!body.platform || !body.platformUserId) {
        return c.json({ error: "Missing platform and platformUserId" }, 400);
      }
      this.pairingManager!.unpair(body.platform, body.platformUserId);
      return c.json({ ok: true });
    });

    // ── Permissions (Phase 4: role-based access check) ──
    app.post("/api/permissions/check", async (c) => {
      const body = await c.req.json();
      const { role, permission, userId } = body;
      if (!role || !permission) {
        return c.json({ error: "Missing role and permission" }, 400);
      }
      const result = this.permissionManager.hasPermission(role, permission, userId);
      return c.json(result);
    });

    app.get("/api/permissions/:role", async (c) => {
      const role = c.req.param("role") as "admin" | "user" | "guest";
      const userId = c.req.query("userId");
      const perms = this.permissionManager.getPermissions(role, userId);
      return c.json({ role, permissions: perms });
    });

    // ── Workers (Phase 4: sub-agent management) ──
    app.get("/api/workers", async (c) => {
      const workers = this.workerPool.list();
      return c.json({ workers, count: workers.length });
    });

    // ── Budgets (Phase 4: persisted monthly budget tracking) ──
    app.get("/api/budgets", async (c) => {
      const service = await this.ensureBudgetService();
      const budgets = service.listBudgets();
      return c.json({ budgets, count: budgets.length });
    });

    app.post("/api/budgets", async (c) => {
      const body = await c.req.json().catch(() => ({})) as {
        budgetId?: string;
        agentId?: string;
        monthlyLimitUsd?: number;
        alertThreshold?: number;
        resetDay?: number;
      };
      if (!body.budgetId || !body.agentId || typeof body.monthlyLimitUsd !== "number") {
        return c.json({ error: "Missing budgetId, agentId, or monthlyLimitUsd" }, 400);
      }

      try {
        const service = await this.ensureBudgetService();
        const budget = service.create({
          budgetId: body.budgetId,
          agentId: body.agentId,
          monthlyLimitUsd: body.monthlyLimitUsd,
          alertThreshold: body.alertThreshold,
          resetDay: body.resetDay,
        });
        return c.json(budget);
      } catch (err) {
        return c.json({ error: (err as Error).message }, 400);
      }
    });

    app.get("/api/budgets/:id", async (c) => {
      const service = await this.ensureBudgetService();
      const status = service.getStatus(c.req.param("id"));
      if (!status) return c.json({ error: "Budget not found" }, 404);
      return c.json(status);
    });

    app.get("/api/budgets/:id/records", async (c) => {
      const service = await this.ensureBudgetService();
      const budgetId = c.req.param("id");
      const status = service.getStatus(budgetId);
      if (!status) return c.json({ error: "Budget not found" }, 404);
      const limit = Number(c.req.query("limit") ?? 100);
      const records = service.getRecords(budgetId, limit);
      return c.json({
        budgetId,
        records,
        count: records.length,
        status,
        spendingByModel: service.getSpendingByModel(budgetId),
      });
    });

    app.post("/api/budgets/:id/records", async (c) => {
      const body = await c.req.json().catch(() => ({})) as {
        amount?: number;
        description?: string;
        sessionId?: string;
        model?: string;
      };
      if (typeof body.amount !== "number" || !body.description) {
        return c.json({ error: "Missing amount or description" }, 400);
      }

      try {
        const service = await this.ensureBudgetService();
        const budgetId = c.req.param("id");
        const withinLimit = service.record(budgetId, body.amount, body.description, {
          sessionId: body.sessionId,
          model: body.model,
        });
        return c.json({
          budgetId,
          withinLimit,
          status: service.getStatus(budgetId),
          latestRecord: service.getRecords(budgetId, 1)[0] ?? null,
        });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 404);
      }
    });

    // ── Audit (Phase 4: persisted tool/approval audit log) ──
    app.post("/api/audit", async (c) => {
      const body = await c.req.json().catch(() => ({})) as {
        sessionId?: string;
        agentId?: string;
        toolName?: string;
        toolArgs?: string;
        toolResultSummary?: string;
        approvalStatus?: "auto_approved" | "pending" | "approved" | "denied";
        approvalBy?: string;
        costUsd?: number;
        model?: string;
        provider?: string;
      };
      if (!body.sessionId || !body.toolName || !body.toolArgs || !body.approvalStatus) {
        return c.json({ error: "Missing sessionId, toolName, toolArgs, or approvalStatus" }, 400);
      }
      const service = await this.ensureAuditService();
      const entry = service.append({
        sessionId: body.sessionId,
        agentId: body.agentId,
        toolName: body.toolName,
        toolArgs: body.toolArgs,
        toolResultSummary: body.toolResultSummary,
        approvalStatus: body.approvalStatus,
        approvalBy: body.approvalBy,
        costUsd: body.costUsd,
        model: body.model,
        provider: body.provider,
      });
      return c.json(entry);
    });

    app.get("/api/audit", async (c) => {
      const service = await this.ensureAuditService();
      const query = {
        sessionId: c.req.query("sessionId") || undefined,
        agentId: c.req.query("agentId") || undefined,
        toolName: c.req.query("toolName") || undefined,
        approvalStatus: c.req.query("approvalStatus") as "auto_approved" | "pending" | "approved" | "denied" | undefined,
        fromTime: c.req.query("fromTime") ? new Date(Number(c.req.query("fromTime"))) : undefined,
        toTime: c.req.query("toTime") ? new Date(Number(c.req.query("toTime"))) : undefined,
        limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
        offset: c.req.query("offset") ? Number(c.req.query("offset")) : undefined,
      };
      const entries = service.query(query);
      return c.json({ entries, count: entries.length });
    });

    app.get("/api/audit/stats", async (c) => {
      const service = await this.ensureAuditService();
      const stats = service.getStats({
        sessionId: c.req.query("sessionId") || undefined,
        agentId: c.req.query("agentId") || undefined,
        toolName: c.req.query("toolName") || undefined,
        approvalStatus: c.req.query("approvalStatus") as "auto_approved" | "pending" | "approved" | "denied" | undefined,
        fromTime: c.req.query("fromTime") ? new Date(Number(c.req.query("fromTime"))) : undefined,
        toTime: c.req.query("toTime") ? new Date(Number(c.req.query("toTime"))) : undefined,
      });
      return c.json(stats);
    });

    app.get("/api/audit/:id", async (c) => {
      const service = await this.ensureAuditService();
      const entry = service.getById(c.req.param("id"));
      if (!entry) return c.json({ error: "Audit entry not found" }, 404);
      return c.json(entry);
    });

    // ── Approvals (Issue 08: manual queue for risky tools) ──
    app.get("/api/approvals", async (c) => {
      await this.ensureDb();
      const status = c.req.query("status") as "pending" | "approved" | "rejected" | undefined;
      const approvals = this.approvalManager.list({
        status,
        toolName: c.req.query("toolName") || undefined,
        sessionId: c.req.query("sessionId") || undefined,
        limit: c.req.query("limit") ? Number(c.req.query("limit")) : undefined,
        offset: c.req.query("offset") ? Number(c.req.query("offset")) : undefined,
      });
      return c.json({
        approvals,
        count: approvals.length,
        pendingCount: this.approvalManager.countPending(),
      });
    });

    app.get("/api/approvals/:id", async (c) => {
      await this.ensureDb();
      const approval = this.approvalManager.getById(c.req.param("id"));
      if (!approval) return c.json({ error: "Approval request not found" }, 404);
      return c.json(approval);
    });

    app.post("/api/approvals/:id/approve", async (c) => {
      await this.ensureDb();
      const body = await c.req.json().catch(() => ({})) as {
        scope?: ApprovalScope;
        approvedBy?: string;
        reason?: string;
      };
      const resolution = this.approvalManager.approve(
        c.req.param("id"),
        body.scope ?? "once",
        body.approvedBy ?? "api",
        body.reason,
      );
      if (!resolution) return c.json({ error: "Approval request not found or already approved" }, 404);

      this.auditService?.append({
        sessionId: resolution.request.sessionId ?? `approval:${resolution.request.id}`,
        agentId: resolution.request.agentId,
        toolName: resolution.request.toolName,
        toolArgs: resolution.request.toolArgs,
        toolResultSummary: JSON.stringify({
          approvalRequestId: resolution.request.id,
          decision: "approved",
          scope: resolution.rule.scope,
        }),
        approvalStatus: "approved",
        approvalBy: resolution.rule.approvedBy,
      });

      return c.json({
        request: resolution.request,
        rule: resolution.rule,
        pendingCount: this.approvalManager.countPending(),
      });
    });

    app.post("/api/approvals/:id/reject", async (c) => {
      await this.ensureDb();
      const body = await c.req.json().catch(() => ({})) as {
        deniedBy?: string;
        reason?: string;
      };
      const request = this.approvalManager.reject(
        c.req.param("id"),
        body.deniedBy ?? "api",
        body.reason,
      );
      if (!request) return c.json({ error: "Approval request not found or already rejected" }, 404);

      this.auditService?.append({
        sessionId: request.sessionId ?? `approval:${request.id}`,
        agentId: request.agentId,
        toolName: request.toolName,
        toolArgs: request.toolArgs,
        toolResultSummary: JSON.stringify({
          approvalRequestId: request.id,
          decision: "rejected",
          reason: request.decisionReason ?? null,
        }),
        approvalStatus: "denied",
        approvalBy: request.decisionBy,
      });

      return c.json({
        request,
        pendingCount: this.approvalManager.countPending(),
      });
    });

    // ── Capability Debug (Issue 09: visualize tool resolution for a request context) ──
    app.get("/api/capabilities/debug", async (c) => {
      await this.ensureDb();
      const ctx = createRequestContext({
        surface: (c.req.query("surface") as RequestSurface) ?? "panel",
        role: (c.req.query("role") as "admin" | "user" | "guest" | undefined) ?? undefined,
        sessionId: c.req.query("sessionId") || undefined,
        userId: c.req.query("userId") || undefined,
        channelId: c.req.query("channelId") || undefined,
        model: c.req.query("model") || undefined,
      });
      const registry = this.createContextualToolRegistry(ctx);
      const resolved = this.ensureCapabilityResolver().resolve(ctx, registry);
      return c.json({
        context: {
          surface: ctx.surface,
          role: ctx.role,
          sessionId: ctx.sessionId ?? null,
          userId: ctx.userId ?? null,
          channelId: ctx.channelId ?? null,
          model: ctx.model ?? null,
          isTrusted: ctx.isTrusted,
        },
        totals: {
          registered: registry.listNames().length,
          visible: resolved.visibleToolNames.length,
          excludedByTier: resolved.excludedByTier.length,
          excludedBySurface: resolved.excludedBySurface.length,
          excludedByPermission: resolved.excludedByPermission.length,
        },
        visibleToolNames: [...resolved.visibleToolNames].sort(),
        excludedByTier: [...resolved.excludedByTier].sort(),
        excludedBySurface: [...resolved.excludedBySurface].sort(),
        excludedByPermission: [...resolved.excludedByPermission].sort(),
      });
    });

    app.get("/api/agent/debug/latest", async (c) => {
      await this.ensureDb();
      const sessionId = c.req.query("sessionId") || undefined;
      if (!sessionId) {
        return c.json({ error: "Missing required query: sessionId" }, 400);
      }
      const snapshot = this.agentDebugSnapshots.get(sessionId);
      if (!snapshot) {
        return c.json({ error: "No debug snapshot captured for this session yet" }, 404);
      }
      return c.json(snapshot);
    });

    // ── Insights (Phase 4: analytics from session/message history) ──
    app.get("/api/insights", async (c) => {
      const store = await this.getSessionStore();
      const limitSessions = Number(c.req.query("limitSessions") ?? 200);
      const limitMessagesPerSession = Number(c.req.query("limitMessagesPerSession") ?? 200);
      const sessions = store.listSessions({ limit: limitSessions, offset: 0 });
      const messages = sessions.flatMap((session) => store.getMessages(session.id, limitMessagesPerSession));
      const report = new InsightsEngine().generateReport(sessions, messages);
      return c.json({
        ...report,
        generatedAt: Date.now(),
        source: {
          sessions: sessions.length,
          messages: messages.length,
          limitSessions,
          limitMessagesPerSession,
        },
      });
    });

    // ── Learning (Phase 6: self-learning + A/B testing) ──

    app.get("/api/learning/stats", async (c) => {
      if (!this.learningLoop) return c.json({ error: "Learning not initialized" }, 503);
      const stats = this.learningLoop.getStats();
      const lowQuality = this.learningLoop.evaluator.getLowQualitySessions();
      return c.json({ ...stats, lowQualityCount: lowQuality.length });
    });

    app.post("/api/learning/cycle", async (c) => {
      if (!this.learningLoop) return c.json({ error: "Learning not initialized" }, 503);
      const body = await c.req.json().catch(() => ({})) as { sessionIds?: string[] };
      const store = await this.getSessionStore();
      const sessions: Parameters<LearningLoop["runCycle"]>[0] = [];
      for (const sid of (body.sessionIds ?? [])) {
        const session = store.getSession(sid);
        const msgs = store.getMessages(sid, 200);
        if (session && msgs.length > 0) {
          sessions.push({
            id: session.id,
            messageCount: session.messageCount,
            toolCallCount: session.toolCallCount,
            endReason: session.endReason ?? undefined,
            inputTokens: session.inputTokens,
            outputTokens: session.outputTokens,
            messages: msgs.map(m => ({ role: m.role, content: m.content ?? "" })),
          });
        }
      }
      const report = this.learningLoop.runCycle(sessions);
      return c.json(report);
    });

    app.get("/api/learning/knowledge", async (c) => {
      if (!this.learningLoop) return c.json({ error: "Learning not initialized" }, 503);
      const category = c.req.query("category") as KnowledgeEntry["category"] | undefined;
      const entries = this.learningLoop.knowledge.list(category);
      return c.json({ entries, count: entries.length });
    });

    app.delete("/api/learning/knowledge/:id", async (c) => {
      if (!this.learningLoop) return c.json({ error: "Learning not initialized" }, 503);
      this.learningLoop.knowledge.delete(c.req.param("id"));
      return c.json({ ok: true });
    });

    app.post("/api/feedback", async (c) => {
      if (!this.learningLoop) return c.json({ error: "Learning not initialized" }, 503);
      const body = await c.req.json() as {
        sessionId: string; signal: "positive" | "negative" | "neutral";
        type?: "explicit" | "implicit"; rating?: number; comment?: string;
        messageId?: number; metadata?: Record<string, unknown>;
      };
      if (!body.sessionId || !body.signal) {
        return c.json({ error: "Missing sessionId and signal" }, 400);
      }
      const entry = this.learningLoop.feedback.record(body.sessionId, {
        type: body.type ?? "explicit",
        signal: body.signal,
        rating: body.rating,
        comment: body.comment,
        messageId: body.messageId,
        metadata: body.metadata,
      });
      return c.json(entry);
    });

    app.get("/api/feedback", async (c) => {
      if (!this.learningLoop) return c.json({ error: "Learning not initialized" }, 503);
      const sessionId = c.req.query("sessionId");
      if (sessionId) {
        const entries = this.learningLoop.feedback.getSessionFeedback(sessionId);
        return c.json({ entries });
      }
      const stats = this.learningLoop.feedback.getStats();
      return c.json({ stats });
    });

    app.get("/api/experiments", async (c) => {
      if (!this.abTestFramework) return c.json({ error: "A/B testing not initialized" }, 503);
      const status = c.req.query("status") as "draft" | "running" | "paused" | "completed" | undefined;
      const experiments = this.abTestFramework.listExperiments(status);
      return c.json({ experiments });
    });

    app.post("/api/experiments", async (c) => {
      if (!this.abTestFramework) return c.json({ error: "A/B testing not initialized" }, 503);
      const body = await c.req.json();
      const experiment = this.abTestFramework.createExperiment(body);
      return c.json(experiment);
    });

    app.post("/api/experiments/:id/start", async (c) => {
      if (!this.abTestFramework) return c.json({ error: "A/B testing not initialized" }, 503);
      this.abTestFramework.startExperiment(c.req.param("id"));
      return c.json({ ok: true });
    });

    app.post("/api/experiments/:id/pause", async (c) => {
      if (!this.abTestFramework) return c.json({ error: "A/B testing not initialized" }, 503);
      this.abTestFramework.pauseExperiment(c.req.param("id"));
      return c.json({ ok: true });
    });

    app.get("/api/experiments/:id/stats", async (c) => {
      if (!this.abTestFramework) return c.json({ error: "A/B testing not initialized" }, 503);
      const stats = this.abTestFramework.getVariantStats(c.req.param("id"));
      return c.json({ stats });
    });

    // ── Agent Chat ──
    app.post("/api/chat", async (c) => {
      const body = await c.req.json();
      const { message, sessionId, history, stream, skill, model, surface, debug } = body;
      await this.ensureDb();

      // Build request context from surface
      const requestContext = createRequestContext({
        surface: (surface as RequestSurface) ?? "panel",
        sessionId,
        model,
      });

      // Resolve adapter: try model-based resolution, then default
      let adapter: ModelAdapter | null = this.resolveAdapterForModel(model);
      if (!adapter) {
        // Try credential pool fallback
        if (model && this.config.credentialPool && this.config.modelRouter) {
          const resolved = this.config.modelRouter.resolve(model);
          const cred = this.config.credentialPool.acquireLease();
          if (cred) {
            const provider = resolved.provider !== "unknown" ? resolved.provider : cred.provider;
            const { OpenAIAdapter } = await import("../agent/adapters/openai.js");
            const { AnthropicAdapter } = await import("../agent/adapters/anthropic.js");
            adapter = provider === "anthropic"
              ? new AnthropicAdapter(cred.accessToken, cred.baseUrl)
              : new OpenAIAdapter(cred.accessToken, cred.baseUrl);
          }
        }
      }
      if (!adapter && !this.adapter) {
        return c.json({ error: "No model adapter configured" }, 503);
      }
      adapter = adapter ?? this.adapter!;

      // Resolve the actual model ID (strip provider prefix for the API call)
      let resolvedModelId = model;
      if (model && this.modelsConfig) {
        try {
          const ref = resolveModelRef(model, this.modelsConfig);
          resolvedModelId = ref.modelId;
        } catch {
          // Keep original model string
        }
      }

      const baseAgentConfig = resolvedModelId
        ? { ...this.config.agentConfig, model: resolvedModelId }
        : this.config.agentConfig ?? {};
      const skillDef =
        skill && this.config.skillLoader
          ? this.config.skillLoader.get(skill) ?? null
          : null;
      const promptDebug = await this.buildPromptDebugSnapshot(
        message,
        baseAgentConfig,
        skillDef,
      );
      const agentConfig = this.buildEffectiveAgentConfig(
        baseAgentConfig,
        skillDef,
        promptDebug,
      );

      // Build per-request tools (includes TodoStore + Canvas)
      const requestTools = this.buildRequestTools(requestContext);
      const effectiveTools = this.buildEffectiveToolRegistry(requestTools, skillDef);
      const debugRequested = debug === true;
      const debugSeed: AgentDebugSnapshotSeed = {
        request: {
          model: agentConfig.model ?? DEFAULT_AGENT_CONFIG.model,
          surface: requestContext.surface,
          skill: skillDef?.manifest.name ?? null,
          toolCount: effectiveTools.getDefinitions().length,
          historyMessages: Array.isArray(history) ? history.length : 0,
          conversationMessages: 0,
        },
        prompt: promptDebug,
      };

      const agent = new AgentEngine(
        adapter,
        effectiveTools,
        agentConfig,
        {
          orchestrator: new SubagentOrchestrator({
            adapter,
            parentToolRegistry: effectiveTools,
            agentConfig,
          }),
          depth: 0,
          captureDebug: debugRequested,
          debugSnapshot: debugSeed,
        },
      );

      if (stream) {
        return streamSSE(c, async (sseStream) => {
          const result = await agent.run(message, history ?? [], (text) => {
            sseStream.writeSSE({
              data: JSON.stringify({ type: "content", content: text }),
            });
          });
          sseStream.writeSSE({
            data: JSON.stringify({
              type: "done",
              result: {
                turns: result.turns,
                usage: result.usage,
                finished: result.finished,
                stopReason: result.stopReason,
                toolCalls: result.toolCalls,
                compression: result.compression,
                debug: result.debug ?? null,
              },
            }),
          });
          sseStream.writeSSE({ data: "[DONE]" });

          if (sessionId) {
            if (result.debug) {
              this.agentDebugSnapshots.set(sessionId, result.debug);
            }
            if (result.content) {
              this.getSessionStore().then((store) => {
                store.appendMessage(sessionId, { role: "user", content: message });
                store.appendMessage(sessionId, { role: "assistant", content: result.content });
                // Fire-and-forget learning cycle
                this.triggerLearningCycle(store, sessionId, result).catch(() => {});
              }).catch(() => {});
            }
          }
        });
      }

      const result = await agent.run(message, history ?? []);

      // Fallback: if primary model failed and fallbacks are configured
      if (!result.finished && this.config.fallbackModels?.length) {
        for (const fbRef of this.config.fallbackModels) {
          try {
            const fbAdapter = this.resolveAdapterForModel(fbRef);
            if (!fbAdapter) continue;

            let fbModelId = fbRef;
            if (this.modelsConfig) {
              try {
                const ref = resolveModelRef(fbRef, this.modelsConfig);
                fbModelId = ref.modelId;
              } catch { /* keep original */ }
            }

            const fbAgent = new AgentEngine(
              fbAdapter,
              effectiveTools,
              { ...agentConfig, model: fbModelId },
              debugRequested
                ? {
                    captureDebug: true,
                    debugSnapshot: {
                      ...debugSeed,
                      request: {
                        ...debugSeed.request,
                        model: fbModelId,
                      },
                    },
                  }
                : undefined,
            );
            const fbResult = await fbAgent.run(message, history ?? []);
            if (fbResult.finished) {
              // Save and return fallback result
              if (sessionId) {
                const store = await this.getSessionStore();
                store.appendMessage(sessionId, { role: "user", content: message });
                store.appendMessage(sessionId, { role: "assistant", content: fbResult.content });
                if (fbResult.debug) {
                  this.agentDebugSnapshots.set(sessionId, fbResult.debug);
                }
              }
              return c.json(fbResult);
            }
          } catch {
            // Try next fallback
          }
        }
      }

      if (sessionId) {
        const store = await this.getSessionStore();
        store.appendMessage(sessionId, {
          role: "user",
          content: message,
        });
        store.appendMessage(sessionId, {
          role: "assistant",
          content: result.content,
        });
        if (result.debug) {
          this.agentDebugSnapshots.set(sessionId, result.debug);
        }
        // Fire-and-forget learning cycle
        this.triggerLearningCycle(store, sessionId, result).catch(() => {});
      }

      return c.json(result);
    });

    // ── Tools ──
    app.get("/api/tools", (c) => {
      const mcpInfo = this.mcpManager?.listConnections() ?? [];
      // Support surface query parameter for context-aware tool listing
      const surface = (c.req.query("surface") as RequestSurface) ?? "panel";
      const requestTools = this.buildRequestTools(createRequestContext({ surface }));
      const allTools = requestTools.getDefinitions().map((t) => ({
        name: t.name,
        description: t.description?.slice(0, 120),
      }));
      return c.json({
        tools: allTools,
        count: allTools.length,
        mcp: mcpInfo,
        dangerousTools: this.dangerousTools,
        surface,
      });
    });

    app.post("/api/tools/dangerous", async (c) => {
      const body = await c.req.json().catch(() => ({})) as { enabled?: boolean };
      const enabled = body.enabled === true;
      this.dangerousTools = enabled;
      const label = enabled ? "enabled" : "disabled";
      console.log(`[gateway] Dangerous host tools ${label}`);
      return c.json({ ok: true, dangerousTools: enabled });
    });

    // ── Voice ──
    app.get("/api/voice/voices", (c) => {
      if (!this.voiceManager) {
        return c.json({
          enabled: false,
          sttProvider: null,
          ttsProvider: null,
          language: null,
          voices: [],
        });
      }
      const config = this.voiceManager.getConfig();
      return c.json({
        enabled: true,
        sttProvider: config.sttProvider,
        ttsProvider: config.ttsProvider,
        language: config.language ?? null,
        defaultVoiceId: config.voiceId ?? null,
        voices: this.voiceManager.getVoices(),
      });
    });

    app.post("/api/voice/synthesize", async (c) => {
      if (!this.voiceManager) {
        return c.json({ error: "Voice manager not configured" }, 503);
      }
      const body = await c.req.json().catch(() => ({})) as { text?: string };
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text) {
        return c.json({ error: "Missing required field: text" }, 400);
      }
      try {
        const result = await this.voiceManager.synthesize(text);
        if (result.audioBuffer.length === 0) {
          return c.json({ error: "Voice synthesis unavailable for the current provider" }, 503);
        }
        const mime =
          result.format === "wav"
            ? "audio/wav"
            : result.format === "ogg"
              ? "audio/ogg"
              : "audio/mpeg";
        return new Response(result.audioBuffer, {
          headers: {
            "Content-Type": mime,
            "X-Voice-Format": result.format,
            "X-Voice-Duration": String(result.duration),
          },
        });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 500);
      }
    });

    app.post("/api/voice/transcribe", async (c) => {
      if (!this.voiceManager) {
        return c.json({ error: "Voice manager not configured" }, 503);
      }
      const body = await c.req.json().catch(() => ({})) as {
        audioBase64?: string;
        format?: string;
      };
      const encoded = typeof body.audioBase64 === "string" ? body.audioBase64.trim() : "";
      if (!encoded) {
        return c.json({ error: "Missing required field: audioBase64" }, 400);
      }
      const normalized = encoded.includes(",") ? encoded.split(",").pop() ?? "" : encoded;
      try {
        const audioBuffer = Buffer.from(normalized, "base64");
        const result = await this.voiceManager.transcribe(audioBuffer, body.format ?? "wav");
        return c.json(result);
      } catch (err) {
        return c.json({ error: (err as Error).message }, 500);
      }
    });

    // ── Skills ──
    app.get("/api/skills", (c) => {
      const skills = this.config.skillLoader?.list() ?? [];
      return c.json({ skills: skills.map((s) => ({ name: s.name, version: s.version, description: s.description })) });
    });

    app.get("/api/skills/:name", (c) => {
      const loader = this.config.skillLoader;
      if (!loader) return c.json({ error: "skill loader not configured" }, 503);
      const skill = loader.get(c.req.param("name"));
      if (!skill) return c.json({ error: "skill not found" }, 404);
      const m = skill.manifest;
      return c.json({
        name: m.name, version: m.version, description: m.description ?? null,
        systemPrompt: skill.systemPrompt,
        tools: m.tools ?? null,
        model: m.model ?? null,
        temperature: m.temperature ?? null,
        maxTokens: m.maxTokens ?? null,
      });
    });

    // ── Extensions ──
    app.get("/api/extensions", (c) => {
      const exts = this.config.extensionLoader?.listLoaded() ?? [];
      return c.json({ extensions: exts });
    });

    // ── Plugins ──
    app.get("/api/plugins", (c) => {
      const plugins = this.pluginRegistry?.listPlugins() ?? [];
      return c.json({ plugins, count: plugins.length });
    });

    // ── Unified Contributions ──
    app.get("/api/contributions", (c) => {
      const contributions = this.listContributions();
      return c.json({
        contributions,
        summary: summarizeContributions(contributions),
      });
    });

    // ── Channel Management ──
    app.get("/api/channels", (c) => {
      if (!this.channelRegistry) return c.json({ channels: [] });
      return c.json({ channels: this.channelRegistry.listChannels() });
    });

    app.get("/api/channels/:id", (c) => {
      const id = c.req.param("id");
      if (!this.channelRegistry) return c.json({ error: "channel registry not configured" }, 503);
      const ch = this.channelRegistry.getChannel(id);
      if (!ch) return c.json({ error: "channel not found" }, 404);
      const info = this.channelRegistry.listChannels().find((x) => x.id === id);
      return c.json({ ...info, platform: ch.platform });
    });

    app.post("/api/channels/:id/start", async (c) => {
      const id = c.req.param("id");
      if (!this.channelRegistry) return c.json({ error: "channel registry not configured" }, 503);
      try {
        await this.channelRegistry.startChannel(id);
        return c.json({ ok: true });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 500);
      }
    });

    app.post("/api/channels/:id/stop", async (c) => {
      const id = c.req.param("id");
      if (!this.channelRegistry) return c.json({ error: "channel registry not configured" }, 503);
      try {
        await this.channelRegistry.stopChannel(id);
        return c.json({ ok: true });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 500);
      }
    });

    // ── Webhook Channel (inbound) ──
    app.post("/api/channels/webhook", async (c) => {
      if (!this.adapter) {
        return c.json({ error: "No model adapter configured" }, 503);
      }
      await this.ensureDb();

      const body = await c.req.json().catch(() => null);
      if (!body || !body.content) {
        return c.json({ error: "Missing required field: content" }, 400);
      }

      const webhookSecret = this.config.webhookSecret;
      if (webhookSecret) {
        const provided = c.req.header("X-Webhook-Secret");
        if (provided !== webhookSecret) {
          return c.json({ error: "Invalid webhook secret" }, 401);
        }
      }

      const agent = new AgentEngine(
        this.adapter,
        this.buildRequestTools(createRequestContext({ surface: "webhook", role: "user" })),
        this.config.agentConfig,
      );

      try {
        const result = await agent.run(body.content);
        return c.json({
          reply: result.content,
          turns: result.turns,
          finished: result.finished,
          usage: result.usage,
        });
      } catch (err) {
        return c.json({ error: (err as Error).message }, 500);
      }
    });

    return app;
  }

  /** Get the Hono app (for testing or custom server). */
  getApp(): Hono {
    return this.app;
  }

  /** Start the server (requires @hono/node-server). */
  async start(): Promise<void> {
    const { port, host } = this.config;

    await this.getSessionStore();
    await this.ensureDb();

    try {
      const { serve } = await import("@hono/node-server");
      serve({
        fetch: this.app.fetch,
        port,
        hostname: host,
      });
      console.log(`OpenHermes gateway running on http://${host}:${port}`);
    } catch {
      console.error(
        "Failed to start server. Install @hono/node-server: pnpm add @hono/node-server",
      );
      throw new Error("Server start failed");
    }
  }

  /** Close resources. */
  async close(): Promise<void> {
    this.cronService?.stop();
    await this.browserService?.stop();
    await this.channelRegistry?.stopAll();
    await this.mcpManager?.disconnectAll();
    await this.canvasHost?.stop();
    await this.pluginRegistry?.stopAll();
    this.workerPool.killAll();
    this.dbManager?.close();
    this.sessionStore?.close();
  }
}
