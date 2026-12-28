export type PromptRole = "system" | "user" | "assistant";
export type PromptContentType = "text" | "image" | "audio" | "tool-call" | "tool-response" | "thought";
// EXPERIMENTAL: only in experimental contexts.
export type PromptThinkingEffort = "none" | "low" | "medium" | "high";

export type PromptExpected = {
  type: PromptContentType;
  languages?: string[];
};

export type PromptTool = {
  name: string;
  description: string;
  inputSchema: object;
};

export type PromptTextContent = { type: "text"; value: string };
export type PromptImageContent = { type: "image"; value: ImageBitmapSource | BufferSource };
export type PromptAudioContent = { type: "audio"; value: AudioBuffer | BufferSource | Blob };
// Instances of LanguageModelToolCall, LanguageModelToolSuccess, or LanguageModelToolError.
export type PromptToolCall = { callId: string; name: string; arguments: Record<string, unknown> | null };
export type PromptToolResponse = { callId: string; name: string } & (
  | { result: ReadonlyArray<{ type: "text" | "image" | "audio" | "object"; value: unknown }> }
  | { errorMessage: string }
);
export type PromptToolCallContent = { type: "tool-call"; value: PromptToolCall };
export type PromptToolResponseContent = { type: "tool-response"; value: PromptToolResponse };
// Output only.
export type PromptThoughtContent = { type: "thought"; value: string };
export type PromptMessageContent =
  | PromptThoughtContent
  | PromptTextContent
  | PromptImageContent
  | PromptAudioContent
  | PromptToolCallContent
  | PromptToolResponseContent;

export type PromptMessage = {
  role: PromptRole;
  content: string | PromptMessageContent[];
  prefix?: boolean;
};

export type PromptInput = string | PromptMessage[];
export type PromptResult = string | PromptMessageContent[];

export type PromptMonitorEvent = Event & { loaded: number; total?: number };
export type PromptMonitor = EventTarget;
export type PromptDownloadProgress = {
  loaded: number;
  total?: number;
  fraction: number | null;
};

export interface PromptLanguageModel {
  prompt(
    input: PromptInput,
    options?: {
      signal?: AbortSignal;
      responseConstraint?: object;
      omitResponseConstraintInput?: boolean;
      thinkingEffort?: PromptThinkingEffort;
    },
  ): Promise<PromptResult>;
  promptStreaming(
    input: PromptInput,
    options?: {
      signal?: AbortSignal;
      responseConstraint?: object;
      omitResponseConstraintInput?: boolean;
      thinkingEffort?: PromptThinkingEffort;
    },
  ): ReadableStream<string | PromptMessageContent>;
  append(input: PromptInput, options?: { signal?: AbortSignal }): Promise<void>;
  // Required by the current spec; older browser builds may not expose it — probe before use.
  measureContextUsage?(
    input: PromptInput,
    options?: {
      signal?: AbortSignal;
      responseConstraint?: object;
      omitResponseConstraintInput?: boolean;
    },
  ): Promise<number>;
  // DEPRECATED: extension contexts only. Fall back here only for very old browser builds.
  measureInputUsage?(
    input: PromptInput,
    options?: {
      signal?: AbortSignal;
      responseConstraint?: object;
      omitResponseConstraintInput?: boolean;
    },
  ): Promise<number>;
  clone(options?: { signal?: AbortSignal }): Promise<PromptLanguageModel>;
  destroy(): void;
  // Required by the current spec; use compatibility helpers for older builds.
  readonly contextUsage?: number;
  readonly contextWindow?: number;
  // DEPRECATED: extension contexts only.
  readonly inputUsage?: number;
  readonly inputQuota?: number;
  oncontextoverflow?: ((event: Event) => void) | null;
  // Compatibility aliases (user-supplied names for older builds).
  readonly contextWindowMeasure?: number;
  contextOverflow?: ((event: Event) => void) | null;
  // DEPRECATED: extension contexts only.
  onquotaoverflow?: ((event: Event) => void) | null;
}

export interface PromptLanguageModelStatic {
  availability(options?: {
    expectedInputs?: PromptExpected[];
    expectedOutputs?: PromptExpected[];
    // EXPERIMENTAL: only in experimental contexts — omit for portable page code.
    tools?: PromptTool[];
    thinkingEffort?: PromptThinkingEffort;
  }): Promise<string>;
  create(options?: {
    expectedInputs?: PromptExpected[];
    expectedOutputs?: PromptExpected[];
    initialPrompts?: PromptMessage[];
    // EXPERIMENTAL: only in experimental contexts — gate with feature detection.
    tools?: PromptTool[];
    thinkingEffort?: PromptThinkingEffort;
    signal?: AbortSignal;
    monitor?: (monitor: PromptMonitor) => void;
  }): Promise<PromptLanguageModel>;
}

declare const LanguageModel: PromptLanguageModelStatic;

export type PromptAvailability = Awaited<ReturnType<typeof LanguageModel.availability>>;
export type PromptSession = Awaited<ReturnType<typeof LanguageModel.create>>;

export type BrowserPromptOptions = {
  expectedInputs?: PromptExpected[];
  expectedOutputs?: PromptExpected[];
  initialPrompts?: PromptMessage[];
  tools?: PromptTool[];
  thinkingEffort?: PromptThinkingEffort;
  signal?: AbortSignal;
  onDownloadProgress?: (progress: PromptDownloadProgress) => void;
};

export function getPromptContextUsage(session: PromptSession): number | null {
  if (typeof session.contextUsage === "number") {
    return session.contextUsage;
  }

  if (typeof session.inputUsage === "number") {
    return session.inputUsage;
  }

  return null;
}

export function getPromptContextWindow(session: PromptSession): number | null {
  if (typeof session.contextWindowMeasure === "number") {
    return session.contextWindowMeasure;
  }

  if (typeof session.contextWindow === "number") {
    return session.contextWindow;
  }

  if (typeof session.inputQuota === "number") {
    return session.inputQuota;
  }

  return null;
}

export function setPromptContextOverflowHandler(
  session: PromptSession,
  handler: ((event: Event) => void) | null,
): void {
  if ("oncontextoverflow" in session) {
    session.oncontextoverflow = handler;
    return;
  }

  if ("contextOverflow" in session) {
    session.contextOverflow = handler;
    return;
  }

  if ("onquotaoverflow" in session) {
    session.onquotaoverflow = handler;
  }
}

function isPromptMessageArray(input: PromptInput): input is PromptMessage[] {
  return Array.isArray(input);
}

function assertValidPromptContentArray(content: PromptMessageContent[], role: PromptRole): void {
  for (const item of content) {
    if (item.type === "text" && typeof item.value !== "string") {
      throw new TypeError("Text prompt content must use string values.");
    }

    if (item.type === "thought") {
      throw new TypeError("Thought content is output only.");
    }

    if (item.type === "tool-call" && role !== "assistant") {
      throw new TypeError("tool-call content is only valid in assistant messages.");
    }

    if (item.type === "tool-response" && role !== "user") {
      throw new TypeError("tool-response content is only valid in user messages.");
    }

    if (role === "assistant" && (item.type === "image" || item.type === "audio")) {
      throw new DOMException("Assistant messages cannot contain image or audio.", "NotSupportedError");
    }
  }
}

function assertValidPromptMessages(messages: PromptMessage[], options: { allowSystemRole: boolean }): void {
  let seenNonSystemRole = false;

  messages.forEach((message, index) => {
    if (message.role === "system") {
      if (!options.allowSystemRole) {
        throw new TypeError("System messages belong in initialPrompts.");
      }

      if (seenNonSystemRole) {
        throw new TypeError("System messages must appear before non-system messages.");
      }
    } else {
      seenNonSystemRole = true;
    }

    if (message.prefix) {
      const isFinalMessage = index === messages.length - 1;
      if (!isFinalMessage || message.role !== "assistant") {
        throw new SyntaxError("prefix: true is only valid on the final assistant message.");
      }
    }

    if (typeof message.content !== "string") {
      assertValidPromptContentArray(message.content, message.role);
    }
  });
}

function assertValidPromptInput(input: PromptInput, options: { allowSystemRole: boolean }): void {
  if (!isPromptMessageArray(input)) {
    return;
  }

  assertValidPromptMessages(input, options);
}

export async function getPromptAvailability(
  options: Pick<BrowserPromptOptions, "expectedInputs" | "expectedOutputs" | "thinkingEffort"> = {},
): Promise<PromptAvailability> {
  return LanguageModel.availability({
    expectedInputs: options.expectedInputs,
    expectedOutputs: options.expectedOutputs,
    thinkingEffort: options.thinkingEffort,
  });
}

export async function createPromptSession(
  options: BrowserPromptOptions = {},
): Promise<PromptSession | null> {
  if (options.initialPrompts) {
    assertValidPromptMessages(options.initialPrompts, { allowSystemRole: true });
  }

  const availability = await getPromptAvailability({
    expectedInputs: options.expectedInputs,
    expectedOutputs: options.expectedOutputs,
    thinkingEffort: options.thinkingEffort,
  });

  if (availability === "unavailable") {
    return null;
  }

  return LanguageModel.create({
    expectedInputs: options.expectedInputs,
    expectedOutputs: options.expectedOutputs,
    initialPrompts: options.initialPrompts,
    tools: options.tools,
    thinkingEffort: options.thinkingEffort,
    signal: options.signal,
    monitor(monitor: PromptMonitor) {
      if (!options.onDownloadProgress) {
        return;
      }

      monitor.addEventListener("downloadprogress", (event: Event) => {
        const progressEvent = event as PromptMonitorEvent;
        const fraction =
          typeof progressEvent.total === "number" && progressEvent.total > 0
            ? progressEvent.loaded / progressEvent.total
            : progressEvent.loaded >= 0 && progressEvent.loaded <= 1
              ? progressEvent.loaded
              : null;

        options.onDownloadProgress?.({
          loaded: progressEvent.loaded,
          total: progressEvent.total,
          fraction,
        });
      });
    },
  });
}

function toPromptText(result: PromptResult | PromptMessageContent): string {
  if (typeof result === "string") {
    return result;
  }

  const items = Array.isArray(result) ? result : [result];

  if (items.some((item) => item.type === "tool-call")) {
    throw new DOMException("Tool calls need session.prompt() and a tool loop.", "NotSupportedError");
  }

  return items.map((item) => (item.type === "text" ? item.value : "")).join("");
}

export async function promptText(
  session: PromptSession,
  input: PromptInput,
  options: {
    signal?: AbortSignal;
    responseConstraint?: object;
    omitResponseConstraintInput?: boolean;
  } = {},
): Promise<string> {
  assertValidPromptInput(input, { allowSystemRole: false });

  const result = await session.prompt(input, {
    signal: options.signal,
    responseConstraint: options.responseConstraint,
    omitResponseConstraintInput: options.omitResponseConstraintInput,
  });

  return toPromptText(result);
}

export async function* promptTextStream(
  session: PromptSession,
  input: PromptInput,
  options: { signal?: AbortSignal; responseConstraint?: object; omitResponseConstraintInput?: boolean } = {},
): AsyncGenerator<string> {
  assertValidPromptInput(input, { allowSystemRole: false });

  const stream = session.promptStreaming(input, {
    signal: options.signal,
    responseConstraint: options.responseConstraint,
    omitResponseConstraintInput: options.omitResponseConstraintInput,
  });

  for await (const chunk of stream) {
    yield toPromptText(chunk);
  }
}

export async function appendPromptMessages(
  session: PromptSession,
  input: PromptInput,
  options: { signal?: AbortSignal } = {},
): Promise<void> {
  assertValidPromptInput(input, { allowSystemRole: false });

  await session.append(input, {
    signal: options.signal,
  });
}

export async function measurePromptContextUsage(
  session: PromptSession,
  input: PromptInput,
  options: {
    signal?: AbortSignal;
    responseConstraint?: object;
    omitResponseConstraintInput?: boolean;
  } = {},
): Promise<number> {
  assertValidPromptInput(input, { allowSystemRole: false });

  if (typeof session.measureContextUsage === "function") {
    return session.measureContextUsage(input, {
      signal: options.signal,
      responseConstraint: options.responseConstraint,
      omitResponseConstraintInput: options.omitResponseConstraintInput,
    });
  }

  if (typeof session.measureInputUsage === "function") {
    return session.measureInputUsage(input, {
      signal: options.signal,
      responseConstraint: options.responseConstraint,
      omitResponseConstraintInput: options.omitResponseConstraintInput,
    });
  }

  throw new DOMException("No compatible context measurement API is available.", "NotSupportedError");
}

export async function clonePromptSession(
  session: PromptSession,
  options: { signal?: AbortSignal } = {},
): Promise<PromptSession> {
  return session.clone({
    signal: options.signal,
  });
}

export function destroyPromptSession(session: PromptSession | null): void {
  session?.destroy();
}