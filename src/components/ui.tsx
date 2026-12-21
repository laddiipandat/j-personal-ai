import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function Page({ title, subtitle, actions, children }: { title: string; subtitle?: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-4xl animate-fade-up px-4 py-6 md:px-8 md:py-8">
        <div className="mb-6 flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
            {subtitle && <p className="mt-1 text-sm text-lavender-200/60">{subtitle}</p>}
          </div>
          {actions}
        </div>
        <div className="space-y-4">{children}</div>
      </div>
    </div>
  );
}

export function Card({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`glass soft-shadow rounded-3xl border border-white/10 p-4 md:p-5 ${className}`}>
      {title && <h2 className="mb-3 text-sm font-semibold text-lavender-200">{title}</h2>}
      {children}
    </section>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'j-grad glow font-semibold',
  secondary: 'bg-navy-800 text-lavender-200 hover:bg-navy-700',
  ghost: 'text-lavender-200/70 hover:bg-navy-800 hover:text-white',
  danger: 'border border-red-400/30 text-red-300 hover:bg-red-500/10',
};

export function Button({ variant = 'secondary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      {...props}
      className={`rounded-xl px-4 py-2 text-sm transition disabled:cursor-not-allowed disabled:opacity-40 ${VARIANTS[variant]} ${className}`}
    />
  );
}

export function ErrorNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p className="rounded-lg bg-red-500/10 px-3 py-2 text-sm text-red-300">{children}</p>;
}

export function InfoNote({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p className="rounded-lg bg-lavender-400/10 px-3 py-2 text-sm text-lavender-200">{children}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-lavender-200/40">{children}</p>;
}

export function Loading() {
  return <p className="py-6 text-center text-sm text-lavender-200/50">Loading…</p>;
}

export const inputClass =
  'w-full rounded-xl border border-white/10 bg-navy-950/60 px-3.5 py-2.5 focus:ring-4 focus:ring-lavender-400/15 text-base outline-none transition placeholder:text-lavender-200/30 focus:border-lavender-400/60 md:text-sm';

export function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-1">
      <span>
        <span className="block text-sm">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-lavender-200/50">{hint}</span>}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-lavender-400" />
    </label>
  );
}
