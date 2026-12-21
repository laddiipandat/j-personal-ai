import { useMemo, useState } from 'react';
import type { Conversation } from '../lib/types';
import { Icon, type IconName } from './Icon';
import { JMark } from './JMark';
import { ThemeToggle } from './ThemeToggle';

export type View =
  | 'home'
  | 'chat'
  | 'voice'
  | 'search'
  | 'memory'
  | 'knowledge'
  | 'planner'
  | 'calendar'
  | 'integrations'
  | 'settings';

export const VIEW_LABELS: Record<View, string> = {
  home: 'Home',
  chat: 'Chat',
  voice: 'Voice',
  search: 'Search chats',
  memory: 'Memory',
  knowledge: 'Files & knowledge',
  planner: 'Tasks & reminders',
  calendar: 'Calendar',
  integrations: 'Integrations & actions',
  settings: 'Settings & privacy',
};

const NAV: { id: View; icon: IconName }[] = [
  { id: 'home', icon: 'home' },
  { id: 'chat', icon: 'chat' },
  { id: 'voice', icon: 'voice' },
  { id: 'planner', icon: 'planner' },
  { id: 'calendar', icon: 'calendar' },
  { id: 'memory', icon: 'memory' },
  { id: 'knowledge', icon: 'knowledge' },
  { id: 'search', icon: 'search' },
  { id: 'integrations', icon: 'integrations' },
  { id: 'settings', icon: 'settings' },
];

interface Props {
  view: View;
  onView: (view: View) => void;
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onDelete: (id: string) => void;
  pendingCount: number;
}

export function Sidebar({ view, onView, conversations, activeId, onSelect, onNewChat, onDelete, pendingCount }: Props) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? conversations.filter((c) => c.title.toLowerCase().includes(q)) : conversations;
  }, [conversations, query]);

  return (
    <div className="glass safe-top flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 py-5">
        <JMark size={38} />
        <div className="min-w-0 flex-1">
          <p className="j-grad-text text-lg font-extrabold leading-tight">J</p>
          <p className="text-xs text-lavender-200/60">Personal AI companion</p>
        </div>
        <ThemeToggle />
      </div>

      <div className="px-3">
        <button
          onClick={onNewChat}
          className="j-grad glow flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold transition active:scale-[0.98]"
        >
          <Icon name="plus" className="h-4 w-4" /> New chat
        </button>
      </div>

      <nav className="mt-4 space-y-0.5 px-3">
        {NAV.map((item) => (
          <button
            key={item.id}
            onClick={() => onView(item.id)}
            className={`flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm transition ${
              view === item.id
                ? 'bg-lavender-400/15 font-semibold text-white shadow-[inset_3px_0_0_var(--color-lavender-400)]'
                : 'text-lavender-200/70 hover:translate-x-0.5 hover:bg-navy-800/70 hover:text-white'
            }`}
          >
            <Icon name={item.icon} className={`h-[18px] w-[18px] shrink-0 ${view === item.id ? 'text-lavender-400' : ''}`} />
            <span className="flex-1">{VIEW_LABELS[item.id]}</span>
            {item.id === 'integrations' && pendingCount > 0 && (
              <span className="j-grad rounded-full px-1.5 text-xs font-semibold">{pendingCount}</span>
            )}
          </button>
        ))}
      </nav>

      <div className="mt-5 px-5 text-xs font-medium uppercase tracking-wider text-lavender-200/40">Recent chats</div>
      <div className="px-3 pt-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter by title"
          className="w-full rounded-xl border border-white/10 bg-navy-950/50 px-3 py-2 text-sm outline-none placeholder:text-lavender-200/30 focus:border-lavender-400/60"
        />
      </div>
      <ul className="mt-2 min-h-24 flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {filtered.length === 0 && (
          <li className="px-3 py-2 text-sm text-lavender-200/40">{query ? 'No matching chats' : 'No chats yet'}</li>
        )}
        {filtered.map((c) => (
          <li key={c.id} className="group flex items-center">
            <button
              onClick={() => onSelect(c.id)}
              className={`min-w-0 flex-1 truncate rounded-xl px-3 py-2 text-left text-sm transition ${
                c.id === activeId && view === 'chat'
                  ? 'bg-navy-800 text-white'
                  : 'text-lavender-200/70 hover:bg-navy-800/70 hover:text-white'
              }`}
              title={c.title}
            >
              {c.title}
            </button>
            <button
              onClick={() => {
                if (confirm(`Delete "${c.title}"? This cannot be undone.`)) onDelete(c.id);
              }}
              className="ml-1 rounded-md px-2 py-1 text-xs text-lavender-200/40 transition hover:text-red-300 md:opacity-0 md:group-hover:opacity-100"
              aria-label={`Delete ${c.title}`}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
