import { useEffect, useState } from 'react';
import { expandOccurrences } from '../../supabase/functions/_shared/time.ts';
import { endOfDay, formatDateTime, formatTime, greeting, startOfDay } from '../lib/format';
import { listEvents, listReminders, listTasks } from '../lib/planner';
import type { CalendarEvent, Reminder, Task } from '../lib/types';
import { Icon } from './Icon';
import type { View } from './Sidebar';
import { ApprovalsTray } from './ApprovalsTray';
import { Button, Card, Empty, ErrorNote, Loading, Page } from './ui';

interface Props {
  displayName: string;
  onView: (view: View) => void;
  onAsk: (prompt: string) => void;
  refreshKey: number;
  approvalsKey: number;
  onApprovalsChange: () => void;
}

interface Occurrence {
  event: CalendarEvent;
  at: Date;
}

export function HomeView({ displayName, onView, onAsk, refreshKey, approvalsKey, onApprovalsChange }: Props) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [events, setEvents] = useState<Occurrence[]>([]);

  useEffect(() => {
    const now = new Date();
    const from = startOfDay(now);
    const to = endOfDay(now);
    Promise.all([listReminders(), listTasks(), listEvents(from, to)])
      .then(([r, t, e]) => {
        setReminders(r.filter((x) => new Date(x.remind_at) <= to).slice(0, 8));
        setTasks(t.filter((x) => x.status === 'open').slice(0, 8));
        setEvents(
          e
            .flatMap((event) => expandOccurrences(new Date(event.starts_at), event.recurrence, from, to, 5).map((at) => ({ event, at })))
            .sort((a, b) => a.at.getTime() - b.at.getTime()),
        );
        setError('');
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [refreshKey]);

  const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <Page title={`${greeting()}${displayName ? `, ${displayName}` : ''}`} subtitle={today}>
      <div className="grid gap-3 sm:grid-cols-3">
        <button
          onClick={() => onAsk('Mera aaj ka daily briefing do: aaj ke reminders, tasks aur calendar events dekh kar ek chhota sa plan batao.')}
          className="j-grad glow rounded-3xl p-5 text-left transition hover:-translate-y-0.5"
        >
          <Icon name="home" />
          <p className="mt-3 font-semibold">Daily briefing</p>
          <p className="text-sm opacity-80">J aaj ka plan batayegi</p>
        </button>
        <button onClick={() => onView('chat')} className="glass soft-shadow rounded-3xl border border-white/10 p-5 text-left transition hover:-translate-y-0.5 hover:border-lavender-400/50">
          <Icon name="chat" className="h-5 w-5 text-lavender-300" />
          <p className="mt-3 font-semibold">Chat with J</p>
          <p className="text-sm text-lavender-200/60">Likh kar baat karo</p>
        </button>
        <button onClick={() => onView('voice')} className="glass soft-shadow rounded-3xl border border-white/10 p-5 text-left transition hover:-translate-y-0.5 hover:border-lavender-400/50">
          <Icon name="voice" className="h-5 w-5 text-lavender-300" />
          <p className="mt-3 font-semibold">Talk to J</p>
          <p className="text-sm text-lavender-200/60">Bol kar baat karo</p>
        </button>
      </div>

      <ApprovalsTray refreshKey={approvalsKey} onChange={onApprovalsChange} />
      <ErrorNote>{error}</ErrorNote>

      {loading ? (
        <Loading />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <Card title="Today's calendar">
            {events.length === 0 ? (
              <Empty>Aaj koi event nahi hai.</Empty>
            ) : (
              <ul className="space-y-2">
                {events.map(({ event, at }) => (
                  <li key={`${event.id}-${at.getTime()}`} className="flex gap-3 text-sm">
                    <span className="w-16 shrink-0 text-lavender-300">{formatTime(at)}</span>
                    <span className="min-w-0">
                      {event.title}
                      {event.location && <span className="block text-xs text-lavender-200/50">{event.location}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <Button variant="ghost" className="mt-2 -ml-2" onClick={() => onView('calendar')}>
              Open calendar →
            </Button>
          </Card>

          <Card title="Reminders (today & overdue)">
            {reminders.length === 0 ? (
              <Empty>Aaj koi reminder nahi hai.</Empty>
            ) : (
              <ul className="space-y-2">
                {reminders.map((r) => (
                  <li key={r.id} className="flex gap-3 text-sm">
                    <Icon name="bell" className="mt-0.5 h-4 w-4 shrink-0 text-lavender-300" />
                    <span className="min-w-0 flex-1">{r.title}</span>
                    <span className="shrink-0 text-xs text-lavender-200/50">{formatDateTime(r.remind_at)}</span>
                  </li>
                ))}
              </ul>
            )}
            <Button variant="ghost" className="mt-2 -ml-2" onClick={() => onView('planner')}>
              All reminders →
            </Button>
          </Card>

          <Card title="Open tasks" className="md:col-span-2">
            {tasks.length === 0 ? (
              <Empty>Koi open task nahi hai.</Empty>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {tasks.map((t) => (
                  <li key={t.id} className="flex gap-2 text-sm">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${t.priority === 1 ? 'bg-red-400' : t.priority === 3 ? 'bg-lavender-200/30' : 'bg-lavender-400'}`} />
                    <span className="min-w-0 flex-1">{t.title}</span>
                    {t.due_at && <span className="shrink-0 text-xs text-lavender-200/50">{formatDateTime(t.due_at)}</span>}
                  </li>
                ))}
              </ul>
            )}
            <Button variant="ghost" className="mt-2 -ml-2" onClick={() => onView('planner')}>
              All tasks →
            </Button>
          </Card>
        </div>
      )}
    </Page>
  );
}
