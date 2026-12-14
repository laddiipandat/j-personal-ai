import { useEffect, useState, type FormEvent } from 'react';
import { formatDateTime, fromLocalInput, toLocalInput } from '../lib/format';
import {
  cancelReminder,
  confirmReminder,
  createReminder,
  createTask,
  deleteTask,
  listReminders,
  listTasks,
  scheduleNextIfRepeating,
  setTaskStatus,
} from '../lib/planner';
import type { Reminder, Repeat, Task } from '../lib/types';
import { Button, Card, Empty, ErrorNote, inputClass, Loading, Page } from './ui';

const REPEAT_LABELS: Record<Repeat, string> = { none: 'Once', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' };
const PRIORITY_LABELS: Record<number, string> = { 1: 'High', 2: 'Normal', 3: 'Low' };

export function PlannerView({ refreshKey, onChange }: { refreshKey: number; onChange: () => void }) {
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showDone, setShowDone] = useState(false);

  const [reminderDraft, setReminderDraft] = useState({ title: '', when: toLocalInput(new Date(Date.now() + 3_600_000)), repeat: 'none' as Repeat });
  const [taskDraft, setTaskDraft] = useState({ title: '', due: '', priority: 2 });

  async function refresh() {
    try {
      const [r, t] = await Promise.all([listReminders(), listTasks()]);
      setReminders(r);
      setTasks(t);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Load nahi hua.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, [refreshKey]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
      await refresh();
      onChange();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save nahi hua.');
    } finally {
      setBusy(false);
    }
  }

  function addReminder(e: FormEvent) {
    e.preventDefault();
    const iso = fromLocalInput(reminderDraft.when);
    if (!reminderDraft.title.trim() || !iso) return;
    if (new Date(iso).getTime() < Date.now() - 60_000) {
      setError('Ye samay nikal chuka hai. Aage ka samay chuno.');
      return;
    }
    void run(async () => {
      await createReminder({ title: reminderDraft.title.trim(), remind_at: iso, repeat: reminderDraft.repeat });
      setReminderDraft({ ...reminderDraft, title: '' });
    });
  }

  function addTask(e: FormEvent) {
    e.preventDefault();
    if (!taskDraft.title.trim()) return;
    void run(async () => {
      await createTask({ title: taskDraft.title.trim(), due_at: fromLocalInput(taskDraft.due), priority: taskDraft.priority });
      setTaskDraft({ title: '', due: '', priority: 2 });
    });
  }

  const openTasks = tasks.filter((t) => t.status === 'open');
  const doneTasks = tasks.filter((t) => t.status === 'done');

  return (
    <Page title="Tasks & reminders" subtitle='Yahan khud add karo, ya J se bolo: "kal subah 9 baje meeting yaad dilana".'>
      <ErrorNote>{error}</ErrorNote>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Reminders">
          <form onSubmit={addReminder} className="space-y-2">
            <input value={reminderDraft.title} onChange={(e) => setReminderDraft({ ...reminderDraft, title: e.target.value })} maxLength={200} placeholder="Kya yaad dilana hai?" className={inputClass} />
            <div className="flex flex-wrap gap-2">
              <input
                type="datetime-local"
                value={reminderDraft.when}
                onChange={(e) => setReminderDraft({ ...reminderDraft, when: e.target.value })}
                className={`${inputClass} min-w-0 flex-1`}
              />
              <select
                value={reminderDraft.repeat}
                onChange={(e) => setReminderDraft({ ...reminderDraft, repeat: e.target.value as Repeat })}
                className="rounded-xl border border-white/10 bg-navy-950/60 px-3 text-sm outline-none"
              >
                {(Object.keys(REPEAT_LABELS) as Repeat[]).map((r) => (
                  <option key={r} value={r}>
                    {REPEAT_LABELS[r]}
                  </option>
                ))}
              </select>
              <Button type="submit" variant="primary" disabled={busy || !reminderDraft.title.trim()}>
                Add
              </Button>
            </div>
          </form>

          {loading ? (
            <Loading />
          ) : reminders.length === 0 ? (
            <Empty>Koi reminder nahi hai.</Empty>
          ) : (
            <ul className="mt-4 space-y-2">
              {reminders.map((r) => {
                const due = new Date(r.remind_at) <= new Date();
                return (
                  <li key={r.id} className="flex items-start gap-3 rounded-xl bg-navy-950/40 p-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm">{r.title}</p>
                      <p className="mt-0.5 text-xs text-lavender-200/50">
                        {formatDateTime(r.remind_at)}
                        {r.repeat !== 'none' && ` · ${REPEAT_LABELS[r.repeat]}`}
                        {r.status === 'sent' && ' · Notification sent'}
                        {r.status === 'failed' && <span className="text-amber-300"> · Notification failed{r.last_error ? `: ${r.last_error}` : ''}</span>}
                        {r.status === 'scheduled' && due && <span className="text-lavender-300"> · Due now</span>}
                      </p>
                    </div>
                    {due && (
                      <Button
                        variant="primary"
                        className="px-2.5 py-1 text-xs"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await confirmReminder(r);
                            await scheduleNextIfRepeating(r);
                          })
                        }
                      >
                        Done
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      className="px-2.5 py-1 text-xs hover:text-red-300"
                      disabled={busy}
                      onClick={() => {
                        if (confirm(`"${r.title}" reminder cancel karna hai?`)) void run(() => cancelReminder(r.id));
                      }}
                    >
                      Cancel
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card title="Tasks">
          <form onSubmit={addTask} className="space-y-2">
            <input value={taskDraft.title} onChange={(e) => setTaskDraft({ ...taskDraft, title: e.target.value })} maxLength={200} placeholder="Naya task" className={inputClass} />
            <div className="flex flex-wrap gap-2">
              <input
                type="datetime-local"
                value={taskDraft.due}
                onChange={(e) => setTaskDraft({ ...taskDraft, due: e.target.value })}
                className={`${inputClass} min-w-0 flex-1`}
                aria-label="Due date (optional)"
              />
              <select
                value={taskDraft.priority}
                onChange={(e) => setTaskDraft({ ...taskDraft, priority: Number(e.target.value) })}
                className="rounded-xl border border-white/10 bg-navy-950/60 px-3 text-sm outline-none"
              >
                {[1, 2, 3].map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_LABELS[p]}
                  </option>
                ))}
              </select>
              <Button type="submit" variant="primary" disabled={busy || !taskDraft.title.trim()}>
                Add
              </Button>
            </div>
          </form>

          {loading ? (
            <Loading />
          ) : openTasks.length === 0 ? (
            <Empty>Koi open task nahi hai.</Empty>
          ) : (
            <ul className="mt-4 space-y-1.5">
              {openTasks.map((t) => (
                <TaskRow key={t.id} task={t} busy={busy} run={run} />
              ))}
            </ul>
          )}

          {doneTasks.length > 0 && (
            <div className="mt-4">
              <button onClick={() => setShowDone(!showDone)} className="text-xs text-lavender-200/50 hover:text-lavender-200">
                {showDone ? '▾' : '▸'} Completed ({doneTasks.length})
              </button>
              {showDone && (
                <ul className="mt-2 space-y-1.5">
                  {doneTasks.map((t) => (
                    <TaskRow key={t.id} task={t} busy={busy} run={run} />
                  ))}
                </ul>
              )}
            </div>
          )}
        </Card>
      </div>
    </Page>
  );
}

function TaskRow({ task, busy, run }: { task: Task; busy: boolean; run: (action: () => Promise<void>) => Promise<void> }) {
  const done = task.status === 'done';
  const overdue = !done && task.due_at && new Date(task.due_at) < new Date();
  return (
    <li className="flex items-start gap-3 rounded-xl bg-navy-950/40 p-3">
      <input
        type="checkbox"
        checked={done}
        disabled={busy}
        onChange={() => void run(() => setTaskStatus(task.id, done ? 'open' : 'done'))}
        className="mt-0.5 h-5 w-5 shrink-0 accent-lavender-400"
        aria-label={done ? 'Mark as not done' : 'Mark as done'}
      />
      <div className="min-w-0 flex-1">
        <p className={`text-sm ${done ? 'text-lavender-200/40 line-through' : ''}`}>{task.title}</p>
        <p className="mt-0.5 text-xs text-lavender-200/50">
          {PRIORITY_LABELS[task.priority]}
          {task.due_at && <span className={overdue ? 'text-red-300' : ''}> · due {formatDateTime(task.due_at)}</span>}
        </p>
      </div>
      <button
        disabled={busy}
        onClick={() => {
          if (confirm(`"${task.title}" delete karna hai?`)) void run(() => deleteTask(task.id));
        }}
        className="rounded-md px-2 py-1 text-xs text-lavender-200/40 hover:text-red-300"
        aria-label="Delete task"
      >
        ✕
      </button>
    </li>
  );
}
