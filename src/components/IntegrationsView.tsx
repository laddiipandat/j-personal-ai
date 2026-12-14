import { useEffect, useState } from 'react';
import { listActionLogs, listActionRequests, updateSettings } from '../lib/api';
import { formatDateTime } from '../lib/format';
import type { ActionLog, ActionRequest, MemoryMode, UserSettings } from '../lib/types';
import { ApprovalsTray } from './ApprovalsTray';
import { Card, Empty, ErrorNote, Page, Toggle } from './ui';

const ACTION_LABELS: Record<string, string> = {
  save_memory: 'Memory saved',
  update_memory: 'Memory updated',
  delete_memory: 'Delete memory',
  create_reminder: 'Reminder created',
  confirm_reminder: 'Reminder marked done',
  snooze_reminder: 'Reminder snoozed',
  cancel_reminder: 'Reminder cancelled',
  create_task: 'Task created',
  complete_task: 'Task completed',
  reopen_task: 'Task reopened',
  delete_task: 'Delete task',
  create_event: 'Event created',
  delete_event: 'Delete event',
  save_note: 'Note saved',
  update_note: 'Note updated',
  delete_note: 'Delete note',
  delete_document: 'File deleted',
  delete_all_data: 'All data deleted',
};

const STATUS_STYLE: Record<string, string> = {
  succeeded: 'text-emerald-300',
  approved: 'text-emerald-300',
  requested: 'text-lavender-300',
  pending: 'text-lavender-300',
  rejected: 'text-lavender-200/50',
  failed: 'text-red-300',
};

const FUTURE_INTEGRATIONS = [
  { name: 'Email (Gmail / Outlook)', note: 'Emails padhna aur approval ke baad bhejna — abhi available nahi. J abhi chat mein email draft likh sakti hai.' },
  { name: 'Google Calendar', note: 'Abhi available nahi. J ka apna calendar app ke andar kaam karta hai.' },
  { name: 'WhatsApp', note: 'Abhi available nahi. J message draft kar sakti hai jise aap khud copy karke bhej sakte ho.' },
  { name: 'Web search', note: 'Abhi available nahi. Free AI plan mein J internet par search nahi kar sakti.' },
];

interface Props {
  userId: string;
  settings: UserSettings;
  onSettingsChange: (settings: UserSettings) => void;
  approvalsKey: number;
  onApprovalsChange: () => void;
}

export function IntegrationsView({ userId, settings, onSettingsChange, approvalsKey, onApprovalsChange }: Props) {
  const [requests, setRequests] = useState<ActionRequest[]>([]);
  const [logs, setLogs] = useState<ActionLog[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([listActionRequests(), listActionLogs()])
      .then(([r, l]) => {
        setRequests(r.filter((x) => x.status !== 'pending'));
        setLogs(l);
      })
      .catch((e: Error) => setError(e.message));
  }, [approvalsKey]);

  async function change(patch: Partial<UserSettings>) {
    const next = { ...settings, ...patch };
    onSettingsChange(next);
    try {
      await updateSettings(userId, patch);
      setError('');
    } catch (e) {
      onSettingsChange(settings);
      setError(e instanceof Error ? e.message : 'Setting save nahi hui.');
    }
  }

  return (
    <Page title="Integrations & actions" subtitle="J kya kar sakti hai, kya aapki approval ke bina nahi karegi, aur usne ab tak kya kiya.">
      <ErrorNote>{error}</ErrorNote>
      <ApprovalsTray refreshKey={approvalsKey} onChange={onApprovalsChange} />

      <Card title="Permissions">
        <div className="space-y-3">
          <label className="block">
            <span className="block text-sm">Memory</span>
            <span className="mt-0.5 block text-xs text-lavender-200/50">J chat se kaunsi baatein yaad rakh sakti hai</span>
            <select
              value={settings.memory_mode}
              onChange={(e) => void change({ memory_mode: e.target.value as MemoryMode })}
              className="mt-2 w-full rounded-xl border border-white/10 bg-navy-950/60 px-3 py-2.5 text-sm outline-none"
            >
              <option value="ask">Har nayi memory se pehle mujhse poochho (recommended)</option>
              <option value="auto">Normal baatein apne aap save karo, sensitive se pehle poochho</option>
              <option value="off">Chat se kuch bhi save mat karo</option>
            </select>
          </label>
          <Toggle
            checked={settings.assistant_actions}
            onChange={(v) => void change({ assistant_actions: v })}
            label="Assistant actions"
            hint="J reminders, tasks, calendar events aur notes bana sake. Delete/cancel hamesha aapki approval se hi hoga."
          />
          <Toggle
            checked={settings.use_documents}
            onChange={(v) => void change({ use_documents: v })}
            label="Use my files and notes in chat"
            hint="J aapki uploaded files aur notes search karke jawab de sake."
          />
        </div>
      </Card>

      <Card title="Connected apps">
        <ul className="space-y-3">
          {FUTURE_INTEGRATIONS.map((i) => (
            <li key={i.name} className="flex items-start gap-3">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-lavender-200/20" />
              <div>
                <p className="text-sm">
                  {i.name} <span className="ml-1 rounded-full bg-white/5 px-2 py-0.5 text-xs text-lavender-200/50">Not available yet</span>
                </p>
                <p className="mt-0.5 text-xs text-lavender-200/50">{i.note}</p>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Approval history">
        {requests.length === 0 ? (
          <Empty>Abhi tak koi approval request nahi.</Empty>
        ) : (
          <ul className="space-y-2">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap gap-x-3 text-sm">
                <span className="min-w-0 flex-1">{r.summary}</span>
                <span className={`text-xs ${STATUS_STYLE[r.status] ?? ''}`}>
                  {r.status}
                  {r.result ? ` — ${r.result}` : ''}
                </span>
                <span className="w-full text-xs text-lavender-200/40">{formatDateTime(r.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Activity log">
        {logs.length === 0 ? (
          <Empty>Abhi tak koi activity nahi.</Empty>
        ) : (
          <ul className="divide-y divide-white/5">
            {logs.map((l) => (
              <li key={l.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1">{ACTION_LABELS[l.action] ?? l.action}</span>
                <span className={`text-xs ${STATUS_STYLE[l.status] ?? ''}`}>{l.status}</span>
                <span className="w-28 shrink-0 text-right text-xs text-lavender-200/40">{formatDateTime(l.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Page>
  );
}
