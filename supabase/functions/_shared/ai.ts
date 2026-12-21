// Minimal client for any OpenAI-compatible chat completions API (Google Gemini free tier, Groq, ...).
// The provider is chosen only by configuration; model names appear only as defaults
// (e.g. "low" reasoning for gpt-oss), never as requirements.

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
    reasoningEffort: pickReasoningEffort(baseUrl, get('AI_REASONING_EFFORT'), model),
    timeoutMs: pickTimeoutMs(get('AI_TIMEOUT_SECONDS')),
  };
}

/**
 * Chat replies don't need long thinking, and thinking makes replies slow.
 * AI_REASONING_EFFORT overrides ("off" sends nothing). Gemini and OpenAI's gpt-oss
 * models default to "low" (less thinking also uses up less of a free per-minute token
 * limit); other models get no setting because not every model accepts it.
 */
export function pickReasoningEffort(baseUrl: string, configured: string | undefined, model?: string): string | undefined {
  if (configured) return configured === 'off' ? undefined : configured;
  if (baseUrl.includes('generativelanguage.googleapis.com')) return 'low';
  return model?.includes('gpt-oss') ? 'low' : undefined;
}

/** Longest we wait for a busy or rate-limited provider before giving up on one try. */
const MAX_RETRY_WAIT_MS = 20_000;
const MAX_RETRIES = 2;

/**
 * How long to wait before retrying a 429/503, or null when a retry won't help
 * (e.g. a daily limit). Uses the Retry-After header or a "try again in 9.9s" hint.
 */
export function retryDelayMs(status: number, retryAfter: string | null, body: string): number | null {
  if (status !== 429 && status !== 503) return null;
  if (/per day|\(TPD\)|\(RPD\)/i.test(body)) return null;
  let ms: number | null = null;
  const header = Number(retryAfter);
  if (retryAfter && Number.isFinite(header)) ms = header * 1000;
  const hint = body.match(/try again in (?:(\d+)m)?([\d.]+)s/i);
  if (hint) ms = (Number(hint[1] ?? 0) * 60 + Number(hint[2])) * 1000;
  ms = Math.ceil((ms ?? 3000) + 500);
  return ms <= MAX_RETRY_WAIT_MS ? ms : null;
}

export async function chatCompletion(config: AiConfig, messages: AiMessage[], tools?: ToolDef[]): Promise<AiReply> {
  const body: Record<string, unknown> = { model: config.model, messages };
  if (config.reasoningEffort) body.reasoning_effort = config.reasoningEffort;
  if (tools && tools.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }
  let res: Response;
  for (let attempt = 0; ; attempt++) {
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
    if (res.ok || attempt >= MAX_RETRIES) break;
    // Busy or per-minute limit: wait as long as the provider asks, then try again.
    const detail = await res.clone().text().catch(() => '');
    const wait = retryDelayMs(res.status, res.headers.get('retry-after'), detail);
    if (wait === null) break;
    console.warn('AI provider busy, retrying', res.status, `in ${wait}ms`);
    await new Promise((r) => setTimeout(r, wait));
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
