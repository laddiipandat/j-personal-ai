import { useState, type FormEvent } from 'react';
import { searchMessages } from '../lib/api';
import { formatDateTime } from '../lib/format';
import type { MessageHit } from '../lib/types';
import { Button, Empty, ErrorNote, inputClass, Page } from './ui';

/** Full-text search across every message in every conversation. */
export function SearchView({ onOpen }: { onOpen: (conversationId: string) => void }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MessageHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setBusy(true);
    setError('');
    try {
      setResults(await searchMessages(q));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search nahi ho paya.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title="Search chats" subtitle="Purani saari baatcheet mein dhoondo — kisi bhi shabd ya topic se.">
      <form onSubmit={run} className="flex gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Jaise: trip, birthday, project" className={inputClass} />
        <Button type="submit" variant="primary" disabled={busy || !query.trim()}>
          Search
        </Button>
      </form>
      <ErrorNote>{error}</ErrorNote>
      {results && results.length === 0 && <Empty>Kuch nahi mila.</Empty>}
      {results && results.length > 0 && (
        <ul className="space-y-2">
          {results.map((r) => (
            <li key={r.message_id}>
              <button onClick={() => onOpen(r.conversation_id)} className="w-full rounded-2xl border border-white/5 bg-navy-900 p-4 text-left transition hover:border-lavender-400/40">
                <p className="text-xs text-lavender-200/50">
                  {r.conversation_title} · {r.role === 'user' ? 'You' : 'J'} · {formatDateTime(r.created_at)}
                </p>
                <p className="mt-1 line-clamp-3 text-sm">{r.content}</p>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
