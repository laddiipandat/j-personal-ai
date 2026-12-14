import type { VoiceSettings } from './types';

const KEY = 'j.voice-settings';

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = { autoSpeak: false, listenLang: 'hi-IN', voiceName: null };

export function loadVoiceSettings(): VoiceSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_VOICE_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<VoiceSettings>;
    return {
      autoSpeak: typeof parsed.autoSpeak === 'boolean' ? parsed.autoSpeak : DEFAULT_VOICE_SETTINGS.autoSpeak,
      listenLang: parsed.listenLang === 'en-IN' || parsed.listenLang === 'hi-IN' ? parsed.listenLang : DEFAULT_VOICE_SETTINGS.listenLang,
      voiceName: typeof parsed.voiceName === 'string' && parsed.voiceName ? parsed.voiceName : null,
    };
  } catch {
    return DEFAULT_VOICE_SETTINGS;
  }
}

export function saveVoiceSettings(settings: VoiceSettings): void {
  localStorage.setItem(KEY, JSON.stringify(settings));
}
