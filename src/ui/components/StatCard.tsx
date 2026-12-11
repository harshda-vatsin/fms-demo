import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export type Accent = 'blue' | 'violet' | 'cyan' | 'green' | 'red' | 'amber' | 'gray'
const ACCENT: Record<Accent, { bar: string; chip: string; dot: string }> = {
  blue: { bar: 'bg-blue-500', chip: 'bg-blue-50 text-blue-600', dot: 'bg-blue-500' },
  violet: { bar: 'bg-violet-500', chip: 'bg-violet-50 text-violet-600', dot: 'bg-violet-500' },
  cyan: { bar: 'bg-cyan-500', chip: 'bg-cyan-50 text-cyan-700', dot: 'bg-cyan-500' },
  green: { bar: 'bg-emerald-500', chip: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  red: { bar: 'bg-red-500', chip: 'bg-red-50 text-red-600', dot: 'bg-red-500' },
  amber: { bar: 'bg-amber-400', chip: 'bg-amber-50 text-amber-700', dot: 'bg-amber-400' },
  gray: { bar: 'bg-slate-300', chip: 'bg-slate-100 text-slate-600', dot: 'bg-slate-400' },
}

/** The dashboard's summary card: coloured top edge, icon chip, label, figure and a one-line note. */
export function StatCard({ label, value, note, icon: Icon, accent, testid }: { label: string; value: ReactNode; note?: string; icon: LucideIcon; accent: Accent; testid?: string }) {
  const a = ACCENT[accent]
  return (
    <div className="card relative min-w-0 overflow-hidden px-3.5 pb-3 pt-4" data-testid={testid}>
      <span aria-hidden className={`absolute inset-x-0 top-0 h-1 ${a.bar}`} />
      <span className={`grid h-9 w-9 place-items-center rounded-lg ${a.chip}`}><Icon size={18} strokeWidth={1.8} aria-hidden /></span>
      <div className="mt-3 text-[13px] font-medium leading-tight text-slate-700">{label}</div>
      <div className="mt-1 text-[28px] font-semibold leading-tight tracking-tight tabular-nums text-brand-950">{value}</div>
      {note && <div className="mt-1 flex items-start gap-1.5 text-[11px] leading-tight text-slate-500"><span aria-hidden className={`mt-1 h-1.5 w-1.5 shrink-0 rounded-full ${a.dot}`} />{note}</div>}
    </div>
  )
}
