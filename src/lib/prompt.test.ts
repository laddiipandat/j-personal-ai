import { describe, expect, it } from 'vitest';
import {
  buildSystemPrompt,
  makeTitle,
  MAX_MESSAGE_CHARS,
  mergeMemories,
  trimHistory,
  validateMessage,
} from '../../supabase/functions/_shared/prompt.ts';
import { MEMORY_CATEGORIES } from './types';

describe('validateMessage', () => {
  it('trims and accepts normal text', () => {
    expect(validateMessage('  hello J  ')).toBe('hello J');
  });
  it('rejects empty, non-text and too-long input', () => {
    expect(() => validateMessage('   ')).toThrow();
    expect(() => validateMessage(42)).toThrow();
    expect(() => validateMessage('a'.repeat(MAX_MESSAGE_CHARS + 1))).toThrow();
  });
});

describe('makeTitle', () => {
  it('keeps short messages as they are', () => {
    expect(makeTitle('Aaj ka plan')).toBe('Aaj ka plan');
  });
  it('shortens long messages to one line', () => {
    const title = makeTitle(`line one\n${'x'.repeat(100)}`);
    expect(title.length).toBe(60);
    expect(title.endsWith('...')).toBe(true);
    expect(title).not.toContain('\n');
  });
});

describe('trimHistory', () => {
  const turns = [
    { role: 'user' as const, content: 'a'.repeat(50) },
    { role: 'assistant' as const, content: 'b'.repeat(50) },
    { role: 'user' as const, content: 'c'.repeat(50) },
  ];
  it('keeps the newest turns within budget', () => {
    expect(trimHistory(turns, 120).map((t) => t.content[0])).toEqual(['b', 'c']);
  });
  it('always keeps the newest turn even if it is over budget', () => {
    expect(trimHistory(turns, 10)).toHaveLength(1);
  });
});

describe('mergeMemories', () => {
  it('removes duplicates and keeps the first list first', () => {
    const merged = mergeMemories(
      [{ id: '2', category: 'goals', content: 'Run a marathon' }],
      [
        { id: '1', category: 'personal', content: 'Lives in Pune' },
        { id: '2', category: 'goals', content: 'Run a marathon' },
      ],
    );
    expect(merged.map((m) => m.id)).toEqual(['2', '1']);
  });
});

describe('buildSystemPrompt', () => {
  const now = new Date('2026-12-13T10:00:00Z');

  it('includes saved memories, name, time zone offset and local date example', () => {
    const prompt = buildSystemPrompt({
      displayName: 'Aman',
      memories: [{ id: 'm1', category: 'dates', kind: 'fact', content: 'Sister birthday on 14 March' }],
      now,
      timeZone: 'Asia/Kolkata',
    });
    expect(prompt).toContain("The user's name is Aman.");
    expect(prompt).toContain('- (id: m1) [dates/fact] Sister birthday on 14 March');
    expect(prompt).toContain('UTC+05:30');
    expect(prompt).toContain('2026-12-13T09:00:00+05:30');
    expect(prompt).toContain('Never invent memories');
    expect(prompt).toContain('J is female');
    expect(prompt).toContain('warm, caring');
    expect(prompt).not.toContain('web_search');
  });

  it('says plainly when there are no memories or summaries', () => {
    const prompt = buildSystemPrompt({ memories: [], now, timeZone: 'Asia/Kolkata' });
    expect(prompt).toContain('(No saved memories yet.)');
    expect(prompt).toContain('(None yet.)');
    expect(prompt).toContain("You don't know the user's name yet.");
  });

  it('includes earlier conversation summaries', () => {
    const prompt = buildSystemPrompt({
      memories: [],
      summaries: [{ title: 'Trip plan', summary: 'Planning a Goa trip in January.', updated_at: '2026-12-01T10:00:00Z' }],
      currentSummary: 'User asked about budget.',
      now,
      timeZone: 'Asia/Kolkata',
    });
    expect(prompt).toContain('"Trip plan" (2026-12-01): Planning a Goa trip in January.');
    expect(prompt).toContain('Summary of the earlier part of this conversation: User asked about budget.');
  });

  it('respects memory and action permissions', () => {
    const prompt = buildSystemPrompt({ memories: [], now, timeZone: 'UTC', memoryMode: 'off', actionsEnabled: false, documentsEnabled: false });
    expect(prompt).toContain('turned memory saving off');
    expect(prompt).toContain('turned off assistant actions');
    expect(prompt).not.toContain('search_knowledge');
    expect(prompt).not.toContain('call save_memory');
  });

  it('asks for approval wording in ask mode', () => {
    const prompt = buildSystemPrompt({ memories: [], now, timeZone: 'UTC', memoryMode: 'ask' });
    expect(prompt).toContain('waits for the user to approve');
  });
});

describe('memory categories', () => {
  it('match the categories allowed by the database', () => {
    expect([...MEMORY_CATEGORIES]).toEqual([
      'personal', 'preference', 'work', 'people', 'goals',
      'routine', 'dates', 'decisions', 'commitments', 'other',
    ]);
  });
});
