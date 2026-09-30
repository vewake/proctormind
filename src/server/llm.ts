import "server-only";
import OpenAI from "openai";
import { z, type ZodType } from "zod";
import { config } from "./config";

/**
 * Thin wrapper over any OpenAI-compatible chat endpoint (URL, key and model from the environment — see config.ts).
 * Every caller MUST check `llmEnabled()` first and have a deterministic fallback — the app has to
 * work end-to-end with no key configured.
 */

export type Effort = "minimal" | "low" | "medium" | "high";
export type ChatMessage = OpenAI.Chat.ChatCompletionMessageParam;

export function llmEnabled(): boolean {
  return config.llm.enabled;
}

/** `reasoning_effort` only when the endpoint supports it (LLM_REASONING_EFFORT=1); other providers reject it. */
function effortParam(effort: Effort): { reasoning_effort?: Effort } {
  return config.llm.reasoningEffort ? { reasoning_effort: effort } : {};
}

let client: OpenAI | null = null;
function getClient(): OpenAI {
  if (!llmEnabled()) throw new Error("LLM is not configured (set OPENAI_API_KEY and LLM_MODEL)");
  client ??= new OpenAI({
    apiKey: config.llm.apiKey,
    baseURL: config.llm.baseURL,
    timeout: 60_000,
    maxRetries: 1,
  });
  return client;
}

interface BaseOpts {
  system?: string;
  /** either a single user prompt… */
  prompt?: string;
  /** …or a full message list (system is prepended if given) */
  messages?: ChatMessage[];
  /** reasoning effort; "minimal" disables thinking — use it for live voice turns */
  effort?: Effort;
  maxTokens?: number;
  temperature?: number;
  model?: string;
  signal?: AbortSignal;
}

function buildMessages(o: BaseOpts): ChatMessage[] {
  const msgs: ChatMessage[] = [];
  if (o.system) msgs.push({ role: "system", content: o.system });
  if (o.messages) msgs.push(...o.messages);
  if (o.prompt) msgs.push({ role: "user", content: o.prompt });
  if (msgs.length === 0 || msgs.every((m) => m.role === "system")) {
    throw new Error("llm: no user content");
  }
  return msgs;
}

/** Single completion → text. */
export async function chat(o: BaseOpts): Promise<string> {
  const res = await getClient().chat.completions.create(
    {
      model: o.model ?? config.llm.model,
      messages: buildMessages(o),
      max_tokens: o.maxTokens ?? 2000,
      temperature: o.temperature ?? 0.6,
      ...effortParam(o.effort ?? "low"),
    },
    { signal: o.signal },
  );
  return (res.choices[0]?.message?.content ?? "").trim();
}

/** Streaming completion → async iterator of text deltas (reasoning deltas are dropped). */
export async function* chatStream(o: BaseOpts): AsyncGenerator<string> {
  const stream = await getClient().chat.completions.create(
    {
      model: o.model ?? config.llm.model,
      messages: buildMessages(o),
      max_tokens: o.maxTokens ?? 600,
      temperature: o.temperature ?? 0.7,
      ...effortParam(o.effort ?? "minimal"),
      stream: true,
    },
    { signal: o.signal },
  );
  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta?.content;
    if (delta) yield delta;
  }
}

function jsonSchemaFor(schema: ZodType): Record<string, unknown> {
  const js = z.toJSONSchema(schema, { target: "draft-7", unrepresentable: "any" }) as Record<string, unknown>;
  delete js.$schema;
  return js;
}

function extractJson(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.search(/[[{]/);
    const end = Math.max(trimmed.lastIndexOf("}"), trimmed.lastIndexOf("]"));
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error("llm: response was not JSON");
  }
}

/**
 * Structured output: constrains the response with a JSON schema derived from `schema`
 * and validates it with zod. Retries once on invalid output. Keep schemas simple
 * (objects, arrays, strings, numbers, booleans, enums) — avoid regex/refinements.
 */
export async function chatJSON<T>(o: BaseOpts & { schema: ZodType<T>; name?: string }): Promise<T> {
  const messages = buildMessages(o);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await getClient().chat.completions.create(
      {
        model: o.model ?? config.llm.model,
        messages,
        max_tokens: o.maxTokens ?? 4000,
        temperature: o.temperature ?? 0.3,
        ...effortParam(o.effort ?? "low"),
        response_format: {
          type: "json_schema",
          json_schema: { name: o.name ?? "output", schema: jsonSchemaFor(o.schema), strict: false },
        },
      },
      { signal: o.signal },
    );
    const text = res.choices[0]?.message?.content ?? "";
    try {
      return o.schema.parse(extractJson(text));
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("llm: structured output failed");
}

/** Vision + structured output. `imageDataUrl` is a `data:image/jpeg;base64,…` URL. */
export async function visionJSON<T>(o: {
  system?: string;
  prompt: string;
  imageDataUrl: string;
  schema: ZodType<T>;
  effort?: Effort;
  maxTokens?: number;
  signal?: AbortSignal;
}): Promise<T> {
  return chatJSON({
    system: o.system,
    model: config.llm.visionModel,
    effort: o.effort ?? "minimal",
    maxTokens: o.maxTokens ?? 600,
    schema: o.schema,
    signal: o.signal,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: o.prompt },
          { type: "image_url", image_url: { url: o.imageDataUrl } },
        ],
      },
    ],
  });
}
