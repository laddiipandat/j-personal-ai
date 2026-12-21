// Tools J can call during a chat. Every tool acts as the signed-in user, so Row Level Security applies.
// Results returned to the model come straight from the database; nothing is reported as done unless it was.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { ToolDef } from '../_shared/ai.ts';
import { isApprovalTool, type ChatEvent } from '../_shared/events.ts';
import type { MemoryMode } from '../_shared/prompt.ts';
import { expandOccurrences, formatLocal, parseDateTime, type Repeat } from '../_shared/time.ts';
import { describeTarget } from '../_server/actions.ts';
import { logAction } from '../_server/http.ts';
import { accessTokenFor, createDraft, listMail, readMail } from '../_server/gmail.ts';

export interface ToolContext {
  supabase: SupabaseClient;
  userId: string;
  conversationId: string;
  timeZone: string;
  memoryMode: MemoryMode;
  now: Date;
  /** Gmail access token, fetched on first use in this request. */
  gmail?: { token: string; email: string } | null;
}

async function gmailToken(ctx: ToolContext): Promise<string | null> {
  if (ctx.gmail === undefined) ctx.gmail = await accessTokenFor(ctx.userId);
  return ctx.gmail?.token ?? null;
}

const GMAIL_GONE = { error: 'Gmail is not connected (or access was removed). Tell the user to connect Gmail in Integrations.' };

export interface ToolOutcome {
  result: unknown;
  event?: ChatEvent;
}

const MEMORY_CATEGORIES = ['personal', 'preference', 'work', 'people', 'goals', 'routine', 'dates', 'decisions', 'commitments', 'other'] as const;
const MEMORY_KINDS = ['fact', 'preference', 'temporary', 'assumption'] as const;
const REMINDER_REPEATS = ['none', 'daily', 'weekly', 'monthly', 'yearly'] as const;
const EVENT_RECURRENCES = ['none', 'weekly', 'monthly', 'yearly'] as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_HELP = 'ISO 8601 date-time with timezone offset, e.g. 2026-12-14T09:00:00+05:30';

function tool(name: string, description: string, properties: Record<string, unknown>, required: string[] = []): ToolDef {
  return { type: 'function', function: { name, description, parameters: { type: 'object', properties, required } } };
}

const text = (description: string) => ({ type: 'string', description });
const choice = (values: readonly string[], description: string) => ({ type: 'string', enum: [...values], description });
const id = (what: string) => text(`The ${what} id (UUID) from an earlier tool result or the memory list.`);

export function buildTools(opts: {
  memoryMode: MemoryMode;
  actionsEnabled: boolean;
  documentsEnabled: boolean;
  webSearchEnabled?: boolean;
  gmailEnabled?: boolean;
}): ToolDef[] {
  const tools: ToolDef[] = [
    tool('search_conversations', 'Search all of the user\'s earlier conversations for words or topics.', { query: text('Words to search for') }, ['query']),
    tool('search_memories', 'Search the user\'s saved memories.', { query: text('Words to search for') }, ['query']),
  ];

  if (opts.webSearchEnabled) {
    tools.push(
      tool(
        'web_search',
        'Search the internet for current information: news, events, people in the news, prices, weather, scores, facts that may have changed.',
        {
          query: text('A short, clear search query, preferably in English (e.g. "Narendra Modi today schedule")'),
          news: { type: 'boolean', description: 'True for recent news / what is happening now' },
        },
        ['query'],
      ),
    );
  }

  if (opts.gmailEnabled) {
    tools.push(
      tool(
        'check_email',
        "List the user's recent Gmail inbox mails (sender, subject, short preview). Promotions and social mails are skipped.",
        {
          unread_only: { type: 'boolean', description: 'Only unread mails (default true)' },
          query: text('Optional Gmail search, e.g. "from:rahul" or "newer_than:1d" or "subject:invoice"'),
          max: { type: 'integer', description: 'How many mails (default 8, max 15)' },
        },
      ),
      tool('read_email', 'Read the full text of one mail, to summarise it or prepare a reply.', { email_id: text('The email_id from check_email') }, ['email_id']),
      tool(
        'draft_email',
        "Save an email as a DRAFT in the user's Gmail. It is NOT sent: the user reviews it in Gmail and presses Send. For a reply give reply_to_email_id; for a new mail give to and subject.",
        {
          body: text("The full email text, written as the user (sign off with the user's name if known)"),
          reply_to_email_id: text('email_id of the mail being answered (for replies)'),
          to: text('Recipient email address (for new mails)'),
          subject: text('Subject (for new mails; replies reuse the original)'),
        },
        ['body'],
      ),
    );
  }

  if (opts.memoryMode !== 'off') {
    tools.push(
      tool(
        'save_memory',
        'Remember a lasting, useful piece of information about the user for future conversations.',
        {
          content: text('The information, written as a short clear sentence about the user'),
          category: choice(MEMORY_CATEGORIES, 'Category'),
          kind: choice(MEMORY_KINDS, 'fact, preference, temporary or assumption'),
          sensitive: { type: 'boolean', description: 'True for health, money, religion, politics, sexuality, legal, IDs or private details about other people' },
          expires_at: text(`Only for temporary information: when it stops being true. ${ISO_HELP}`),
        },
        ['content', 'category', 'kind', 'sensitive'],
      ),
      tool(
        'update_memory',
        'Correct or update an existing memory when the user gives newer or corrected information.',
        {
          memory_id: id('memory'),
          content: text('The corrected content'),
          category: choice(MEMORY_CATEGORIES, 'Category (optional)'),
          kind: choice(MEMORY_KINDS, 'Kind (optional)'),
        },
        ['memory_id', 'content'],
      ),
      tool('delete_memory', 'Ask the user to approve deleting a memory.', { memory_id: id('memory') }, ['memory_id']),
    );
  }

  if (opts.documentsEnabled) {
    tools.push(
      tool('search_knowledge', "Search the user's uploaded documents and notes. Returns matching passages with their source names.", { query: text('Words or topic to search for') }, ['query']),
    );
  }

  if (opts.actionsEnabled) {
    tools.push(
      tool(
        'create_reminder',
        'Create a reminder that notifies the user at a specific time.',
        {
          title: text('What to remind about, short'),
          remind_at: text(`When to remind. ${ISO_HELP}`),
          repeat: choice(REMINDER_REPEATS, 'Repeat schedule, default none'),
          notes: text('Optional extra details'),
        },
        ['title', 'remind_at'],
      ),
      tool('list_reminders', 'List upcoming reminders.', { days_ahead: { type: 'integer', description: 'How many days ahead to look (default 7, max 90)' } }),
      tool('cancel_reminder', 'Ask the user to approve cancelling a reminder.', { reminder_id: id('reminder') }, ['reminder_id']),
      tool(
        'create_task',
        'Add a task to the user\'s to-do list.',
        {
          title: text('The task'),
          due_at: text(`Optional deadline. ${ISO_HELP}`),
          priority: { type: 'integer', description: '1 = high, 2 = normal, 3 = low' },
          notes: text('Optional details'),
        },
        ['title'],
      ),
      tool('list_tasks', 'List the user\'s tasks.', { status: choice(['open', 'done'], 'Which tasks, default open') }),
      tool('complete_task', 'Mark a task as done.', { task_id: id('task') }, ['task_id']),
      tool('delete_task', 'Ask the user to approve deleting a task.', { task_id: id('task') }, ['task_id']),
      tool(
        'create_event',
        'Add an event to the user\'s calendar (meetings, birthdays, appointments).',
        {
          title: text('Event title'),
          starts_at: text(`Start. ${ISO_HELP}`),
          ends_at: text(`Optional end. ${ISO_HELP}`),
          location: text('Optional location'),
          description: text('Optional details'),
          recurrence: choice(EVENT_RECURRENCES, 'Repeat: none, weekly, monthly or yearly (use yearly for birthdays and anniversaries)'),
        },
        ['title', 'starts_at'],
      ),
      tool('list_events', 'List calendar events in a time range.', { from: text(`Range start. ${ISO_HELP}. Default now.`), to: text(`Range end. ${ISO_HELP}. Default 7 days from now.`) }),
      tool('delete_event', 'Ask the user to approve deleting a calendar event.', { event_id: id('event') }, ['event_id']),
      tool('save_note', 'Save a note for the user (lists, ideas, drafts, information to keep).', { title: text('Short title'), content: text('The note text') }, ['content']),
      tool('delete_note', 'Ask the user to approve deleting a note.', { note_id: id('note') }, ['note_id']),
    );
  }

  return tools;
}

// ---------------------------------------------------------------------------
// Argument helpers
// ---------------------------------------------------------------------------

class ToolInputError extends Error {}

type Args = Record<string, unknown>;

function str(args: Args, key: string, opts: { required?: boolean; max?: number } = {}): string | undefined {
  const value = args[key];
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (opts.required) throw new ToolInputError(`${key} is required.`);
    return undefined;
  }
  if (typeof value !== 'string') throw new ToolInputError(`${key} must be text.`);
  const trimmed = value.trim();
  if (opts.max && trimmed.length > opts.max) throw new ToolInputError(`${key} is too long (max ${opts.max} characters).`);
  return trimmed;
}

function oneOf<T extends string>(args: Args, key: string, allowed: readonly T[], fallback: T): T {
  const value = args[key];
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function uuid(args: Args, key: string): string {
  const value = args[key];
  if (typeof value !== 'string' || !UUID_RE.test(value)) throw new ToolInputError(`${key} must be a valid id from an earlier result.`);
  return value;
}

function int(args: Args, key: string, fallback: number, min: number, max: number): number {
  const value = Number(args[key]);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function date(args: Args, key: string): Date | undefined {
  if (args[key] === undefined || args[key] === null || args[key] === '') return undefined;
  try {
    return parseDateTime(args[key], key);
  } catch (e) {
    throw new ToolInputError((e as Error).message);
  }
}

/** True when a free Tavily key is set (Supabase secret TAVILY_API_KEY). */
export function webSearchAvailable(): boolean {
  return Boolean(Deno.env.get('TAVILY_API_KEY'));
}

/** Web search through Tavily (free tier). Results are kept short to save AI tokens. */
async function webSearch(query: string, news: boolean): Promise<unknown> {
  const key = Deno.env.get('TAVILY_API_KEY');
  if (!key) return { error: 'Web search is not set up.' };
  let res: Response;
  try {
    res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        api_key: key,
        query,
        topic: news ? 'news' : 'general',
        search_depth: 'basic',
        max_results: 5,
        include_answer: true,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return { error: 'Web search did not respond. Tell the user it could not be checked right now.' };
  }
  if (!res.ok) {
    console.error('Web search failed', res.status, (await res.text().catch(() => '')).slice(0, 300));
    return { error: `Web search failed (${res.status}). Tell the user it could not be checked right now.` };
  }
  const data = (await res.json()) as {
    answer?: string;
    results?: { title?: string; url?: string; content?: string; published_date?: string }[];
  };
  const cut = (s: string | undefined, n: number) => (s && s.length > n ? `${s.slice(0, n)}...` : s ?? '');
  const results = (data.results ?? []).slice(0, 5).map((r) => {
    let site = '';
    try {
      site = new URL(r.url ?? '').hostname.replace(/^www\./, '');
    } catch {
      // keep empty
    }
    return { title: cut(r.title, 120), site, date: r.published_date ?? null, snippet: cut(r.content, 350) };
  });
  return results.length || data.answer
    ? { summary: cut(data.answer, 500) || null, results }
    : { results: [], note: 'Nothing found on the web for this.' };
}

const SECRET_PATTERN =/\b(password|passcode|otp|cvv|pin\s*(code|number)?)\b|\d{12,}/i;

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------

export async function runTool(ctx: ToolContext, name: string, rawArgs: string): Promise<ToolOutcome> {
  let args: Args;
  try {
    const parsed = rawArgs ? JSON.parse(rawArgs) : {};
    args = parsed && typeof parsed === 'object' ? (parsed as Args) : {};
  } catch {
    return { result: { error: 'Arguments were not valid JSON.' } };
  }
  try {
    return await dispatch(ctx, name, args);
  } catch (e) {
    const message = e instanceof Error ? e.message : 'Tool failed.';
    if (!(e instanceof ToolInputError)) console.error(`Tool ${name} failed`, e);
    return { result: { error: message } };
  }
}

async function dispatch(ctx: ToolContext, name: string, a: Args): Promise<ToolOutcome> {
  const { supabase, userId, timeZone } = ctx;
  const local = (iso: string) => formatLocal(new Date(iso), timeZone);

  if (isApprovalTool(name)) {
    const key = { delete_memory: 'memory_id', cancel_reminder: 'reminder_id', delete_task: 'task_id', delete_event: 'event_id', delete_note: 'note_id' }[name];
    const targetId = uuid(a, key);
    const summary = await describeTarget(supabase, name, targetId);
    if (!summary) return { result: { error: 'Item not found.' } };
    const { data, error } = await supabase
      .from('action_requests')
      .insert({ user_id: userId, conversation_id: ctx.conversationId, tool: name, args: { id: targetId }, summary })
      .select('id')
      .single();
    if (error || !data) throw new Error('Could not create the approval request.');
    await logAction(supabase, userId, name, 'requested', targetId, { request_id: data.id });
    return {
      result: { awaiting_user_approval: true, request_id: data.id, summary, note: 'Nothing has been deleted yet. The user must approve it in the app.' },
      event: { type: 'approval_needed', id: data.id, summary },
    };
  }

  switch (name) {
    case 'search_memories': {
      const { data, error } = await supabase.rpc('search_memories', { query: str(a, 'query', { required: true, max: 200 }), max_results: 15 });
      if (error) throw new Error(error.message);
      return { result: { results: data ?? [] } };
    }

    case 'search_conversations': {
      const { data, error } = await supabase.rpc('search_messages', { query: str(a, 'query', { required: true, max: 200 }), max_results: 12 });
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as { conversation_title: string; role: string; content: string; created_at: string }[];
      return {
        result: {
          results: rows.map((r) => ({
            conversation: r.conversation_title,
            speaker: r.role === 'user' ? 'user' : 'J',
            date: local(r.created_at),
            text: r.content.length > 500 ? `${r.content.slice(0, 500)}...` : r.content,
          })),
        },
      };
    }

    case 'check_email': {
      const token = await gmailToken(ctx);
      if (!token) return { result: GMAIL_GONE };
      const mails = await listMail(token, {
        unreadOnly: a.unread_only !== false,
        query: str(a, 'query', { max: 200 }),
        max: int(a, 'max', 8, 1, 15),
      });
      return { result: mails.length ? { mails } : { mails: [], note: 'No matching mails in the inbox.' } };
    }

    case 'read_email': {
      const token = await gmailToken(ctx);
      if (!token) return { result: GMAIL_GONE };
      const emailId = str(a, 'email_id', { required: true, max: 100 })!;
      return { result: await readMail(token, emailId) };
    }

    case 'draft_email': {
      const token = await gmailToken(ctx);
      if (!token) return { result: GMAIL_GONE };
      const body = str(a, 'body', { required: true, max: 10000 })!;
      const draft = await createDraft(token, {
        body,
        replyToId: str(a, 'reply_to_email_id', { max: 100 }),
        to: str(a, 'to', { max: 300 }),
        subject: str(a, 'subject', { max: 200 }),
      });
      await logAction(supabase, userId, 'email_draft', 'succeeded', draft.draftId, { to: draft.to });
      return {
        result: { draft_saved: true, sent: false, to: draft.to, subject: draft.subject, note: 'Saved in Gmail Drafts. The user must open Gmail and press Send.' },
        event: { type: 'email_draft', id: draft.draftId, to: draft.to, subject: draft.subject },
      };
    }

    case 'web_search': {
      const query = str(a, 'query', { required: true, max: 300 })!;
      return { result: await webSearch(query, a.news === true) };
    }

    case 'search_knowledge': {
      const { data, error } = await supabase.rpc('search_knowledge', { query: str(a, 'query', { required: true, max: 200 }), max_results: 6 });
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as { source_type: string; source_name: string; content: string }[];
      return {
        result: rows.length
          ? { results: rows.map((r) => ({ source: r.source_name, type: r.source_type, passage: r.content })) }
          : { results: [], note: 'No matching passages in the user\'s documents or notes.' },
      };
    }

    case 'save_memory': {
      if (ctx.memoryMode === 'off') return { result: { error: 'The user has turned memory saving off.' } };
      const content = str(a, 'content', { required: true, max: 1000 })!;
      if (SECRET_PATTERN.test(content)) return { result: { error: 'Refused: passwords, PINs, OTPs and long ID/card numbers are never stored.' } };
      const sensitive = a.sensitive === true;
      const expires = date(a, 'expires_at');
      const { data: similar } = await supabase.rpc('search_memories', { query: content, max_results: 3 });
      const status = ctx.memoryMode === 'auto' && !sensitive ? 'active' : 'pending';
      const { data, error } = await supabase
        .from('memories')
        .insert({
          user_id: userId,
          content,
          category: oneOf(a, 'category', MEMORY_CATEGORIES, 'other'),
          kind: oneOf(a, 'kind', MEMORY_KINDS, 'fact'),
          sensitive,
          expires_at: expires?.toISOString() ?? null,
          status,
          source: 'suggested',
        })
        .select('id')
        .single();
      if (error || !data) throw new Error('Could not save the memory.');
      await logAction(supabase, userId, 'save_memory', status === 'active' ? 'succeeded' : 'requested', data.id, { sensitive });
      return {
        result: {
          memory_id: data.id,
          saved: status === 'active',
          awaiting_user_approval: status === 'pending',
          similar_existing_memories: ((similar ?? []) as { id: string; content: string }[]).map((s) => ({ id: s.id, content: s.content })),
        },
        event: { type: status === 'active' ? 'memory_saved' : 'memory_pending', id: data.id, content },
      };
    }

    case 'update_memory': {
      if (ctx.memoryMode === 'off') return { result: { error: 'The user has turned memory saving off.' } };
      const memoryId = uuid(a, 'memory_id');
      const content = str(a, 'content', { required: true, max: 1000 })!;
      if (SECRET_PATTERN.test(content)) return { result: { error: 'Refused: passwords, PINs, OTPs and long ID/card numbers are never stored.' } };
      const patch: Record<string, unknown> = { content };
      if (typeof a.category === 'string') patch.category = oneOf(a, 'category', MEMORY_CATEGORIES, 'other');
      if (typeof a.kind === 'string') patch.kind = oneOf(a, 'kind', MEMORY_KINDS, 'fact');
      const { data, error } = await supabase.from('memories').update(patch).eq('id', memoryId).select('id').maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return { result: { error: 'Memory not found.' } };
      await logAction(supabase, userId, 'update_memory', 'succeeded', memoryId);
      return { result: { updated: true, memory_id: memoryId }, event: { type: 'memory_updated', id: memoryId, content } };
    }

    case 'create_reminder': {
      const title = str(a, 'title', { required: true, max: 200 })!;
      const when = date(a, 'remind_at');
      if (!when) throw new ToolInputError('remind_at is required.');
      if (when.getTime() < ctx.now.getTime() - 60_000) {
        return { result: { error: `That time (${formatLocal(when, timeZone)}) has already passed. Ask the user for a future time.` } };
      }
      const repeat = oneOf(a, 'repeat', REMINDER_REPEATS, 'none');
      const { data, error } = await supabase
        .from('reminders')
        .insert({ user_id: userId, title, notes: str(a, 'notes', { max: 1000 }) ?? null, remind_at: when.toISOString(), repeat })
        .select('id, remind_at')
        .single();
      if (error || !data) throw new Error('Could not save the reminder.');
      const whenText = local(data.remind_at);
      await logAction(supabase, userId, 'create_reminder', 'succeeded', data.id, { remind_at: data.remind_at });
      return {
        result: { saved: true, reminder_id: data.id, title, remind_at_local: whenText, repeat },
        event: { type: 'reminder_created', id: data.id, title, remind_at: data.remind_at, when: whenText },
      };
    }

    case 'list_reminders': {
      const days = int(a, 'days_ahead', 7, 1, 90);
      const until = new Date(ctx.now.getTime() + days * 86_400_000).toISOString();
      const { data, error } = await supabase
        .from('reminders')
        .select('id, title, remind_at, repeat, status')
        .in('status', ['scheduled', 'sent', 'failed'])
        .gte('remind_at', new Date(ctx.now.getTime() - 86_400_000).toISOString())
        .lte('remind_at', until)
        .order('remind_at')
        .limit(50);
      if (error) throw new Error(error.message);
      return { result: { reminders: (data ?? []).map((r) => ({ ...r, when: local(r.remind_at) })) } };
    }

    case 'create_task': {
      const title = str(a, 'title', { required: true, max: 200 })!;
      const due = date(a, 'due_at');
      const { data, error } = await supabase
        .from('tasks')
        .insert({ user_id: userId, title, due_at: due?.toISOString() ?? null, priority: int(a, 'priority', 2, 1, 3), notes: str(a, 'notes', { max: 2000 }) ?? null })
        .select('id, due_at')
        .single();
      if (error || !data) throw new Error('Could not save the task.');
      await logAction(supabase, userId, 'create_task', 'succeeded', data.id);
      return {
        result: { saved: true, task_id: data.id, title, due_local: data.due_at ? local(data.due_at) : null },
        event: { type: 'task_created', id: data.id, title, due_at: data.due_at },
      };
    }

    case 'list_tasks': {
      const status = oneOf(a, 'status', ['open', 'done'] as const, 'open');
      const { data, error } = await supabase
        .from('tasks')
        .select('id, title, due_at, priority, status')
        .eq('status', status)
        .order('due_at', { ascending: true, nullsFirst: false })
        .limit(50);
      if (error) throw new Error(error.message);
      return { result: { tasks: (data ?? []).map((t) => ({ ...t, due_local: t.due_at ? local(t.due_at) : null })) } };
    }

    case 'complete_task': {
      const taskId = uuid(a, 'task_id');
      const { data, error } = await supabase.from('tasks').update({ status: 'done' }).eq('id', taskId).select('id, title').maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return { result: { error: 'Task not found.' } };
      await logAction(supabase, userId, 'complete_task', 'succeeded', taskId);
      return { result: { completed: true, title: data.title }, event: { type: 'task_completed', id: taskId, title: data.title } };
    }

    case 'create_event': {
      const title = str(a, 'title', { required: true, max: 200 })!;
      const starts = date(a, 'starts_at');
      if (!starts) throw new ToolInputError('starts_at is required.');
      const ends = date(a, 'ends_at');
      if (ends && ends.getTime() < starts.getTime()) throw new ToolInputError('ends_at must be after starts_at.');
      const { data, error } = await supabase
        .from('calendar_events')
        .insert({
          user_id: userId,
          title,
          starts_at: starts.toISOString(),
          ends_at: ends?.toISOString() ?? null,
          location: str(a, 'location', { max: 200 }) ?? null,
          description: str(a, 'description', { max: 2000 }) ?? null,
          recurrence: oneOf(a, 'recurrence', EVENT_RECURRENCES, 'none'),
        })
        .select('id, starts_at')
        .single();
      if (error || !data) throw new Error('Could not save the event.');
      const whenText = local(data.starts_at);
      await logAction(supabase, userId, 'create_event', 'succeeded', data.id);
      return {
        result: { saved: true, event_id: data.id, title, starts_local: whenText },
        event: { type: 'event_created', id: data.id, title, starts_at: data.starts_at, when: whenText },
      };
    }

    case 'list_events': {
      const from = date(a, 'from') ?? ctx.now;
      const to = date(a, 'to') ?? new Date(from.getTime() + 7 * 86_400_000);
      const { data, error } = await supabase
        .from('calendar_events')
        .select('id, title, starts_at, ends_at, location, recurrence')
        .lte('starts_at', to.toISOString())
        .or(`starts_at.gte."${from.toISOString()}",recurrence.neq.none`)
        .order('starts_at')
        .limit(200);
      if (error) throw new Error(error.message);
      const items = (data ?? []).flatMap((e) =>
        expandOccurrences(new Date(e.starts_at), e.recurrence as Repeat, from, to, 20).map((d) => ({
          event_id: e.id,
          title: e.title,
          when: formatLocal(d, timeZone),
          location: e.location,
          repeats: e.recurrence,
          sort: d.getTime(),
        })),
      );
      items.sort((x, y) => x.sort - y.sort);
      return { result: { events: items.slice(0, 50).map(({ sort: _sort, ...rest }) => rest) } };
    }

    case 'save_note': {
      const content = str(a, 'content', { required: true, max: 20000 })!;
      const title = str(a, 'title', { max: 200 }) ?? '';
      const { data, error } = await supabase.from('notes').insert({ user_id: userId, title, content }).select('id').single();
      if (error || !data) throw new Error('Could not save the note.');
      await logAction(supabase, userId, 'save_note', 'succeeded', data.id);
      return { result: { saved: true, note_id: data.id }, event: { type: 'note_saved', id: data.id, title: title || content.slice(0, 40) } };
    }

    default:
      return { result: { error: `Unknown tool ${name}.` } };
  }
}
