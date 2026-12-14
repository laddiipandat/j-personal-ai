import { useCallback, useEffect, useState } from 'react';
import { formatDateTime } from '../lib/format';
import { confirmReminder, listDueReminders, scheduleNextIfRepeating, snoozeReminder } from '../lib/planner';
import type { Reminder } from '../lib/types';
import { Icon } from './Icon';

/**
 * In-app alert for reminders whose time has come. Works even without push notifications,
 * while the app is open. A reminder is only marked done when the user taps "Done".
 */
export function DueReminders({ onChange }: { onChange?: () => void }) {
  const [due, setDue] = useState<Reminder[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const check = useCallback(async () => {
    try {
      setDue(await listDueReminders());
    } catch {
      // network hiccup; try again on the next tick
    }
  }, []);

  useEffect(() => {
    void check();
    const timer = setInterval(() => void check(), 30_000);
    const onVisible = () => document.visibilityState === 'visible' && void check();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [check]);

  async function act(reminder: Reminder, action: 'done' | 'snooze') {
    setBusy(reminder.id);
    try {
      if (action === 'done') {
        await confirmReminder(reminder);
        await scheduleNextIfRepeating(reminder);
      } else {
        await snoozeReminder(reminder.id, 10);
      }
      await check();
      onChange?.();
    } finally {
      setBusy(null);
    }
  }

  if (due.length === 0) return null;

  return (
    <div className="space-y-1.5 border-b border-lavender-400/20 bg-lavender-400/10 px-4 py-2.5">
      {due.map((r) => (
        <div key={r.id} className="mx-auto flex w-full max-w-4xl flex-wrap items-center gap-2">
          <Icon name="bell" className="h-4 w-4 shrink-0 text-lavender-300" />
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-medium">{r.title}</span>
            <span className="ml-2 text-xs text-lavender-200/60">{formatDateTime(r.remind_at)}</span>
          </p>
          <button
            disabled={busy === r.id}
            onClick={() => void act(r, 'snooze')}
            className="rounded-lg px-2.5 py-1 text-xs text-lavender-200 hover:bg-navy-800 disabled:opacity-40"
          >
            Snooze 10 min
          </button>
          <button
            disabled={busy === r.id}
            onClick={() => void act(r, 'done')}
            className="rounded-lg bg-lavender-400 px-2.5 py-1 text-xs font-semibold text-navy-950 disabled:opacity-40"
          >
            Done
          </button>
        </div>
      ))}
    </div>
  );
}
