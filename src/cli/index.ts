#!/usr/bin/env node
/** CLI entry point — Commander.js based command-line interface. */

import { Command } from "commander";
import { loadConfig, generateDefaultConfig } from "../config/loader.js";
import { resolveModelRef, createAdapterFromProvider, getPrimaryModel, getFallbackModels } from "../config/resolver.js";
import { GatewayServer } from "../gateway/server.js";
import { AgentEngine } from "../agent/engine.js";
import type { ModelAdapter } from "../agent/adapters/base.js";
import { OpenAIAdapter } from "../agent/adapters/openai.js";
import { ExtensionLoader } from "../extensions/loader.js";
import { SkillLoader } from "../skills/loader.js";
import { PluginRegistry } from "../plugins/registry.js";
import { discoverAndRegister } from "../plugins/loader.js";
import { CredentialPool } from "../core/credentials/pool.js";
import { ModelRouter } from "../core/routing/resolver.js";
import { McpManager } from "../mcp/manager.js";
import { registerMcpTools } from "../mcp/tools.js";
import { ChannelRegistry } from "../channels/registry.js";
import { TelegramAdapter } from "../channels/telegram.js";
import { CronService } from "../cron/service.js";
import { CanvasHost } from "../canvas/host.js";
import { MemoryManager } from "../core/memory/manager.js";
import { BrowserService } from "../browser/service.js";
import { VoiceManager } from "../core/voice/voice.js";
import { createRequestContext, createInternalContext } from "../capabilities/context.js";
import { setLogLevel, log } from "../utils/logger.js";
import { runOnboard } from "./onboard.js";
import type { OnboardOptions } from "./onboard.js";

const VERSION = "0.1.0";

export function buildCLI(): Command {
  const program = new Command();

  program
    .name("openhermes")
    .description("Unified AI Gateway & Agent Platform")
    .version(VERSION);

  // ── start ──
  program
    .command("start")
    .description("Start the OpenHermes gateway server")
    .option("-p, --port <number>", "Port to listen on", "8787")
    .option("--host <string>", "Host to bind to", "127.0.0.1")
    .option("-c, --config <path>", "Path to config file")
    .option("--token <string>", "Service auth token")
    .action(async (opts) => {
      const config = loadConfig({
        configFile: opts.config,
        overrides: {
          gateway: {
            port: Number(opts.port),
            host: opts.host,
            serviceToken: opts.token,
          },
        },
      });

      setLogLevel(config.logLevel as "debug" | "info" | "warn" | "error");
      log.info(`Starting OpenHermes v${VERSION}`);

      const providerNames = Object.keys(config.models.providers);
      if (providerNames.length === 0) {
        log.warn("No model providers configured. Agent endpoints will return 503.");
        log.warn("Run 'openhermes config init' to generate a config file.");
      }

      // Resolve primary model and create adapter
      const primaryModelRef = getPrimaryModel(config.agent.model);
      let adapter: ModelAdapter | undefined;
      let resolvedModelId = primaryModelRef;

      try {
        const resolved = resolveModelRef(primaryModelRef, config.models);
        adapter = createAdapterFromProvider(resolved);
        resolvedModelId = resolved.modelId;
        log.info(`Primary model: ${primaryModelRef} → ${resolved.api} @ ${resolved.baseUrl}`);
      } catch (err) {
        log.warn(`Failed to resolve primary model "${primaryModelRef}": ${(err as Error).message}`);
        // Fallback: try first provider with OpenAI adapter
        if (providerNames.length > 0) {
          const firstProvider = config.models.providers[providerNames[0]!]!;
          adapter = new OpenAIAdapter(
            firstProvider.apiKey ?? "",
            firstProvider.baseUrl,
          );
          log.info(`Using first provider "${providerNames[0]}" as fallback adapter`);
        }
      }

      const server = new GatewayServer({
        port: config.gateway.port,
        host: config.gateway.host,
        serviceToken: config.gateway.serviceToken,
        webhookSecret: config.gateway.webhookSecret,
        dbPath: config.session.dbPath,
        fallbackModels: getFallbackModels(config.agent.model),
        agentConfig: {
          model: resolvedModelId,
          systemPrompt: config.agent.systemPrompt,
          maxTurns: config.agent.maxTurns,
          maxTokens: config.agent.maxTokens,
          temperature: config.agent.temperature,
          maxRetries: config.agent.retry.maxRetries,
          retryBackoffMs: config.agent.retry.backoffMs,
          retryBackoffMaxMs: config.agent.retry.backoffMaxMs,
          retryJitter: config.agent.retry.jitter,
        },
      });

      if (adapter) {
        server.setAdapter(adapter);
      }

      // Load plugins (primary runtime contribution path)
      const pluginRegistry = new PluginRegistry({
        toolRegistry: server.getToolRegistry(),
      });
      const pluginDir = config.pluginsDir ?? "./plugins";
      const pluginLoad = await discoverAndRegister(pluginRegistry, {
        pluginDirs: [pluginDir],
      });
      if (pluginRegistry.size > 0) {
        try {
          await pluginRegistry.initAll();
          await pluginRegistry.startAll();
          log.info(`Plugins: ${pluginRegistry.size} loaded (${pluginLoad.failed} failed)`);
        } catch (err) {
          log.warn(`Plugin startup incomplete: ${(err as Error).message}`);
        }
      }
      server.setPluginRegistry(pluginRegistry);

      // Load extensions
      const extDir = config.extensionsDir ?? "./extensions";
      const extLoader = new ExtensionLoader(extDir, {
        toolRegistry: server.getToolRegistry(),
      });
      await extLoader.load();

      // Load skills
      const skillDir = config.skillsDir ?? "./skills";
      const skillLoader = new SkillLoader(skillDir);
      await skillLoader.load();

      server.setSkillLoader(skillLoader);
      server.setExtensionLoader(extLoader);

      // Build credential pool from providers
      const pool = new CredentialPool();
      for (const [name, provider] of Object.entries(config.models.providers)) {
        if (!provider.apiKey) continue;
        pool.add({
          id: `provider-${name}`,
          provider: name,
          label: name,
          authType: "api_key",
          priority: 0,
          source: "config",
          accessToken: provider.apiKey,
          baseUrl: provider.baseUrl,
        });
      }
      server.setCredentialPool(pool);
      log.info(`Credential pool: ${pool.size} provider(s) loaded`);

      // Build model router
      const modelRouter = new ModelRouter();
      server.setModelRouter(modelRouter);

      // Store full config for fallback resolution
      server.setModelsConfig(config.models);

      // Initialize MCP manager
      if (config.mcp?.servers && Object.keys(config.mcp.servers).length > 0) {
        const mcpManager = new McpManager();
        try {
          await mcpManager.connectAll(config.mcp.servers);
          const registered = registerMcpTools(mcpManager, server.getToolRegistry());
          log.info(`MCP: ${registered} tool(s) registered from ${Object.keys(config.mcp.servers).length} server(s)`);
          server.setMcpManager(mcpManager);
        } catch (err) {
          log.warn(`MCP initialization failed: ${(err as Error).message}`);
        }
      }

      // Initialize channels
      const channelRegistry = new ChannelRegistry();
      channelRegistry.setSessionStoreFactory(() => server.getSessionStore());
      const baseAgentConfig = {
        model: resolvedModelId,
        systemPrompt: config.agent.systemPrompt,
        maxTurns: config.agent.maxTurns,
        maxTokens: config.agent.maxTokens,
        temperature: config.agent.temperature,
        maxRetries: config.agent.retry.maxRetries,
        retryBackoffMs: config.agent.retry.backoffMs,
        retryBackoffMaxMs: config.agent.retry.backoffMaxMs,
        retryJitter: config.agent.retry.jitter,
      };
      channelRegistry.setAgentFactory((model) => {
        const channelCtx = createRequestContext({ surface: "channel", role: "user" });
        return new AgentEngine(
          adapter ?? new OpenAIAdapter("", ""),
          server.buildRequestTools(channelCtx),
          model ? { ...baseAgentConfig, model } : baseAgentConfig,
        );
      });

      if (config.channels?.telegram?.enabled && config.channels.telegram.botToken) {
        const tgAdapter = new TelegramAdapter({
          channelId: "telegram-main",
          enabled: true,
          options: {
            botToken: config.channels.telegram.botToken,
          },
        });
        channelRegistry.register(tgAdapter);
        server.setChannelRegistry(channelRegistry);
        log.info("Telegram channel registered");
      }

      // Initialize cron
      if (config.cron?.jobs?.length) {
        const cronService = new CronService(config.cron);
        cronService.setAgentFactory((model) => {
          const cronCtx = createInternalContext();
          return new AgentEngine(
            adapter ?? new OpenAIAdapter("", ""),
            server.buildRequestTools(cronCtx),
            model ? { ...baseAgentConfig, model } : baseAgentConfig,
          );
        });
        cronService.setChannelRegistry(channelRegistry);
        cronService.start();
        server.setCronService(cronService);
        log.info(`Cron: ${config.cron.jobs.length} job(s) scheduled`);
      }

      // Initialize MemoryManager
      try {
        const memoryManager = new MemoryManager();
        await memoryManager.initialize();
        server.setMemoryManager(memoryManager);
        log.info("Memory manager initialized");
      } catch (err) {
        log.warn(`Memory manager skipped: ${(err as Error).message}`);
      }

      // Initialize Canvas host (non-fatal — graceful degradation)
      try {
        const canvasHost = new CanvasHost({ port: 8788 });
        await canvasHost.start();
        server.setCanvasHost(canvasHost);
        log.info(`Canvas: serving on ${canvasHost.getBaseUrl()}`);
      } catch (err) {
        log.warn(`Canvas host skipped: ${(err as Error).message}`);
        log.warn("Canvas features unavailable. Gateway continues without Canvas.");
      }

      // Initialize Browser service (lazy — only starts Chrome when tool is used)
      if (config.browser?.enabled !== false) {
        const browserService = new BrowserService({
          cdpPort: config.browser?.cdpPort,
          headless: config.browser?.headless,
          executablePath: config.browser?.executablePath,
          noSandbox: config.browser?.noSandbox,
        });
        server.setBrowserService(browserService);
        log.info("Browser automation ready (lazy start)");
      }

      if (config.voice) {
        server.setVoiceManager(new VoiceManager(config.voice));
        log.info(`Voice manager ready (stt: ${config.voice.sttProvider}, tts: ${config.voice.ttsProvider})`);
      }

      // Enable dangerous host tools (shell, file read/write/edit) only when explicitly opted in
      if (config.dangerousTools === true) {
        server.setDangerousTools(true);
        log.info("Dangerous host tools ENABLED (shell, file read/write/edit)");
      } else {
        log.info("Dangerous host tools disabled (set dangerousTools: true to enable)");
      }

      // Initialize Learning system (Phase 6: self-learning + A/B testing)
      if (config.learning?.enabled !== false) {
        try {
          await server.initializeLearning(config.learning);
          log.info(`Learning system initialized (autoInject: ${config.learning?.autoInject ?? true}, minConfidence: ${config.learning?.minConfidence ?? 0.6})`);
        } catch (err) {
          log.warn(`Learning system skipped: ${(err as Error).message}`);
        }
      }

      try {
        await server.start();
      } catch (err) {
        log.error("Failed to start server", err);
        process.exit(1);
      }
    });

  // ── onboard ──
  program
    .command("onboard")
    .description("One-click setup: environment check, config generation, optional daemon install")
    .option("--provider <name>", "Model provider (deepseek|openai|anthropic|ollama)")
    .option("--api-key <key>", "API Key for the provider")
    .option("--base-url <url>", "Custom API base URL")
    .option("-p, --port <number>", "Port to listen on", "8787")
    .option("--host <string>", "Host to bind to", "0.0.0.0")
    .option("--install-daemon", "Install pm2 daemon with auto-restart")
    .option("-y, --yes", "Skip all prompts, use defaults")
    .option("--force", "Force reconfigure even if config exists")
    .action(async (opts) => {
      const onboardOpts: OnboardOptions = {
        provider: opts.provider,
        apiKey: opts.apiKey,
        baseUrl: opts.baseUrl,
        port: opts.port ? Number(opts.port) : undefined,
        host: opts.host,
        installDaemon: opts.installDaemon ?? false,
        yes: opts.yes ?? false,
        force: opts.force ?? false,
      };
      await runOnboard(onboardOpts);
    });

  // ── config ──
  program
    .command("config")
    .description("Manage configuration")
    .command("init")
    .description("Generate a default config file")
    .option("-o, --output <path>", "Output file path", "openhermes.json5")
    .action(async (opts) => {
      const { writeFileSync } = await import("node:fs");
      const { resolve } = await import("node:path");
      const content = generateDefaultConfig();
      const outputPath = resolve(opts.output);
      writeFileSync(outputPath, content, "utf-8");
      console.log(`Config file written to ${outputPath}`);
    });

  // ── version ──
  program
    .command("version")
    .description("Print version information")
    .action(() => {
      console.log(`OpenHermes v${VERSION}`);
      console.log(`Node.js ${process.version}`);
    });

  return program;
}

/** Main entry point for CLI. */
export async function main(): Promise<void> {
  const program = buildCLI();
  await program.parseAsync(process.argv);
}
