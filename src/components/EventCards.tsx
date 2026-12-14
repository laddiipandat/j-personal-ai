import { formatDateTime } from '../lib/format';
import type { ChatEvent } from '../lib/types';
import { Icon, type IconName } from './Icon';

function describe(event: ChatEvent): { icon: IconName; label: string; detail: string } {
  switch (event.type) {
    case 'memory_saved':
      return { icon: 'memory', label: 'Memory saved', detail: event.content };
    case 'memory_pending':
      return { icon: 'memory', label: 'Memory waiting for your approval', detail: event.content };
    case 'memory_updated':
      return { icon: 'memory', label: 'Memory updated', detail: event.content };
    case 'reminder_created':
      return { icon: 'bell', label: 'Reminder saved', detail: `${event.title} — ${event.when}` };
    case 'task_created':
      return { icon: 'planner', label: 'Task added', detail: event.due_at ? `${event.title} — due ${formatDateTime(event.due_at)}` : event.title };
    case 'task_completed':
      return { icon: 'check', label: 'Task done', detail: event.title };
    case 'event_created':
      return { icon: 'calendar', label: 'Added to calendar', detail: `${event.title} — ${event.when}` };
    case 'note_saved':
      return { icon: 'knowledge', label: 'Note saved', detail: event.title };
    case 'approval_needed':
      return { icon: 'integrations', label: 'Waiting for your approval', detail: event.summary };
  }
}

/** Confirmation cards built from real database results returned by the server. */
export function EventCards({ events }: { events: ChatEvent[] }) {
  if (!events.length) return null;
  return (
    <div className="mt-2 space-y-1.5">
      {events.map((event, i) => {
        const { icon, label, detail } = describe(event);
        const waiting = event.type === 'memory_pending' || event.type === 'approval_needed';
        return (
          <div
            key={`${event.type}-${'id' in event ? event.id : i}-${i}`}
            className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 text-sm ${
              waiting ? 'border-lavender-400/30 bg-lavender-400/5' : 'border-emerald-400/20 bg-emerald-400/5'
            }`}
          >
            <Icon name={icon} className={`mt-0.5 h-4 w-4 shrink-0 ${waiting ? 'text-lavender-300' : 'text-emerald-300'}`} />
            <div className="min-w-0">
              <p className={`text-xs font-medium ${waiting ? 'text-lavender-300' : 'text-emerald-300'}`}>{label}</p>
              <p className="break-words text-white/90">{detail}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
