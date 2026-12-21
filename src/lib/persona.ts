// How J talks: a style plus optional extra instructions from the user.
// Saved on this device and sent with every message; the server checks and limits it.

export type PersonaStyle = 'caring' | 'masti' | 'calm' | 'coach';

export interface Persona {
  style: PersonaStyle;
  /** Extra things the user wants J to keep in mind about how to talk. */
  note: string;
}

export const PERSONA_STYLES: { id: PersonaStyle; label: string; hint: string }[] = [
  { id: 'caring', label: '💜 Caring', hint: 'Pyaar se, dhyan rakhne wali dost' },
  { id: 'masti', label: '😄 Masti', hint: 'Mazaakiya, thodi nok-jhok, emojis' },
  { id: 'calm', label: '🌿 Shaant', hint: 'Dheere, sukoon se, chhote jawab' },
  { id: 'coach', label: '🔥 Motivator', hint: 'Josh dilaane wali, goals par focus' },
];

export const PERSONA_NOTE_MAX = 300;
const KEY = 'j.persona';
export const DEFAULT_PERSONA: Persona = { style: 'caring', note: '' };

export function loadPersona(): Persona {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_PERSONA;
    const p = JSON.parse(raw) as Partial<Persona>;
    return {
      style: PERSONA_STYLES.some((s) => s.id === p.style) ? (p.style as PersonaStyle) : DEFAULT_PERSONA.style,
      note: typeof p.note === 'string' ? p.note.slice(0, PERSONA_NOTE_MAX) : '',
    };
  } catch {
    return DEFAULT_PERSONA;
  }
}

export function savePersona(persona: Persona): void {
  localStorage.setItem(KEY, JSON.stringify(persona));
}
