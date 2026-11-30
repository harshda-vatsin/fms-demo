import { useMemo, useState, type ReactNode } from 'react'
import { useStore } from '../../store'

export type Tone = 'green' | 'amber' | 'red' | 'blue' | 'gray' | 'purple'

const TONE_CLS: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  red: 'bg-red-50 text-red-700 border-red-200',
  blue: 'bg-blue-50 text-blue-700 border-blue-200',
  gray: 'bg-slate-100 text-slate-600 border-slate-200',
  purple: 'bg-violet-50 text-violet-700 border-violet-200',
}

/** One status vocabulary, one colour per meaning, used on every screen. */
const STATUS_TONE: Record<string, Tone> = {
  // good
  valid: 'green', active: 'green', delivered: 'green', closed: 'green', posted: 'green', synced: 'green', approved: 'green', present: 'green',
  available: 'green', connected: 'green', success: 'green', verified: 'green', settled: 'green', own: 'green',
  // attention
  expiring: 'amber', pending: 'amber', submitted: 'amber', hold: 'amber', half_day: 'amber', degraded: 'amber', not_sent: 'gray', draft: 'gray',
  wip: 'amber', estimate_pending: 'amber', qc: 'amber', partially_settled: 'amber', pending_approval: 'amber', retreading: 'amber', returned: 'amber', claim_filed: 'amber',
  // bad
  expired: 'red', missing: 'red', failed: 'red', rejected: 'red', absent: 'red', leave: 'red', breakdown: 'red', down: 'red', conflict: 'red', blocked: 'red',
  scrapped: 'red', cancelled: 'gray', reversed: 'gray', unmatched: 'red',
  // in-flight
  allocated: 'blue', started: 'blue', in_transit: 'blue', running: 'blue', assigned: 'blue', fitted: 'blue', open: 'blue', hired: 'purple', retried: 'blue',
  planned: 'gray', in_store: 'gray', unavailable: 'gray', maintenance: 'amber', inactive: 'gray', duplicate_suppressed: 'purple', repair: 'amber',
}
export const toneOf = (s: string): Tone => STATUS_TONE[s] ?? 'gray'

export function Badge({ tone = 'gray', children, title }: { tone?: Tone; children: ReactNode; title?: string }) {
  return <span title={title} className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${TONE_CLS[tone]}`}>{children}</span>
}
export function Status({ value, label }: { value: string; label?: string }) {
  return <Badge tone={toneOf(value)}>{label ?? value.replace(/_/g, ' ')}</Badge>
}
export const OwnershipBadge = ({ o }: { o: 'own' | 'hired' }) => <Badge tone={o === 'own' ? 'blue' : 'purple'}>{o === 'own' ? 'Own' : 'Hired'}</Badge>

export function PageHeader({ title, subtitle, reqs, actions }: { title: string; subtitle?: string; reqs?: string; actions?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 mb-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900" data-testid="page-title">{title}</h1>
        {subtitle && <p className="text-slate-500 mt-0.5">{subtitle}</p>}
        {reqs && <p className="text-[11px] text-slate-400 mt-1 font-mono">{reqs}</p>}
      </div>
      {actions && <div className="flex gap-2 shrink-0">{actions}</div>}
    </div>
  )
}

export function Card({ title, right, children, className = '' }: { title?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {title && <header className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200"><h2 className="font-semibold text-slate-800">{title}</h2>{right}</header>}
      <div>{children}</div>
    </section>
  )
}

export function Kpi({ label, value, sub, tone = 'gray', testid }: { label: string; value: ReactNode; sub?: string; tone?: Tone; testid?: string }) {
  const bar: Record<Tone, string> = { green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-red-500', blue: 'bg-blue-500', gray: 'bg-slate-300', purple: 'bg-violet-500' }
  return (
    <div className="card p-3 relative overflow-hidden" data-testid={testid}>
      <span className={`absolute left-0 top-0 bottom-0 w-1 ${bar[tone]}`} />
      <div className="text-xs text-slate-500">{label}</div>
      <div className="text-2xl font-semibold text-slate-900 leading-tight mt-0.5">{value}</div>
      {sub && <div className="text-[11px] text-slate-500 mt-0.5">{sub}</div>}
    </div>
  )
}

export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: string; count?: number }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="flex gap-1 border-b border-slate-200 mb-3 overflow-x-auto" role="tablist">
      {tabs.map(t => (
        <button key={t.id} role="tab" aria-selected={value === t.id} data-testid={`tab-${t.id}`} onClick={() => onChange(t.id)}
          className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px whitespace-nowrap ${value === t.id ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
          {t.label}{t.count != null && <span className="ml-1.5 text-[11px] bg-slate-100 text-slate-600 rounded-full px-1.5">{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="py-10 text-center" data-testid="empty-state">
      <div className="text-slate-700 font-medium">{title}</div>
      {hint && <div className="text-slate-500 text-sm mt-1">{hint}</div>}
    </div>
  )
}

/** Honest status ribbon: says what is real logic and what is simulated on this screen. */
export function Ribbon({ real, mocked, phase }: { real?: string; mocked?: string; phase?: string }) {
  return (
    <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] bg-white border border-slate-200 rounded-md px-3 py-1.5" data-testid="ribbon">
      {real && <span><b className="text-emerald-700">Real logic:</b> <span className="text-slate-600">{real}</span></span>}
      {mocked && <span><b className="text-amber-700">Simulated:</b> <span className="text-slate-600">{mocked}</span></span>}
      {phase && <span><b className="text-slate-500">Workflow build:</b> <span className="text-slate-600">{phase}</span></span>}
    </div>
  )
}

export interface Col<T> { key: string; header: string; render?: (row: T) => ReactNode; sort?: (row: T) => string | number; className?: string }

export function DataTable<T extends { id: string }>({ rows, cols, pageSize = 12, searchText, testid, empty, onRow }: {
  rows: T[]; cols: Col<T>[]; pageSize?: number; searchText?: (r: T) => string; testid?: string; empty?: string; onRow?: (r: T) => void
}) {
  const [q, setQ] = useState('')
  const [page, setPage] = useState(0)
  const [sortKey, setSortKey] = useState<string | null>(null)
  const [dir, setDir] = useState<1 | -1>(1)
  const filtered = useMemo(() => {
    let r = rows
    if (q && searchText) r = r.filter(x => searchText(x).toLowerCase().includes(q.toLowerCase()))
    const col = cols.find(c => c.key === sortKey)
    if (col?.sort) r = [...r].sort((a, b) => { const x = col.sort!(a), y = col.sort!(b); return (x < y ? -1 : x > y ? 1 : 0) * dir })
    return r
  }, [rows, q, sortKey, dir, cols, searchText])
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const cur = Math.min(page, pages - 1)
  const slice = filtered.slice(cur * pageSize, cur * pageSize + pageSize)
  return (
    <div data-testid={testid}>
      {searchText && (
        <div className="p-3 border-b border-slate-100 flex items-center justify-between gap-3">
          <input className="input max-w-xs" placeholder="Search…" value={q} onChange={e => { setQ(e.target.value); setPage(0) }} aria-label="Search table" />
          <span className="text-xs text-slate-500">{filtered.length} record{filtered.length === 1 ? '' : 's'}</span>
        </div>
      )}
      {filtered.length === 0 ? <Empty title={empty ?? 'No records'} hint={q ? 'Try clearing the search.' : undefined} /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr>{cols.map(c => (
              <th key={c.key} className={`th ${c.sort ? 'cursor-pointer select-none' : ''}`} onClick={() => { if (!c.sort) return; if (sortKey === c.key) setDir(d => (d === 1 ? -1 : 1)); else { setSortKey(c.key); setDir(1) } }}>
                {c.header}{sortKey === c.key ? (dir === 1 ? ' ▲' : ' ▼') : ''}
              </th>))}</tr></thead>
            <tbody>{slice.map(r => (
              <tr key={r.id} className={`hover:bg-slate-50 ${onRow ? 'cursor-pointer' : ''}`} onClick={() => onRow?.(r)} data-testid="row">
                {cols.map(c => <td key={c.key} className={`td ${c.className ?? ''}`}>{c.render ? c.render(r) : String((r as Record<string, unknown>)[c.key] ?? '-')}</td>)}
              </tr>))}</tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between px-3 py-2 text-xs text-slate-500">
          <span>Page {cur + 1} of {pages}</span>
          <span className="flex gap-1"><button className="btn-secondary btn-sm" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Prev</button><button className="btn-secondary btn-sm" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</button></span>
        </div>
      )}
    </div>
  )
}

export function Toasts() {
  const toasts = useStore(s => s.toasts), dismiss = useStore(s => s.dismissToast)
  const cls = { success: 'bg-emerald-600', error: 'bg-red-600', info: 'bg-slate-800', warn: 'bg-amber-600' }
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 w-[min(560px,92vw)]" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'} data-testid={`toast-${t.kind}`} className={`${cls[t.kind]} text-white rounded-md shadow-lg px-4 py-2.5 text-sm flex items-start justify-between gap-3`}>
          <span>{t.text}</span><button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="opacity-80 hover:opacity-100">✕</button>
        </div>
      ))}
    </div>
  )
}
