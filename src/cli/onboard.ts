/** onboard — One-click setup command for OpenHermes.
 *
 * Environment check → Interactive config → Generate files →
 * Optional pm2 daemon → Print summary.
 */

import { createInterface } from "node:readline";
import { existsSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { randomBytes } from "node:crypto";
import { execSync } from "node:child_process";
import { loadConfig } from "../config/loader.js";

// ── Types ──

export interface OnboardOptions {
  provider?: string;
  apiKey?: string;
  baseUrl?: string;
  port?: number;
  host?: string;
  installDaemon?: boolean;
  yes?: boolean;
  force?: boolean;
}

interface ProviderPreset {
  name: string;
  baseUrl: string;
  api: "openai" | "anthropic" | "ollama";
  models: { id: string; name: string }[];
  envKeyPrefix: string;
}

interface OnboardAnswers {
  provider: string;
  apiKey: string;
  baseUrl: string;
  port: number;
  host: string;
}

// ── Provider presets ──

const PROVIDER_PRESETS: Record<string, ProviderPreset> = {
  deepseek: {
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    api: "openai",
    models: [
      { id: "deepseek-chat", name: "DeepSeek Chat" },
      { id: "deepseek-reasoner", name: "DeepSeek Reasoner" },
    ],
    envKeyPrefix: "DEEPSEEK",
  },
  openai: {
    name: "OpenAI",
    baseUrl: "",
    api: "openai",
    models: [
      { id: "gpt-4o", name: "GPT-4o" },
      { id: "gpt-4o-mini", name: "GPT-4o Mini" },
    ],
    envKeyPrefix: "OPENAI",
  },
  anthropic: {
    name: "Anthropic",
    baseUrl: "",
    api: "anthropic",
    models: [{ id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6" }],
    envKeyPrefix: "ANTHROPIC",
  },
  ollama: {
    name: "Ollama (local)",
    baseUrl: "http://localhost:11434/v1",
    api: "ollama",
    models: [],
    envKeyPrefix: "OLLAMA",
  },
};

// ── Helpers ──

function log(msg: string): void {
  console.log(`  ${msg}`);
}

function logStep(step: string): void {
  console.log(`\n\x1b[1m==>\x1b[0m ${step}`);
}

function logOk(msg: string): void {
  console.log(`  \x1b[32m✔\x1b[0m ${msg}`);
}

function logWarn(msg: string): void {
  console.log(`  \x1b[33m⚠\x1b[0m ${msg}`);
}

function logErr(msg: string): void {
  console.log(`  \x1b[31m✖\x1b[0m ${msg}`);
}

/** Ask a question, return user input. Empty input returns default. */
function ask(question: string, defaultValue?: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const prompt = defaultValue ? `${question} [${defaultValue}]: ` : `${question}: `;
  return new Promise((resolve) => {
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer.trim() || defaultValue || "");
    });
  });
}

/** Ask for a password (hidden input). */
function askSecret(question: string): Promise<string> {
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  return new Promise((res) => {
    rl.question(`${question}: `, (answer) => {
      rl.close();
      process.stderr.write("\n");
      res(answer.trim());
    });
  });
}

/** Ask a yes/no question. */
async function confirm(question: string, defaultYes = true): Promise<boolean> {
  const hint = defaultYes ? "[Y/n]" : "[y/N]";
  const answer = await ask(`${question} ${hint}`);
  if (!answer) return defaultYes;
  return answer.toLowerCase() === "y" || answer.toLowerCase() === "yes";
}

/** Pick from a list of options. */
async function pick(label: string, options: string[], defaultIdx = 0): Promise<string> {
  console.log(`\n  ${label}`);
  options.forEach((opt, i) => {
    const marker = i === defaultIdx ? ">" : " ";
    console.log(`  ${marker} ${i + 1}. ${opt}`);
  });
  const answer = await ask(`Choose (1-${options.length})`, String(defaultIdx + 1));
  const idx = parseInt(answer, 10) - 1;
  if (idx >= 0 && idx < options.length) return options[idx];
  return options[defaultIdx];
}

/** Run a shell command, throw on failure. */
function run(cmd: string, options?: { cwd?: string }): string {
  return execSync(cmd, { encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"], ...options }).trim();
}

/** Run a shell command, return true on success. */
function canRun(cmd: string): boolean {
  try {
    execSync(cmd, { encoding: "utf-8", stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

/** Generate a random hex token. */
function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString("hex");
}

// ── Step 1: Environment check ──

async function checkEnvironment(): Promise<void> {
  logStep("Step 1/5: Checking environment");

  // Node version
  const nodeVersion = process.version;
  const major = parseInt(nodeVersion.slice(1).split(".")[0]!, 10);
  if (major < 22) {
    logErr(`Node.js ${nodeVersion} detected. OpenHermes requires Node >= 22.`);
    log("Please install: https://nodejs.org/");
    process.exit(1);
  }
  logOk(`Node.js ${nodeVersion}`);

  // pnpm
  if (!canRun("pnpm --version")) {
    log("pnpm not found, installing...");
    run("npm install -g pnpm");
    logOk("pnpm installed");
  } else {
    logOk(`pnpm ${run("pnpm --version")}`);
  }

  // Project root detection
  const projectRoot = findProjectRoot();
  if (!projectRoot) {
    logErr("Cannot find project root (no package.json with name='openhermes' found).");
    log("Please run this command from the OpenHermes project directory.");
    process.exit(1);
  }
  logOk(`Project root: ${projectRoot}`);

  // Build check
  const distPath = resolve(projectRoot, "dist/index.js");
  if (!existsSync(distPath)) {
    log("dist/ not found, building...");
    run("pnpm build:all", { cwd: projectRoot });
    logOk("Build complete");
  } else {
    logOk("dist/ exists");
  }

  // Global CLI link
  const binName = "openhermes";
  if (!canRun(`${binName} --version`)) {
    // Ensure pnpm global bin dir is configured (required on fresh WSL2/macOS)
    if (!process.env.PNPM_HOME && !canRun("pnpm config get global-bin-dir")) {
      log("pnpm global bin directory not configured, running pnpm setup...");
      try {
        run("pnpm setup");
        logOk("pnpm setup complete");
        // pnpm setup modifies shell config; source PNPM_HOME for this session
        const homeDir = process.env.HOME || process.env.USERPROFILE || "";
        const bashrcPath = resolve(homeDir, ".bashrc");
        if (existsSync(bashrcPath)) {
          const bashrc = require("node:fs").readFileSync(bashrcPath, "utf-8");
          const match = bashrc.match(/export PNPM_HOME="([^"]+)"/);
          if (match?.[1]) {
            process.env.PNPM_HOME = match[1];
            const pathSep = process.platform === "win32" ? ";" : ":";
            if (!process.env.PATH?.includes(match[1])) {
              process.env.PATH = `${match[1]}${pathSep}${process.env.PATH}`;
            }
          }
        }
      } catch {
        logWarn("pnpm setup failed. You may need to run 'pnpm setup' manually and restart your shell.");
      }
    }
    log(`Registering "${binName}" command globally...`);
    try {
      run("pnpm link --global", { cwd: projectRoot });
      logOk(`"${binName}" command registered globally`);
    } catch {
      logWarn("pnpm link --global failed. Try running 'pnpm setup' first, then re-run onboard.");
      logWarn("You can still use: node dist/index.js onboard");
    }
  } else {
    logOk(`"${binName}" command available`);
  }
}

/** Walk up from cwd to find project root (directory with package.json name=openhermes). */
function findProjectRoot(): string | null {
  let dir = process.cwd();
  for (let i = 0; i < 20; i++) {
    const pkgPath = resolve(dir, "package.json");
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(
          require("node:fs").readFileSync(pkgPath, "utf-8"),
        );
        if (pkg.name === "openhermes") return dir;
      } catch {
        // skip
      }
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

// ── Step 2: Interactive config ──

async function gatherConfig(opts: OnboardOptions): Promise<OnboardAnswers> {
  logStep("Step 2/5: Configuration");

  // Provider
  const providerNames = Object.keys(PROVIDER_PRESETS);
  const providerLabels = providerNames.map(
    (k) => PROVIDER_PRESETS[k]!.name + (k === "ollama" ? " (local, no key needed)" : ""),
  );

  let provider: string;
  if (opts.provider && PROVIDER_PRESETS[opts.provider]) {
    provider = opts.provider;
    logOk(`Provider: ${PROVIDER_PRESETS[provider]!.name} (from --provider)`);
  } else if (opts.yes) {
    provider = "deepseek";
    logOk(`Provider: DeepSeek (default)`);
  } else {
    const label = await pick("Select your AI model provider:", providerLabels, 0);
    provider = providerNames[providerLabels.indexOf(label)] ?? "deepseek";
  }

  const preset = PROVIDER_PRESETS[provider]!;

  // API Key
  let apiKey = opts.apiKey || "";
  if (provider !== "ollama" && !apiKey) {
    if (opts.yes) {
      logWarn("No API key provided. You'll need to edit .env manually.");
      apiKey = `sk-replace-with-your-${provider}-key`;
    } else {
      apiKey = await askSecret(`Enter your ${preset.name} API Key`);
      if (!apiKey) {
        logWarn("No API key entered. You'll need to edit .env manually.");
        apiKey = `sk-replace-with-your-${provider}-key`;
      }
    }
  }
  if (provider === "ollama") {
    apiKey = "ollama";
  }
  logOk("API Key: " + (provider === "ollama" ? "not needed" : "configured"));

  // Base URL
  let baseUrl = opts.baseUrl || "";
  if (!baseUrl) {
    if (opts.yes || !preset.baseUrl) {
      baseUrl = preset.baseUrl;
    } else {
      baseUrl = await ask(`${preset.name} API Base URL`, preset.baseUrl);
    }
  }
  logOk(`Base URL: ${baseUrl || "(official default)"}`);

  // Port
  const port = opts.port || 8787;
  logOk(`Port: ${port}`);

  // Host
  const host = opts.host || "0.0.0.0";
  logOk(`Host: ${host}`);

  return { provider, apiKey, baseUrl, port, host };
}

// ── Step 3: Generate config files ──

async function generateConfig(answers: OnboardAnswers): Promise<void> {
  logStep("Step 3/5: Generating configuration files");

  const projectRoot = findProjectRoot()!;
  const preset = PROVIDER_PRESETS[answers.provider]!;
  const prefix = preset.envKeyPrefix;
  const serviceToken = generateToken(32);

  // .env
  const envLines: string[] = [
    `# Auto-generated by openhermes onboard — ${new Date().toISOString()}`,
    ``,
  ];

  if (answers.provider !== "ollama") {
    envLines.push(`${prefix}_API_KEY=${answers.apiKey}`);
  }
  if (answers.baseUrl) {
    envLines.push(`${prefix}_BASE_URL=${answers.baseUrl}`);
  }
  envLines.push(`OPENHERMES_SERVICE_TOKEN=${serviceToken}`);

  const envPath = resolve(projectRoot, ".env");
  if (existsSync(envPath)) {
    const overwrite = await confirm(".env already exists. Overwrite?", false);
    if (!overwrite) {
      logWarn("Skipped .env generation. Please update it manually.");
    } else {
      writeFileSync(envPath, envLines.join("\n") + "\n", "utf-8");
      logOk(`.env written to ${envPath}`);
    }
  } else {
    writeFileSync(envPath, envLines.join("\n") + "\n", "utf-8");
    logOk(`.env written to ${envPath}`);
  }

  // openhermes.json5
  const providerBlock: Record<string, unknown> = {
    apiKey: `\${${prefix}_API_KEY}`,
    api: preset.api,
    models: preset.models,
  };
  if (answers.baseUrl) {
    providerBlock.baseUrl = `\${${prefix}_BASE_URL}`;
  }

  const config = {
    gateway: {
      port: answers.port,
      host: answers.host,
      serviceToken: "${OPENHERMES_SERVICE_TOKEN}",
    },
    models: {
      providers: {
        [answers.provider]: providerBlock,
      },
    },
    agent: {
      model: `${answers.provider}/${preset.models[0]?.id ?? "default"}`,
      systemPrompt: "You are a helpful AI assistant.",
      maxTurns: 50,
      maxTokens: 4096,
      temperature: 0.7,
      retry: {
        maxRetries: 2,
        backoffMs: 500,
        backoffMaxMs: 10000,
        jitter: true,
      },
    },
    session: {},
    logLevel: "info",
    pluginsDir: "./plugins",
    extensionsDir: "./extensions",
    skillsDir: "./skills",
  };

  // Use JSON5-compatible format (manual serialization for readability)
  const json5Content = serializeToConfig(config);
  const configPath = resolve(projectRoot, "openhermes.json5");

  if (existsSync(configPath)) {
    const overwrite = await confirm(
      "openhermes.json5 already exists. Overwrite?",
      false,
    );
    if (!overwrite) {
      logWarn("Skipped config generation. Please update it manually.");
    } else {
      writeFileSync(configPath, json5Content, "utf-8");
      logOk(`Config written to ${configPath}`);
    }
  } else {
    writeFileSync(configPath, json5Content, "utf-8");
    logOk(`Config written to ${configPath}`);
  }

  // Ensure data directories exist
  const dataDir = resolve(projectRoot, "data");
  if (!existsSync(dataDir)) {
    mkdirSync(dataDir, { recursive: true });
    logOk(`Data directory created: ${dataDir}`);
  }
}

/** Serialize config object to JSON5-compatible string with env var references intact. */
function serializeToConfig(obj: unknown, indent = 0): string {
  const pad = "  ".repeat(indent);
  const padInner = "  ".repeat(indent + 1);

  if (obj === null || obj === undefined) return "null";
  if (typeof obj === "string") {
    // Keep ${...} patterns as-is (no quotes wrapping needed, JSON5 handles it)
    return JSON.stringify(obj);
  }
  if (typeof obj === "number" || typeof obj === "boolean") return String(obj);
  if (Array.isArray(obj)) {
    if (obj.length === 0) return "[]";
    const items = obj.map((v) => serializeToConfig(v, indent + 1));
    return `[\n${padInner}${items.join(`,\n${padInner}`)}\n${pad}]`;
  }
  if (typeof obj === "object") {
    const entries = Object.entries(obj as Record<string, unknown>);
    if (entries.length === 0) return "{}";
    const lines = entries.map(
      ([k, v]) => `${padInner}${k}: ${serializeToConfig(v, indent + 1)}`,
    );
    return `{\n${lines.join(",\n")}\n${pad}}`;
  }
  return String(obj);
}

// ── Step 4: Validate config ──

async function validateConfig(): Promise<void> {
  logStep("Step 4/5: Validating configuration");

  try {
    const config = loadConfig();
    const providerNames = Object.keys(config.models.providers);
    if (providerNames.length === 0) {
      logWarn("No model providers in config. Agent endpoints will return 503.");
    } else {
      logOk(`Config valid — ${providerNames.length} provider(s): ${providerNames.join(", ")}`);
    }
    logOk(`Gateway: ${config.gateway.host}:${config.gateway.port}`);
    logOk(`Agent model: ${config.agent.model}`);
  } catch (err) {
    logErr(`Config validation failed: ${(err as Error).message}`);
    logWarn("You may need to edit openhermes.json5 manually.");
  }
}

// ── Step 5: Install daemon ──

async function installDaemon(): Promise<void> {
  logStep("Step 5/5: Installing daemon (pm2)");

  // Check pm2
  if (!canRun("pm2 --version")) {
    log("pm2 not found, installing...");
    run("npm install -g pm2");
    logOk("pm2 installed");
  } else {
    logOk(`pm2 ${run("pm2 --version")}`);
  }

  const projectRoot = findProjectRoot()!;

  // Stop existing if any
  try {
    const list = run("pm2 jlist");
    if (list.includes("openhermes")) {
      log("Stopping existing openhermes process...");
      run("pm2 stop openhermes");
      run("pm2 delete openhermes");
    }
  } catch {
    // no existing process
  }

  // Start with pm2
  const entryPoint = resolve(projectRoot, "dist/index.js");
  const envFile = resolve(projectRoot, ".env");

  // Read .env and inline into ecosystem env (more reliable than env_file)
  const envVars: Record<string, string> = {};
  if (existsSync(envFile)) {
    const envContent = readFileSync(envFile, "utf-8");
    for (const line of envContent.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx > 0) {
        const key = trimmed.slice(0, eqIdx).trim();
        const val = trimmed.slice(eqIdx + 1).trim();
        envVars[key] = val;
      }
    }
  }

  const envEntries = Object.entries(envVars)
    .map(([k, v]) => `        ${k}: ${JSON.stringify(v)}`)
    .join(",\n");
  const envBlock = envEntries ? `\n${envEntries}\n      ` : "";

  // Generate a dedicated pm2 launcher that bypasses the index.ts path check
  // NOTE: placed in project root (not dist/) so it survives pnpm build (which cleans dist/)
  const launcherPath = resolve(projectRoot, "pm2-start.cjs");
  const launcherContent = `"use strict";
// pm2 launcher — injects "start" command, then import triggers auto-start in index.js
process.argv = [process.argv[0], "${entryPoint.replace(/\\/g, "/")}", "start"];
async function boot() {
  // Importing index.js triggers its top-level auto-start (calls main() once)
  await import("${entryPoint.replace(/\\/g, "/")}");
}
boot().catch((err) => { console.error(err); process.exit(1); });
`;
  writeFileSync(launcherPath, launcherContent, "utf-8");

  const ecosystemContent = `module.exports = {
  apps: [{
    name: "openhermes",
    script: "${launcherPath.replace(/\\/g, "/")}",
    env: {${envBlock}},
    autorestart: true,
    max_restarts: 10,
    restart_delay: 3000,
    watch: false,
    merge_logs: true,
  }],
};
`;
  const ecosystemPath = resolve(projectRoot, "ecosystem.config.cjs");
  writeFileSync(ecosystemPath, ecosystemContent, "utf-8");
  logOk("pm2 ecosystem config generated");

  run("pm2 start ecosystem.config.cjs", { cwd: projectRoot });
  run("pm2 save");
  logOk("openhermes started with pm2");

  // Startup script
  log("\n  To enable auto-start on boot, run:");
  try {
    const startupCmd = run("pm2 startup");
    // Extract the command from the output (usually last line with sudo)
    const lines = startupCmd.split("\n").filter((l) => l.includes("sudo") || l.includes("pm2"));
    if (lines.length > 0) {
      for (const line of lines) {
        log(`  ${line.trim()}`);
      }
    }
  } catch {
    log("  pm2 startup (then run the command it outputs)");
  }

  // Health check
  log("\n  Waiting for service to start...");
  await new Promise((r) => setTimeout(r, 2000));

  try {
    const health = run("curl -s http://localhost:8787/health");
    logOk(`Health check: ${health}`);
  } catch {
    logWarn("Health check failed — service may still be starting. Check with: pm2 logs openhermes");
  }
}

// ── Step 6: Print summary ──

function printSummary(answers: OnboardAnswers, hasDaemon: boolean): void {
  const preset = PROVIDER_PRESETS[answers.provider]!;
  console.log("");
  console.log("\x1b[1m═══════════════════════════════════════════\x1b[0m");
  console.log("\x1b[1m  OpenHermes is ready!\x1b[0m");
  console.log("\x1b[1m═══════════════════════════════════════════\x1b[0m");
  console.log("");
  log(`Provider:    ${preset.name}`);
  log(`Model:       ${answers.provider}/${preset.models[0]?.id ?? "default"}`);
  log(`Gateway:     http://${answers.host}:${answers.port}`);
  log(`Web UI:      http://localhost:${answers.port}`);
  console.log("");

  if (hasDaemon) {
    console.log("  \x1b[36mDaemon (pm2):\x1b[0m");
    log("Status:      pm2 status");
    log("Logs:        pm2 logs openhermes");
    log("Restart:     pm2 restart openhermes");
    log("Stop:        pm2 stop openhermes");
  } else {
    console.log("  \x1b[36mTo start manually:\x1b[0m");
    log(`openhermes start --host ${answers.host} --port ${answers.port}`);
    console.log("");
    console.log("  \x1b[36mTo install as daemon:\x1b[0m");
    log("openhermes onboard --install-daemon");
  }
  console.log("");
}

// ── Detect existing config ──

function hasExistingConfig(): boolean {
  const projectRoot = findProjectRoot();
  if (!projectRoot) return false;
  const envPath = resolve(projectRoot, ".env");
  const configPath = resolve(projectRoot, "openhermes.json5");
  return existsSync(envPath) && existsSync(configPath);
}

/** Read existing config answers from .env + openhermes.json5 (for summary display). */
function readExistingAnswers(): OnboardAnswers | null {
  const projectRoot = findProjectRoot();
  if (!projectRoot) return null;
  try {
    const config = loadConfig();
    const providerNames = Object.keys(config.models.providers);
    if (providerNames.length === 0) return null;
    const provider = providerNames[0]!;
    const model = typeof config.agent.model === "string"
      ? config.agent.model
      : (config.agent.model as { primary: string }).primary;
    const _modelId = model.includes("/") ? model.split("/").pop()! : model;
    void _modelId;
    return {
      provider,
      apiKey: "(existing)",
      baseUrl: config.models.providers[provider]?.baseUrl || "",
      port: config.gateway.port,
      host: config.gateway.host,
    };
  } catch {
    return null;
  }
}

// ── Main entry ──

export async function runOnboard(opts: OnboardOptions): Promise<void> {
  console.log("\x1b[1m  ___                    ____                          _\x1b[0m");
  console.log("\x1b[1m / _ \\ _ __   ___ _ __ / ___|___  _ __ ___  _ __   ___| |\x1b[0m");
  console.log("\x1b[1m| | | | '_ \\ / _ \\ '_ | |   / _ \\| '_ ` _ \\| '_ \\ / _ \\ |\x1b[0m");
  console.log("\x1b[1m| |_| | |_) |  __/ | || |__| (_) | | | | | | |_) |  __/ |\x1b[0m");
  console.log("\x1b[1m \\___/| .__/ \\___|_| |_\\____\\___/|_| |_| |_| .__/ \\___|_|\x1b[0m");
  console.log("\x1b[1m      |_|                                  |_|          \x1b[0m");
  console.log("");

  // Step 1
  await checkEnvironment();

  // Check if config already exists (skip steps 2-4 unless --force)
  const existing = hasExistingConfig();
  let answers: OnboardAnswers;

  if (existing && !opts.force) {
    logOk("Existing configuration found (.env + openhermes.json5)");
    const existingAnswers = readExistingAnswers();
    if (existingAnswers) {
      answers = existingAnswers;
      logOk(`Provider: ${answers.provider}, Port: ${answers.port}`);
    } else {
      // Fallback: can't read config, re-configure
      answers = await gatherConfig(opts);
      await generateConfig(answers);
    }
    logOk("Skipping configuration (use --force to reconfigure)");
  } else {
    // Step 2
    answers = await gatherConfig(opts);
    // Step 3
    await generateConfig(answers);
    // Step 4
    await validateConfig();
  }

  // Step 5 (optional)
  let hasDaemon = false;
  if (opts.installDaemon) {
    await installDaemon();
    hasDaemon = true;
  }

  // Step 6
  printSummary(answers, hasDaemon);
}
