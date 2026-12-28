# WebMCP Compatibility And Preview Notes

Use this file when setup, browser support, preview-only behaviors, or support for older Chrome builds affect implementation choices.

## Precedence

1. When current preview behavior differs from the broader WebMCP specification, follow the preview behavior for code that targets the current browser implementation.
2. Use the broader specification as the fallback reference for concepts and imperative API semantics that the preview does not redefine.

## Availability

1. WebMCP is Chrome-only and remains an evolving Community Group specification rather than a standards-track recommendation.
2. For local development, enable `chrome://flags/#enable-webmcp-testing` and relaunch Chrome. The early preview flag exists from Chrome `146.0.7672.0`.
3. For real users on a production origin, register for the WebMCP origin trial (available from Chrome 149) and serve the trial token. Without the token or the flag, the model context getter is absent.
4. Treat WebMCP as progressive enhancement. When no model context exists, skip registration and keep the regular UI path; never gate core page functionality on WebMCP.

## Current And Legacy Shapes

Choose the oldest Chrome build the page must support, keep the fallbacks for every legacy shape that build still uses, and drop the rest. Version thresholds are in the notes at the end of this file. `assets/model-context-registry.template.ts` implements every fallback below.

1. **Context getter.** Current: `document.modelContext`. Legacy: `navigator.modelContext`.[^getter] Fallback: `document.modelContext ?? navigator.modelContext`, then treat `null` as "not supported".
2. **Registration lifetime.** Current: pass `{ signal }` to `registerTool()` and abort it to unregister. Legacy: `unregisterTool(name)`.[^unregister] Fallback: call `modelContext.unregisterTool?.(name)`, then abort the controller. Legacy builds ignore the `signal` option.
3. **Registration result.** Current: `registerTool()` returns a `Promise` that resolves once the tool is visible to `getTools()` across the frame tree and rejects on failure. Legacy: returns `void` and throws synchronously.[^promise] Fallback: `await` the call inside `try`/`catch`, which covers both.
4. **Registration readiness.** Current: `modelContext.waitForToolsUntil(promise)` tells agents to wait for asynchronous registration. Legacy: no such method, so agents read the tool set immediately.[^readiness] Fallback: `modelContext.waitForToolsUntil?.(promise)`, and register tools that are known synchronously as early as possible.
5. **Execution callback.** Current: `execute(input, { signal })`, with a signal on every call. Legacy: `execute(input, client)`, where the second argument carries no signal.[^signal] Fallback: read `options?.signal` and treat a missing signal as "not cancellable".
6. **Unregistering during execution.** Current: unregistering leaves in-flight executions running. Legacy: unregistering also cancelled in-flight executions.[^signal] Fallback: do not depend on either behavior; cancel a call through its execution signal.
7. **Tool annotations.** Current: `readOnlyHint`, `untrustedContentHint`, `consequentialHint`, and `debugging`. Legacy: builds ignore members they do not know.[^annotations] Fallback: always declare the hints that apply, and enforce confirmation and authorization in application code regardless of the browser build.
8. **Output schema.** Current: optional `outputSchema` describes the tool result. Legacy: ignored.[^output] Fallback: declare it where it helps, keep `execute()` returning matching JSON-serializable values, and validate results in agent harnesses.
9. **Discovered tool objects.** Current: `getTools()` returns `Tool` interface objects with `source`; empty `inputSchema`, `outputSchema`, and `annotations` are `null`; `JSON.stringify(tool)` returns `"{}"`, the spread operator copies nothing, and `structuredClone(tool)` throws. Legacy: plain `RegisteredTool` dictionaries with `window` and `undefined` for empty members.[^tool] Fallback: read each attribute explicitly, use `tool.source ?? tool.window`, and normalize optional members with `?? null`.
10. **Discovered input schema.** Current: `inputSchema` is an object, a deep copy of the registered schema. Legacy: a JSON string.[^schema] Fallback: `typeof tool.inputSchema === "string" ? JSON.parse(tool.inputSchema) : tool.inputSchema`.
11. **`executeTool()` input.** Current: an optional JavaScript object; JSON strings are deprecated. Legacy: a JSON string is required.[^execute] Fallback: pass the object, and when the call rejects with a message that starts with `Failed to parse input`, retry once with `JSON.stringify(input)`.
12. **Execution events.** Current: `toolactivated` and `toolcancel` fire on `document.modelContext`; `window.ontoolactivated` and `window.ontoolcancel` are not supported. Legacy: both fire on `window`.[^events] Fallback: pick the target by checking for the `on<type>` property on `document.modelContext`, and attach one listener per event.
13. **Bulk context methods.** Current: additive `registerTool()` calls. Legacy: `provideContext()` and `clearContext()`.[^bulk] Fallback: none; never call the legacy methods.
14. **Declarative parameter titles.** Current: no attribute contributes a parameter title; descriptions come from `toolparamdescription`, then the associated `<label>`, then `aria-description`. Legacy: `toolparamtitle`.[^paramtitle] Fallback: remove the attribute.

## Broader Specification Drift

The current editor's draft restructures the imperative surface and no longer defines `ModelContext`. Treat these as forward-looking differences; keep code aligned to the current Chrome shape above until a Chrome build exposes them.

1. Registration moves to a separate `window.toolManager` (`ToolManager`, secure-context, window-only, not `[SameObject]`). It has `registerTool(tool, options)`, which returns `Promise<undefined>` and rejects (not throws) for duplicate or invalid names, an empty `description`, or invalid schemas, and `waitForToolsUntil(promise)`.
2. `ToolManagerTool` is `{ name, naturalLanguageProperties?, execute }`. `title`, `description`, `inputSchema`, `outputSchema`, and `annotations` live inside `naturalLanguageProperties`, where `description`, `inputSchema`, and `outputSchema` are required when the object is present.
3. A tool without `naturalLanguageProperties` is not exposed to the browser agent. Other documents can execute it, and its input and output use structured clone (for example `Blob`, `Map`, or `Date`) instead of JSON.
4. `ToolManagerRegisterToolOptions` has `exposedToOrigins` (the draft name for `exposedTo`), `composedUnderAncestorOrigins` (which ancestor origins the document may have for the browser agent to see the tool; `["*"]` allows any), and `signal` (abort to unregister).
5. Discovery moves to `new ToolSource(windowProxy, { fromOrigins, signal })`, which replaces `getTools()` and `toolchange`. It exposes `source`, `tools` (sorted by name and empty at creation), and a `change` event, and follows navigations of that window. Each change yields new `Tool` objects.
6. `Tool` objects expose `execute(input, { signal })` directly instead of `modelContext.executeTool()`. When the tool callback throws or rejects, the call rejects with `ToolExecutionError`, a `DOMException` subclass whose `cause` is a structured clone of the reason.
7. `ToolAnnotations` is now `effectHint` (`"unknown"`, `"none"`, `"modifies"`, `"consequential"`), `outputTrustHint` (`"unknown"`, `"trusted"`, `"untrusted"`), and `audienceHint` (`"unknown"`, `"user"`, `"developer"`). Rough counterparts: `readOnlyHint` maps to `"none"`, `consequentialHint` to `"consequential"`, `untrustedContentHint` to `"untrusted"`, and `debugging` to `"developer"`. Keep the current names for current builds.
8. The draft has no `toolactivated` or `toolcancel` events. The `execute` callback's `signal` remains required.
9. The draft's policy-controlled feature is `tool-composition` (default `'self'`). It gates only use by the browser agent, not the APIs, unlike the `tools` policy on current Chrome builds.
10. Do not switch to `window.toolManager` alone: its tools are discovered through `ToolSource`, so verify that the installed build and the page's consumers support both before adopting the draft shape.

## Execution Context Limits

1. WebMCP requires a secure window browsing context.
2. WebMCP is designed for local browser workflows with a human in the loop. Headless use may be possible but is not a supported design target.
3. Current designs assume visible page execution rather than worker or server execution.

## Draft Versus Preview Differences

1. The imperative API surface around `document.modelContext`, `registerTool()`, tool annotations, discovery, and execution cancellation is more stable than the declarative surface. Its shape still changes between Chrome releases; follow "Current And Legacy Shapes" for every change and its fallback.
2. Declarative WebMCP is not yet fully specified.
3. Current preview implementations include additional declarative details for form attributes, submit interception, events, and CSS pseudo-classes. See `references/declarative-api.md` for an event listener that works on current and legacy builds.
4. Keep imperative integrations aligned to the current shape, but treat declarative behaviors as compatibility-sensitive features until the spec stabilizes.
5. Preview tooling and browser-specific affordances can expose extra testing or inspection surfaces that are not part of the portable runtime contract.
6. The draft expects results to conform to `outputSchema` and lets agents reject those that do not, but it does not require the platform to fail the call. Agent harnesses should validate each result against the tool's `outputSchema` and send the model a clear validation error instead of malformed data.
7. For a multi-page application, the cutoff after which agents stop waiting for a `waitForToolsUntil()` call is still under discussion (end of `<head>` parsing or `DOMContentLoaded`). Call it from a script that runs during `<head>` parsing so either outcome works.

## Removed Or Obsolete Preview Surfaces

1. `provideContext` and `clearContext` are removed and must not be used.
2. `toolparamtitle` is removed and must not be used.
3. `unregisterTool()` is removed; keep `unregisterTool?.()` only as a legacy fallback before aborting the registration signal.
4. `navigator.modelContext` is removed; keep it only as a legacy fallback after `document.modelContext`.
5. `window.ontoolactivated` and `window.ontoolcancel` are not supported on current builds; listen on `document.modelContext` and fall back to `window` only for legacy builds.
6. Passing JSON-stringified input to `executeTool()` is deprecated; pass an object and keep the string form only as a retry for legacy builds.
7. The `RegisteredTool` dictionary and its `window` member are replaced by the `Tool` interface and `source`.
8. If an older demo or article still references those names, do not add them to current implementations except as the guarded fallbacks above.

## Testing Tooling

1. Chrome DevTools can inspect registered WebMCP tools and show how the browser parses each JSON Schema.
2. The Model Context Tool Inspector extension can inspect registered tools and execute them manually.
3. Both are useful for deterministic testing of imperative and declarative tools, and neither is part of the production runtime contract.
4. Current preview tooling can show the tool name, description, and input schema for the active page, manually execute tools with supplied arguments, and surface runtime or schema errors.
5. Some preview tooling uses extra browser testing surfaces such as `navigator.modelContextTesting`; treat those as diagnostic aids only.
6. Natural-language testing through preview tooling is useful for refining descriptions and parameter shapes after deterministic execution already works.
7. Test on the oldest Chrome build the page supports as well as the current build, so each fallback path actually runs.
8. The polyfill updated in GoogleChromeLabs/webmcp-tools PR #321 handles caller-signal cancellation for local declarative forms and forwards options into same-origin nested contexts.
9. That polyfill does not pass execution options to a locally registered imperative callback and does not forward the signal through its remote `postMessage` execution path. Validate imperative and cross-origin cancellation in the native implementation rather than treating the polyfill as complete coverage.

## Platform Limitations

1. There is no built-in discovery mechanism for finding which sites expose WebMCP tools.
2. Sites with complex UI state may need refactoring so tool calls and visible UI stay synchronized.
3. Agents depend on the visible page reflecting current state after a tool executes.
4. Developers should assume that agent effectiveness depends on clear tool descriptions, stable page state, and UI updates that happen before tool completion is reported.

## MCP Comparison

1. MCP is a server-side protocol for connecting agents to applications.
2. WebMCP is an in-browser, page-hosted tool model inspired by MCP.
3. Do not route server-hosted tool work into this skill.

## Version Notes

[^getter]: `navigator.modelContext` was deprecated in Chrome `150.0.7861.0`, when `document.modelContext` arrived, and removed in Chrome `152.0.7943.0`. Builds 150 and 151 expose both getters.
[^unregister]: `unregisterTool()` was removed and the `signal` option added in Chrome `148.0.7757.0`.
[^promise]: `registerTool()` returns a `Promise` from Chrome `151.0.7922.0`.
[^readiness]: `waitForToolsUntil()` is available on `document.modelContext` from Chrome `160.0.8185.0`. Chrome stops waiting after every passed promise settles or after a 10-second timeout.
[^signal]: `execute()` receives `{ signal }`, and unregistering stops cancelling in-flight executions, from Chrome `153.0.8009.0`.
[^annotations]: `untrustedContentHint` arrived in Chrome `149.0.7810.0`, `consequentialHint` in Chrome `154.0.8017.0`, and `debugging` in Chrome `156.0.8067.0`.
[^output]: `outputSchema` is accepted by `registerTool()` from Chrome `159.0.8140.0`.
[^tool]: The `Tool` interface replaces the `RegisteredTool` dictionary, and `window` becomes `source`, from Chrome `160.0.8173.0`.
[^schema]: Discovered `inputSchema` is an object from Chrome `155.0.8051.0`. The change first landed in Chrome `154.0.8014.0` and was temporarily reverted.
[^execute]: `executeTool()` accepts an input object from Chrome `155.0.8052.0`; JSON-stringified input is deprecated from Chrome 155.
[^events]: `ontoolactivated` and `ontoolcancel` moved from `window` to `document.modelContext` in Chrome `156.0.8076.0`.
[^bulk]: `provideContext()` and `clearContext()` were removed in Chrome `147.0.7721.0`.
[^paramtitle]: `toolparamtitle` was removed in Chrome `148.0.7730.0`.
