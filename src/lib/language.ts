// Picks the speaking language and voice for J's replies. Pure functions, unit-tested.

export type SpeechLang = 'hi-IN' | 'en-IN';

export interface VoiceLike {
  name: string;
  lang: string;
}

const DEVANAGARI = /[ऀ-ॿ]/;

/** Devanagari text is read with a Hindi voice; English and Roman-script Hinglish with an Indian English voice. */
export function detectSpeechLang(text: string): SpeechLang {
  return DEVANAGARI.test(text) ? 'hi-IN' : 'en-IN';
}

// Names of soft female voices that ship with common browsers and operating systems.
const FEMALE_VOICE_HINTS = [
  'female',
  'swara',
  'heera',
  'neerja',
  'kalpana',
  'lekha',
  'veena',
  'aditi',
  'raveena',
  'kajal',
  'google हिन्दी',
  'google hindi',
];

function normaliseLang(lang: string): string {
  return lang.toLowerCase().replace('_', '-');
}

/** Neural "natural" voices (e.g. Edge's "Swara Online (Natural)") sound like a real person. */
export function isNaturalVoice(v: VoiceLike): boolean {
  return /natural|neural|online|premium|enhanced/i.test(v.name);
}

export function isFemaleVoice(v: VoiceLike): boolean {
  const name = v.name.toLowerCase();
  return FEMALE_VOICE_HINTS.some((hint) => name.includes(hint));
}

export function pickVoice<T extends VoiceLike>(voices: readonly T[], lang: SpeechLang): T | undefined {
  const target = lang.toLowerCase();
  const base = target.split('-')[0];
  const exact = voices.filter((v) => normaliseLang(v.lang) === target);
  const candidates = exact.length ? exact : voices.filter((v) => normaliseLang(v.lang).startsWith(base));
  // Best: natural female; then any female; then natural; then whatever there is.
  const score = (v: T) => (isFemaleVoice(v) ? 0 : 2) + (isNaturalVoice(v) ? 0 : 1);
  return [...candidates].sort((a, b) => score(a) - score(b))[0];
}

/** Removes markdown symbols so they are not read aloud. */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_#`>~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
