import { useEffect, useState } from 'react';
import { deleteAllMyData, deleteMyAccount, exportMyData, setDisplayName, updateSettings } from '../lib/api';
import { currentSubscription, disablePush, enablePush, pushConfigured, pushSupported } from '../lib/push';
import { isNaturalVoice } from '../lib/language';
import { loadPersona, PERSONA_STYLES, savePersona, type Persona } from '../lib/persona';
import { availableVoices, canListen, canSpeak, speak, unlockSpeech } from '../lib/speech';
import { DEFAULT_VOICE_SETTINGS } from '../lib/voiceSettings';
import { supabase } from '../lib/supabase';
import type { UserSettings, VoiceSettings } from '../lib/types';
import { Button, Card, ErrorNote, InfoNote, inputClass, Page, Toggle } from './ui';

interface Props {
  userId: string;
  email: string;
  displayName: string;
  onDisplayNameSaved: (name: string) => void;
  voice: VoiceSettings;
  onVoiceChange: (voice: VoiceSettings) => void;
  settings: UserSettings;
  onSettingsChange: (settings: UserSettings) => void;
}

const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function SettingsView({ userId, email, displayName, onDisplayNameSaved, voice, onVoiceChange, settings, onSettingsChange }: Props) {
  const [name, setName] = useState(displayName);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [pushOn, setPushOn] = useState(false);
  const [persona, setPersona] = useState<Persona>(loadPersona);
  const [note, setNote] = useState(persona.note);

  function changePersona(next: Persona) {
    setPersona(next);
    savePersona(next);
  }

  useEffect(() => {
    void availableVoices().then(setVoices);
    void currentSubscription().then((s) => setPushOn(Boolean(s)));
  }, []);

  async function task(fn: () => Promise<void>, success: string) {
    setBusy(true);
    setStatus('');
    setError('');
    try {
      await fn();
      setStatus(success);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kuch galat ho gaya.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Page title="Settings & privacy">
      <InfoNote>{status}</InfoNote>
      <ErrorNote>{error}</ErrorNote>

      <Card title="Profile">
        <p className="mb-3 text-sm text-lavender-200/60">Signed in as {email}</p>
        <div className="flex flex-wrap gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="J aapko kis naam se bulaye?" className={`${inputClass} min-w-0 flex-1`} />
          <Button
            variant="primary"
            disabled={busy}
            onClick={() =>
              void task(async () => {
                await setDisplayName(userId, name);
                onDisplayNameSaved(name.trim());
              }, 'Naam save ho gaya.')
            }
          >
            Save
          </Button>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-lavender-200/70">Time zone:</span>
          <span className="font-medium">{settings.timezone}</span>
          {settings.timezone !== deviceTimeZone && (
            <Button
              variant="ghost"
              className="px-2.5 py-1 text-xs"
              disabled={busy}
              onClick={() =>
                void task(async () => {
                  await updateSettings(userId, { timezone: deviceTimeZone });
                  onSettingsChange({ ...settings, timezone: deviceTimeZone });
                }, 'Time zone update ho gaya.')
              }
            >
              Use this device's ({deviceTimeZone})
            </Button>
          )}
        </div>
        <p className="mt-1 text-xs text-lavender-200/40">J reminders aur "kal subah" jaisi baatein isi time zone ke hisaab se samajhti hai.</p>
      </Card>

      <Card title="J ka nature (this device)">
        <p className="mb-3 text-sm text-lavender-200/60">J aapse kis andaaz mein baat kare? Agle message se lagu hoga.</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {PERSONA_STYLES.map((s) => (
            <button
              key={s.id}
              onClick={() => changePersona({ ...persona, style: s.id })}
              className={`rounded-2xl border p-3 text-left transition ${
                persona.style === s.id ? 'border-lavender-400 bg-lavender-400/15' : 'border-white/10 hover:border-lavender-400/50'
              }`}
            >
              <span className="block text-sm font-semibold">{s.label}</span>
              <span className="mt-0.5 block text-xs text-lavender-200/60">{s.hint}</span>
            </button>
          ))}
        </div>
        <label className="mt-4 block">
          <span className="text-sm">J ke liye kuch aur baatein (optional)</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 300))}
            rows={3}
            placeholder='Jaise: "Mujhe Betu bulana", "Har baat mein thoda hasaana", "Raat ko jaldi sone ko bolna"'
            className={`${inputClass} mt-1.5 resize-none`}
          />
        </label>
        <div className="mt-2 flex items-center gap-3">
          <Button
            variant="primary"
            disabled={note === persona.note}
            onClick={() => {
              changePersona({ ...persona, note: note.trim() });
              setStatus('J ka nature save ho gaya. Agle message se lagu hoga.');
            }}
          >
            Save
          </Button>
          <span className="text-xs text-lavender-200/40">{note.length}/300</span>
        </div>
      </Card>

      <Card title="Voice (this device)">
        {!canSpeak() && !canListen() ? (
          <p className="text-sm text-lavender-200/60">Is browser mein voice support nahi hai. Chrome, Edge ya iPhone Safari try karo.</p>
        ) : (
          <div className="space-y-3">
            {canSpeak() && (
              <>
                <Toggle checked={voice.autoSpeak} onChange={(v) => onVoiceChange({ ...voice, autoSpeak: v })} label="Chat mein J ke jawab apne aap bolkar sunaye" />
                <Toggle
                  checked={voice.speakReminders}
                  onChange={(v) => onVoiceChange({ ...voice, speakReminders: v })}
                  label="Reminder ka time hone par J bol kar bataye"
                  hint="Jab J khuli ho. App band ho to sirf notification aur uski awaaz aati hai."
                />
              </>
            )}
            {canListen() && (
              <label className="flex items-center justify-between gap-4">
                <span className="text-sm">Mic kis bhasha mein sune</span>
                <select
                  value={voice.listenLang}
                  onChange={(e) => onVoiceChange({ ...voice, listenLang: e.target.value as VoiceSettings['listenLang'] })}
                  className="rounded-xl border border-white/10 bg-navy-950/60 px-3 py-2 text-sm outline-none"
                >
                  <option value="hi-IN">Hindi / Hinglish</option>
                  <option value="en-IN">English (India)</option>
                </select>
              </label>
            )}
            {canSpeak() && (
              <label className="block">
                <span className="text-sm">J ki awaaz</span>
                <select
                  value={voice.voiceName ?? ''}
                  onChange={(e) => onVoiceChange({ ...voice, voiceName: e.target.value || null })}
                  className="mt-1.5 w-full rounded-xl border border-white/10 bg-navy-950/60 px-3 py-2.5 text-sm outline-none"
                >
                  <option value="">Automatic (sabse achhi ladki ki awaaz jo is device par ho)</option>
                  {voices.map((v) => (
                    <option key={v.name} value={v.name}>
                      {isNaturalVoice(v) ? '⭐ ' : ''}
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
              </label>
            )}
            {canSpeak() && (
              <>
                <label className="block">
                  <span className="flex justify-between text-sm">
                    <span>Bolne ki speed</span>
                    <span className="text-lavender-200/60">{voice.rate < 0.9 ? 'Dheere' : voice.rate > 1.1 ? 'Tez' : 'Normal'}</span>
                  </span>
                  <input
                    type="range"
                    min={0.7}
                    max={1.3}
                    step={0.05}
                    value={voice.rate}
                    onChange={(e) => onVoiceChange({ ...voice, rate: Number(e.target.value) })}
                    className="mt-1.5 w-full accent-lavender-400"
                  />
                </label>
                <label className="block">
                  <span className="flex justify-between text-sm">
                    <span>Awaaz ki pitch</span>
                    <span className="text-lavender-200/60">{voice.pitch < 1 ? 'Bhaari' : voice.pitch > 1.2 ? 'Patli' : 'Normal'}</span>
                  </span>
                  <input
                    type="range"
                    min={0.8}
                    max={1.4}
                    step={0.05}
                    value={voice.pitch}
                    onChange={(e) => onVoiceChange({ ...voice, pitch: Number(e.target.value) })}
                    className="mt-1.5 w-full accent-lavender-400"
                  />
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    onClick={() => {
                      unlockSpeech();
                      void speak('Hii! Main J hoon. Batao, aaj tumhara din kaisa raha? Main sun rahi hoon.', {
                        voiceName: voice.voiceName,
                        rate: voice.rate,
                        pitch: voice.pitch,
                      });
                    }}
                  >
                    ▶ Awaaz test karo
                  </Button>
                  <Button variant="ghost" onClick={() => onVoiceChange({ ...voice, voiceName: null, rate: DEFAULT_VOICE_SETTINGS.rate, pitch: DEFAULT_VOICE_SETTINGS.pitch })}>
                    Reset
                  </Button>
                </div>
              </>
            )}
            <p className="text-xs text-lavender-200/40">
              ⭐ wali awaazein asli insaan jaisi (Natural) hain. Laptop par <b>Microsoft Edge</b> browser mein sabse achhi free awaazein milti hain (jaise "Swara Online (Natural)"). Android par: Settings → Text-to-speech → Google → Hindi voice download karo. iPhone par: Settings → Accessibility → Spoken Content → Voices.
            </p>
          </div>
        )}
      </Card>

      <Card title="Reminder notifications (this device)">
        {!pushSupported() ? (
          <p className="text-sm text-lavender-200/60">Is browser mein notifications support nahi hain. iPhone par pehle "Add to Home Screen" karo.</p>
        ) : !pushConfigured() ? (
          <p className="text-sm text-lavender-200/60">Notifications abhi server par setup nahi hain (README mein "Push notifications" dekho). Tab tak, app khula hone par reminders upar banner mein dikhenge.</p>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-lavender-200/70">
              {pushOn ? 'Is device par reminder notifications on hain.' : 'Reminder ke time is device par notification aayega, app band hone par bhi.'}
            </p>
            <Button
              variant={pushOn ? 'secondary' : 'primary'}
              disabled={busy}
              onClick={() =>
                void task(async () => {
                  if (pushOn) await disablePush();
                  else await enablePush();
                  setPushOn(!pushOn);
                }, pushOn ? 'Notifications band ho gaye.' : 'Notifications on ho gaye.')
              }
            >
              {pushOn ? 'Turn off notifications' : 'Turn on notifications'}
            </Button>
          </div>
        )}
      </Card>

      <Card title="Your data">
        <p className="mb-3 text-sm text-lavender-200/60">
          Aapki chats, memories aur files sirf aapke account se dekhi ja sakti hain. Jawab dene ke liye aapke messages free AI service (abhi Groq) ko bheje jaate hain, isliye bahut private baatein (passwords, bank details) share mat karo.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void task(exportMyData, 'Aapka data download ho gaya.')}>
            Download my data (JSON)
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              if (!confirm('Saari chats, memories, files, notes, tasks, reminders aur events hamesha ke liye delete ho jayenge. Pakka?')) return;
              void task(async () => {
                await deleteAllMyData();
                window.location.reload();
              }, 'Aapka saara data delete ho gaya.');
            }}
          >
            Delete all my data
          </Button>
        </div>
      </Card>

      <Card title="Account">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void supabase.auth.signOut()}>Sign out</Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              if (!confirm('Account aur saara data hamesha ke liye delete ho jayega. Ye wapas nahi hoga. Pakka?')) return;
              void task(deleteMyAccount, 'Account delete ho gaya.');
            }}
          >
            Delete account
          </Button>
        </div>
      </Card>
    </Page>
  );
}
