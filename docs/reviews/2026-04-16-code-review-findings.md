# Code Review Findings: 2026-04-16

- Date: 2026-04-16
- Scope: repository code review focused on security boundaries, tool exposure, runtime behavior, and test health
- Reviewer outcome: multiple high-risk issues found; no code changes applied in this pass

---

## Summary

This review found a security boundary failure in the web control panel, unrestricted local-execution tools exposed through the chat path, missing enforcement of the existing permission model, and a platform compatibility gap in the sandbox implementation.

The highest-risk issue is that the configured `serviceToken` is rendered into the unauthenticated control panel page and then reused by browser-side JavaScript for API calls. If the gateway is reachable, the token can be extracted from page source and reused to access protected `/api/*` routes.

---

## Findings

### 1. Critical: service token is exposed to unauthenticated clients

Severity: Critical

Impact:
- Any user who can access `/` or `/panel` can recover the `serviceToken`
- API authentication on `/api/*` can be bypassed by replaying the leaked token
- The control panel becomes an unintended credential delivery mechanism

Relevant code:
- `src/gateway/server.ts:297`
- `src/gateway/server.ts:312`
- `src/gateway/web/panel/app.ts:21`
- `src/gateway/web/panel/app.ts:460`

Details:
- `GatewayServer` protects `/api/*` with `X-Service-Token`, but does not protect the HTML entry point
- The server passes `serviceToken` into `renderControlPanel(...)`
- The rendered page embeds the full config object in `window.__OH_CONFIG__`
- Frontend code reads `C.serviceToken` and automatically injects it into `X-Service-Token` on API requests

Why this is a problem:
- The token is no longer secret once it is present in HTML/JS returned to any client
- This defeats the intended server-side auth boundary

Recommended fix:
- Do not send `serviceToken` to the browser
- If the panel must access protected APIs, require the operator to enter a token client-side or protect the panel route itself
- Add a regression test asserting that the rendered HTML never contains the configured token

---

### 2. Critical: chat requests expose local shell and file-system capabilities by default

Severity: Critical

Impact:
- Remote users can drive the model to execute local shell commands
- Remote users can read and overwrite files accessible to the server process
- Prompt injection or simple misuse can escalate to host-level impact

Relevant code:
- `src/gateway/server.ts:223`
- `src/gateway/server.ts:239`
- `src/gateway/server.ts:240`
- `src/gateway/server.ts:241`
- `src/gateway/server.ts:242`
- `src/gateway/server.ts:495`
- `src/gateway/server.ts:537`
- `src/gateway/server.ts:746`

Details:
- `buildRequestTools()` unconditionally registers built-in operational tools including:
  - `exec`
  - `file_read`
  - `file_write`
  - `file_edit`
- `/api/chat` and `/api/channels/webhook` both instantiate agents with this tool set
- If `serviceToken` is unset, these routes are directly reachable
- If `serviceToken` is set, finding #1 still exposes it to browser clients

Why this is a problem:
- A general chat endpoint should not default to host-operating tools unless the deployment explicitly opts into that trust model
- This creates a large remote attack surface for a network-facing gateway

Recommended fix:
- Make shell and file tools opt-in, disabled by default
- Separate “assistant chat” tools from “operator/admin” tools
- Require explicit server-side policy to expose dangerous tools to a request
- Add tests for default-safe tool registration

---

### 3. High: permission system exists but is not enforced on actual tool execution

Severity: High

Impact:
- Role checks provide a false sense of safety
- Dangerous tools remain callable even if the permission model would deny them
- Security posture depends entirely on route exposure rather than per-action authorization

Relevant code:
- `src/core/security/permissions.ts:54`
- `src/core/security/permissions.ts:110`
- `src/core/security/permissions.ts:137`
- `src/gateway/server.ts:102`
- `src/gateway/server.ts:205`
- `src/gateway/server.ts:477`

Details:
- `PermissionManager` defines role permissions and `validateToolAccess(...)`
- The gateway exposes permission-check endpoints for inspection
- No matching enforcement was found in the tool execution path used by `ToolRegistry` / `AgentEngine`
- `buildRequestTools()` registers tools without wrapping them in permission gates

Why this is a problem:
- The system appears to support RBAC but does not actually apply it where it matters
- Operators may assume tools are protected when they are not

Recommended fix:
- Enforce permission checks at tool execution time, not only at API inspection endpoints
- Pass authenticated user context and role into the agent/tool layer
- Add tests proving that denied roles cannot execute restricted tools

---

### 4. High: file and shell tools have no workspace or path boundary

Severity: High

Impact:
- File reads and writes are not constrained to project scope
- Arbitrary local paths can be resolved and accessed by the process
- Shell execution has no command allowlist, sandbox handoff, or path restriction

Relevant code:
- `src/agent/tools/shell-tool.ts:47`
- `src/agent/tools/file-read-tool.ts:42`
- `src/agent/tools/file-write-tool.ts:47`
- `src/agent/tools/file-edit-tool.ts:47`

Details:
- `shell-tool` passes user-provided command strings directly to `child_process.exec`
- File tools resolve any provided path and operate on it directly
- No workspace root validation, denylist, or capability narrowing is present
- These tools are not integrated with `SandboxExecutor`

Why this is a problem:
- Even if tool exposure is reduced later, the tools themselves still have unsafe defaults
- A single successful prompt injection can result in broad file-system or process impact

Recommended fix:
- Enforce allowed roots for file tools
- Gate shell execution behind an explicit sandbox or policy layer
- Prefer structured subcommands over raw shell where possible
- Add tests for path traversal and out-of-workspace rejection

---

### 5. Medium: sandbox implementation is not portable to the current Windows environment

Severity: Medium

Impact:
- Local sandbox behavior fails in Windows-based development and CI environments
- Tests provide evidence that the fallback execution mode is broken here
- “Sandbox available” assumptions are weaker than they appear

Relevant code:
- `src/core/security/sandbox.ts:78`
- `src/core/security/sandbox.ts:82`
- `src/core/security/sandbox.ts:153`
- `tests/core/security/sandbox.test.ts:14`
- `tests/core/security/sandbox.test.ts:22`
- `tests/core/security/sandbox.test.ts:35`
- `tests/core/security/sandbox.test.ts:41`
- `tests/core/security/sandbox.test.ts:47`

Details:
- Local execution hardcodes `sh -c`
- `executeCode()` hardcodes `python3`, `bash`, and `node`
- In the current environment, sandbox tests fail because these assumptions do not hold

Observed verification:
- `pnpm typecheck`: passed
- `pnpm test`: failed
- Confirmed failing group: `tests/core/security/sandbox.test.ts`

Why this is a problem:
- A security feature that silently degrades or fails on one of the target platforms cannot be relied on
- The current implementation is Unix-centric while the repository is being worked on in Windows

Recommended fix:
- Use platform-aware command invocation
- Separate shell selection from sandbox logic
- Add explicit Windows-compatible tests or mark unsupported modes clearly

---

## Test and Documentation Drift

Two existing gateway tests are out of sync with current behavior:

- `tests/gateway/server.test.ts:128`
  - Expects the old title `OpenHermes Control Panel`, but the current panel renders `OpenHermes Panel`
- `tests/gateway/server.test.ts:165`
  - Expects zero tools from `/api/tools`, but the current implementation includes built-in request tools

This is lower severity than the security findings, but it indicates the test baseline has drifted from the implementation.

Recommended fix:
- Decide whether the implementation or the tests reflect intended behavior
- Update whichever side is stale
- Avoid leaving knowingly failing tests in the main suite

---

## Suggested Remediation Order

1. Remove token exposure from the control panel and add regression coverage
2. Disable dangerous built-in tools by default for general chat/webhook requests
3. Enforce permission checks inside the actual tool execution path
4. Add path and execution boundaries to file/shell tools
5. Make sandbox behavior platform-aware and restore test coverage

---

## Verification Notes

Commands run during review:

- `pnpm typecheck`
  - Result: passed
- `pnpm test`
  - Result: failed
  - Confirmed failures included gateway test drift and sandbox behavior on Windows

