import { useState, type FormEvent } from 'react';
import { supabase } from '../lib/supabase';
import { JMark } from './JMark';
import { ThemeToggle } from './ThemeToggle';

export function AuthScreen() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setInfo('');
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) setInfo('Account ban gaya. Email mein aaya confirmation link kholo, phir sign in karo.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kuch galat ho gaya.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-full items-center justify-center px-5 py-10">
      <ThemeToggle className="absolute right-5 top-5" />
      <div className="w-full max-w-sm animate-fade-up">
        <div className="mb-8 flex flex-col items-center text-center">
          <div className="relative animate-float">
            <div className="absolute -inset-6 rounded-full bg-lavender-400/25 blur-2xl" aria-hidden />
            <div className="relative">
              <JMark size={76} />
            </div>
          </div>
          <h1 className="j-grad-text mt-6 text-4xl font-extrabold tracking-tight">J</h1>
          <p className="mt-2 text-sm text-lavender-200/70">Your personal AI companion ✨</p>
        </div>

        <form onSubmit={submit} className="glass soft-shadow space-y-4 rounded-[28px] border border-white/10 p-6">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-lavender-200/80">Email</span>
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-navy-950/60 px-4 py-3 text-base outline-none transition focus:border-lavender-400"
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-lavender-200/80">Password</span>
            <input
              type="password"
              required
              minLength={8}
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-white/10 bg-navy-950/60 px-4 py-3 text-base outline-none transition focus:border-lavender-400"
            />
          </label>

          {error && <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{error}</p>}
          {info && <p className="rounded-lg bg-lavender-400/10 px-3 py-2 text-sm text-lavender-200">{info}</p>}

          <button
            type="submit"
            disabled={busy}
            className="j-grad glow w-full rounded-2xl py-3 font-semibold transition active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>

          <button
            type="button"
            onClick={() => {
              setMode(mode === 'signin' ? 'signup' : 'signin');
              setError('');
              setInfo('');
            }}
            className="w-full text-sm text-lavender-200/70 hover:text-lavender-200"
          >
            {mode === 'signin' ? 'New here? Create an account' : 'Already have an account? Sign in'}
          </button>
        </form>
      </div>
    </div>
  );
}
