// Minimal client for any OpenAI-compatible chat completions API (Google Gemini free tier, Groq, ...).
// The provider is chosen only by configuration; no model names live in code.

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** How long the model "thinks" before answering (low = fastest replies). Undefined = provider default. */
  reasoningEffort?: string;
  /** Per-call timeout. Local models (Ollama) need longer than cloud ones. */
  timeoutMs: number;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export type AiMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | ContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export interface ToolDef {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface AiReply {
  content: string | null;
  toolCalls: ToolCall[];
}

export const AI_TIMEOUT_MS = 60_000;
/** Supabase stops an edge function after ~150 s, so never wait longer than this for one AI call. */
const MAX_TIMEOUT_MS = 140_000;

/** AI_TIMEOUT_SECONDS overrides the default (e.g. 140 for a local model). */
export function pickTimeoutMs(configured: string | undefined): number {
  const seconds = Number(configured);
  if (!configured || !Number.isFinite(seconds) || seconds <= 0) return AI_TIMEOUT_MS;
  return Math.min(seconds * 1000, MAX_TIMEOUT_MS);
}

export class AiError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

export function readAiConfig(get: (key: string) => string | undefined): AiConfig | null {
  const apiKey = get('AI_API_KEY');
  const baseUrl = get('AI_BASE_URL');
  const model = get('AI_MODEL');
  if (!apiKey || !baseUrl || !model) return null;
  return {
    apiKey,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    model,
    reasoningEffort: pickReasoningEffort(baseUrl, get('AI_REASONING_EFFORT')),
    timeoutMs: pickTimeoutMs(get('AI_TIMEOUT_SECONDS')),
  };
}

/**
 * Chat replies don't need long thinking, and thinking makes replies slow.
 * AI_REASONING_EFFORT overrides ("off" sends nothing). Gemini defaults to "low";
 * other providers get no setting because not every model accepts it.
 */
export function pickReasoningEffort(baseUrl: string, configured: string | undefined): string | undefined {
  if (configured) return configured === 'off' ? undefined : configured;
  return baseUrl.includes('generativelanguage.googleapis.com') ? 'low' : undefined;
}

export async function chatCompletion(config: AiConfig, messages: AiMessage[], tools?: ToolDef[]): Promise<AiReply> {
  const body: Record<string, unknown> = { model: config.model, messages };
  if (config.reasoningEffort) body.reasoning_effort = config.reasoningEffort;
  if (tools && tools.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  let res: Response;
  try {
    res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch (e) {
    if (e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')) {
      throw new AiError(`AI ne ${Math.round(config.timeoutMs / 1000)} second mein jawab nahi diya. Thodi der baad try karo.`, 504);
    }
    throw e;
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    console.error('AI provider error', res.status, detail.slice(0, 800));
    const message =
      res.status === 429
        ? 'AI ki free limit abhi poori ho gayi hai. Thodi der baad try karo.'
        : res.status === 401 || res.status === 403
          ? 'AI key galat hai ya kaam nahi kar rahi (AI_API_KEY check karo).'
          : 'J abhi jawab nahi de pa rahi (AI provider error).';
    throw new AiError(message, res.status);
  }
  const data = await res.json();
  const message = data?.choices?.[0]?.message;
  const rawCalls: unknown[] = Array.isArray(message?.tool_calls) ? message.tool_calls : [];
  const toolCalls: ToolCall[] = rawCalls
    .map((c, i) => {
      const call = c as { id?: string; function?: { name?: string; arguments?: string | object } };
      if (!call?.function?.name) return null;
      const args = call.function.arguments;
      return {
        id: call.id || `call_${Date.now()}_${i}`,
        type: 'function' as const,
        function: {
          name: call.function.name,
          arguments: typeof args === 'string' ? args : JSON.stringify(args ?? {}),
        },
      };
    })
    .filter((c): c is ToolCall => c !== null);
  const content = typeof message?.content === 'string' ? message.content : null;
  return { content, toolCalls };
}
