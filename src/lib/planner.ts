import { nextOccurrence } from '../../supabase/functions/_shared/time.ts';
import { supabase } from './supabase';
import type { CalendarEvent, Note, Reminder, Repeat, Task } from './types';

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

async function log(action: string, target: string | null): Promise<void> {
  // Audit trail for changes made from the app; a logging failure must not block the user.
  await supabase.from('action_logs').insert({ action, target, status: 'succeeded' });
}

// ---------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------

const REMINDER_FIELDS = 'id, title, notes, remind_at, repeat, status, last_error';

export async function listReminders(): Promise<Reminder[]> {
  const { data, error } = await supabase
    .from('reminders')
    .select(REMINDER_FIELDS)
    .in('status', ['scheduled', 'sent', 'failed'])
    .order('remind_at')
    .limit(200);
  fail(error);
  return (data ?? []) as Reminder[];
}

/** Reminders whose time has come and that the user has not marked done yet. */
export async function listDueReminders(): Promise<Reminder[]> {
  const { data, error } = await supabase
    .from('reminders')
    .select(REMINDER_FIELDS)
    .in('status', ['scheduled', 'sent', 'failed'])
    .lte('remind_at', new Date().toISOString())
    .order('remind_at')
    .limit(20);
  fail(error);
  return (data ?? []) as Reminder[];
}

export async function createReminder(input: { title: string; remind_at: string; repeat: Repeat; notes?: string }): Promise<void> {
  const { data, error } = await supabase.from('reminders').insert(input).select('id').single();
  fail(error);
  await log('create_reminder', data?.id ?? null);
}

/** User confirms they saw it. Only now is the reminder treated as done. */
export async function confirmReminder(reminder: Reminder): Promise<void> {
  const { error } = await supabase.from('reminders').update({ status: 'confirmed' }).eq('id', reminder.id);
  fail(error);
  await log('confirm_reminder', reminder.id);
}

export async function snoozeReminder(id: string, minutes: number): Promise<void> {
  const { error } = await supabase
    .from('reminders')
    .update({ status: 'scheduled', remind_at: new Date(Date.now() + minutes * 60_000).toISOString(), attempts: 0, last_error: null })
    .eq('id', id);
  fail(error);
  await log('snooze_reminder', id);
}

export async function cancelReminder(id: string): Promise<void> {
  const { error } = await supabase.from('reminders').update({ status: 'cancelled' }).eq('id', id);
  fail(error);
  await log('cancel_reminder', id);
}

/**
 * For repeating reminders handled only in the app (no push), schedule the next one
 * when the user confirms. The server does this itself after sending a push.
 */
export async function scheduleNextIfRepeating(reminder: Reminder): Promise<void> {
  if (reminder.repeat === 'none' || reminder.status === 'sent' || reminder.status === 'failed') return;
  const next = nextOccurrence(new Date(reminder.remind_at), reminder.repeat);
  if (!next) return;
  await createReminder({ title: reminder.title, remind_at: next.toISOString(), repeat: reminder.repeat, notes: reminder.notes ?? undefined });
}

// ---------------------------------------------------------------------------
// Tasks
// ---------------------------------------------------------------------------

export async function listTasks(): Promise<Task[]> {
  const { data, error } = await supabase
    .from('tasks')
    .select('id, title, notes, due_at, priority, status')
    .in('status', ['open', 'done'])
    .order('status')
    .order('due_at', { ascending: true, nullsFirst: false })
    .limit(300);
  fail(error);
  return (data ?? []) as Task[];
}

export async function createTask(input: { title: string; due_at: string | null; priority: number; notes?: string }): Promise<void> {
  const { data, error } = await supabase.from('tasks').insert(input).select('id').single();
  fail(error);
  await log('create_task', data?.id ?? null);
}

export async function setTaskStatus(id: string, status: 'open' | 'done'): Promise<void> {
  const { error } = await supabase.from('tasks').update({ status }).eq('id', id);
  fail(error);
  await log(status === 'done' ? 'complete_task' : 'reopen_task', id);
}

export async function deleteTask(id: string): Promise<void> {
  const { error } = await supabase.from('tasks').delete().eq('id', id);
  fail(error);
  await log('delete_task', id);
}

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

/** Events that could appear in [from, to]: those starting inside it plus all repeating ones that started before it ends. */
export async function listEvents(from: Date, to: Date): Promise<CalendarEvent[]> {
  const { data, error } = await supabase
    .from('calendar_events')
    .select('id, title, description, starts_at, ends_at, location, recurrence')
    .lte('starts_at', to.toISOString())
    .or(`starts_at.gte."${from.toISOString()}",recurrence.neq.none`)
    .order('starts_at')
    .limit(500);
  fail(error);
  return (data ?? []) as CalendarEvent[];
}

export async function createEvent(input: Omit<CalendarEvent, 'id'>): Promise<void> {
  const { data, error } = await supabase.from('calendar_events').insert(input).select('id').single();
  fail(error);
  await log('create_event', data?.id ?? null);
}

export async function deleteEvent(id: string): Promise<void> {
  const { error } = await supabase.from('calendar_events').delete().eq('id', id);
  fail(error);
  await log('delete_event', id);
}

// ---------------------------------------------------------------------------
// Notes
// ---------------------------------------------------------------------------

export async function listNotes(): Promise<Note[]> {
  const { data, error } = await supabase.from('notes').select('id, title, content, updated_at').order('updated_at', { ascending: false }).limit(300);
  fail(error);
  return (data ?? []) as Note[];
}

export async function saveNote(note: { id?: string; title: string; content: string }): Promise<void> {
  if (note.id) {
    const { error } = await supabase.from('notes').update({ title: note.title, content: note.content }).eq('id', note.id);
    fail(error);
    await log('update_note', note.id);
  } else {
    const { data, error } = await supabase.from('notes').insert({ title: note.title, content: note.content }).select('id').single();
    fail(error);
    await log('save_note', data?.id ?? null);
  }
}

export async function deleteNote(id: string): Promise<void> {
  const { error } = await supabase.from('notes').delete().eq('id', id);
  fail(error);
  await log('delete_note', id);
}
