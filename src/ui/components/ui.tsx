import { useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp, ChevronsUpDown, CircleAlert, CircleCheck, Inbox, Info, Search, TriangleAlert, X } from 'lucide-react'
import { useStore } from '../../store'
import { PageStats } from './PageStats'

export type Tone = 'green' | 'amber' | 'red' | 'blue' | 'gray' | 'purple'

const TONE_CLS: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  red: 'bg-red-50 text-red-700 ring-red-600/20',
  blue: 'bg-brand-50 text-brand-700 ring-brand-600/20',
  gray: 'bg-slate-50 text-slate-600 ring-slate-500/20',
  purple: 'bg-violet-50 text-violet-700 ring-violet-600/20',
}
const DOT_CLS: Record<Tone, string> = { green: 'bg-emerald-600', amber: 'bg-amber-500', red: 'bg-red-600', blue: 'bg-brand-500', gray: 'bg-slate-400', purple: 'bg-violet-500' }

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
  return <span title={title} className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium ring-1 ring-inset whitespace-nowrap ${TONE_CLS[tone]}`}>{children}</span>
}
export function Status({ value, label }: { value: string; label?: string }) {
  const tone = toneOf(value)
  return <Badge tone={tone}><span aria-hidden className={`h-1.5 w-1.5 rounded-full ${DOT_CLS[tone]}`} />{label ?? value.replace(/_/g, ' ')}</Badge>
}
export const OwnershipBadge = ({ o }: { o: 'own' | 'hired' }) => <Badge tone={o === 'own' ? 'blue' : 'purple'}>{o === 'own' ? 'Own' : 'Hired'}</Badge>

export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 mb-5">
        <h1 className="text-[26px] leading-9 font-semibold tracking-tight text-brand-950" data-testid="page-title">{title}</h1>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      <PageStats />
    </>
  )
}

export function Card({ title, right, children, className = '' }: { title?: string; right?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card min-w-0 ${className}`}>
      {title && <header className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100"><h2 className="text-base font-semibold tracking-tight text-brand-950">{title}</h2>{right}</header>}
      <div>{children}</div>
    </section>
  )
}

export function Tabs({ tabs, value, onChange }: { tabs: { id: string; label: string; count?: number }[]; value: string; onChange: (id: string) => void }) {
  return (
    <div className="flex w-fit max-w-full gap-1 rounded-xl border border-slate-200/80 bg-white p-1 shadow-card mb-4 overflow-x-auto overflow-y-hidden" role="tablist">
      {tabs.map(t => (
        <button key={t.id} role="tab" aria-selected={value === t.id} data-testid={`tab-${t.id}`} onClick={() => onChange(t.id)}
          className={`h-8 rounded-lg px-3.5 text-[13px] font-medium whitespace-nowrap transition-colors ${value === t.id ? 'bg-indigo-100/70 font-semibold text-indigo-700' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`}>
          {t.label}{t.count != null && <span className={`ml-2 text-[11px] tabular-nums rounded-full px-1.5 py-0.5 ${value === t.id ? 'bg-white text-indigo-700' : 'bg-slate-100 text-slate-600'}`}>{t.count}</span>}
        </button>
      ))}
    </div>
  )
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="py-12 px-4 text-center" data-testid="empty-state">
      <span className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-full bg-slate-100 text-slate-400"><Inbox size={18} aria-hidden /></span>
      <div className="text-slate-700 font-medium">{title}</div>
      {hint && <div className="text-slate-500 text-[13px] mt-1">{hint}</div>}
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
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
          <div className="relative w-full max-w-xs">
            <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className="input !pl-9" placeholder="Search…" value={q} onChange={e => { setQ(e.target.value); setPage(0) }} aria-label="Search table" />
          </div>
          <span className="text-xs tabular-nums text-slate-500 whitespace-nowrap">{filtered.length} record{filtered.length === 1 ? '' : 's'}</span>
        </div>
      )}
      {filtered.length === 0 ? <Empty title={empty ?? 'No records'} hint={q ? 'Try clearing the search.' : undefined} /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr>{cols.map(c => (
              <th key={c.key} aria-sort={sortKey === c.key ? (dir === 1 ? 'ascending' : 'descending') : undefined} className={`th ${c.sort ? 'cursor-pointer select-none hover:text-slate-800' : ''}`} onClick={() => { if (!c.sort) return; if (sortKey === c.key) setDir(d => (d === 1 ? -1 : 1)); else { setSortKey(c.key); setDir(1) } }}>
                <span className="inline-flex items-center gap-1">{c.header}{c.sort && (sortKey !== c.key ? <ChevronsUpDown size={12} aria-hidden className="text-slate-300" /> : dir === 1 ? <ChevronUp size={12} aria-hidden /> : <ChevronDown size={12} aria-hidden />)}</span>
              </th>))}</tr></thead>
            <tbody>{slice.map(r => (
              <tr key={r.id} className={`transition-colors hover:bg-brand-50/50 ${onRow ? 'cursor-pointer' : ''}`} onClick={() => onRow?.(r)} data-testid="row">
                {cols.map(c => <td key={c.key} className={`td ${c.className ?? ''}`}>{c.render ? c.render(r) : String((r as Record<string, unknown>)[c.key] ?? '-')}</td>)}
              </tr>))}</tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between px-4 py-2.5 text-xs tabular-nums text-slate-500">
          <span>Page {cur + 1} of {pages}</span>
          <span className="flex gap-1"><button className="btn-secondary btn-sm" disabled={cur === 0} onClick={() => setPage(cur - 1)}>Prev</button><button className="btn-secondary btn-sm" disabled={cur >= pages - 1} onClick={() => setPage(cur + 1)}>Next</button></span>
        </div>
      )}
    </div>
  )
}

export function Toasts() {
  const toasts = useStore(s => s.toasts), dismiss = useStore(s => s.dismissToast)
  const look = { success: [CircleCheck, 'text-emerald-600'], error: [CircleAlert, 'text-red-600'], info: [Info, 'text-brand-500'], warn: [TriangleAlert, 'text-amber-600'] } as const
  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 w-[min(520px,92vw)]" aria-live="polite">
      {toasts.map(t => { const [Icon, color] = look[t.kind]; return (
        <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'} data-testid={`toast-${t.kind}`} className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-[13px] text-slate-800 shadow-pop">
          <Icon size={17} aria-hidden className={`mt-px shrink-0 ${color}`} />
          <span className="flex-1">{t.text}</span>
          <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="shrink-0 text-slate-400 hover:text-slate-700"><X size={15} aria-hidden /></button>
        </div>
      ) })}
    </div>
  )
}
