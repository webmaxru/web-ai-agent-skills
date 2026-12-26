# WebMCP Reference

Use this file for the core contract before editing code.

## Precedence

1. Prefer current preview implementation behavior over the broader specification when they differ.
2. Use the broader specification to fill gaps where preview materials or implementations are silent.
3. Record implementation-specific differences in `references/compatibility.md` instead of flattening them into the generic API contract.

## What WebMCP Is

1. WebMCP is a proposed web standard for exposing structured browser-side tools to AI agents on existing websites.
2. It is inspired by MCP, but it runs inside the page rather than requiring a separate server-hosted MCP service.
3. The goal is to replace fragile screen-scraping with explicit tool declarations, structured input schemas, and shared page context.

## Interaction Contract

1. WebMCP gives agents a discovery surface for the tools a page currently supports.
2. WebMCP uses structured schemas so the page can declare expected inputs explicitly.
3. WebMCP depends on current page state so agents act against the visible resources and workflows that the user can also inspect.

## Core Exposure Model

1. WebMCP is exposed through `document.modelContext`.
2. `document.modelContext` is a secure-context, window-only API and is scoped per-`Document`.
3. `Document` exposes a `modelContext` getter that returns a `ModelContext` instance for that document.
4. The earlier `navigator.modelContext` getter is a legacy surface: current builds no longer expose it, and it remains useful only as a fallback for legacy builds that predate `document.modelContext`.
5. Use the feature-detection pattern `const modelContext = document.modelContext ?? navigator.modelContext;` when legacy builds must be supported, and treat a missing context as "WebMCP unavailable" rather than an error. See `references/compatibility.md` for the version thresholds.

## Imperative API

1. Resolve the context once per document and then call `modelContext.registerTool(tool)` to add one tool without clearing the existing set. `registerTool()` accepts an optional `{ signal: AbortSignal }` second argument; aborting the signal unregisters the tool. `registerTool()` returns a `Promise<void>` on current builds; `await` it inside a `try`/`catch` (`await modelContext.registerTool(tool)`). `await` keeps the same code working on legacy builds that registered synchronously, and the Promise resolves only once the tool is actually available to `getTools()` in other documents across the frame tree.
2. To unregister a tool, abort the `AbortController` whose signal was passed to `registerTool()`. When legacy builds that predate the signal option must be supported, first call `modelContext.unregisterTool?.(name)` with optional chaining.
3. The `ModelContextTool` contract includes:
   `name`: unique tool identifier (required). Must be 1–128 characters using only ASCII alphanumeric characters, `_`, `-`, and `.`.
   `title`: optional `USVString` human-readable label shown in user-agent UI; should be localized; does not affect agent routing.
   `description`: natural-language description of what the tool does and when to use it (required).
   `inputSchema`: optional JSON Schema object describing the expected input; omit when the tool takes no structured input.
   `outputSchema`: optional JSON Schema object describing the tool's result, accepted from Chrome `159.0.8140.0` and ignored by legacy builds. Like `inputSchema`, it must be an object (for example `inputSchema: ""` throws `TypeError` during dictionary conversion) and must serialize to JSON. Declare it on consolidated read or search tools and on tools that return IDs for downstream chaining; omit it on narrow reads with obvious outputs, mutating actions, and navigation tools to save prompt tokens. Keep exact property names and types in `outputSchema` rather than in `description`, and return JSON-serializable values that match it.
   `execute`: callback invoked with the input object and `ToolExecuteCallbackOptions` (required).
   `annotations.readOnlyHint`: optional boolean, defaulting to false, indicating that the tool does not modify state.
   `annotations.consequentialHint`: optional boolean, defaulting to false. Starting in Chrome `154.0.8017.0`, set it to true when a tool performs a high-stakes, irreversible, or real-world action so the agent knows to require explicit user confirmation before execution. See the Chromium [implementation change](https://chromiumdash.appspot.com/commit/a1bf6d8347ecd82fae080076f62a61e8795d8e22) and WebMCP [issue #176](https://github.com/webmachinelearning/webmcp/issues/176).
   `annotations.debugging`: optional boolean, defaulting to false. Starting in Chrome `156.0.8067.0`, set it to true only when a tool is intended for debugging and developer tooling rather than end-user interactions so general-purpose and end-user agents can filter it out. The member is named `debugging`, not `debuggingHint`, because it classifies the tool's intended audience instead of describing execution behavior. See the Chromium [implementation change](https://chromiumdash.appspot.com/commit/4ba301ad8c7c1e2190707d80aec6bc8aa63a2671) and WebMCP [PR #253](https://github.com/webmachinelearning/webmcp/pull/253).
   `annotations.untrustedContentHint`: optional boolean, defaulting to false, indicating that the tool's output contains data untrusted by the registering author. Available from Chrome `149.0.7810.0`.
   Legacy builds ignore annotation members they do not know, so declare every hint that applies even when older builds must be supported.
4. Starting in Chrome `153.0.8009.0`, the `ToolExecuteCallback` signature is `(input: object, options: ToolExecuteCallbackOptions) => Promise<any>`, and `options.signal` is always present. Legacy builds pass a second argument without `signal`, so read it as `options?.signal` when they must be supported.
5. The browser creates a fresh execution `AbortController` for each invocation. When the user or agent cancels through the caller's `executeTool(..., { signal })` signal, the tool's execution signal aborts.
6. Destroying the caller document also cancels its pending invocation and aborts the execution signal in the tool's document.
7. Cancellation rejects the caller's `executeTool()` promise with the caller signal's abort reason. If the tool callback later resolves or rejects, that settlement is ignored.
8. Pass the execution signal to abort-aware work such as `fetch()` and check it between stages of custom long-running work.
9. Unregistering a tool does not abort executions already in flight on Chrome 153+. Keep registration lifecycle cleanup separate from per-call execution cancellation.
10. Imperative tools can return structured tool output after the page has updated, including content-oriented payloads that the agent can read.

### Cancellation Example

```js
await document.modelContext.registerTool({
  name: "fetch_tool",
  description: "Fetch the text content of a URL and stream the response.",
  inputSchema: {
    type: "object",
    properties: {
      url: { type: "string", description: "The URL to fetch." },
    },
    required: ["url"],
  },
  execute: async ({ url }, { signal }) => {
    const response = await fetch(url, { signal });
    if (!response.ok) {
      throw new Error(`Fetch failed with status ${response.status}.`);
    }

    const output = document.querySelector("pre");
    if (!response.body || !output) {
      throw new Error("Streaming output is unavailable.");
    }

    const stream = response.body.pipeThrough(new TextDecoderStream());

    for await (const chunk of stream) {
      output.textContent += chunk;
    }

    return "Success";
  },
});
```

### Consequential Action Example

Set `consequentialHint` to true for actions such as booking travel, transferring funds, making purchases, or deleting data. The hint tells the agent to request explicit user confirmation; it does not replace the page's own confirmation UI, authorization checks, or transaction validation.

```js
await document.modelContext.registerTool({
  name: "book_flight",
  description: "Book a flight for the user with confirmed flight details.",
  inputSchema: {
    type: "object",
    properties: {
      flightId: { type: "string", description: "ID of the flight to book" },
      passengers: {
        type: "number",
        description: "Number of tickets to purchase",
      },
    },
    required: ["flightId", "passengers"],
  },
  annotations: {
    readOnlyHint: false,
    consequentialHint: true,
    debugging: false,
    untrustedContentHint: false,
  },
  execute: async ({ flightId, passengers }) => {
    // Add the flight booking transaction logic here.
    return `Booked ${passengers} passenger(s) on flight ${flightId}.`;
  },
});
```

### Debugging Tool Example

Set `debugging` to true only for tools intended for inspection, diagnostics, testing frameworks, or developer tooling such as Chrome DevTools AI assistance. It classifies the tool's intended audience rather than its execution behavior and lets general-purpose and end-user agents filter out developer-focused tools. Leave it false or omit it for user-facing tools.

```js
await document.modelContext.registerTool({
  name: "getInternalState",
  description: "Return internal component state for diagnostics and troubleshooting.",
  inputSchema: {
    type: "object",
    properties: {
      componentId: {
        type: "string",
        description: "ID of the component to inspect",
      },
    },
    required: ["componentId"],
  },
  annotations: {
    readOnlyHint: true,
    debugging: true,
  },
  execute: ({ componentId }) => {
    return myFramework.getState(componentId);
  },
});
```

### Output Schema Example

```js
await document.modelContext.registerTool({
  name: "getWeather",
  description: "Returns the current weather for a city.",
  inputSchema: {
    type: "object",
    properties: { city: { type: "string" } },
    required: ["city"],
  },
  outputSchema: {
    type: "object",
    properties: {
      temperature: { type: "number" },
      conditions: { type: "string" },
    },
    required: ["temperature", "conditions"],
  },
  annotations: { readOnlyHint: true },
  async execute({ city }, options) {
    const response = await fetch(`/api/weather?city=${encodeURIComponent(city)}`, {
      signal: options?.signal,
    });
    const { temperature, conditions } = await response.json();
    return { temperature, conditions };
  },
});
```

### Readiness Example

Call `waitForToolsUntil()` when tools register after asynchronous work, such as a single-page application loading a route's tools. Agents wait until every passed promise settles or a browser timeout elapses. Optional chaining keeps legacy builds, which lack the method, working.

```js
const modelContext = document.modelContext ?? navigator.modelContext;
let controller;

function onRouteChange(route) {
  if (!modelContext) return;

  // Unregister the previous route's tools.
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;

  const toolsUpdated = (async () => {
    const tools = await loadRouteTools(route);
    if (signal.aborted) return;
    await Promise.allSettled(
      tools.map((tool) => modelContext.registerTool(tool, { signal })),
    );
  })();

  modelContext.waitForToolsUntil?.(toolsUpdated);
}
```

## Registration Semantics

1. Tool names must be unique within the current model context.
2. `registerTool()` throws `InvalidStateError` if a tool with the same name already exists.
3. `registerTool()` throws `InvalidStateError` if `name` is the empty string, exceeds 128 characters, or contains characters other than ASCII alphanumeric, `_`, `-`, or `.`.
4. `registerTool()` throws `InvalidStateError` if `description` is the empty string.
5. `registerTool()` throws `NotAllowedError` if the document is not allowed to use the `tools` Permissions Policy feature. The default allowlist is `'self'`; cross-origin iframes must be explicitly granted this feature.
6. When `inputSchema` exists, the current draft serializes it with JSON stringification semantics.
7. Non-serializable or circular `inputSchema` values can throw `TypeError` or re-throw JSON serialization errors.
8. `unregisterTool()` is removed; use the `AbortSignal` passed to `registerTool()` to control tool lifetime. Keep `unregisterTool?.()` with optional chaining before aborting the controller only when legacy builds must be supported.
9. If the `AbortSignal` passed to `registerTool()` is already aborted at the time of the call, the browser silently skips registration and returns without throwing an error; it may optionally log a warning to the console. The tool will not appear in the registered tool set.
10. The second argument to `registerTool()` also accepts `exposedTo`: an array of origin URL strings that control which documents in the page tree can see the tool. Each origin must be potentially trustworthy; passing an invalid or non-trustworthy origin throws `SecurityError`.
11. Starting in Chrome `151.0.7922.0`, `registerTool()` returns a `Promise<void>` that resolves once the tool is registered across the frame tree and is visible to `getTools()` in other documents. Earlier builds returned `void` synchronously. Cross-origin iframe integration shares tools across the frame tree, which makes registration fundamentally asynchronous even though the failure conditions remain locally known.
12. The failure conditions above are known synchronously (they depend only on the local per-document tool cache), but they may surface either as a synchronous throw or as a Promise rejection depending on the build. Await `registerTool()` inside a `try`/`catch` so both paths are caught; this also stays forward compatible with future asynchronous failure cases.
13. Starting in Chrome `153.0.8009.0`, removing a registration does not abort an execution that has already started.

## Discovery and Execution

1. `modelContext.getTools(options)` returns a promise for an alphabetically ordered list of the `Tool` objects visible to the calling document. It rejects with `InvalidStateError` when the document is not fully active and `NotAllowedError` when the `tools` Permissions Policy feature is denied.
2. `options.fromOrigins` is an optional array of secure origins to query in addition to same-origin documents; an empty array limits results to same-origin documents. A cross-origin tool appears only when its origin is listed in `fromOrigins` and the tool was registered with `exposedTo` including the caller's origin. Invalid origins reject with `SecurityError`.
3. Starting in Chrome `160.0.8173.0`, a `Tool` is an interface object that exposes read-only `name`, `title`, `description`, `inputSchema`, `outputSchema`, `annotations`, `origin`, and `source`. `source` is the registering window's `WindowProxy`, or `null` once that document has navigated away or is no longer fully active. Empty `inputSchema`, `outputSchema`, and `annotations` are `null`. Each `Tool` carries an internal ID that `executeTool()` uses, which avoids races such as a tool being unregistered while it runs.
4. Because `Tool` is an interface object, `JSON.stringify(tool)` returns `"{}"`, the spread operator copies nothing, and `structuredClone(tool)` throws. Read the attributes you need explicitly.
5. Legacy builds return plain `RegisteredTool` dictionaries instead: the registering window is `window` rather than `source`, empty members are `undefined`, and on builds before Chrome `155.0.8051.0` `inputSchema` is a JSON string. Normalize with `tool.source ?? tool.window`, `?? null`, and `JSON.parse()` for string schemas.
6. `modelContext.executeTool(tool, input, { signal })` runs a tool obtained from `getTools()`. Starting in Chrome `155.0.8052.0`, `input` is an optional JavaScript object that must be serializable to JSON, and the promise rejects when it is not; JSON-stringified input is deprecated. Legacy builds require a JSON string and reject object input with a message that starts with `Failed to parse input`, so retry once with `JSON.stringify(input)` when they must be supported.
7. `executeTool()` rejects with `NotFoundError` when the tool has since been unregistered, was replaced by a same-name tool with a different identity, or is not exposed to the caller's origin; the same error is used for both cases so callers cannot probe for hidden tools. Re-fetch tools with `getTools()` and retry instead of caching `Tool` objects across route or state changes.
8. Starting in Chrome `160.0.8185.0`, `modelContext.waitForToolsUntil(promise)` tells tool consumers that the document is still registering or updating tools asynchronously. It can be called more than once; consumers read the tool set once every passed promise settles (fulfilled or rejected) or after a timeout (10 seconds in Chrome), so a promise that never settles cannot block agents. It throws `InvalidStateError` when the document is not fully active and `NotAllowedError` when the `tools` Permissions Policy feature is denied. It is not needed for standalone synchronous `registerTool()` calls. Call it with optional chaining because legacy builds do not expose it.
9. Agent harnesses should validate each result against the tool's `outputSchema` and return a clear validation error to the model when the result does not match; the specification does not yet define whether `executeTool()` itself fails in that case.

## Events

1. `ModelContext` fires a `toolchange` event (via `ontoolchange`) whenever a tool is registered or unregistered in the current model context.
2. `toolchange` fires on the `ModelContext` of the registering document and propagates to same-origin or explicitly exposed-to documents in the same page tree.
3. The timing of `toolchange` relative to tasks queued after `registerTool()` is not guaranteed; treat it as asynchronous notification only.
4. `toolactivated` (execution started) and `toolcancel` (execution canceled) carry `toolName`. On Chrome `156.0.8076.0`+ they fire on `document.modelContext` (via `ontoolactivated` and `ontoolcancel`), and `window.ontoolactivated` and `window.ontoolcancel` are not supported; legacy builds fire them on `window`. Feature-detect the event handler property to choose the listener target; see `references/declarative-api.md` and `references/compatibility.md`. These events and the declarative pseudo-classes remain preview-only, distinct from `toolchange`.

## Declarative API

1. Current implementations use a declarative form-based API built around `toolname`, `tooldescription`, and related form annotations.
2. Declarative WebMCP is still evolving and is not as fully specified as the imperative surface.
3. Treat declarative form behaviors as preview guidance that should be isolated behind compatibility-aware code and validation.
4. Declarative tools should model the real visible workflow instead of inventing a separate hidden agent-only interaction path.

## Authoring Principles

1. Use specific names that describe execution clearly.
2. Write positive descriptions that explain what the tool does and when it should be used.
3. Accept raw user input where possible instead of forcing the agent to transform values.
4. Validate loosely in schema and strictly in code so failures can produce corrective error messages.
5. Keep tools atomic and composable instead of creating multiple overlapping variants.
6. Register tools only while they match the current page state.
7. Return after the UI is updated so the agent can verify the effect in the visible page.
8. Prefer explicit business semantics in parameters such as user-facing enums or raw user values instead of opaque identifiers or computed transforms.
9. Mark high-stakes, irreversible, or real-world actions with `annotations.consequentialHint: true`, and enforce confirmation and authorization in the application independently of the hint.
10. Mark tools intended specifically for inspection, diagnostics, testing, or developer tooling with `annotations.debugging: true`, and leave it false or omit it for user-facing tools.

## Current Draft Gaps

1. Declarative WebMCP is not yet as completely specified as the imperative API.
2. User prompting and elicitation do not yet have a standardized imperative callback in the current `execute(input, { signal })` contract.
3. Security, privacy, and accessibility guidance exists, but it remains relatively high level.
