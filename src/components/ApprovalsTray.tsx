import { useCallback, useEffect, useState } from 'react';
import { decideAction, deleteMemory, listActionRequests, listPendingMemories, updateMemory } from '../lib/api';
import { MEMORY_CATEGORY_LABELS, type ActionRequest, type Memory } from '../lib/types';
import { Button, ErrorNote } from './ui';

/**
 * Things waiting for the user's decision: memories J wants to save, and
 * sensitive actions (deletes/cancels) J proposed. Reads live from the database.
 */
export function ApprovalsTray({ refreshKey, onChange, compact = false }: { refreshKey: number; onChange?: () => void; compact?: boolean }) {
  const [memories, setMemories] = useState<Memory[]>([]);
  const [requests, setRequests] = useState<ActionRequest[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [m, r] = await Promise.all([listPendingMemories(), listActionRequests('pending')]);
      setMemories(m);
      setRequests(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Approvals load nahi hue.');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  async function act(id: string, fn: () => Promise<unknown>) {
    setBusyId(id);
    setError('');
    try {
      await fn();
      await load();
      onChange?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kuch galat ho gaya.');
      await load();
    } finally {
      setBusyId(null);
    }
  }

  if (memories.length === 0 && requests.length === 0) return error ? <ErrorNote>{error}</ErrorNote> : null;

  return (
    <div className={`space-y-2 rounded-2xl border border-lavender-400/30 bg-lavender-400/5 p-3 ${compact ? '' : 'md:p-4'}`}>
      <p className="text-xs font-semibold uppercase tracking-wider text-lavender-300">Needs your approval</p>
      <ErrorNote>{error}</ErrorNote>

      {memories.map((m) => (
        <div key={m.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-navy-900 p-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-lavender-200/60">
              J wants to remember · {MEMORY_CATEGORY_LABELS[m.category] ?? m.category}
              {m.sensitive && <span className="ml-1 text-amber-300">· sensitive</span>}
            </p>
            <p className="mt-0.5 text-sm">{m.content}</p>
          </div>
          <div className="flex gap-1.5">
            <Button variant="ghost" disabled={busyId === m.id} onClick={() => void act(m.id, () => deleteMemory(m.id))}>
              Don't save
            </Button>
            <Button variant="primary" disabled={busyId === m.id} onClick={() => void act(m.id, () => updateMemory(m.id, { status: 'active' }))}>
              Remember
            </Button>
          </div>
        </div>
      ))}

      {requests.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-navy-900 p-3">
          <div className="min-w-0 flex-1">
            <p className="text-xs text-lavender-200/60">J is asking permission</p>
            <p className="mt-0.5 text-sm">{r.summary}</p>
          </div>
          <div className="flex gap-1.5">
            <Button variant="ghost" disabled={busyId === r.id} onClick={() => void act(r.id, () => decideAction(r.id, 'reject'))}>
              Reject
            </Button>
            <Button variant="danger" disabled={busyId === r.id} onClick={() => void act(r.id, () => decideAction(r.id, 'approve'))}>
              Approve
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
