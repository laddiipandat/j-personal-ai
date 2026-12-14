import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { addMemory, deleteMemory, listMemories, updateMemory } from '../lib/api';
import { formatDate } from '../lib/format';
import {
  MEMORY_CATEGORIES,
  MEMORY_CATEGORY_LABELS,
  MEMORY_KIND_LABELS,
  MEMORY_KINDS,
  type Memory,
  type MemoryCategory,
  type MemoryKind,
} from '../lib/types';
import { ApprovalsTray } from './ApprovalsTray';
import { Button, Card, Empty, ErrorNote, inputClass, Loading, Page } from './ui';

const selectClass = 'rounded-xl border border-white/10 bg-navy-950/60 px-3 py-2.5 text-sm outline-none focus:border-lavender-400/60';

function CategorySelect({ value, onChange }: { value: MemoryCategory; onChange: (c: MemoryCategory) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as MemoryCategory)} className={selectClass}>
      {MEMORY_CATEGORIES.map((c) => (
        <option key={c} value={c}>
          {MEMORY_CATEGORY_LABELS[c]}
        </option>
      ))}
    </select>
  );
}

function KindSelect({ value, onChange }: { value: MemoryKind; onChange: (k: MemoryKind) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as MemoryKind)} className={selectClass}>
      {MEMORY_KINDS.map((k) => (
        <option key={k} value={k}>
          {MEMORY_KIND_LABELS[k]}
        </option>
      ))}
    </select>
  );
}

export function MemoryView({ approvalsKey, onApprovalsChange }: { approvalsKey: number; onApprovalsChange: () => void }) {
  const [memories, setMemories] = useState<Memory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<MemoryCategory | 'all'>('all');
  const [draft, setDraft] = useState({ content: '', category: 'personal' as MemoryCategory, kind: 'fact' as MemoryKind, sensitive: false });
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<Memory | null>(null);

  async function refresh() {
    try {
      setMemories(await listMemories());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Memories load nahi hui.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [approvalsKey]);

  const active = useMemo(() => {
    const q = query.trim().toLowerCase();
    return memories.filter(
      (m) =>
        m.status === 'active' &&
        (filter === 'all' || m.category === filter) &&
        (!q || m.content.toLowerCase().includes(q) || MEMORY_CATEGORY_LABELS[m.category]?.toLowerCase().includes(q)),
    );
  }, [memories, query, filter]);

  async function run(action: () => Promise<void>) {
    setSaving(true);
    setError('');
    try {
      await action();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save nahi hua.');
    } finally {
      setSaving(false);
    }
  }

  function onAdd(e: FormEvent) {
    e.preventDefault();
    const content = draft.content.trim();
    if (!content) return;
    void run(async () => {
      await addMemory({ ...draft, content });
      setDraft((d) => ({ ...d, content: '', sensitive: false }));
    });
  }

  function saveEdit() {
    if (!editing || !editing.content.trim()) return;
    const m = editing;
    void run(async () => {
      await updateMemory(m.id, { content: m.content.trim(), category: m.category, kind: m.kind, sensitive: m.sensitive });
      setEditing(null);
    });
  }

  return (
    <Page
      title="Memory"
      subtitle="J sirf wahi yaad rakhti hai jo aap save karte ho ya approve karte ho. Har baatchit mein J inhe dhyan mein rakhti hai."
    >
      <ApprovalsTray refreshKey={approvalsKey} onChange={() => { onApprovalsChange(); void refresh(); }} />

      <Card title="Add a memory">
        <form onSubmit={onAdd} className="space-y-3">
          <textarea
            value={draft.content}
            onChange={(e) => setDraft({ ...draft, content: e.target.value })}
            maxLength={1000}
            rows={2}
            placeholder="Jaise: Meri behen Riya ka birthday 14 March ko hai"
            className={`${inputClass} resize-none`}
          />
          <div className="flex flex-wrap items-center gap-2">
            <CategorySelect value={draft.category} onChange={(category) => setDraft({ ...draft, category })} />
            <KindSelect value={draft.kind} onChange={(kind) => setDraft({ ...draft, kind })} />
            <label className="flex items-center gap-2 text-sm text-lavender-200/80">
              <input type="checkbox" checked={draft.sensitive} onChange={(e) => setDraft({ ...draft, sensitive: e.target.checked })} className="h-4 w-4 accent-lavender-400" />
              Sensitive
            </label>
            <Button type="submit" variant="primary" className="ml-auto" disabled={saving || !draft.content.trim()}>
              Save memory
            </Button>
          </div>
          <p className="text-xs text-lavender-200/40">Passwords, OTP, bank/card details yahan kabhi save mat karo.</p>
        </form>
      </Card>

      <ErrorNote>{error}</ErrorNote>

      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-sm font-medium text-lavender-200/70">Saved ({memories.filter((m) => m.status === 'active').length})</h2>
        <select value={filter} onChange={(e) => setFilter(e.target.value as MemoryCategory | 'all')} className={selectClass}>
          <option value="all">All categories</option>
          {MEMORY_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {MEMORY_CATEGORY_LABELS[c]}
            </option>
          ))}
        </select>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search memories" className={`${inputClass} w-full sm:w-56`} />
      </div>

      {loading ? (
        <Loading />
      ) : active.length === 0 ? (
        <Empty>{query || filter !== 'all' ? 'Kuch nahi mila.' : 'Abhi tak koi memory save nahi hui.'}</Empty>
      ) : (
        <ul className="space-y-2">
          {active.map((m) => {
            const expired = m.expires_at && new Date(m.expires_at) < new Date();
            return (
              <li key={m.id} className="rounded-2xl border border-white/5 bg-navy-900 p-4">
                {editing?.id === m.id ? (
                  <div className="space-y-3">
                    <textarea
                      value={editing.content}
                      onChange={(e) => setEditing({ ...editing, content: e.target.value })}
                      maxLength={1000}
                      rows={2}
                      className={`${inputClass} resize-none`}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <CategorySelect value={editing.category} onChange={(category) => setEditing({ ...editing, category })} />
                      <KindSelect value={editing.kind} onChange={(kind) => setEditing({ ...editing, kind })} />
                      <label className="flex items-center gap-2 text-sm text-lavender-200/80">
                        <input type="checkbox" checked={editing.sensitive} onChange={(e) => setEditing({ ...editing, sensitive: e.target.checked })} className="h-4 w-4 accent-lavender-400" />
                        Sensitive
                      </label>
                      <Button variant="ghost" className="ml-auto" onClick={() => setEditing(null)}>
                        Cancel
                      </Button>
                      <Button variant="primary" onClick={saveEdit} disabled={saving || !editing.content.trim()}>
                        Save
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap gap-1.5 text-xs">
                        <span className="rounded-full bg-lavender-400/10 px-2.5 py-0.5 text-lavender-300">{MEMORY_CATEGORY_LABELS[m.category] ?? m.category}</span>
                        <span className="rounded-full bg-white/5 px-2.5 py-0.5 text-lavender-200/70">{MEMORY_KIND_LABELS[m.kind] ?? m.kind}</span>
                        {m.sensitive && <span className="rounded-full bg-amber-400/10 px-2.5 py-0.5 text-amber-300">Sensitive</span>}
                        {m.source === 'suggested' && <span className="rounded-full bg-white/5 px-2.5 py-0.5 text-lavender-200/50">From chat</span>}
                        {m.expires_at && (
                          <span className={`rounded-full px-2.5 py-0.5 ${expired ? 'bg-red-500/10 text-red-300' : 'bg-white/5 text-lavender-200/50'}`}>
                            {expired ? 'Expired' : `Until ${formatDate(m.expires_at)}`}
                          </span>
                        )}
                      </div>
                      <p className="mt-2 whitespace-pre-wrap break-words text-[15px]">{m.content}</p>
                    </div>
                    <div className="flex shrink-0 flex-col gap-1 sm:flex-row">
                      <Button variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => setEditing(m)}>
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        className="px-2.5 py-1.5 text-xs hover:text-red-300"
                        onClick={() => {
                          if (confirm('Ye memory delete karni hai?')) void run(() => deleteMemory(m.id));
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Page>
  );
}
