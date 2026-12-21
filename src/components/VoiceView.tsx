import { useEffect, useRef, useState } from 'react';
import { sendMessage, ChatError } from '../lib/api';
import { canListen, canSpeak, listenOnce, speak, stopSpeaking, unlockSpeech } from '../lib/speech';
import type { ChatEvent, VoiceSettings } from '../lib/types';
import { EventCards } from './EventCards';
import { Icon } from './Icon';
import { Button, Toggle } from './ui';

type Phase = 'idle' | 'listening' | 'thinking' | 'speaking';

const PHASE_TEXT: Record<Phase, string> = {
  idle: 'Tap karke bolo',
  listening: 'Sun rahi hoon…',
  thinking: 'Soch rahi hoon…',
  speaking: 'Bol rahi hoon — tap karke rok sakte ho',
};

interface Props {
  voice: VoiceSettings;
  onVoiceChange: (voice: VoiceSettings) => void;
  onConversationSaved: (id: string) => void;
  onApprovalsChange: () => void;
}

/**
 * Hands-free voice conversation using the browser's free speech engines.
 * The microphone is only on while this screen is listening; nothing runs in the background.
 */
export function VoiceView({ voice, onVoiceChange, onConversationSaved, onApprovalsChange }: Props) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [handsFree, setHandsFree] = useState(true);
  const [heard, setHeard] = useState('');
  const [reply, setReply] = useState('');
  const [events, setEvents] = useState<ChatEvent[]>([]);
  const [error, setError] = useState('');
  const conversationRef = useRef<string | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const activeRef = useRef(false);
  const handsFreeRef = useRef(handsFree);
  handsFreeRef.current = handsFree;

  useEffect(
    () => () => {
      activeRef.current = false;
      stopRef.current?.();
      stopSpeaking();
    },
    [],
  );

  function listen() {
    if (!activeRef.current) return;
    setError('');
    setPhase('listening');
    let gotText = false;
    stopRef.current = listenOnce(voice.listenLang, {
      onText: (text) => {
        gotText = true;
        void respond(text);
      },
      onEnd: () => {
        stopRef.current = null;
        if (gotText) return;
        // Heard nothing: say so instead of silently going back to idle.
        if (activeRef.current) setError('Kuch sunai nahi diya. Mic wale gole par tap karke dobara bolo.');
        setPhase((p) => (p === 'listening' ? 'idle' : p));
        activeRef.current = false;
      },
      onError: (msg) => {
        setError(msg);
        activeRef.current = false;
      },
    });
  }

  async function respond(text: string) {
    setHeard(text);
    setReply('');
    setEvents([]);
    setPhase('thinking');
    try {
      const res = await sendMessage(conversationRef.current, text);
      conversationRef.current = res.conversationId;
      onConversationSaved(res.conversationId);
      if (res.events.length) onApprovalsChange();
      setReply(res.reply);
      setEvents(res.events);
      if (!activeRef.current) {
        setPhase('idle');
        return;
      }
      setPhase('speaking');
      await speak(res.reply, {
        voiceName: voice.voiceName,
        rate: voice.rate,
        pitch: voice.pitch,
        onEnd: () => {
          if (activeRef.current && handsFreeRef.current) listen();
          else setPhase((p) => (p === 'speaking' ? 'idle' : p));
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kuch galat ho gaya.');
      if (e instanceof ChatError && e.conversationId) {
        conversationRef.current = e.conversationId;
        onConversationSaved(e.conversationId);
      }
      setPhase('idle');
      activeRef.current = false;
    }
  }

  function onOrbTap() {
    unlockSpeech();
    if (phase === 'idle') {
      activeRef.current = true;
      listen();
    } else if (phase === 'listening') {
      activeRef.current = false;
      stopRef.current?.();
      setPhase('idle');
    } else if (phase === 'speaking') {
      // Interrupt J and let the user talk.
      stopSpeaking();
      activeRef.current = true;
      listen();
    }
  }

  function endSession() {
    activeRef.current = false;
    stopRef.current?.();
    stopSpeaking();
    setPhase('idle');
  }

  function newConversation() {
    endSession();
    conversationRef.current = null;
    setHeard('');
    setReply('');
    setEvents([]);
  }

  if (!canListen() || !canSpeak()) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center">
        <div className="max-w-sm">
          <Icon name="voice" className="mx-auto h-10 w-10 text-lavender-300" />
          <h1 className="mt-4 text-xl font-semibold">Voice is not available here</h1>
          <p className="mt-2 text-sm text-lavender-200/60">
            Is browser mein {canListen() ? 'bolkar jawab dene' : 'voice input'} ki suvidha nahi hai. Laptop par Chrome ya Edge, aur iPhone par Safari use karo.
          </p>
        </div>
      </div>
    );
  }

  const orbClass =
    phase === 'listening'
      ? 'j-grad animate-pulse-ring'
      : phase === 'speaking'
        ? 'j-grad glow scale-105'
        : phase === 'thinking'
          ? 'glass border border-white/10 text-lavender-300 animate-pulse'
          : 'glass glow border border-white/10 text-lavender-300 hover:scale-105';

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center px-5 py-8 text-center">
        <p className="text-sm text-lavender-200/60">Voice conversation</p>

        <button
          onClick={onOrbTap}
          disabled={phase === 'thinking'}
          aria-label={PHASE_TEXT[phase]}
          className={`mt-10 flex h-40 w-40 items-center justify-center rounded-full shadow-2xl shadow-lavender-500/10 transition-all duration-300 ${orbClass}`}
        >
          <Icon name="voice" className="h-14 w-14" />
        </button>
        <p className="mt-6 h-6 text-base font-medium">{PHASE_TEXT[phase]}</p>

        {error && <p className="mt-3 rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}

        {heard && (
          <div className="mt-8 w-full space-y-3 text-left">
            <p className="j-grad glow ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-lg px-4 py-2.5 text-[15px]">{heard}</p>
            {reply && (
              <div className="max-w-[85%]">
                <p className="glass soft-shadow whitespace-pre-wrap rounded-3xl rounded-tl-lg border border-white/10 px-4 py-2.5 text-[15px]">{reply}</p>
                <EventCards events={events} />
              </div>
            )}
          </div>
        )}

        <div className="mt-auto w-full space-y-3 pt-10">
          <div className="glass soft-shadow rounded-3xl border border-white/10 p-4 text-left">
            <Toggle checked={handsFree} onChange={setHandsFree} label="Hands-free" hint="J ke bolne ke baad mic apne aap phir se sunega." />
            <label className="mt-2 flex items-center justify-between gap-4 py-1">
              <span className="text-sm">Main kis bhasha mein bolunga</span>
              <select
                value={voice.listenLang}
                onChange={(e) => onVoiceChange({ ...voice, listenLang: e.target.value as VoiceSettings['listenLang'] })}
                className="rounded-xl border border-white/10 bg-navy-950/60 px-3 py-2 text-sm outline-none"
              >
                <option value="hi-IN">Hindi / Hinglish</option>
                <option value="en-IN">English (India)</option>
              </select>
            </label>
          </div>
          <div className="flex justify-center gap-2">
            {phase !== 'idle' && <Button onClick={endSession}>Stop</Button>}
            <Button variant="ghost" onClick={newConversation}>
              New voice chat
            </Button>
          </div>
          <p className="text-xs text-lavender-200/40">
            Awaaz aapke device ki built-in voice hai (Settings mein badal sakte ho). Mic sirf tab chalta hai jab ye screen sun rahi ho — app band hone ya phone lock hone par J nahi sunti.
          </p>
        </div>
      </div>
    </div>
  );
}
