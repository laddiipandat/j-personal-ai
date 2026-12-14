import { describe, expect, it } from 'vitest';
import { chunkText } from '../../supabase/functions/_shared/chunk.ts';
import { isApprovalTool } from '../../supabase/functions/_shared/events.ts';
import { pickReasoningEffort, pickTimeoutMs } from '../../supabase/functions/_shared/ai.ts';

describe('pickTimeoutMs', () => {
  it('defaults to 60 s', () => {
    expect(pickTimeoutMs(undefined)).toBe(60_000);
    expect(pickTimeoutMs('abc')).toBe(60_000);
    expect(pickTimeoutMs('0')).toBe(60_000);
  });
  it('accepts a longer wait for local models, capped below the Supabase limit', () => {
    expect(pickTimeoutMs('120')).toBe(120_000);
    expect(pickTimeoutMs('999')).toBe(140_000);
  });
});

describe('pickReasoningEffort', () => {
  const gemini = 'https://generativelanguage.googleapis.com/v1beta/openai';
  it('uses low thinking for Gemini by default (faster replies)', () => {
    expect(pickReasoningEffort(gemini, undefined)).toBe('low');
  });
  it('sends nothing for other providers unless configured', () => {
    expect(pickReasoningEffort('https://api.groq.com/openai/v1', undefined)).toBeUndefined();
    expect(pickReasoningEffort('https://api.groq.com/openai/v1', 'medium')).toBe('medium');
  });
  it('can be turned off', () => {
    expect(pickReasoningEffort(gemini, 'off')).toBeUndefined();
  });
});

describe('chunkText', () => {
  it('keeps short text as one chunk', () => {
    expect(chunkText('Hello  world\r\n\r\n\r\n\r\nBye')).toEqual({ chunks: ['Hello world\n\nBye'], truncated: false });
  });

  it('returns nothing for empty text', () => {
    expect(chunkText('   ').chunks).toEqual([]);
  });

  it('splits long text into overlapping chunks within the size limit', () => {
    const words = Array.from({ length: 2000 }, (_, i) => `word${i}`).join(' ');
    const { chunks, truncated } = chunkText(words, 1000, 100);
    expect(truncated).toBe(false);
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.length).toBeLessThanOrEqual(1000);
    // every word appears somewhere
    expect(chunks.join(' ')).toContain('word1999');
    // chunks break on word boundaries
    expect(chunks[0].endsWith('word') || /word\d+$/.test(chunks[0])).toBe(true);
  });

  it('reports truncation when there are too many chunks', () => {
    const { chunks, truncated } = chunkText('x '.repeat(5000), 100, 10, 3);
    expect(chunks).toHaveLength(3);
    expect(truncated).toBe(true);
  });
});

describe('approval tools', () => {
  it('requires approval for deletes and cancels only', () => {
    expect(isApprovalTool('delete_memory')).toBe(true);
    expect(isApprovalTool('cancel_reminder')).toBe(true);
    expect(isApprovalTool('create_reminder')).toBe(false);
    expect(isApprovalTool('save_memory')).toBe(false);
  });
});
