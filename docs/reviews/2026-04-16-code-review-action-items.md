# Code Review Action Items: 2026-04-16

- Date: 2026-04-16
- Purpose: compact follow-up items for issue tracking and PR planning

---

## P0-1: Remove service token exposure from control panel

Priority: P0

Problem:
- The server renders `serviceToken` into the unauthenticated control panel HTML
- Browser-side code then reuses it for `X-Service-Token`

Affected files:
- `src/gateway/server.ts`
- `src/gateway/web/panel/app.ts`

Expected change:
- Do not embed `serviceToken` into rendered HTML
- Either protect `/` and `/panel`, or require operators to input a token client-side

Acceptance criteria:
- Viewing page source for `/` does not expose the configured token
- Control panel API calls still work through an explicit auth flow
- Add a regression test for token non-exposure

Suggested issue title:
- `security: stop leaking serviceToken to the control panel`

---

## P0-2: Disable dangerous host tools by default on chat/webhook routes

Priority: P0

Problem:
- `buildRequestTools()` currently includes `exec`, `file_read`, `file_write`, and `file_edit`
- `/api/chat` and `/api/channels/webhook` use that tool set by default

Affected files:
- `src/gateway/server.ts`
- `src/agent/tools/shell-tool.ts`
- `src/agent/tools/file-read-tool.ts`
- `src/agent/tools/file-write-tool.ts`
- `src/agent/tools/file-edit-tool.ts`

Expected change:
- Default-safe tool profile for network-facing chat routes
- Dangerous host tools enabled only via explicit config or admin mode

Acceptance criteria:
- A default server instance does not expose shell/file mutation tools to general chat
- `/api/tools` reflects the safe default set
- Add tests for default-safe tool registration

Suggested issue title:
- `security: make shell and file tools opt-in for gateway chat requests`

---

## P1-1: Enforce permission checks in the tool execution path

Priority: P1

Problem:
- `PermissionManager` defines tool access rules, but no enforcement is applied at actual tool execution time

Affected files:
- `src/core/security/permissions.ts`
- `src/agent/tool-registry.ts`
- `src/agent/engine.ts`
- `src/gateway/server.ts`

Expected change:
- Tool execution must receive user/role context
- Restricted tools must be denied server-side before execution

Acceptance criteria:
- Roles without permission cannot execute restricted tools
- Denials are visible in the tool result / API response in a controlled form
- Add tests covering allow/deny behavior

Suggested issue title:
- `security: apply RBAC checks when tools are executed`

---

## P1-2: Add workspace boundaries for file and shell tools

Priority: P1

Problem:
- File tools accept arbitrary resolved paths
- Shell tool executes arbitrary commands with no policy boundary

Affected files:
- `src/agent/tools/shell-tool.ts`
- `src/agent/tools/file-read-tool.ts`
- `src/agent/tools/file-write-tool.ts`
- `src/agent/tools/file-edit-tool.ts`
- `src/core/security/sandbox.ts`

Expected change:
- File tools limited to approved roots
- Shell execution routed through explicit policy or sandbox
- Out-of-scope paths rejected

Acceptance criteria:
- Reads/writes outside allowed roots are rejected
- Unsafe shell execution is disabled or policy-gated by default
- Add tests for out-of-workspace rejection

Suggested issue title:
- `security: constrain file and shell tools to approved roots`

---

## P2-1: Fix sandbox portability on Windows

Priority: P2

Problem:
- Sandbox fallback assumes Unix commands like `sh`, `bash`, and `python3`
- Current Windows test run shows this path is broken

Affected files:
- `src/core/security/sandbox.ts`
- `tests/core/security/sandbox.test.ts`

Expected change:
- Platform-aware shell/process invocation
- Clear support expectations for Windows vs Unix paths

Acceptance criteria:
- Sandbox tests pass on supported platforms
- Unsupported modes fail clearly rather than silently degrading
- CI/test docs reflect platform expectations

Suggested issue title:
- `sandbox: make local execution and tests portable across Windows and Unix`

---

## P2-2: Reconcile drift between gateway tests and current behavior

Priority: P2

Problem:
- Some gateway tests no longer match the current panel title and tool listing behavior

Affected files:
- `tests/gateway/server.test.ts`
- `src/gateway/server.ts`
- `src/gateway/web/panel/app.ts`

Expected change:
- Decide intended behavior first
- Then update stale tests or implementation

Acceptance criteria:
- `pnpm test` passes for gateway tests
- No knowingly stale assertions remain in the main suite

Suggested issue title:
- `test: align gateway tests with current control panel and tool behavior`

---

## Suggested PR Split

1. PR 1
- Remove token leak
- Add regression tests

2. PR 2
- Introduce safe default tool profile
- Update `/api/tools` tests

3. PR 3
- Wire permission checks into tool execution
- Add RBAC tests

4. PR 4
- Add workspace/sandbox boundaries for host tools

5. PR 5
- Fix Windows sandbox behavior and remaining test drift

