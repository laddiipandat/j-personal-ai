// Free voice using the browser's built-in speech engines.
// Speech recognition support varies: Chrome/Edge on laptop and Safari on iPhone work best.
// The microphone is only used while the user has started listening; nothing runs in the background.

import { cleanForSpeech, detectSpeechLang, isNaturalVoice, pickVoice } from './language';
import type { ListenLang } from './types';

interface RecognitionAlternative {
  transcript: string;
}
interface RecognitionResultEvent {
  results: ArrayLike<ArrayLike<RecognitionAlternative> & { isFinal?: boolean }>;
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
  // Interim results too: some Android phones stop listening without ever marking the
  // text "final", so we keep the latest words and use them when listening ends.
  recognizer.interimResults = true;
  recognizer.continuous = false;
  let latest = '';
  let delivered = false;
  const deliver = () => {
    const text = latest.trim();
    if (delivered || !text) return;
    delivered = true;
    handlers.onText(text);
  };
  recognizer.onresult = (event) => {
    let text = '';
    let allFinal = true;
    for (let i = 0; i < event.results.length; i++) {
      text += event.results[i][0].transcript;
      if (!event.results[i].isFinal) allFinal = false;
    }
    latest = text;
    if (allFinal) deliver();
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
  recognizer.onend = () => {
    deliver();
    handlers.onEnd();
  };
  try {
    recognizer.start();
  } catch {
    handlers.onError('Mic shuru nahi ho paya. Dobara try karo.');
    handlers.onEnd();
  }
  return () => {
    delivered = true; // stopped by the user: don't send half-heard words
    recognizer.abort();
  };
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
  const natural = (v: SpeechSynthesisVoice) => (isNaturalVoice(v) ? 0 : 1);
  return voices
    .filter((v) => score(v) < 9)
    .sort((a, b) => natural(a) - natural(b) || score(a) - score(b) || a.name.localeCompare(b.name));
}

/** iPhone only allows speech after a tap; call this inside a tap handler before speaking later. */
export function unlockSpeech(): void {
  if (!canSpeak()) return;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  window.speechSynthesis.speak(u);
}

/** Splits text into short sentence-sized pieces: Chrome stops long speech after ~15 s. */
export function speechChunks(text: string, max = 180): string[] {
  const sentences = text.match(/[^.!?।\n]+[.!?।]*\s*/g) ?? [text];
  const chunks: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if (cur && (cur + s).length > max) {
      chunks.push(cur.trim());
      cur = '';
    }
    if (s.length > max) {
      // A very long sentence: break it at word boundaries.
      for (const w of s.split(/\s+/)) {
        if (cur && (cur + ' ' + w).length > max) {
          chunks.push(cur.trim());
          cur = '';
        }
        cur += (cur ? ' ' : '') + w;
      }
    } else {
      cur += s;
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks.filter(Boolean);
}

/** Bumped on every new speak/stop, so callbacks from an older, cancelled speech are ignored. */
let speechRun = 0;

export async function speak(
  text: string,
  options?: { voiceName?: string | null; rate?: number; pitch?: number; onStart?: () => void; onEnd?: () => void },
): Promise<void> {
  const run = ++speechRun;
  let finished = false;
  let watchdog: ReturnType<typeof setInterval> | undefined;
  const finish = () => {
    if (finished || run !== speechRun) return;
    finished = true;
    if (watchdog) clearInterval(watchdog);
    options?.onEnd?.();
  };
  if (!canSpeak()) {
    finish();
    return;
  }
  const synth = window.speechSynthesis;
  synth.cancel();
  const clean = cleanForSpeech(text);
  if (!clean) {
    finish();
    return;
  }
  const lang = detectSpeechLang(clean);
  const voices = await loadVoices();
  if (run !== speechRun) return; // stopped or replaced while voices loaded
  const chosen = options?.voiceName ? voices.find((v) => v.name === options.voiceName) : undefined;
  const voice = chosen ?? pickVoice(voices, lang);

  const chunks = speechChunks(clean);
  let started = false;
  chunks.forEach((chunk, i) => {
    const u = new SpeechSynthesisUtterance(chunk);
    u.lang = voice?.lang ?? lang;
    if (voice) u.voice = voice;
    u.rate = options?.rate ?? 0.95;
    u.pitch = options?.pitch ?? 1.1;
    if (i === 0) {
      u.onstart = () => {
        if (started) return;
        started = true;
        options?.onStart?.();
      };
    }
    if (i === chunks.length - 1) u.onend = finish;
    u.onerror = finish;
    synth.speak(u);
  });

  // Safety net: some phones never fire "end" (or never start speaking at all).
  // Then J would stay stuck on "Bol rahi hoon"; move on instead.
  const begin = Date.now();
  watchdog = setInterval(() => {
    if (run !== speechRun) {
      clearInterval(watchdog);
      return;
    }
    if (synth.speaking && !started) {
      // some phones never fire "start"
      started = true;
      options?.onStart?.();
    }
    const busy = synth.speaking || synth.pending;
    if (!busy && Date.now() - begin > 1000) finish();
    else if (!started && Date.now() - begin > 6000) {
      synth.cancel();
      finish();
    }
  }, 500);
}

export function stopSpeaking(): void {
  speechRun++; // the cancelled speech must not trigger its "finished" callback
  if (canSpeak()) window.speechSynthesis.cancel();
}
