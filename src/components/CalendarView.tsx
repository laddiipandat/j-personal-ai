import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { expandOccurrences } from '../../supabase/functions/_shared/time.ts';
import { endOfDay, formatTime, fromLocalInput, sameDay, startOfDay, toLocalInput } from '../lib/format';
import { createEvent, deleteEvent, listEvents } from '../lib/planner';
import type { CalendarEvent } from '../lib/types';
import { Button, Card, Empty, ErrorNote, inputClass, Page } from './ui';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
type Recurrence = CalendarEvent['recurrence'];
const RECURRENCE_LABELS: Record<Recurrence, string> = { none: 'Once', weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' };

interface Occurrence {
  event: CalendarEvent;
  at: Date;
}

function monthGrid(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7; // Monday first
  const start = new Date(first.getFullYear(), first.getMonth(), 1 - offset);
  return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}

export function CalendarView({ refreshKey, onChange }: { refreshKey: number; onChange: () => void }) {
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selected, setSelected] = useState(() => startOfDay(new Date()));
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState({ title: '', start: '', end: '', location: '', recurrence: 'none' as Recurrence });

  const days = useMemo(() => monthGrid(month), [month]);
  const rangeFrom = days[0];
  const rangeTo = endOfDay(days[days.length - 1]);

  async function refresh() {
    try {
      setEvents(await listEvents(rangeFrom, rangeTo));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Calendar load nahi hua.');
    }
  }

  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, refreshKey]);

  useEffect(() => {
    const start = new Date(selected);
    start.setHours(10, 0, 0, 0);
    setDraft((d) => ({ ...d, start: toLocalInput(start), end: '' }));
  }, [selected]);

  const occurrences = useMemo<Occurrence[]>(
    () =>
      events
        .flatMap((event) => expandOccurrences(new Date(event.starts_at), event.recurrence, rangeFrom, rangeTo, 60).map((at) => ({ event, at })))
        .sort((a, b) => a.at.getTime() - b.at.getTime()),
    [events, rangeFrom, rangeTo],
  );

  const selectedItems = occurrences.filter((o) => sameDay(o.at, selected));

  async function onAdd(e: FormEvent) {
    e.preventDefault();
    const starts = fromLocalInput(draft.start);
    const ends = fromLocalInput(draft.end);
    if (!draft.title.trim() || !starts) return;
    if (ends && ends < starts) {
      setError('End time start ke baad hona chahiye.');
      return;
    }
    setBusy(true);
    try {
      await createEvent({
        title: draft.title.trim(),
        starts_at: starts,
        ends_at: ends,
        location: draft.location.trim() || null,
        description: null,
        recurrence: draft.recurrence,
      });
      setDraft((d) => ({ ...d, title: '', location: '', recurrence: 'none' }));
      await refresh();
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save nahi hua.');
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(event: CalendarEvent) {
    const what = event.recurrence === 'none' ? `"${event.title}"` : `"${event.title}" (saari repeats)`;
    if (!confirm(`${what} delete karna hai?`)) return;
    setBusy(true);
    try {
      await deleteEvent(event.id);
      await refresh();
      onChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete nahi hua.');
    } finally {
      setBusy(false);
    }
  }

  const today = new Date();

  return (
    <Page
      title="Calendar"
      subtitle="Meetings, birthdays aur zaroori dates. J se bhi bol sakte ho: 'Riya ka birthday 14 March ko calendar mein daal do'."
      actions={
        <div className="flex items-center gap-1">
          <Button variant="ghost" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Previous month">
            ‹
          </Button>
          <span className="w-36 text-center text-sm font-medium">{month.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</span>
          <Button variant="ghost" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Next month">
            ›
          </Button>
        </div>
      }
    >
      <ErrorNote>{error}</ErrorNote>
      <Card className="p-2 md:p-3">
        <div className="grid grid-cols-7 gap-1 text-center text-xs text-lavender-200/50">
          {WEEKDAYS.map((d) => (
            <div key={d} className="py-1">
              {d}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {days.map((day) => {
            const inMonth = day.getMonth() === month.getMonth();
            const items = occurrences.filter((o) => sameDay(o.at, day));
            const isSelected = sameDay(day, selected);
            return (
              <button
                key={day.toISOString()}
                onClick={() => setSelected(startOfDay(day))}
                className={`flex aspect-square flex-col items-center rounded-lg p-1 text-sm transition md:aspect-[4/3] ${
                  isSelected ? 'bg-lavender-400 text-navy-950' : inMonth ? 'hover:bg-navy-800' : 'text-lavender-200/25 hover:bg-navy-800/50'
                }`}
              >
                <span className={sameDay(day, today) && !isSelected ? 'font-bold text-lavender-300' : ''}>{day.getDate()}</span>
                {items.length > 0 && (
                  <span className="mt-auto flex gap-0.5">
                    {items.slice(0, 3).map((o) => (
                      <span key={`${o.event.id}-${o.at.getTime()}`} className={`h-1.5 w-1.5 rounded-full ${isSelected ? 'bg-navy-950' : 'bg-lavender-400'}`} />
                    ))}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card title={selected.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}>
          {selectedItems.length === 0 ? (
            <Empty>Is din koi event nahi.</Empty>
          ) : (
            <ul className="space-y-2">
              {selectedItems.map(({ event, at }) => (
                <li key={`${event.id}-${at.getTime()}`} className="flex items-start gap-3 rounded-xl bg-navy-950/40 p-3 text-sm">
                  <span className="w-16 shrink-0 text-lavender-300">{formatTime(at)}</span>
                  <div className="min-w-0 flex-1">
                    <p>{event.title}</p>
                    <p className="text-xs text-lavender-200/50">
                      {[event.location, event.recurrence !== 'none' ? RECURRENCE_LABELS[event.recurrence] : null].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <button disabled={busy} onClick={() => void onDelete(event)} className="text-xs text-lavender-200/40 hover:text-red-300" aria-label="Delete event">
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Add event">
          <form onSubmit={onAdd} className="space-y-2">
            <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={200} placeholder="Event ka naam" className={inputClass} />
            <label className="block text-xs text-lavender-200/60">
              Start
              <input type="datetime-local" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} className={`${inputClass} mt-1`} />
            </label>
            <label className="block text-xs text-lavender-200/60">
              End (optional)
              <input type="datetime-local" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} className={`${inputClass} mt-1`} />
            </label>
            <input value={draft.location} onChange={(e) => setDraft({ ...draft, location: e.target.value })} maxLength={200} placeholder="Location (optional)" className={inputClass} />
            <div className="flex gap-2">
              <select
                value={draft.recurrence}
                onChange={(e) => setDraft({ ...draft, recurrence: e.target.value as Recurrence })}
                className="flex-1 rounded-xl border border-white/10 bg-navy-950/60 px-3 text-sm outline-none"
              >
                {(Object.keys(RECURRENCE_LABELS) as Recurrence[]).map((r) => (
                  <option key={r} value={r}>
                    {RECURRENCE_LABELS[r]}
                  </option>
                ))}
              </select>
              <Button type="submit" variant="primary" disabled={busy || !draft.title.trim() || !draft.start}>
                Add
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </Page>
  );
}
