import { loadPersona } from './persona';
import { supabase } from './supabase';
import type {
  ActionLog,
  ActionRequest,
  ChatEvent,
  Conversation,
  Memory,
  MemoryCategory,
  MemoryKind,
  Message,
  MessageHit,
  UserSettings,
} from './types';

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

/** Reads the { error } JSON our edge functions return, falling back to a generic message. */
async function functionError(error: unknown): Promise<{ message: string; body: Record<string, unknown> | null }> {
  const ctx = (error as { context?: unknown }).context;
  if (ctx instanceof Response) {
    try {
      const body = (await ctx.json()) as Record<string, unknown>;
      if (typeof body?.error === 'string') return { message: body.error, body };
      return { message: 'Kuch galat ho gaya. Dobara try karo.', body };
    } catch {
      // not JSON
    }
  }
  return { message: 'Server se connect nahi ho paya. Internet check karo.', body: null };
}

export async function invokeFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(name, { body });
  if (error) throw new Error((await functionError(error)).message);
  if (data == null) throw new Error('Server ne jawab nahi diya.');
  return data;
}

// Gmail (read + drafts only; J never sends mail)
export interface GmailStatus {
  configured: boolean;
  connected: boolean;
  email?: string | null;
}

export const gmailStatus = () => invokeFunction<GmailStatus>('gmail', { action: 'status' });
export const gmailConnectUrl = () => invokeFunction<{ url: string }>('gmail', { action: 'connect' });
export const gmailFinish = (blob: string) => invokeFunction<{ connected: boolean; email?: string }>('gmail', { action: 'finish', blob });
export const gmailDisconnect = () => invokeFunction<{ connected: boolean }>('gmail', { action: 'disconnect' });

// ---------------------------------------------------------------------------
// Chat
// ---------------------------------------------------------------------------

export interface ChatTiming {
  model: string;
  setupMs: number;
  aiCalls: { ms: number; tools: string[] }[];
  toolsMs: number;
  totalMs: number;
}

export interface ChatResponse {
  conversationId: string;
  reply: string;
  messageId: string;
  createdAt: string;
  events: ChatEvent[];
  timing?: ChatTiming;
  /** Measured in the browser: full round trip including network and server start-up. */
  clientMs: number;
}

/** One short line explaining where the time for a reply went. */
export function describeTiming(t: ChatTiming | undefined, clientMs: number): string {
  const s = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
  if (!t) return `⏱ ${s(clientMs)}`;
  const aiTotal = t.aiCalls.reduce((sum, c) => sum + c.ms, 0);
  const tools = t.aiCalls.flatMap((c) => c.tools);
  const startup = Math.max(0, clientMs - t.totalMs);
  return [
    `⏱ ${s(clientMs)} total`,
    `AI ${s(aiTotal)} (${t.aiCalls.length} call${t.aiCalls.length === 1 ? '' : 's'}: ${t.aiCalls.map((c) => s(c.ms)).join(', ')})`,
    `database ${s(t.setupMs)}`,
    tools.length ? `tools ${s(t.toolsMs)} [${tools.join(', ')}]` : null,
    `network/start ${s(startup)}`,
    t.model,
  ]
    .filter(Boolean)
    .join(' · ');
}

export class ChatError extends Error {
  constructor(message: string, public conversationId: string | null, public events: ChatEvent[]) {
    super(message);
  }
}

export async function sendMessage(conversationId: string | null, message: string): Promise<ChatResponse> {
  const started = performance.now();
  const { data, error } = await supabase.functions.invoke<Omit<ChatResponse, 'clientMs'>>('chat', {
    body: { conversationId, message, persona: loadPersona() },
  });
  const clientMs = Math.round(performance.now() - started);
  if (error) {
    const { message: text, body } = await functionError(error);
    const convId = typeof body?.conversationId === 'string' ? body.conversationId : conversationId;
    const events = Array.isArray(body?.events) ? (body.events as ChatEvent[]) : [];
    const timing = body?.timing as ChatTiming | undefined;
    throw new ChatError(`${text}\n${describeTiming(timing, clientMs)}`, convId, events);
  }
  if (!data) throw new ChatError('J ka jawab nahi aaya.', conversationId, []);
  return { ...data, events: data.events ?? [], clientMs };
}

export async function listConversations(): Promise<Conversation[]> {
  const { data, error } = await supabase
    .from('conversations')
    .select('id, title, updated_at')
    .order('updated_at', { ascending: false })
    .limit(200);
  fail(error);
  return data ?? [];
}

export async function deleteConversation(id: string): Promise<void> {
  const { error } = await supabase.from('conversations').delete().eq('id', id);
  fail(error);
}

export async function listMessages(conversationId: string): Promise<Message[]> {
  const { data, error } = await supabase
    .from('messages')
    .select('id, role, content, created_at, metadata')
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });
  fail(error);
  return (data ?? []) as Message[];
}

export async function searchMessages(query: string): Promise<MessageHit[]> {
  const { data, error } = await supabase.rpc('search_messages', { query, max_results: 50 });
  fail(error);
  return (data ?? []) as MessageHit[];
}

// ---------------------------------------------------------------------------
// Memory
// ---------------------------------------------------------------------------

const MEMORY_FIELDS = 'id, category, kind, content, status, sensitive, source, expires_at, updated_at';

export async function listMemories(): Promise<Memory[]> {
  const { data, error } = await supabase.from('memories').select(MEMORY_FIELDS).order('updated_at', { ascending: false });
  fail(error);
  return (data ?? []) as Memory[];
}

export async function listPendingMemories(): Promise<Memory[]> {
  const { data, error } = await supabase
    .from('memories')
    .select(MEMORY_FIELDS)
    .eq('status', 'pending')
    .order('created_at', { ascending: false });
  fail(error);
  return (data ?? []) as Memory[];
}

export async function addMemory(input: { category: MemoryCategory; kind: MemoryKind; content: string; sensitive: boolean }): Promise<void> {
  const { error } = await supabase.from('memories').insert({ ...input, status: 'active', source: 'manual' });
  fail(error);
}

export async function updateMemory(
  id: string,
  patch: Partial<Pick<Memory, 'category' | 'kind' | 'content' | 'sensitive' | 'status' | 'expires_at'>>,
): Promise<void> {
  const { error } = await supabase.from('memories').update(patch).eq('id', id);
  fail(error);
}

export async function deleteMemory(id: string): Promise<void> {
  const { error } = await supabase.from('memories').delete().eq('id', id);
  fail(error);
}

// ---------------------------------------------------------------------------
// Profile & settings
// ---------------------------------------------------------------------------

export async function getDisplayName(userId: string): Promise<string> {
  const { data, error } = await supabase.from('profiles').select('display_name').eq('id', userId).maybeSingle();
  fail(error);
  return data?.display_name ?? '';
}

export async function setDisplayName(userId: string, name: string): Promise<void> {
  const { error } = await supabase.from('profiles').update({ display_name: name.trim() || null }).eq('id', userId);
  fail(error);
}

export const DEFAULT_SETTINGS: UserSettings = {
  timezone: 'Asia/Kolkata',
  memory_mode: 'ask',
  assistant_actions: true,
  use_documents: true,
};

export async function getSettings(userId: string): Promise<UserSettings> {
  const { data, error } = await supabase
    .from('user_settings')
    .select('timezone, memory_mode, assistant_actions, use_documents')
    .eq('user_id', userId)
    .maybeSingle();
  fail(error);
  return { ...DEFAULT_SETTINGS, ...(data ?? {}) } as UserSettings;
}

export async function updateSettings(userId: string, patch: Partial<UserSettings>): Promise<void> {
  const { error } = await supabase.from('user_settings').update(patch).eq('user_id', userId);
  fail(error);
}

// ---------------------------------------------------------------------------
// Approvals and action history
// ---------------------------------------------------------------------------

export async function listActionRequests(status?: 'pending'): Promise<ActionRequest[]> {
  let query = supabase
    .from('action_requests')
    .select('id, tool, summary, status, result, created_at')
    .order('created_at', { ascending: false })
    .limit(50);
  if (status) query = query.eq('status', status);
  const { data, error } = await query;
  fail(error);
  return (data ?? []) as ActionRequest[];
}

export async function decideAction(requestId: string, decision: 'approve' | 'reject'): Promise<{ status: string; result?: string }> {
  return invokeFunction<{ status: string; result?: string }>('actions', { requestId, decision });
}

export async function listActionLogs(): Promise<ActionLog[]> {
  const { data, error } = await supabase
    .from('action_logs')
    .select('id, action, target, status, created_at')
    .order('created_at', { ascending: false })
    .limit(100);
  fail(error);
  return (data ?? []) as ActionLog[];
}

// ---------------------------------------------------------------------------
// Privacy
// ---------------------------------------------------------------------------

/** Downloads everything the user has stored as a JSON file. */
export async function exportMyData(): Promise<void> {
  const tables = [
    'profiles',
    'user_settings',
    'conversations',
    'messages',
    'memories',
    'reminders',
    'tasks',
    'calendar_events',
    'notes',
    'documents',
    'action_requests',
    'action_logs',
  ];
  const result: Record<string, unknown> = { exported_at: new Date().toISOString() };
  for (const table of tables) {
    const { data, error } = await supabase.from(table).select('*');
    fail(error);
    // Search vectors are internal; leave them out of the export.
    result[table] = (data ?? []).map((row: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'fts')),
    );
  }
  const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `j-data-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function deleteAllMyData(): Promise<void> {
  await invokeFunction('account', { action: 'delete_data' });
}

export async function deleteMyAccount(): Promise<void> {
  await invokeFunction('account', { action: 'delete_account' });
  await supabase.auth.signOut();
}
