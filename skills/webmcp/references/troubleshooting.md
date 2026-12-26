# WebMCP Troubleshooting

## `document.modelContext` (and `navigator.modelContext`) is undefined

1. Resolve the context with `const modelContext = document.modelContext ?? navigator.modelContext;` instead of reading either property directly.
2. Confirm the code runs in a browser window context, not on the server.
3. Confirm the page is in a secure context.
4. For local development, confirm `chrome://flags/#enable-webmcp-testing` is enabled and Chrome was relaunched.
5. For production origins, confirm the WebMCP origin trial token is served and the browser build is recent enough for the trial.
6. If only `navigator.modelContext` is present, the page is running on a legacy build that predates `document.modelContext`; the fallback in the pattern above picks it up. Current builds no longer expose `navigator.modelContext`.
7. When the context is still missing, skip registration and keep the regular UI working; WebMCP is progressive enhancement.
8. If the feature must run in a worker or on the server, stop and redirect the design because WebMCP does not support that mode.

## `registerTool()` failures are not caught

1. Current builds return a `Promise<void>` from `registerTool()`, so failures arrive as a Promise rejection instead of a synchronous throw.
2. Await the call inside a `try`/`catch`: `await modelContext.registerTool(tool, { signal })`. This catches both synchronous throws on legacy builds and Promise rejections on current builds.
3. If you cannot await directly (for example inside a synchronous framework effect), wrap registration in an async IIFE or attach a `.catch()` handler so rejections are not lost as unhandled promise rejections; keep `controller.abort()` cleanup synchronous.
4. The Promise resolves only once the tool is visible to `getTools()` across the frame tree, so await it when later logic depends on the tool already being registered.

## Tool cancellation does not stop work

1. Accept the second argument of the imperative tool's `execute` callback and read `options?.signal`. Current builds always provide it; legacy builds do not, so those calls cannot be cancelled.
2. Pass the signal to `fetch()` and other abort-aware operations.
3. For work that is not abort-aware, check `signal.aborted` between stages and throw `signal.reason` when canceled.
4. Do not confuse the execution signal with the registration signal: the former cancels one call, while the latter controls tool availability.
5. Do not unregister and re-register a tool to cancel a call. Current builds intentionally leave in-flight executions running when registration ends.
6. If testing with the GoogleChromeLabs polyfill from PR #321, use it for local declarative cancellation only; its local imperative and remote execution paths do not fully model the execution signal contract.

## Agents read an incomplete tool set

1. When tools register after asynchronous work, pass the registration promise to `modelContext.waitForToolsUntil?.(promise)` as soon as the work starts.
2. Call it more than once when several asynchronous registrations overlap; agents wait until every passed promise settles or a browser timeout elapses.
3. Make sure each promise settles. A promise that never settles only delays agents until the timeout.
4. In a multi-page application, call it from a script that runs during `<head>` parsing. Agents stop waiting for a call after an early-page cutoff, which is still under discussion (end of `<head>` parsing or `DOMContentLoaded`).
5. Legacy builds lack `waitForToolsUntil()`; register tools that are known synchronously as early as possible so agents see them immediately.

## Discovered tools look empty or fail to copy

1. Current builds return `Tool` interface objects from `getTools()`. `JSON.stringify(tool)` returns `"{}"`, the spread operator copies nothing, and `structuredClone(tool)` throws.
2. Read `name`, `title`, `description`, `origin`, `inputSchema`, `outputSchema`, `annotations`, and `source` explicitly, and keep the original object for `executeTool()`.
3. If `tool.source` is `undefined`, the build is legacy; use `tool.source ?? tool.window`.
4. If `tool.inputSchema` is a string, the build is legacy; parse it with `JSON.parse()`.
5. Treat empty `inputSchema`, `outputSchema`, and `annotations` as `null` on every build.

## `executeTool()` rejects with `Failed to parse input`

1. The build is legacy and accepts only JSON-stringified input.
2. Pass input as an object first, and retry once with `JSON.stringify(input)` when the rejection message starts with `Failed to parse input`.
3. On current builds, an object input that cannot be serialized to JSON also rejects; remove functions, circular references, and other non-JSON values from the input.

## Tool results do not match `outputSchema`

1. Keep each `execute()` return value JSON-serializable and aligned with the tool's `outputSchema`.
2. In agent harnesses, validate results against `outputSchema` and return a clear validation error to the model instead of the malformed data; the specification does not yet define whether `executeTool()` fails on a mismatch.
3. Legacy builds ignore `outputSchema`, so do not rely on the browser to enforce it.

## `registerTool()` throws `InvalidStateError`

1. Check whether the tool name is already registered.
2. Check whether `name` is an empty string.
3. Check whether `name` exceeds 128 characters or contains characters other than ASCII alphanumeric, `_`, `-`, or `.`.
4. Check whether `description` is an empty string.
5. If the route or page state changes, unregister stale tools before registering replacements.

## `registerTool()` throws `NotAllowedError`

1. Check whether the page is running in a cross-origin iframe that has not been granted the `tools` Permissions Policy feature.
2. The `tools` feature defaults to `'self'`; the embedding document must include `allow="tools"` on the iframe for cross-origin frames to call `registerTool()`.
3. Verify that the registering document is the expected top-level origin or a same-origin frame.

## `registerTool()` throws `SecurityError`

1. Check the `exposedTo` array for origins that are not potentially trustworthy (e.g., `http://` addresses other than localhost, or malformed URLs).
2. Replace any non-trustworthy origin strings with valid HTTPS origins or remove the `exposedTo` option to default to same-origin visibility only.

## Tool registered with `AbortSignal` does not appear

1. Check that the `AbortController` has not been aborted before `registerTool()` is called.
2. When the signal is already aborted at registration time, the browser silently skips registration without throwing an error; the tool will not appear in the registered tool set.
3. Create a fresh `AbortController` after any prior cleanup, and only abort it when removing the tool, not before registration.

## `registerTool()` throws `TypeError` or serialization errors

1. Check that `inputSchema` and `outputSchema` are plain JSON-compatible objects (not strings such as `""`).
2. Remove circular references from either schema.
3. Remove custom serialization logic that returns `undefined` or non-JSON values.
4. Reduce the schema to a minimal plain object, then add properties back incrementally.

## Imperative tool runs but the page stays stale

1. Update the UI and application state before resolving the tool result.
2. Confirm that async state updates complete before the tool returns.
3. Keep the human path and agent path on the same state transition logic rather than duplicating side effects.

## Declarative form is not behaving as a tool

1. Check that the `<form>` has both `toolname` and `tooldescription`.
2. Check that the form controls have stable `name` attributes.
3. Check that labels or `toolparamdescription` exist for fields that need clear parameter descriptions.
4. If using custom submit handling, call `preventDefault()` before `respondWith()`.
5. Return explicit validation errors for agent-invoked submits instead of relying only on HTML validation UI.

## Agent-invoked submit does not return useful output

1. Confirm the code only calls `respondWith()` for the agent-driven path.
2. Return descriptive, structured results or corrective errors rather than empty values.
3. If the page redirects after submit, verify that the resulting document still reflects the completed action.

## Preview-only events or styles are missing

1. Check whether the implementation actually targets the current Chrome preview.
2. For `toolactivated` and `toolcancel`, check whether `ontoolactivated` or `ontoolcancel` exists on `document.modelContext`. On current builds listen on that context, because `window.ontoolactivated` and `window.ontoolcancel` are no longer supported; on legacy builds listen on `window`. Use the feature-detected pattern in `references/declarative-api.md`, not listeners on both targets.
3. Treat `toolactivated`, `toolcancel`, `agentInvoked`, `:tool-form-active`, and `:tool-submit-active` as preview-only behavior.
4. Do not make core application logic depend exclusively on those preview signals.

## Old examples mention removed APIs

1. Remove any use of `provideContext` or `clearContext`.
2. Remove any use of `toolparamtitle`.
3. Replace `execute(input, client)` examples with `execute(input, { signal })`; do not call `client.requestUserInteraction()` from that second argument.
4. Replace direct `navigator.modelContext` access with `document.modelContext ?? navigator.modelContext`, and replace bare `unregisterTool()` calls with an aborted registration signal plus an optional `unregisterTool?.()` fallback.
5. Replace `tool.window` with `tool.source ?? tool.window`, and replace `JSON.stringify(input)` arguments to `executeTool()` with object input plus the legacy retry.
6. Align the integration with the current WebMCP surface instead of reviving removed names except as the guarded fallbacks in `references/compatibility.md`.

## Deterministic validation is hard

1. Use Chrome DevTools or the Model Context Tool Inspector to inspect the registered tool set, check how the browser parses each JSON Schema, and invoke tools manually.
2. Test imperative and declarative flows without an LLM before optimizing descriptions for natural-language routing.
3. After manual validation passes, test with an agent to refine descriptions and parameter design.
