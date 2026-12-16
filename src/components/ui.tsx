import { ButtonHTMLAttributes, ReactNode } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
const styles: Record<Variant, string> = {
  primary: 'bg-ink text-chalk hover:bg-[#1d2e55] disabled:bg-graphite/40',
  secondary: 'bg-paper text-ink border border-line hover:border-ink disabled:text-graphite/50',
  ghost: 'text-ink hover:bg-ink/5',
  danger: 'bg-alarm text-white hover:bg-[#a52d23]'
}

export function Button({ variant = 'primary', icon, children, className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; icon?: ReactNode }) {
  return (
    <button {...p} className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-colors disabled:cursor-not-allowed ${styles[variant]} ${className}`}>
      {icon}{children}
    </button>
  )
}

export type Tone = 'ok' | 'caution' | 'alarm' | 'neutral'
export const toneText: Record<Tone, string> = { ok: 'text-ok', caution: 'text-caution', alarm: 'text-alarm', neutral: 'text-graphite' }
export const toneSoft: Record<Tone, string> = { ok: 'bg-ok/10 text-ok', caution: 'bg-caution/10 text-caution', alarm: 'bg-alarm/10 text-alarm', neutral: 'bg-ink/5 text-graphite' }
export const toneDot: Record<Tone, string> = { ok: 'bg-ok', caution: 'bg-caution', alarm: 'bg-alarm', neutral: 'bg-graphite' }

export function Badge({ tone = 'neutral', children, icon }: { tone?: Tone; children: ReactNode; icon?: ReactNode }) {
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${toneSoft[tone]}`}>{icon}{children}</span>
}

export function Logo({ onClick }: { onClick?: () => void }) {
  return (
    <button onClick={onClick} className="flex items-center gap-2.5" aria-label="ExamGuard home">
      <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden>
        <path d="M3 10V5a2 2 0 0 1 2-2h5M18 3h5a2 2 0 0 1 2 2v5M25 18v5a2 2 0 0 1-2 2h-5M10 25H5a2 2 0 0 1-2-2v-5" stroke="#14213D" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="14" cy="14" r="3.4" fill="#14213D" />
      </svg>
      <span className="font-display text-xl font-bold tracking-tight">ExamGuard</span>
    </button>
  )
}

export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold">{label}</span>
      {children}
      {error ? <span role="alert" className="mt-1.5 block text-sm text-alarm">{error}</span> : hint ? <span className="mt-1.5 block text-sm text-graphite">{hint}</span> : null}
    </label>
  )
}
export const inputCls = 'w-full rounded-lg border border-line bg-white px-3.5 py-2.5 text-[15px] placeholder:text-graphite/60 focus:border-ink focus:outline-none focus:ring-2 focus:ring-ink/15'

export function Steps({ current }: { current: 1 | 2 | 3 }) {
  const items = ['Your details', 'Camera check', 'Exam']
  return (
    <ol className="flex items-center gap-2 text-sm" aria-label="Progress">
      {items.map((t, i) => {
        const n = i + 1, done = n < current, on = n === current
        return (
          <li key={t} className="flex items-center gap-2" aria-current={on ? 'step' : undefined}>
            <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-bold ${on ? 'bg-ink text-chalk' : done ? 'bg-ok text-white' : 'bg-line text-graphite'}`}>{n}</span>
            <span className={`hidden sm:inline ${on ? 'font-semibold' : 'text-graphite'}`}>{t}</span>
            {n < 3 && <span className="mx-1 h-px w-5 bg-line sm:w-8" />}
          </li>
        )
      })}
    </ol>
  )
}
