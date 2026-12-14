// Free voice using the browser's built-in speech engines.
// Speech recognition support varies: Chrome/Edge on laptop and Safari on iPhone work best.
// The microphone is only used while the user has started listening; nothing runs in the background.

import { cleanForSpeech, detectSpeechLang, pickVoice } from './language';
import type { ListenLang } from './types';

interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResultEvent {
  results: ArrayLike<ArrayLike<RecognitionAlternative>>;
}
interface Recognizer {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: RecognitionResultEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognizerConstructor = new () => Recognizer;

function getRecognizer(): RecognizerConstructor | undefined {
  const w = window as unknown as {
    SpeechRecognition?: RecognizerConstructor;
    webkitSpeechRecognition?: RecognizerConstructor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export function canListen(): boolean {
  return typeof window !== 'undefined' && Boolean(getRecognizer());
}

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

/** Listens for one phrase. Returns a function that stops listening. */
export function listenOnce(
  lang: ListenLang,
  handlers: { onText: (text: string) => void; onEnd: () => void; onError: (message: string) => void },
): () => void {
  const Ctor = getRecognizer();
  if (!Ctor) {
    handlers.onError('Is browser mein voice input support nahi hai. Chrome, Edge ya iPhone Safari try karo.');
    handlers.onEnd();
    return () => {};
  }
  const recognizer = new Ctor();
  recognizer.lang = lang;
  recognizer.interimResults = false;
  recognizer.continuous = false;
  recognizer.onresult = (event) => {
    let text = '';
    for (let i = 0; i < event.results.length; i++) text += event.results[i][0].transcript;
    if (text.trim()) handlers.onText(text.trim());
  };
  recognizer.onerror = (event) => {
    if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
      handlers.onError('Microphone ki permission nahi mili. Browser/iPhone settings mein microphone allow karo.');
    } else if (event.error === 'network') {
      handlers.onError('Voice recognition ke liye internet chahiye.');
    } else if (event.error !== 'no-speech' && event.error !== 'aborted') {
      handlers.onError('Awaaz samajh nahi aayi. Dobara try karo.');
    }
  };
  recognizer.onend = handlers.onEnd;
  try {
    recognizer.start();
  } catch {
    handlers.onError('Mic shuru nahi ho paya. Dobara try karo.');
    handlers.onEnd();
  }
  return () => recognizer.abort();
}

let voicesReady: Promise<SpeechSynthesisVoice[]> | null = null;

function loadVoices(): Promise<SpeechSynthesisVoice[]> {
  if (voicesReady) return voicesReady;
  voicesReady = new Promise<SpeechSynthesisVoice[]>((resolve) => {
    const now = window.speechSynthesis.getVoices();
    if (now.length) {
      resolve(now);
      return;
    }
    const done = () => resolve(window.speechSynthesis.getVoices());
    window.speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, 1500);
  }).then((voices) => {
    if (!voices.length) voicesReady = null; // try again next time
    return voices;
  });
  return voicesReady;
}

/** Hindi and English voices, Indian ones first, for the voice picker. */
export async function availableVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!canSpeak()) return [];
  const voices = await loadVoices();
  const score = (v: SpeechSynthesisVoice) => {
    const lang = v.lang.toLowerCase().replace('_', '-');
    if (lang === 'hi-in') return 0;
    if (lang === 'en-in') return 1;
    if (lang.startsWith('hi')) return 2;
    if (lang.startsWith('en')) return 3;
    return 9;
  };
  return voices.filter((v) => score(v) < 9).sort((a, b) => score(a) - score(b) || a.name.localeCompare(b.name));
}

/** iPhone only allows speech after a tap; call this inside a tap handler before speaking later. */
export function unlockSpeech(): void {
  if (!canSpeak()) return;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  window.speechSynthesis.speak(u);
}

export async function speak(
  text: string,
  options?: { voiceName?: string | null; onStart?: () => void; onEnd?: () => void },
): Promise<void> {
  if (!canSpeak()) {
    options?.onEnd?.();
    return;
  }
  const synth = window.speechSynthesis;
  synth.cancel();
  const clean = cleanForSpeech(text);
  if (!clean) {
    options?.onEnd?.();
    return;
  }
  const lang = detectSpeechLang(clean);
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = lang;
  const voices = await loadVoices();
  const chosen = options?.voiceName ? voices.find((v) => v.name === options.voiceName) : undefined;
  const voice = chosen ?? pickVoice(voices, lang);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  }
  utterance.rate = 0.95;
  utterance.pitch = 1.1;
  utterance.onstart = () => options?.onStart?.();
  utterance.onend = () => options?.onEnd?.();
  utterance.onerror = () => options?.onEnd?.();
  synth.speak(utterance);
}

export function stopSpeaking(): void {
  if (canSpeak()) window.speechSynthesis.cancel();
}
