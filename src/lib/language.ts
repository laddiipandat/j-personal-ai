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

export function pickVoice<T extends VoiceLike>(voices: readonly T[], lang: SpeechLang): T | undefined {
  const target = lang.toLowerCase();
  const base = target.split('-')[0];
  const exact = voices.filter((v) => normaliseLang(v.lang) === target);
  const candidates = exact.length ? exact : voices.filter((v) => normaliseLang(v.lang).startsWith(base));
  const female = candidates.find((v) => FEMALE_VOICE_HINTS.some((hint) => v.name.toLowerCase().includes(hint)));
  return female ?? candidates[0];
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
