type JsonSchema = Record<string, unknown>;

type ToolAnnotations = {
  readOnlyHint?: boolean;
  untrustedContentHint?: boolean;
  consequentialHint?: boolean;
  debugging?: boolean;
};

// Current builds always pass `{ signal }`. Legacy builds pass no signal, so
// read it as `options?.signal` and treat a missing signal as "not cancellable".
type ToolExecuteOptions = { signal?: AbortSignal } | undefined;

type ToolDefinition = {
  name: string;
  title?: string;
  description: string;
  inputSchema?: JsonSchema;
  // Legacy builds ignore dictionary members they do not know, such as
  // `outputSchema` and newer annotations, so declaring them is safe everywhere.
  outputSchema?: JsonSchema;
  annotations?: ToolAnnotations;
  execute(input: Record<string, unknown>, options: ToolExecuteOptions): unknown;
};

// Discovered tools are `Tool` interface objects on current builds and plain
// `RegisteredTool` dictionaries on legacy builds. Read attributes explicitly:
// `JSON.stringify(tool)` returns "{}", spread copies nothing, and
// `structuredClone(tool)` throws on current builds.
type DiscoveredTool = {
  readonly name: string;
  readonly title?: string;
  readonly description: string;
  readonly origin?: string;
  readonly inputSchema?: JsonSchema | string | null;
  readonly outputSchema?: JsonSchema | null;
  readonly annotations?: ToolAnnotations | null;
  readonly source?: Window | null;
  readonly window?: Window | null;
};

type NormalizedTool = {
  tool: DiscoveredTool;
  name: string;
  title: string;
  description: string;
  origin: string | null;
  inputSchema: JsonSchema | null;
  outputSchema: JsonSchema | null;
  annotations: ToolAnnotations | null;
  source: Window | null;
};

type ModelContextLike = EventTarget & {
  registerTool(
    tool: ToolDefinition,
    options?: { signal?: AbortSignal; exposedTo?: string[] },
  ): Promise<void> | void;
  unregisterTool?(name: string): void;
  waitForToolsUntil?(promise: Promise<unknown>): void;
  getTools?(options?: { fromOrigins?: string[] }): Promise<DiscoveredTool[]>;
  executeTool?(
    tool: DiscoveredTool,
    input?: unknown,
    options?: { signal?: AbortSignal },
  ): Promise<unknown>;
};

export function getModelContext(): ModelContextLike | null {
  if (typeof document === "undefined") {
    return null;
  }

  // Current: `document.modelContext`. Legacy: `navigator.modelContext`, kept
  // only as a fallback for builds that predate the move to `Document`.
  const current = (document as Document & { modelContext?: ModelContextLike })
    .modelContext;
  const legacy =
    typeof navigator === "undefined"
      ? undefined
      : (navigator as Navigator & { modelContext?: ModelContextLike })
          .modelContext;

  return current ?? legacy ?? null;
}

export function registerWebMcpTools(tools: ToolDefinition[]) {
  const modelContext = getModelContext();

  if (!modelContext) {
    // Progressive enhancement: without WebMCP the page keeps its regular UI.
    return { supported: false, ready: Promise.resolve(), dispose() {} };
  }

  const controller = new AbortController();
  const registeredNames: string[] = [];

  // `await` covers both shapes: current builds return a Promise that resolves
  // once the tool is visible across the frame tree, and legacy builds register
  // synchronously and throw. Each tool keeps its own try/catch so one failure
  // does not block the rest. The registration signal controls availability
  // only; each call gets its own execution signal.
  const ready = Promise.all(
    tools.map(async (tool) => {
      try {
        await modelContext.registerTool(tool, { signal: controller.signal });
        registeredNames.push(tool.name);
      } catch (error) {
        console.error(`Failed to register WebMCP tool "${tool.name}":`, error);
      }
    }),
  ).then(() => undefined);

  // Current builds let agents wait for asynchronous registration (capped by a
  // browser timeout). Legacy builds lack the method, so optional chaining
  // turns this into a no-op.
  modelContext.waitForToolsUntil?.(ready);

  return {
    supported: true,
    ready,
    dispose() {
      // Legacy builds unregister by name and ignore the signal option.
      for (const name of registeredNames.splice(0).reverse()) {
        try {
          modelContext.unregisterTool?.(name);
        } catch {
          // Ignore stale cleanup during route transitions.
        }
      }
      controller.abort();
    },
  };
}

export function normalizeTool(tool: DiscoveredTool): NormalizedTool {
  // Legacy builds return `inputSchema` as a JSON string.
  const inputSchema =
    typeof tool.inputSchema === "string"
      ? tool.inputSchema
        ? (JSON.parse(tool.inputSchema) as JsonSchema)
        : null
      : (tool.inputSchema ?? null);

  return {
    tool,
    name: tool.name,
    title: tool.title ?? "",
    description: tool.description,
    origin: tool.origin ?? null,
    inputSchema,
    outputSchema: tool.outputSchema ?? null,
    annotations: tool.annotations ?? null,
    // Current: `source`. Legacy: `window`.
    source: tool.source ?? tool.window ?? null,
  };
}

export async function listWebMcpTools(options?: { fromOrigins?: string[] }) {
  const modelContext = getModelContext();
  if (!modelContext?.getTools) {
    return [];
  }

  const tools = await modelContext.getTools(options);
  return tools.map(normalizeTool);
}

export async function executeWebMcpTool(
  tool: DiscoveredTool,
  input: Record<string, unknown> = {},
  options: { signal?: AbortSignal } = {},
) {
  const modelContext = getModelContext();
  if (!modelContext?.executeTool) {
    throw new Error("WebMCP tool execution is unavailable in this browser context.");
  }

  try {
    return await modelContext.executeTool(tool, input, options);
  } catch (error) {
    // Legacy builds accept only JSON-stringified input.
    const message = (error as { message?: unknown } | null)?.message;
    if (
      !options.signal?.aborted &&
      typeof message === "string" &&
      message.startsWith("Failed to parse input")
    ) {
      return modelContext.executeTool(tool, JSON.stringify(input), options);
    }
    throw error;
  }
}

export function addToolExecutionListener(
  type: "toolactivated" | "toolcancel",
  listener: (event: Event & { toolName?: string }) => void,
  options?: AddEventListenerOptions,
) {
  // Current builds fire these events on `document.modelContext`; legacy builds
  // fire them on `window`. Pick one target so each event is handled once.
  if (typeof window === "undefined") {
    return () => {};
  }

  const modelContext = getModelContext();
  const target: EventTarget =
    modelContext && `on${type}` in modelContext ? modelContext : window;

  target.addEventListener(type, listener as EventListener, options);
  return () =>
    target.removeEventListener(type, listener as EventListener, options);
}
