// Sensitive actions that run only after the user approves them.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import type { ApprovalTool } from '../_shared/events.ts';

interface Target {
  table: string;
  label: string;
  titleColumn: string;
}

export const APPROVAL_TARGETS: Record<ApprovalTool, Target> = {
  delete_memory: { table: 'memories', label: 'Delete memory', titleColumn: 'content' },
  cancel_reminder: { table: 'reminders', label: 'Cancel reminder', titleColumn: 'title' },
  delete_task: { table: 'tasks', label: 'Delete task', titleColumn: 'title' },
  delete_event: { table: 'calendar_events', label: 'Delete calendar event', titleColumn: 'title' },
  delete_note: { table: 'notes', label: 'Delete note', titleColumn: 'content' },
};

/** Looks up the item (Row Level Security limits this to the user's own rows) and returns a summary. */
export async function describeTarget(supabase: SupabaseClient, tool: ApprovalTool, id: string): Promise<string | null> {
  const target = APPROVAL_TARGETS[tool];
  const { data, error } = await supabase.from(target.table).select(`id, ${target.titleColumn}`).eq('id', id).maybeSingle();
  if (error || !data) return null;
  const raw = String((data as Record<string, unknown>)[target.titleColumn] ?? '');
  const short = raw.length > 80 ? `${raw.slice(0, 77)}...` : raw;
  return `${target.label}: "${short}"`;
}

/** Runs an approved action. Throws if nothing was changed, so success is never reported falsely. */
export async function executeApproved(supabase: SupabaseClient, tool: ApprovalTool, id: string): Promise<string> {
  const target = APPROVAL_TARGETS[tool];
  const query =
    tool === 'cancel_reminder'
      ? supabase.from(target.table).update({ status: 'cancelled' }).eq('id', id).select('id')
      : supabase.from(target.table).delete().eq('id', id).select('id');
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  if (!data || data.length === 0) throw new Error('Item not found. It may already be deleted.');
  return tool === 'cancel_reminder' ? 'Reminder cancelled.' : 'Deleted.';
}
