import type { VoiceSettings } from './types';

const KEY = 'j.voice-settings';

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = { autoSpeak: false, listenLang: 'hi-IN', voiceName: null, rate: 0.95, pitch: 1.1, speakReminders: true };

function num(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

export function loadVoiceSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_VOICE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<VoiceSettings>;
    return {
      autoSpeak: typeof parsed.autoSpeak === 'boolean' ? parsed.autoSpeak : DEFAULT_VOICE_SETTINGS.autoSpeak,
      listenLang: parsed.listenLang === 'en-IN' || parsed.listenLang === 'hi-IN' ? parsed.listenLang : DEFAULT_VOICE_SETTINGS.listenLang,
      voiceName: typeof parsed.voiceName === 'string' && parsed.voiceName ? parsed.voiceName : null,
      rate: num(parsed.rate, DEFAULT_VOICE_SETTINGS.rate, 0.7, 1.3),
      pitch: num(parsed.pitch, DEFAULT_VOICE_SETTINGS.pitch, 0.8, 1.4),
      speakReminders: typeof parsed.speakReminders === 'boolean' ? parsed.speakReminders : DEFAULT_VOICE_SETTINGS.speakReminders,
    };
  } catch {
    return DEFAULT_VOICE_SETTINGS;
  }
}

export function saveVoiceSettings(settings: VoiceSettings): void {
  localStorage.setItem(KEY, JSON.stringify(settings));
}
