import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ACCEPTED_FILES } from '../lib/extract';
import { formatBytes, formatDateTime } from '../lib/format';
import { deleteDocument, downloadUrl, listDocuments, searchKnowledge, uploadDocument, type KnowledgeHit } from '../lib/knowledge';
import { deleteNote, listNotes, saveNote } from '../lib/planner';
import type { DocumentRecord, Note } from '../lib/types';
import { Icon } from './Icon';
import { Button, Card, Empty, ErrorNote, InfoNote, inputClass, Loading, Page } from './ui';

type Tab = 'files' | 'notes' | 'search';

export function KnowledgeView({ userId }: { userId: string }) {
  const [tab, setTab] = useState<Tab>('files');

  return (
    <Page
      title="Files & knowledge"
      subtitle="PDF, Word, Excel, images aur notes upload karo. J inhe padh kar aapke sawaalon ka jawab de sakti hai aur source batati hai."
    >
      <div className="flex gap-1 rounded-xl bg-navy-900 p-1">
        {(['files', 'notes', 'search'] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`flex-1 rounded-lg px-3 py-2 text-sm transition ${tab === t ? 'bg-navy-700 text-white' : 'text-lavender-200/60 hover:text-white'}`}
          >
            {t === 'files' ? 'Files' : t === 'notes' ? 'Notes' : 'Search'}
          </button>
        ))}
      </div>
      {tab === 'files' && <FilesTab userId={userId} />}
      {tab === 'notes' && <NotesTab />}
      {tab === 'search' && <SearchTab />}
    </Page>
  );
}

function FilesTab({ userId }: { userId: string }) {
  const [docs, setDocs] = useState<DocumentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  async function refresh() {
    try {
      setDocs(await listDocuments());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Files load nahi hui.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    setError('');
    const failures: string[] = [];
    const list = Array.from(files);
    for (let i = 0; i < list.length; i++) {
      setProgress(`Processing ${list[i].name} (${i + 1}/${list.length})…`);
      try {
        await uploadDocument(userId, list[i]);
      } catch (e) {
        failures.push(`${list[i].name}: ${e instanceof Error ? e.message : 'failed'}`);
      }
      await refresh();
    }
    setProgress('');
    if (failures.length) setError(failures.join('\n'));
    if (inputRef.current) inputRef.current.value = '';
  }

  async function onDelete(doc: DocumentRecord) {
    if (!confirm(`"${doc.name}" delete karni hai? J ise phir nahi padh payegi.`)) return;
    try {
      await deleteDocument(doc);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete nahi hua.');
    }
  }

  async function onDownload(doc: DocumentRecord) {
    try {
      window.open(await downloadUrl(doc), '_blank', 'noopener');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Download nahi hua.');
    }
  }

  return (
    <>
      <Card>
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-lavender-400/30 px-4 py-8 text-center transition hover:border-lavender-400/60">
          <Icon name="upload" className="h-7 w-7 text-lavender-300" />
          <span className="text-sm font-medium">Files choose karo</span>
          <span className="text-xs text-lavender-200/50">PDF, Word (.docx), Excel/CSV, text, images · max 20 MB (images 4 MB)</span>
          <input ref={inputRef} type="file" multiple accept={ACCEPTED_FILES} className="hidden" disabled={Boolean(progress)} onChange={(e) => void onFiles(e.target.files)} />
        </label>
        {progress && <p className="mt-3 text-center text-sm text-lavender-300">{progress}</p>}
      </Card>

      {error && <p className="whitespace-pre-wrap rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

      {loading ? (
        <Loading />
      ) : docs.length === 0 ? (
        <Empty>Abhi koi file upload nahi hui.</Empty>
      ) : (
        <ul className="space-y-2">
          {docs.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-2xl border border-white/5 bg-navy-900 p-4">
              <Icon name="file" className="h-6 w-6 shrink-0 text-lavender-300" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{d.name}</p>
                <p className="text-xs text-lavender-200/50">
                  {formatBytes(d.size_bytes)} · {formatDateTime(d.created_at)} ·{' '}
                  {d.status === 'ready' ? (
                    <span className="text-emerald-300">Ready{d.truncated ? ' (sirf shuru ka hissa padha gaya — file bahut badi hai)' : ''}</span>
                  ) : d.status === 'processing' ? (
                    <span className="text-lavender-300">Processing…</span>
                  ) : (
                    <span className="text-red-300">Failed: {d.error ?? 'unknown error'}</span>
                  )}
                </p>
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" className="px-2.5 py-1.5 text-xs" onClick={() => void onDownload(d)}>
                  Open
                </Button>
                <Button variant="ghost" className="px-2.5 py-1.5 text-xs hover:text-red-300" onClick={() => void onDelete(d)}>
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function NotesTab() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<{ id?: string; title: string; content: string }>({ title: '', content: '' });
  const [saving, setSaving] = useState(false);

  async function refresh() {
    try {
      setNotes(await listNotes());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Notes load nahi hue.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function onSave(e: FormEvent) {
    e.preventDefault();
    if (!draft.content.trim()) return;
    setSaving(true);
    setError('');
    try {
      await saveNote({ ...draft, title: draft.title.trim(), content: draft.content.trim() });
      setDraft({ title: '', content: '' });
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save nahi hua.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Card title={draft.id ? 'Edit note' : 'New note'}>
        <form onSubmit={onSave} className="space-y-2">
          <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={200} placeholder="Title (optional)" className={inputClass} />
          <textarea
            value={draft.content}
            onChange={(e) => setDraft({ ...draft, content: e.target.value })}
            maxLength={20000}
            rows={4}
            placeholder="Note likho…"
            className={`${inputClass} resize-y`}
          />
          <div className="flex justify-end gap-2">
            {draft.id && (
              <Button variant="ghost" onClick={() => setDraft({ title: '', content: '' })}>
                Cancel
              </Button>
            )}
            <Button type="submit" variant="primary" disabled={saving || !draft.content.trim()}>
              Save note
            </Button>
          </div>
        </form>
      </Card>
      <ErrorNote>{error}</ErrorNote>
      {loading ? (
        <Loading />
      ) : notes.length === 0 ? (
        <Empty>Abhi koi note nahi hai. J se bhi bol sakte ho: "ye note kar lo…"</Empty>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {notes.map((n) => (
            <li key={n.id} className="flex flex-col rounded-2xl border border-white/5 bg-navy-900 p-4">
              {n.title && <p className="font-medium">{n.title}</p>}
              <p className="mt-1 line-clamp-5 whitespace-pre-wrap text-sm text-white/85">{n.content}</p>
              <div className="mt-auto flex items-center gap-1 pt-3">
                <span className="mr-auto text-xs text-lavender-200/40">{formatDateTime(n.updated_at)}</span>
                <Button variant="ghost" className="px-2.5 py-1 text-xs" onClick={() => setDraft({ id: n.id, title: n.title, content: n.content })}>
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  className="px-2.5 py-1 text-xs hover:text-red-300"
                  onClick={async () => {
                    if (!confirm('Ye note delete karna hai?')) return;
                    try {
                      await deleteNote(n.id);
                      await refresh();
                    } catch (e) {
                      setError(e instanceof Error ? e.message : 'Delete nahi hua.');
                    }
                  }}
                >
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function SearchTab() {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<KnowledgeHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setError('');
    try {
      setHits(await searchKnowledge(query.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Search nahi ho paya.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form onSubmit={run} className="flex gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Files aur notes mein dhoondo" className={inputClass} />
        <Button type="submit" variant="primary" disabled={busy || !query.trim()}>
          Search
        </Button>
      </form>
      <InfoNote>Tip: chat mein seedha poocho — "meri rent agreement mein notice period kitna hai?" — J yahi search karke source ke saath jawab degi.</InfoNote>
      <ErrorNote>{error}</ErrorNote>
      {hits && hits.length === 0 && <Empty>Kuch nahi mila.</Empty>}
      {hits && hits.length > 0 && (
        <ul className="space-y-2">
          {hits.map((h, i) => (
            <li key={`${h.source_id}-${i}`} className="rounded-2xl border border-white/5 bg-navy-900 p-4">
              <p className="text-xs text-lavender-300">
                {h.source_type === 'note' ? 'Note' : 'File'} · {h.source_name}
              </p>
              <p className="mt-1 line-clamp-6 whitespace-pre-wrap text-sm text-white/85">{h.content}</p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
