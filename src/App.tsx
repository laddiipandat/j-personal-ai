import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { AuthScreen } from './components/AuthScreen';
import { CalendarView } from './components/CalendarView';
import { ChatView } from './components/ChatView';
import { DueReminders } from './components/DueReminders';
import { HomeView } from './components/HomeView';
import { Icon } from './components/Icon';
import { IntegrationsView } from './components/IntegrationsView';
import { JMark } from './components/JMark';
import { KnowledgeView } from './components/KnowledgeView';
import { MemoryView } from './components/MemoryView';
import { PlannerView } from './components/PlannerView';
import { SearchView } from './components/SearchView';
import { SettingsView } from './components/SettingsView';
import { Sidebar, VIEW_LABELS, type View } from './components/Sidebar';
import { ThemeToggle } from './components/ThemeToggle';
import { VoiceView } from './components/VoiceView';
import {
  DEFAULT_SETTINGS,
  deleteConversation,
  getDisplayName,
  getSettings,
  listActionRequests,
  listConversations,
  listPendingMemories,
} from './lib/api';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import type { Conversation, UserSettings, VoiceSettings } from './lib/types';
import { loadVoiceSettings, saveVoiceSettings } from './lib/voiceSettings';

function SetupNeeded() {
  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <div className="max-w-md rounded-2xl border border-white/10 bg-navy-900 p-6 text-sm">
        <JMark size={40} />
        <h1 className="mt-4 text-lg font-semibold">Setup needed</h1>
        <p className="mt-2 text-lavender-200/70">
          Create a <code>.env.local</code> file with <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> (see{' '}
          <code>.env.example</code> and README), then restart the dev server.
        </p>
      </div>
    </div>
  );
}

const VIEWS = Object.keys(VIEW_LABELS) as View[];

function initialView(): View {
  const v = new URLSearchParams(window.location.search).get('view');
  return v && (VIEWS as string[]).includes(v) ? (v as View) : 'home';
}

function Workspace({ session }: { session: Session }) {
  const userId = session.user.id;
  const [view, setView] = useState<View>(initialView);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [displayName, setName] = useState('');
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [voice, setVoice] = useState<VoiceSettings>(loadVoiceSettings);
  const [loadError, setLoadError] = useState('');
  const [autoPrompt, setAutoPrompt] = useState<string | null>(null);
  // Bumped whenever approvals or planner data may have changed, so open screens reload.
  const [approvalsKey, setApprovalsKey] = useState(0);
  const [dataKey, setDataKey] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);

  const refreshConversations = useCallback(async () => {
    try {
      setConversations(await listConversations());
      setLoadError('');
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Chats load nahi hui.');
    }
  }, []);

  const refreshPending = useCallback(async () => {
    try {
      const [m, r] = await Promise.all([listPendingMemories(), listActionRequests('pending')]);
      setPendingCount(m.length + r.length);
    } catch {
      // badge only; ignore
    }
  }, []);

  useEffect(() => {
    void refreshConversations();
    void refreshPending();
    getDisplayName(userId).then(setName).catch(() => {});
    getSettings(userId).then(setSettings).catch(() => {});
  }, [refreshConversations, refreshPending, userId]);

  const approvalsChanged = useCallback(() => {
    setApprovalsKey((k) => k + 1);
    setDataKey((k) => k + 1);
    void refreshPending();
  }, [refreshPending]);

  function go(next: View) {
    setView(next);
    setMenuOpen(false);
  }

  async function remove(id: string) {
    try {
      await deleteConversation(id);
      if (id === activeId) setActiveId(null);
      await refreshConversations();
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Delete nahi hua.');
    }
  }

  function openConversation(id: string) {
    setActiveId(id);
    go('chat');
  }

  return (
    <div className="flex h-full">
      {menuOpen && <button aria-label="Close menu" onClick={() => setMenuOpen(false)} className="fixed inset-0 z-20 bg-black/40 backdrop-blur-sm md:hidden" />}
      <aside
        className={`fixed inset-y-0 left-0 z-30 w-72 border-r border-white/10 transition-transform duration-300 md:static md:translate-x-0 ${
          menuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <Sidebar
          view={view}
          onView={go}
          conversations={conversations}
          activeId={activeId}
          onSelect={openConversation}
          onNewChat={() => {
            setActiveId(null);
            go('chat');
          }}
          onDelete={(id) => void remove(id)}
          pendingCount={pendingCount}
        />
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="glass safe-top flex items-center gap-3 border-b border-white/10 px-4 py-3 md:hidden">
          <button onClick={() => setMenuOpen(true)} aria-label="Open menu" className="relative rounded-xl p-2 text-lavender-200 hover:bg-navy-800">
            <Icon name="menu" />
            {pendingCount > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-blush-400" />}
          </button>
          <span className={`flex-1 font-bold ${view === 'chat' ? 'j-grad-text text-lg' : ''}`}>{view === 'chat' ? 'J' : VIEW_LABELS[view]}</span>
          <ThemeToggle />
        </header>

        <DueReminders onChange={() => setDataKey((k) => k + 1)} />
        {loadError && <p className="bg-red-500/10 px-4 py-2 text-sm text-red-300">{loadError}</p>}

        <div className="min-h-0 flex-1">
          {view === 'home' && (
            <HomeView
              displayName={displayName}
              onView={go}
              onAsk={(prompt) => {
                setActiveId(null);
                setAutoPrompt(prompt);
                go('chat');
              }}
              refreshKey={dataKey}
              approvalsKey={approvalsKey}
              onApprovalsChange={approvalsChanged}
            />
          )}
          {view === 'chat' && (
            <ChatView
              conversationId={activeId}
              displayName={displayName}
              voice={voice}
              onConversationSaved={(id) => {
                setActiveId(id);
                void refreshConversations();
                setDataKey((k) => k + 1);
              }}
              autoPrompt={autoPrompt}
              onAutoPromptUsed={() => setAutoPrompt(null)}
              approvalsKey={approvalsKey}
              onApprovalsChange={approvalsChanged}
            />
          )}
          {view === 'voice' && (
            <VoiceView
              voice={voice}
              onVoiceChange={(v) => {
                setVoice(v);
                saveVoiceSettings(v);
              }}
              onConversationSaved={() => void refreshConversations()}
              onApprovalsChange={approvalsChanged}
            />
          )}
          {view === 'search' && <SearchView onOpen={openConversation} />}
          {view === 'memory' && <MemoryView approvalsKey={approvalsKey} onApprovalsChange={approvalsChanged} />}
          {view === 'knowledge' && <KnowledgeView userId={userId} />}
          {view === 'planner' && <PlannerView refreshKey={dataKey} onChange={() => setDataKey((k) => k + 1)} />}
          {view === 'calendar' && <CalendarView refreshKey={dataKey} onChange={() => setDataKey((k) => k + 1)} />}
          {view === 'integrations' && (
            <IntegrationsView userId={userId} settings={settings} onSettingsChange={setSettings} approvalsKey={approvalsKey} onApprovalsChange={approvalsChanged} />
          )}
          {view === 'settings' && (
            <SettingsView
              userId={userId}
              email={session.user.email ?? ''}
              displayName={displayName}
              onDisplayNameSaved={setName}
              voice={voice}
              onVoiceChange={(v) => {
                setVoice(v);
                saveVoiceSettings(v);
              }}
              settings={settings}
              onSettingsChange={setSettings}
            />
          )}
        </div>
      </main>
    </div>
  );
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setReady(true);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (!isSupabaseConfigured) return <SetupNeeded />;
  if (!ready) return <div className="flex h-full items-center justify-center text-lavender-200/50">Loading…</div>;
  if (!session) return <AuthScreen />;
  // Remount the workspace when a different user signs in so no state leaks between accounts.
  return <Workspace key={session.user.id} session={session} />;
}
