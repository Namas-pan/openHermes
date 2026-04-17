import type { PluginDescriptor, PluginState } from "../plugins/types.js";
import type { ExtensionManifest } from "../extensions/types.js";
import type { SkillManifest } from "../skills/types.js";

export type ContributionKind = "plugin" | "extension" | "skill";
export type ContributionRuntime = "runtime" | "asset";
export type ContributionStatus = PluginState | "loaded" | "available";
export type PreferredContributionPath = "plugin" | "skill";

export interface ContributionSource {
  rootDir?: string;
  dir?: string;
  manifestFile?: string | null;
}

export interface ContributionCapabilities {
  tools: string[];
  prompts: string[];
  provides: string[];
}

export interface ContributionManifest {
  kind: ContributionKind;
  name: string;
  version: string;
  description?: string;
  entry?: string | null;
  dependencies: string[];
  provides: string[];
  permissions: string[];
  runtime: ContributionRuntime;
}

export interface ContributionMigration {
  preferredPath: PreferredContributionPath;
  status: "primary" | "legacy-compatible";
  note?: string;
}

export interface ContributionRecord {
  id: string;
  manifest: ContributionManifest;
  status: ContributionStatus;
  source: ContributionSource;
  capabilities: ContributionCapabilities;
  migration: ContributionMigration;
}

function unique(values: Array<string | undefined> | undefined): string[] {
  if (!values?.length) return [];
  return Array.from(
    new Set(
      values
        .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
        .map((value) => value.trim()),
    ),
  ).sort();
}

function createRecord(
  manifest: ContributionManifest,
  status: ContributionStatus,
  source: ContributionSource,
  capabilities: Partial<ContributionCapabilities>,
  migration: ContributionMigration,
): ContributionRecord {
  return {
    id: `${manifest.kind}:${manifest.name}`,
    manifest: {
      ...manifest,
      dependencies: unique(manifest.dependencies),
      provides: unique(manifest.provides),
      permissions: unique(manifest.permissions),
    },
    status,
    source,
    capabilities: {
      tools: unique(capabilities.tools),
      prompts: unique(capabilities.prompts),
      provides: unique(capabilities.provides ?? manifest.provides),
    },
    migration,
  };
}

export function describePluginContribution(input: {
  descriptor: PluginDescriptor;
  state?: PluginState;
  source?: ContributionSource;
}): ContributionRecord {
  const { descriptor, state = "unloaded", source = {} } = input;
  return createRecord(
    {
      kind: "plugin",
      name: descriptor.name,
      version: descriptor.version,
      description: descriptor.description,
      entry: descriptor.entry ?? null,
      dependencies: descriptor.dependencies ?? [],
      provides: descriptor.provides ?? [],
      permissions: descriptor.permissions ?? [],
      runtime: "runtime",
    },
    state,
    source,
    {
      provides: descriptor.provides ?? [],
    },
    {
      preferredPath: "plugin",
      status: "primary",
      note: "Use plugins for runtime contributions such as tools, adapters, channels, and services.",
    },
  );
}

export function describeExtensionContribution(input: {
  manifest: ExtensionManifest;
  source?: ContributionSource;
}): ContributionRecord {
  const { manifest, source = {} } = input;
  return createRecord(
    {
      kind: "extension",
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      entry: manifest.entry,
      dependencies: manifest.dependencies ?? [],
      provides: manifest.provides ?? [],
      permissions: [],
      runtime: "runtime",
    },
    "loaded",
    source,
    {
      provides: manifest.provides ?? [],
    },
    {
      preferredPath: "plugin",
      status: "legacy-compatible",
      note: "Extensions remain supported, but new runtime integrations should move to the plugin contract.",
    },
  );
}

export function describeSkillContribution(input: {
  manifest: SkillManifest;
  source?: ContributionSource;
}): ContributionRecord {
  const { manifest, source = {} } = input;
  const provides = unique([...(manifest.provides ?? []), "prompt"]);
  return createRecord(
    {
      kind: "skill",
      name: manifest.name,
      version: manifest.version,
      description: manifest.description,
      entry: manifest.promptFile ?? null,
      dependencies: [],
      provides,
      permissions: [],
      runtime: "asset",
    },
    "loaded",
    source,
    {
      tools: manifest.tools ?? [],
      prompts: [manifest.name],
      provides,
    },
    {
      preferredPath: "skill",
      status: "primary",
      note: "Use skills for declarative prompt and tool-affinity assets, not runtime registration.",
    },
  );
}

export function summarizeContributions(records: ContributionRecord[]): {
  total: number;
  runtime: number;
  asset: number;
  byKind: Record<ContributionKind, number>;
} {
  return {
    total: records.length,
    runtime: records.filter((record) => record.manifest.runtime === "runtime").length,
    asset: records.filter((record) => record.manifest.runtime === "asset").length,
    byKind: {
      plugin: records.filter((record) => record.manifest.kind === "plugin").length,
      extension: records.filter((record) => record.manifest.kind === "extension").length,
      skill: records.filter((record) => record.manifest.kind === "skill").length,
    },
  };
}
