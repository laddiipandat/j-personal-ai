import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ChatError, describeTiming, listMessages, sendMessage } from '../lib/api';
import { canListen, canSpeak, listenOnce, speak, stopSpeaking, unlockSpeech } from '../lib/speech';
import type { Message, VoiceSettings } from '../lib/types';
import { ApprovalsTray } from './ApprovalsTray';
import { EventCards } from './EventCards';
import { Icon } from './Icon';
import { JMark } from './JMark';

interface Props {
  conversationId: string | null;
  displayName: string;
  voice: VoiceSettings;
  onConversationSaved: (id: string) => void;
  /** A message to send automatically (e.g. "daily briefing" from Home). */
  autoPrompt: string | null;
  onAutoPromptUsed: () => void;
  approvalsKey: number;
  onApprovalsChange: () => void;
}

const SUGGESTIONS = [
  'Mera aaj ka plan banao',
  'Kal subah 9 baje meeting yaad dilana',
  'Mere goals ke baare mein baat karte hain',
];

export function ChatView({
  conversationId,
  displayName,
  voice,
  onConversationSaved,
  autoPrompt,
  onAutoPromptUsed,
  approvalsKey,
  onApprovalsChange,
}: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [listening, setListening] = useState(false);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  // How long each reply took in this session (not saved), to diagnose slow replies.
  const [timings, setTimings] = useState<Record<string, string>>({});
  const stopListeningRef = useRef<(() => void) | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  // When J itself creates a conversation, the messages are already on screen; skip the reload.
  const justCreatedRef = useRef<string | null>(null);
  const autoPromptUsedRef = useRef<string | null>(null);

  useEffect(() => {
    setError('');
    if (!conversationId) {
      setMessages([]);
      return;
    }
    if (justCreatedRef.current === conversationId) {
      justCreatedRef.current = null;
      return;
    }
    let cancelled = false;
    setLoading(true);
    listMessages(conversationId)
      .then((rows) => {
        if (!cancelled) setMessages(rows);
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(
    () => () => {
      stopListeningRef.current?.();
      stopSpeaking();
    },
    [],
  );

  async function send(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setError('');
    setInput('');
    setSending(true);
    const tempId = `local-${Date.now()}`;
    setMessages((prev) => [...prev, { id: tempId, role: 'user', content: trimmed, created_at: new Date().toISOString() }]);
    try {
      const res = await sendMessage(conversationId, trimmed);
      setMessages((prev) => [
        ...prev,
        { id: res.messageId, role: 'assistant', content: res.reply, created_at: res.createdAt, metadata: { events: res.events } },
      ]);
      setTimings((prev) => ({ ...prev, [res.messageId]: describeTiming(res.timing, res.clientMs) }));
      if (res.conversationId !== conversationId) justCreatedRef.current = res.conversationId;
      onConversationSaved(res.conversationId);
      if (res.events.length) onApprovalsChange();
      if (voice.autoSpeak) playReply(res.messageId, res.reply);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kuch galat ho gaya.');
      // The server saves the user's message before asking the AI, so keep it and adopt the conversation.
      if (e instanceof ChatError) {
        if (e.events.length) onApprovalsChange();
        if (e.conversationId && e.conversationId !== conversationId) {
          justCreatedRef.current = e.conversationId;
          onConversationSaved(e.conversationId);
        }
      }
    } finally {
      setSending(false);
    }
  }

  // Send a prompt handed over from another screen, once.
  useEffect(() => {
    if (!autoPrompt || sending || loading || autoPromptUsedRef.current === autoPrompt) return;
    autoPromptUsedRef.current = autoPrompt;
    onAutoPromptUsed();
    void send(autoPrompt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoPrompt, sending, loading]);

  function playReply(id: string, text: string) {
    if (speakingId === id) {
      stopSpeaking();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(id);
    void speak(text, { voiceName: voice.voiceName, rate: voice.rate, pitch: voice.pitch, onEnd: () => setSpeakingId((cur) => (cur === id ? null : cur)) });
  }

  function toggleMic() {
    if (listening) {
      stopListeningRef.current?.();
      return;
    }
    unlockSpeech();
    stopSpeaking();
    setSpeakingId(null);
    setError('');
    setListening(true);
    stopListeningRef.current = listenOnce(voice.listenLang, {
      onText: (text) => void send(text),
      onEnd: () => {
        setListening(false);
        stopListeningRef.current = null;
      },
      onError: (msg) => setError(msg),
    });
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (voice.autoSpeak) unlockSpeech();
    void send(input);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(input);
    }
  }

  const empty = !loading && messages.length === 0 && !sending;

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 py-6 md:px-6">
          {loading && <p className="py-10 text-center text-sm text-lavender-200/50">Loading…</p>}

          {empty && (
            <div className="flex animate-fade-up flex-col items-center pt-[10vh] text-center">
              <div className="relative animate-float">
                <div className="absolute -inset-6 rounded-full bg-lavender-400/25 blur-2xl" aria-hidden />
                <div className="relative">
                  <JMark size={76} />
                </div>
              </div>
              <h2 className="mt-7 text-3xl font-extrabold tracking-tight md:text-4xl">
                Hi{displayName ? ` ${displayName}` : ''}, main <span className="j-grad-text">J</span> hoon ✨
              </h2>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-lavender-200/60">
                Hindi, Hinglish ya English — jaise aap comfortable ho, waise baat karo. Main reminders, tasks, calendar aur aapki files mein bhi madad kar sakti hoon.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    onClick={() => void send(s)}
                    className="glass soft-shadow rounded-full border border-white/10 px-4 py-2.5 text-sm text-lavender-200/80 transition hover:-translate-y-0.5 hover:border-lavender-400/60 hover:text-white"
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}

          <ul className="space-y-5">
            {messages.map((m) => (
              <li key={m.id} className={`flex animate-fade-up ${m.role === 'user' ? 'justify-end' : 'justify-start gap-3'}`}>
                {m.role === 'assistant' && <JMark size={28} />}
                <div className="min-w-0 max-w-[85%]">
                  <div
                    className={`whitespace-pre-wrap break-words rounded-3xl px-4 py-3 text-[15px] leading-relaxed ${
                      m.role === 'user'
                        ? 'j-grad glow rounded-br-lg'
                        : 'glass soft-shadow rounded-tl-lg border border-white/10 text-white/95'
                    }`}
                  >
                    {m.content}
                  </div>
                  {m.role === 'assistant' && <EventCards events={m.metadata?.events ?? []} />}
                  {timings[m.id] && <p className="mt-1 px-2 text-[10px] text-lavender-200/30">{timings[m.id]}</p>}
                  {m.role === 'assistant' && canSpeak() && (
                    <button
                      onClick={() => playReply(m.id, m.content)}
                      className="mt-1.5 rounded-full border border-white/10 px-3 py-1 text-xs text-lavender-200/60 transition hover:border-lavender-400/50 hover:text-lavender-200"
                    >
                      {speakingId === m.id ? '■ Stop' : '▶ Listen'}
                    </button>
                  )}
                </div>
              </li>
            ))}
            {sending && (
              <li className="flex items-center gap-3">
                <JMark size={28} />
                <div className="glass soft-shadow flex gap-1.5 rounded-3xl rounded-tl-lg border border-white/10 px-5 py-4" aria-label="J is thinking">
                  {[0, 150, 300].map((d) => (
                    <span key={d} className="j-grad h-2 w-2 animate-bounce rounded-full" style={{ animationDelay: `${d}ms` }} />
                  ))}
                </div>
              </li>
            )}
          </ul>

          <div className="mt-5">
            <ApprovalsTray refreshKey={approvalsKey} onChange={onApprovalsChange} compact />
          </div>
          <div ref={bottomRef} />
        </div>
      </div>

      <div className="safe-bottom px-3 pt-2 md:px-6">
        <div className="mx-auto w-full max-w-3xl">
          {error && <p className="mb-2 whitespace-pre-wrap rounded-2xl bg-red-500/10 px-4 py-2.5 text-sm text-red-300">{error}</p>}
          {listening && <p className="mb-2 animate-pulse text-center text-sm font-medium text-lavender-300">🎙 Sun rahi hoon… bolo</p>}
          <form
            onSubmit={onSubmit}
            className="glass soft-shadow flex items-end gap-2 rounded-[28px] border border-white/10 p-1.5 transition focus-within:border-lavender-400/60 focus-within:ring-4 focus-within:ring-lavender-400/10"
          >
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              placeholder="J se kuch bhi poocho…"
              className="max-h-40 min-h-[48px] flex-1 resize-none bg-transparent px-4 py-3 text-base outline-none placeholder:text-lavender-200/35"
            />
            {canListen() && (
              <button
                type="button"
                onClick={toggleMic}
                disabled={sending}
                aria-label={listening ? 'Stop listening' : 'Speak to J'}
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition disabled:opacity-50 ${
                  listening ? 'j-grad animate-pulse-ring' : 'bg-navy-800/80 text-lavender-300 hover:bg-navy-700'
                }`}
              >
                <Icon name="voice" />
              </button>
            )}
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send"
              className="j-grad glow flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-40 disabled:shadow-none"
            >
              <Icon name="send" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
