import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDateTime } from '../lib/format';
import { confirmReminder, listDueReminders, scheduleNextIfRepeating, snoozeReminder } from '../lib/planner';
import { canSpeak, speak, unlockSpeech } from '../lib/speech';
import type { Reminder } from '../lib/types';
import { loadVoiceSettings } from '../lib/voiceSettings';
import { Icon } from './Icon';

const SPOKEN_KEY = 'j.spoken-reminders';

/** A reminder is spoken once per due time (a snoozed reminder is spoken again). */
const spokenKey = (r: Reminder) => `${r.id}@${r.remind_at}`;

function loadSpoken(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(SPOKEN_KEY) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

function saveSpoken(set: Set<string>) {
  try {
    localStorage.setItem(SPOKEN_KEY, JSON.stringify([...set].slice(-100)));
  } catch {
    // not saved; worst case a reminder is spoken twice
  }
}

/**
 * In-app alert for reminders whose time has come. Works even without push notifications,
 * while the app is open. J also reads new reminders aloud (Settings → Voice can turn this off).
 * A reminder is only marked done when the user taps "Done".
 */
export function DueReminders({ onChange }: { onChange?: () => void }) {
  const [due, setDue] = useState<Reminder[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const spokenRef = useRef<Set<string>>(loadSpoken());
  const dueRef = useRef<Reminder[]>([]);

  /** Speaks reminders not spoken yet. Browsers may block speech until the user has tapped the page. */
  const announce = useCallback((list: Reminder[]) => {
    const voice = loadVoiceSettings();
    if (!voice.speakReminders || !canSpeak()) return;
    const fresh = list.filter((r) => !spokenRef.current.has(spokenKey(r)));
    if (!fresh.length) return;
    const text =
      fresh.length === 1
        ? `Suno! Reminder ka time ho gaya. ${fresh[0].title}.`
        : `Suno! ${fresh.length} reminders ka time ho gaya. ${fresh.map((r) => r.title).join('. ')}.`;
    void speak(text, {
      voiceName: voice.voiceName,
      rate: voice.rate,
      pitch: voice.pitch,
      onStart: () => {
        fresh.forEach((r) => spokenRef.current.add(spokenKey(r)));
        saveSpoken(spokenRef.current);
      },
    });
  }, []);

  const check = useCallback(async () => {
    try {
      const list = await listDueReminders();
      dueRef.current = list;
      setDue(list);
      announce(list);
    } catch {
      // network hiccup; try again on the next tick
    }
  }, [announce]);

  useEffect(() => {
    void check();
    const timer = setInterval(() => void check(), 30_000);
    const onVisible = () => document.visibilityState === 'visible' && void check();
    // If speech was blocked (no tap yet), the first tap anywhere lets J speak it.
    const onTap = () => {
      if (!dueRef.current.some((r) => !spokenRef.current.has(spokenKey(r)))) return;
      unlockSpeech();
      announce(dueRef.current);
    };
    // The service worker tells open pages when a reminder notification arrives.
    const onWorkerMessage = (e: MessageEvent) => {
      if ((e.data as { type?: string } | null)?.type === 'reminder') void check();
    };
    document.addEventListener('visibilitychange', onVisible);
    document.addEventListener('pointerdown', onTap);
    navigator.serviceWorker?.addEventListener('message', onWorkerMessage);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('pointerdown', onTap);
      navigator.serviceWorker?.removeEventListener('message', onWorkerMessage);
    };
  }, [check, announce]);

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

  function replay(r: Reminder) {
    const voice = loadVoiceSettings();
    unlockSpeech();
    void speak(`Reminder: ${r.title}.`, { voiceName: voice.voiceName, rate: voice.rate, pitch: voice.pitch });
  }

  if (due.length === 0) return null;

  return (
    <div className="glass space-y-1.5 border-b border-lavender-400/30 px-4 py-2.5">
      {due.map((r) => (
        <div key={r.id} className="mx-auto flex w-full max-w-4xl animate-fade-up flex-wrap items-center gap-2">
          <Icon name="bell" className="h-4 w-4 shrink-0 animate-bounce text-lavender-400" />
          <p className="min-w-0 flex-1 text-sm">
            <span className="font-semibold">{r.title}</span>
            <span className="ml-2 text-xs text-lavender-200/60">{formatDateTime(r.remind_at)}</span>
          </p>
          {canSpeak() && (
            <button onClick={() => replay(r)} className="rounded-full px-2.5 py-1 text-xs text-lavender-200 hover:bg-navy-800" aria-label="Reminder suno">
              🔊
            </button>
          )}
          <button
            disabled={busy === r.id}
            onClick={() => void act(r, 'snooze')}
            className="rounded-full px-2.5 py-1 text-xs text-lavender-200 hover:bg-navy-800 disabled:opacity-40"
          >
            Snooze 10 min
          </button>
          <button disabled={busy === r.id} onClick={() => void act(r, 'done')} className="j-grad rounded-full px-3 py-1 text-xs font-semibold disabled:opacity-40">
            Done
          </button>
        </div>
      ))}
    </div>
  );
}
