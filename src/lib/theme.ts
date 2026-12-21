import { useEffect, useState } from 'react';

export type Theme = 'dark' | 'light';

const KEY = 'j-theme';
const BAR_COLOR: Record<Theme, string> = { dark: '#070a1a', light: '#f6f3ff' };

export function loadTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // storage blocked; fall through
  }
  return window.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle('light', theme === 'light');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLOR[theme]);
}

/** Shared across every toggle button on the page. */
const listeners = new Set<(t: Theme) => void>();
let current: Theme | null = null;

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (current ??= loadTheme()));

  useEffect(() => {
    listeners.add(setTheme);
    return () => {
      listeners.delete(setTheme);
    };
  }, []);

  function toggle() {
    const next: Theme = (current ?? theme) === 'dark' ? 'light' : 'dark';
    current = next;
    applyTheme(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // not saved; still switches for this visit
    }
    listeners.forEach((fn) => fn(next));
  }

  return [theme, toggle];
}
