# Capability Contribution Contract

## Goal

OpenHermes no longer treats `plugin`, `extension`, and `skill` as three unrelated loading systems.
They are now exposed as one contribution family with distinct responsibilities.

## Roles

- `plugin`
  - Primary runtime contract
  - Use for tools, adapters, channels, services, and other live integrations
  - Manifest path: `plugins/*/plugin.json`
  - Must declare runtime registration permissions such as `tool.register` or `service.register`
- `extension`
  - Legacy-compatible runtime integration contract
  - Still supported, but new runtime work should move toward the plugin contract
  - Manifest path: `extensions/*/extension.json`
- `skill`
  - Primary declarative asset contract
  - Use for prompt bundles, tool affinity, model hints, and workflow presets
  - Manifest path: `skills/*/skill.json`

## Runtime View

- `GET /api/plugins`
  - Lists runtime plugins and lifecycle state
- `GET /api/contributions`
  - Canonical aggregated view across plugins, extensions, and skills
  - Includes contribution kind, runtime/asset role, source location, and migration hint

## Migration Strategy

1. New runtime capability: build a plugin.
2. Existing extension: keep working, but migrate to plugin when touching runtime registration.
3. New prompt/tool preset: build a skill.
4. Operator and panel views should rely on `/api/contributions`, not separate loader-specific assumptions.
5. When a plugin needs to register runtime behavior, declare the required permission in its manifest first.
