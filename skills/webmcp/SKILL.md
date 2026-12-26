---
name: webmcp
description: Implements and debugs browser WebMCP integrations in JavaScript or TypeScript web apps. Use when exposing imperative tools through document.modelContext with fallbacks for older Chrome builds, signaling asynchronous tool readiness, discovering or executing page tools from an in-page agent, annotating HTML forms for declarative tools, handling agent-invoked form flows, or validating WebMCP behavior in current Chrome builds. Don't use for server-side MCP servers, REST tool backends, or non-browser providers.
license: MIT
metadata:
  author: webmaxru
  version: "1.11"
---

# WebMCP

## Procedures

**Step 1: Identify the browser integration surface**
1. Inspect the workspace for browser entry points, UI handlers, and any existing app state or form handling layer.
2. Execute `node scripts/find-webmcp-targets.mjs .` to inventory likely frontend files and existing WebMCP markers when a Node runtime is available.
3. If a Node runtime is unavailable, inspect the nearest `package.json`, HTML entry point, and framework bootstrap files manually to identify the browser app boundary.
4. If the workspace contains multiple frontend apps, prefer the app that contains the active route, component, or user-requested feature surface.
5. If the inventory still leaves multiple plausible frontend targets, stop and ask the user which app should receive the WebMCP integration.
6. If the project is not a browser web app, stop and explain that this skill does not apply.

**Step 2: Choose the WebMCP shape**
1. Read `references/webmcp-reference.md` before writing code.
2. Read `references/declarative-api.md` when the feature can be expressed as an HTML form flow or needs agent-invoked submit handling.
3. Read `references/compatibility.md` when availability, origin trial or flag setup, support for older Chrome builds, or draft-versus-preview behavior matters.
4. Read `references/troubleshooting.md` when registration, schema serialization, discovery, execution, or agent-driven form execution fails.
5. Verify that the integration runs in a secure window browsing context.
6. If the feature must run on the server or in a worker, stop and explain the platform limitation. If it must run headlessly, explain that WebMCP is designed for visible browser workflows with a human in the loop.
7. Determine the oldest Chrome build the page must support. Use "Current And Legacy Shapes" in `references/compatibility.md` to decide which fallbacks to keep, and drop fallbacks for legacy shapes that build no longer uses.
8. Choose the imperative API when the tool wraps existing JavaScript logic, requires dynamic registration, or must handle execution cancellation.
9. Choose the declarative API when the user flow already maps cleanly to a form submission and the page can keep the human-visible form in sync with agent activity.
10. Keep tool names, descriptions, and parameters explicit and positive, and prefer atomic tools over overlapping variants.

**Step 3: Implement tool registration**
1. Read `assets/model-context-registry.template.ts` and adapt it to the framework, state model, and file layout in the workspace when using the imperative API. The template already implements the fallbacks from `references/compatibility.md`.
2. Resolve the model context with `document.modelContext ?? navigator.modelContext` and guard subsequent registration on its presence. Keep the `navigator.modelContext` fallback only when legacy builds that predate `document.modelContext` must be supported.
3. If neither getter exists, skip registration and keep the regular UI path. Treat WebMCP as progressive enhancement; never throw or block the page because it is missing.
4. Register imperative tools by awaiting `modelContext.registerTool()` inside a `try`/`catch`, using a stable `name` (1–128 ASCII alphanumeric/`_`/`-`/`.` characters), a positive `description`, an object `inputSchema`, and an `execute` callback. Current builds return a `Promise` that resolves when the tool is available across the frame tree; `await` also covers legacy builds that registered synchronously.
5. When registration depends on asynchronous work, such as fetching configuration or loading a route's tools, pass the registration promise to `modelContext.waitForToolsUntil?.(promise)` immediately. Optional chaining keeps legacy builds working. Skip it for standalone synchronous registrations.
6. Set `annotations.readOnlyHint` to `true` only for tools that do not modify state.
7. Set `annotations.consequentialHint` to `true` for tools that perform high-stakes, irreversible, or real-world actions such as booking travel, transferring funds, making purchases, or deleting data. This signals the agent to obtain explicit user confirmation before execution.
8. Set `annotations.debugging` to `true` only for tools intended specifically for inspection, diagnostics, testing frameworks, or developer tooling such as Chrome DevTools AI assistance. This lets general-purpose and end-user agents identify and filter out developer-focused tools.
9. Set `annotations.untrustedContentHint` to `true` when the tool's output may contain data from untrusted sources.
10. Declare every annotation that applies even when legacy builds must be supported; they ignore annotation members they do not know.
11. Declare `outputSchema` on consolidated read or search tools and on tools that return IDs for downstream chaining. Omit it on narrow reads with obvious outputs, mutating actions, and navigation tools. Keep `description` focused on what the tool does and when to call it, and return JSON-serializable values that match `outputSchema`.
12. Validate business rules inside the tool implementation even when the schema is strict, and return descriptive errors that help the agent retry with corrected input.
13. Return tool results only after the UI and application state reflect the tool's effect.
14. Read the execution signal as `options?.signal` in the second `execute` argument and pass it to cancellable work such as `fetch()`. Current builds always provide it; legacy builds do not. Treat this execution signal separately from the registration signal.
15. If tool availability depends on route, selection, or page state, register tools only while they are valid and unregister stale tools by aborting the `AbortController` whose signal was passed to `registerTool()`. When legacy builds that predate the signal option must be supported, call `modelContext.unregisterTool?.()` before aborting.
16. For declarative tools, annotate the target `<form>` with `toolname` and `tooldescription`, and let form controls define the parameter surface.
17. Use labels or `toolparamdescription` to produce clear parameter descriptions for declarative fields.
18. Use `toolautosubmit` only when the page should submit automatically after the agent populates the form.

**Step 4: Consume tools from an in-page agent (only when required)**
1. Skip this step unless the page or extension itself discovers and runs tools, for example an in-page chat agent or a test harness.
2. Discover tools with `modelContext.getTools()`, adding `fromOrigins` only for cross-origin documents that expose tools to this origin with `exposedTo`.
3. Read each discovered tool's attributes explicitly. Do not use `JSON.stringify(tool)`, the spread operator, or `structuredClone(tool)`, because current builds return `Tool` interface objects.
4. Normalize legacy differences: use `tool.source ?? tool.window`, parse `inputSchema` when it is a string, and treat missing `inputSchema`, `outputSchema`, and `annotations` as `null`. Use `listWebMcpTools()` from the template when it fits.
5. Execute tools with `modelContext.executeTool(tool, input, { signal })`, passing `input` as an object. For legacy builds, retry once with `JSON.stringify(input)` when the call rejects with a message that starts with `Failed to parse input`. Use `executeWebMcpTool()` from the template when it fits.
6. Validate each result against the tool's `outputSchema` when one exists, and give the model a clear validation error instead of malformed data.
7. Re-fetch tools with `getTools()` after route or state changes instead of caching `Tool` objects.

**Step 5: Wire agent-driven UX safely**
1. Preserve the normal human interaction path even when the page supports agent invocation.
2. When a tool needs explicit confirmation or a user-facing step, route it through the application's visible UI and existing authorization checks; the current `execute(input, { signal })` contract does not provide a client callback.
3. When customizing declarative submit handling, call `preventDefault()` before `respondWith()` and return structured validation errors for agent-invoked submits.
4. Use preview-only events such as `toolactivated`, `toolcancel`, `agentInvoked`, and WebMCP form pseudo-classes only behind compatibility-aware UI logic. For `toolactivated` and `toolcancel`, feature-detect their `on*` properties on `document.modelContext` and fall back to `window` only for legacy builds; see `references/declarative-api.md` or `addToolExecutionListener()` in the template.
5. Keep destructive or sensitive actions gated behind visible user confirmation and existing authorization checks, even when `annotations.consequentialHint` is `true`; the annotation informs the agent but does not enforce application security.
6. Keep UI state synchronized so the same page accurately reflects changes caused by human input and tool calls.

**Step 6: Validate behavior**
1. Test the register and unregister lifecycle, including duplicate-name protection and cleanup on route or state changes.
2. Test invalid or incomplete inputs to confirm the tool returns corrective errors instead of silently failing.
3. For declarative tools, verify generated parameter descriptions, required fields, submit behavior, and any custom `respondWith()` handling.
4. Confirm the origin trial token or the `chrome://flags/#enable-webmcp-testing` flag from `references/compatibility.md` before treating runtime failures as application bugs.
5. Test execution cancellation by aborting the signal passed to `executeTool()` and verify that long-running work stops without relying on tool unregistration.
6. Test on the oldest Chrome build the page supports and on the current build so every kept fallback actually runs, and confirm the page still works when WebMCP is unavailable.
7. Use Chrome DevTools or the Model Context Tool Inspector to inspect the registered tool set and how the browser parses each JSON Schema, only as a validation aid and not as a runtime dependency.
8. Validate deterministic execution first by manually invoking each tool with representative arguments when preview tooling is available.
9. After deterministic execution is correct, validate natural-language routing so descriptions and parameter shapes guide the agent toward the correct tool.
10. Verify that every high-stakes, irreversible, or real-world imperative tool declares `annotations.consequentialHint: true` and still enforces the application's confirmation and authorization flow.
11. Verify that tools intended specifically for inspection, diagnostics, testing, or developer tooling declare `annotations.debugging: true`, and that user-facing tools leave it unset or `false`.
12. When tools register asynchronously, verify that agents do not read a partial tool set on current builds and that legacy builds still register every tool.
13. Run the workspace build, typecheck, or tests after editing.

## Error Handling
* If both `document.modelContext` and `navigator.modelContext` are missing, confirm the code is running in a secure browser window context, then check the origin trial token or local flag in `references/compatibility.md`. Keep the regular UI working either way.
* If only `navigator.modelContext` is present, the page is running on a legacy build that predates `document.modelContext`; the `document.modelContext ?? navigator.modelContext` fallback handles it. Current builds no longer expose `navigator.modelContext`.
* Await `registerTool()` inside a `try`/`catch`. Current builds return a `Promise` that rejects on failure; legacy builds threw synchronously. The same `await` + `try`/`catch` catches both, so the error checks below apply either way.
* If `registerTool()` throws `InvalidStateError`, check for duplicate names, empty `name` or `description` values, or tool names that exceed 128 characters or contain disallowed characters (only ASCII alphanumeric, `_`, `-`, `.` are allowed).
* If `registerTool()` throws `NotAllowedError`, check whether the `tools` Permissions Policy feature is denied; cross-origin iframes need `allow="tools"` from the embedding document.
* If `registerTool()` throws `TypeError` or JSON serialization errors, replace non-serializable or circular `inputSchema` or `outputSchema` values with plain JSON-compatible objects.
* If `executeTool()` rejects with a message that starts with `Failed to parse input`, the build is legacy and expects JSON-stringified input; retry once with `JSON.stringify(input)`.
* If a discovered tool serializes as `"{}"`, copies no fields with spread, or throws from `structuredClone()`, read its attributes explicitly; current builds return `Tool` interface objects.
* If `tool.source` is `undefined`, the build is legacy; use `tool.source ?? tool.window`.
* If an older demo or article references `provideContext`, `clearContext`, `toolparamtitle`, `unregisterTool()`, `navigator.modelContext`, or `window.ontoolactivated`, treat those surfaces as removed and keep only the guarded fallbacks from `references/compatibility.md`.
* If declarative execution does not update the page correctly, read `references/declarative-api.md` and `references/troubleshooting.md` before changing the tool contract.
