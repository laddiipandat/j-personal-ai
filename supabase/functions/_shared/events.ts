// Cards shown under J's reply when a tool did something. Built only from real database results.

export type ChatEvent =
  | { type: 'memory_saved'; id: string; content: string }
  | { type: 'memory_pending'; id: string; content: string }
  | { type: 'memory_updated'; id: string; content: string }
  | { type: 'reminder_created'; id: string; title: string; remind_at: string; when: string }
  | { type: 'task_created'; id: string; title: string; due_at: string | null }
  | { type: 'task_completed'; id: string; title: string }
  | { type: 'event_created'; id: string; title: string; starts_at: string; when: string }
  | { type: 'note_saved'; id: string; title: string }
  | { type: 'approval_needed'; id: string; summary: string }
  | { type: 'email_draft'; id: string; to: string; subject: string };

/** Tools that never run directly: they create an approval request the user must accept. */
export const APPROVAL_TOOLS = ['delete_memory', 'cancel_reminder', 'delete_task', 'delete_event', 'delete_note'] as const;
export type ApprovalTool = (typeof APPROVAL_TOOLS)[number];

export function isApprovalTool(name: string): name is ApprovalTool {
  return (APPROVAL_TOOLS as readonly string[]).includes(name);
}
