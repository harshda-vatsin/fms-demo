import { useState } from 'react'
import { Search } from 'lucide-react'
import { useScopedDb, useStore } from '../../store'
import { routeAllowed } from '../../domain/permissions'
import { go } from '../router'

interface Hit { id: string; kind: string; title: string; detail: string; route: string }
const MAX_PER_KIND = 5

/** Header search over the trips, vehicles and drivers the current role has been given; it never offers a screen the role cannot open. */
export function GlobalSearch() {
  const db = useScopedDb(), role = useStore(s => s.user.role)
  const [q, setQ] = useState(''), [open, setOpen] = useState(false)
  const needle = q.trim().toLowerCase()
  const match = (...parts: (string | undefined)[]) => parts.some(p => p?.toLowerCase().includes(needle))

  const hits: Hit[] = needle.length < 2 ? [] : [
    ...(routeAllowed(role, '/trips') ? db.trips.filter(t => match(t.tripNo, t.dcNo, t.destinationSummary)).slice(0, MAX_PER_KIND)
      .map(t => ({ id: t.id, kind: 'Trip', title: t.tripNo, detail: t.destinationSummary, route: `/trips/${t.id}` })) : []),
    ...(routeAllowed(role, '/fleet') ? [
      ...db.vehicles.filter(v => match(v.regNo, v.regNo.replace(/\s/g, ''))).slice(0, MAX_PER_KIND)
        .map(v => ({ id: v.id, kind: 'Vehicle', title: v.regNo, detail: v.type, route: '/fleet' })),
      ...db.drivers.filter(d => match(d.name, d.empNo)).slice(0, MAX_PER_KIND)
        .map(d => ({ id: d.id, kind: 'Driver', title: d.name, detail: d.empNo, route: '/fleet' })),
    ] : []),
  ]
  const pick = (h: Hit) => { setOpen(false); setQ(''); go(h.route) }

  return (
    <div className="relative hidden md:block min-w-0 flex-1 max-w-sm" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <Search size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
      <input className="input !min-h-10 !rounded-xl !pl-10 !shadow-none" data-testid="global-search" aria-label="Search trips, vehicles, drivers" placeholder="Search trips, vehicles, drivers…"
        value={q} onChange={e => { setQ(e.target.value); setOpen(true) }} onFocus={() => setOpen(true)}
        onKeyDown={e => { if (e.key === 'Escape') setOpen(false); if (e.key === 'Enter' && hits[0]) pick(hits[0]) }} />
      {open && needle.length >= 2 && (
        <ul className="absolute left-0 right-0 top-12 z-30 max-h-80 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-pop" data-testid="global-results">
          {hits.length === 0 && <li className="px-4 py-2.5 text-[13px] text-slate-500">No matches</li>}
          {hits.map(h => (
            <li key={`${h.kind}-${h.id}`}>
              <button className="flex w-full items-center gap-3 px-4 py-2 text-left text-[13px] hover:bg-brand-50 focus-visible:bg-brand-50" onClick={() => pick(h)}>
                <span className="w-14 shrink-0 text-[11px] font-semibold uppercase text-slate-400">{h.kind}</span>
                <span className="shrink-0 font-medium text-slate-900">{h.title}</span>
                <span className="truncate text-slate-500">{h.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
