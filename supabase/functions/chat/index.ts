// J chat edge function (Deno).
// Runs on Supabase so the AI key never reaches the browser. It acts as the signed-in
// user, so Row Level Security protects every query, including tool calls.
//
// Required secrets (npx supabase secrets set ...):
//   AI_API_KEY   key for any OpenAI-compatible chat API (e.g. Google Gemini free tier)
//   AI_BASE_URL  e.g. https://generativelanguage.googleapis.com/v1beta/openai
//   AI_MODEL     model name from your provider's model list

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { AiError, chatCompletion, readAiConfig, type AiConfig, type AiMessage } from '../_shared/ai.ts';
import type { ChatEvent } from '../_shared/events.ts';
import {
  buildSystemPrompt,
  makeTitle,
  mergeMemories,
  parsePersona,
  SUMMARY_PROMPT,
  trimHistory,
  validateMessage,
  type ChatTurn,
  type MemoryItem,
  type MemoryMode,
  type Persona,
} from '../_shared/prompt.ts';
import { getUserClient, HttpError, json, serve } from '../_server/http.ts';
import { buildTools, runTool, webSearchAvailable } from './tools.ts';
import { gmailLinked } from '../_server/gmail.ts';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const RATE_LIMIT_PER_MINUTE = 15;
const MAX_TOOL_ROUNDS = 5;
const SUMMARY_EVERY = 10;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

serve(async (req) => {
  const startedAt = Date.now();
  const ai = readAiConfig((k) => Deno.env.get(k));
  if (!ai) throw new HttpError('J is not configured yet: AI_API_KEY, AI_BASE_URL and AI_MODEL secrets are missing.', 500);

  const { supabase, user } = await getUserClient(req);

  // ---- validate input
  let message: string;
  let conversationId: string | null = null;
  let persona: Persona;
  try {
    const body = await req.json();
    message = validateMessage(body?.message);
    persona = parsePersona(body?.persona);
    if (body?.conversationId != null) {
      if (typeof body.conversationId !== 'string' || !UUID_RE.test(body.conversationId)) throw new Error('Invalid conversation.');
      conversationId = body.conversationId;
    }
  } catch (e) {
    throw new HttpError(e instanceof Error ? e.message : 'Invalid request.', 400);
  }

  // ---- rate limit (per user, per minute)
  // Rate-limit check and conversation lookup run together to save a round trip.
  const [rateRes, existingConvRes] = await Promise.all([
    supabase
      .from('messages')
      .select('id')
      .eq('role', 'user')
      .gte('created_at', new Date(Date.now() - 60_000).toISOString())
      .limit(RATE_LIMIT_PER_MINUTE),
    conversationId
      ? supabase.from('conversations').select('id, summary').eq('id', conversationId).maybeSingle()
      : Promise.resolve(null),
  ]);
  const { data: recentUserMessages, error: countError } = rateRes;
  if (countError) {
    console.error('Rate limit check failed', countError);
    throw new HttpError(`Could not check rate limit: ${countError.message}`, 500);
  }
  if ((recentUserMessages?.length ?? 0) >= RATE_LIMIT_PER_MINUTE) {
    throw new HttpError('Thoda ruk jao — bahut saare messages ek saath. Ek minute baad try karo.', 429);
  }

  // ---- conversation: verify ownership or create
  let currentSummary: string | null = null;
  if (conversationId) {
    const conv = existingConvRes?.data;
    if (!conv) throw new HttpError('Conversation not found.', 404);
    currentSummary = conv.summary ?? null;
  } else {
    const { data: conv, error } = await supabase
      .from('conversations')
      .insert({ user_id: user.id, title: makeTitle(message) })
      .select('id')
      .single();
    if (error || !conv) throw new HttpError('Could not start a conversation.', 500);
    conversationId = conv.id as string;
  }
  const convId = conversationId as string;

  // ---- save the user's message and load context in parallel
  const now = new Date();
  const [insertUserRes, historyRes, recentMemRes, matchedMemRes, profileRes, settingsRes, summariesRes] = await Promise.all([
    supabase.from('messages').insert({ conversation_id: convId, user_id: user.id, role: 'user', content: message }),
    supabase.from('messages').select('role, content').eq('conversation_id', convId).order('created_at', { ascending: false }).limit(40),
    supabase
      .from('memories')
      .select('id, category, kind, content')
      .eq('status', 'active')
      .or(`expires_at.is.null,expires_at.gt."${now.toISOString()}"`)
      .order('updated_at', { ascending: false })
      .limit(60),
    supabase.rpc('search_memories', { query: message, max_results: 15 }),
    supabase.from('profiles').select('display_name').eq('id', user.id).maybeSingle(),
    supabase.from('user_settings').select('timezone, memory_mode, assistant_actions, use_documents').eq('user_id', user.id).maybeSingle(),
    supabase
      .from('conversations')
      .select('title, summary, updated_at')
      .neq('id', convId)
      .not('summary', 'is', null)
      .order('updated_at', { ascending: false })
      .limit(5),
  ]);
  if (insertUserRes.error) throw new HttpError('Could not save your message.', 500);

  const settings = (settingsRes.data ?? {}) as {
    timezone?: string;
    memory_mode?: MemoryMode;
    assistant_actions?: boolean;
    use_documents?: boolean;
  };
  const timeZone: string = settings.timezone ?? 'Asia/Kolkata';
  const memoryMode: MemoryMode = settings.memory_mode ?? 'ask';
  const actionsEnabled: boolean = settings.assistant_actions ?? true;
  const documentsEnabled: boolean = settings.use_documents ?? true;
  const webSearchEnabled = webSearchAvailable();
  const gmailEnabled = await gmailLinked(user.id).catch(() => false);

  const memories = mergeMemories((matchedMemRes.data ?? []) as MemoryItem[], (recentMemRes.data ?? []) as MemoryItem[]);
  // History was read while the new message was being saved, so it may or may not include it.
  const earlier = ((historyRes.data ?? []) as ChatTurn[]).reverse();
  const last = earlier[earlier.length - 1];
  if (last && last.role === 'user' && last.content === message) earlier.pop();
  const history = trimHistory([...earlier, { role: 'user', content: message }]);

  const system = buildSystemPrompt({
    displayName: profileRes.data?.display_name ?? null,
    memories,
    summaries: summariesRes.data ?? [],
    currentSummary,
    now,
    timeZone,
    memoryMode,
    actionsEnabled,
    documentsEnabled,
    webSearchEnabled,
    gmailEnabled,
    persona,
  });

  const tools = buildTools({ memoryMode, actionsEnabled, documentsEnabled, webSearchEnabled, gmailEnabled });
  const conversation: AiMessage[] = [{ role: 'system', content: system }, ...history];
  const events: ChatEvent[] = [];
  const ctx = { supabase, userId: user.id, conversationId: convId, timeZone, memoryMode, now };

  // ---- model + tool loop (timed, so slow replies can be diagnosed from the app)
  const timing = {
    model: ai.model,
    setupMs: Date.now() - startedAt,
    aiCalls: [] as { ms: number; tools: string[] }[],
    toolsMs: 0,
    totalMs: 0,
  };
  let reply: string | null = null;
  try {
    for (let round = 0; round <= MAX_TOOL_ROUNDS; round++) {
      const lastRound = round === MAX_TOOL_ROUNDS;
      const aiStart = Date.now();
      const res = await chatCompletion(ai, conversation, lastRound ? undefined : tools);
      timing.aiCalls.push({ ms: Date.now() - aiStart, tools: res.toolCalls.map((c) => c.function.name) });
      if (res.toolCalls.length === 0 || lastRound) {
        reply = res.content?.trim() || null;
        break;
      }
      conversation.push({ role: 'assistant', content: res.content, tool_calls: res.toolCalls });
      const toolStart = Date.now();
      for (const call of res.toolCalls) {
        const outcome = await runTool(ctx, call.function.name, call.function.arguments);
        if (outcome.event) events.push(outcome.event);
        conversation.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(outcome.result) });
      }
      timing.toolsMs += Date.now() - toolStart;
    }
  } catch (e) {
    timing.totalMs = Date.now() - startedAt;
    console.log('chat timing (failed)', JSON.stringify(timing));
    if (e instanceof AiError) return json({ error: e.message, conversationId: convId, events, timing }, 502);
    console.error('AI request failed', e);
    return json({ error: 'AI se connect nahi ho paya.', conversationId: convId, events, timing }, 502);
  }

  if (!reply) {
    // Tools may have run even if the model returned no text; say so honestly.
    reply = events.length ? 'Ho gaya — details neeche dekh lo.' : 'Maaf karna, jawab nahi bana paayi. Dobara try karo.';
  }

  const { data: saved, error: insertReplyError } = await supabase
    .from('messages')
    .insert({ conversation_id: convId, user_id: user.id, role: 'assistant', content: reply.slice(0, 20000), metadata: { events } })
    .select('id, created_at')
    .single();
  if (insertReplyError || !saved) return json({ error: "Could not save J's reply.", conversationId: convId, events }, 500);

  await supabase.from('conversations').update({ updated_at: new Date().toISOString() }).eq('id', convId);

  const summaryJob = maybeSummarize(supabase, ai, convId).catch((e) => console.error('Summary failed', e));
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(summaryJob);
  else await summaryJob;

  timing.totalMs = Date.now() - startedAt;
  console.log('chat timing', JSON.stringify(timing));
  return json({ conversationId: convId, reply, messageId: saved.id, createdAt: saved.created_at, events, timing });
});

/** Every few messages, refresh the conversation's running summary (used for long-term continuity). */
async function maybeSummarize(supabase: SupabaseClient, ai: AiConfig, conversationId: string): Promise<void> {
  const [{ count }, { data: conv }] = await Promise.all([
    supabase.from('messages').select('id', { count: 'exact', head: true }).eq('conversation_id', conversationId),
    supabase.from('conversations').select('summary, summarized_message_count').eq('id', conversationId).maybeSingle(),
  ]);
  if (!conv || !count || count - (conv.summarized_message_count ?? 0) < SUMMARY_EVERY) return;

  const { data: recent } = await supabase
    .from('messages')
    .select('role, content')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: false })
    .limit(30);
  const transcript = ((recent ?? []) as ChatTurn[])
    .reverse()
    .map((m) => `${m.role === 'user' ? 'User' : 'J'}: ${m.content.slice(0, 1500)}`)
    .join('\n');

  const res = await chatCompletion(ai, [
    { role: 'system', content: SUMMARY_PROMPT },
    { role: 'user', content: `Previous summary: ${conv.summary ?? '(none)'}\n\nRecent messages:\n${transcript}` },
  ]);
  const summary = res.content?.trim();
  if (!summary) return;
  await supabase
    .from('conversations')
    .update({ summary: summary.slice(0, 4000), summarized_message_count: count })
    .eq('id', conversationId);
}
