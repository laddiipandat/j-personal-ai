import type { ChatEvent } from '../../supabase/functions/_shared/events.ts';

export type { ChatEvent };

export interface Conversation {
  id: string;
  title: string;
  updated_at: string;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  metadata?: { events?: ChatEvent[] } | null;
}

export const MEMORY_CATEGORIES = [
  'personal',
  'preference',
  'work',
  'people',
  'goals',
  'routine',
  'dates',
  'decisions',
  'commitments',
  'other',
] as const;

export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export const MEMORY_CATEGORY_LABELS: Record<MemoryCategory, string> = {
  personal: 'Personal',
  preference: 'Preferences',
  work: 'Work & business',
  people: 'People',
  goals: 'Goals & plans',
  routine: 'Routine & habits',
  dates: 'Important dates',
  decisions: 'Decisions',
  commitments: 'Commitments',
  other: 'Other',
};

export const MEMORY_KINDS = ['fact', 'preference', 'temporary', 'assumption'] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export const MEMORY_KIND_LABELS: Record<MemoryKind, string> = {
  fact: 'Fact',
  preference: 'Preference',
  temporary: 'Temporary',
  assumption: 'Assumption',
};

export interface Memory {
  id: string;
  category: MemoryCategory;
  kind: MemoryKind;
  content: string;
  status: 'active' | 'pending';
  sensitive: boolean;
  source: 'manual' | 'suggested';
  expires_at: string | null;
  updated_at: string;
}

export type MemoryMode = 'ask' | 'auto' | 'off';

export interface UserSettings {
  timezone: string;
  memory_mode: MemoryMode;
  assistant_actions: boolean;
  use_documents: boolean;
}

export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface Reminder {
  id: string;
  title: string;
  notes: string | null;
  remind_at: string;
  repeat: Repeat;
  status: 'scheduled' | 'sent' | 'confirmed' | 'cancelled' | 'failed';
  last_error: string | null;
}

export interface Task {
  id: string;
  title: string;
  notes: string | null;
  due_at: string | null;
  priority: 1 | 2 | 3;
  status: 'open' | 'done' | 'cancelled';
}

export interface CalendarEvent {
  id: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  recurrence: 'none' | 'weekly' | 'monthly' | 'yearly';
}

export interface Note {
  id: string;
  title: string;
  content: string;
  updated_at: string;
}

export interface DocumentRecord {
  id: string;
  name: string;
  mime_type: string | null;
  size_bytes: number;
  storage_path: string;
  status: 'processing' | 'ready' | 'failed';
  error: string | null;
  char_count: number;
  truncated: boolean;
  created_at: string;
}

export interface ActionRequest {
  id: string;
  tool: string;
  summary: string;
  status: 'pending' | 'rejected' | 'succeeded' | 'failed';
  result: string | null;
  created_at: string;
}

export interface ActionLog {
  id: string;
  action: string;
  target: string | null;
  status: string;
  created_at: string;
}

export interface MessageHit {
  message_id: string;
  conversation_id: string;
  conversation_title: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
}

export type ListenLang = 'hi-IN' | 'en-IN';

export interface VoiceSettings {
  autoSpeak: boolean;
  listenLang: ListenLang;
  /** Name of a specific system voice; null lets J pick a soft Indian female voice automatically. */
  voiceName: string | null;
  /** Speaking speed, 0.7 (slow) to 1.3 (fast). */
  rate: number;
  /** Voice pitch, 0.8 (deeper) to 1.4 (higher). */
  pitch: number;
  /** Read reminders aloud when their time comes (while J is open). */
  speakReminders: boolean;
}
