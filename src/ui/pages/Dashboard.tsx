import { useMemo } from 'react'
import {
  Archive, ArrowUpRight, ClipboardList, Clock, Copy, CreditCard, FileClock, FileWarning, KeyRound, Package, RefreshCw,
  Route, Store, Timer, TriangleAlert, Truck, Users, type LucideIcon,
} from 'lucide-react'
import { useScopedDb, useStore } from '../../store'
import { now, today, fmtDateTime } from '../../lib/clock'
import { docState, isDelayed, kmStatus, matchFeedToTrip } from '../../domain/rules'
import { canRead, routeAllowed } from '../../domain/permissions'
import { Badge, Card, DataTable, OwnershipBadge, Status } from '../components/ui'
import { RoadScene } from '../components/art'
import { StatCard } from '../components/StatCard'
import { go } from '../router'

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

const PILL: Record<'red' | 'amber' | 'violet' | 'green' | 'gray', string> = {
  red: 'bg-red-100 text-red-700', amber: 'bg-amber-100 text-amber-800', violet: 'bg-violet-100 text-violet-700',
  green: 'bg-emerald-100 text-emerald-800', gray: 'bg-slate-100 text-slate-600',
}

/** R-01 Daily transport dashboard + the exception summary that feeds R-22. */
export function Dashboard() {
  const db = useScopedDb()
  const settings = useStore(s => s.settings)
  const role = useStore(s => s.user.role)
  const T = today()
  // a role is sent only the modules it may view: a figure built from a module it cannot see must read "not available", never a misleading 0
  const see = { trips: canRead(role, 'trips'), docs: canRead(role, 'docs'), att: canRead(role, 'attendance'), exp: canRead(role, 'expenses'), erp: canRead(role, 'expenses') || canRead(role, 'integrationHealth') }

  const m = useMemo(() => {
    const at = now()
    const dayTrips = db.trips.filter(t => t.plannedStart.startsWith(T) || t.status === 'started' || t.status === 'in_transit' || t.closedAt?.startsWith(T))
    const count = (st: string) => dayTrips.filter(t => t.status === st).length
    const pendingTripApprovals = new Set(db.approvals.filter(a => a.status === 'pending' && ['km_extension', 'trip_edit', 'stop_sequence', 'allocation_exception'].includes(a.type)).map(a => a.refId))
    const own = dayTrips.filter(t => t.ownership === 'own'), hired = dayTrips.filter(t => t.ownership === 'hired')
    const km = (ts: typeof dayTrips) => ts.reduce((s, t) => s + (t.closingKm != null && t.openingKm != null ? t.closingKm - t.openingKm : 0), 0)

    let expired = 0, expiring = 0
    for (const d of db.docs) {
      if (d.ownerType === 'vendor') continue
      const { state } = docState(d, T, settings.docWarnDays)
      if (state === 'expired') expired++
      if (state === 'expiring') expiring++
    }
    const unmatched = db.feed.filter(f => f.type === 'fastag' && !f.matchedExpenseId && !matchFeedToTrip(db, f).trip).length
    const overrun = db.trips.filter(t => t.status === 'closed' && kmStatus(t, db.approvals.some(a => a.refId === t.id && a.type === 'km_extension' && a.status === 'pending')).state === 'overrun').length
    const running = dayTrips.filter(t => t.status === 'started' || t.status === 'in_transit')
    return {
      dayTrips, planned: count('planned'), allocated: count('allocated'), started: count('started'), inTransit: count('in_transit'),
      delivered: count('delivered'), closed: count('closed'), delayed: dayTrips.filter(t => isDelayed(t, at)).length,
      running: running.length, onSchedule: running.filter(t => !isDelayed(t, at)).length,
      pendingApproval: dayTrips.filter(t => pendingTripApprovals.has(t.id)).length, own, hired,
      ownKm: km(own), hiredKm: km(hired),
      ex: {
        expired, expiring,
        leave: db.attendance.filter(a => a.date === T && (a.status === 'leave' || a.status === 'absent')).length,
        erpFailed: db.expenses.filter(e => e.erpStatus === 'failed').length + db.trips.filter(t => t.erpStatus === 'failed').length,
        duplicates: db.expenses.filter(e => e.flags.includes('DUPLICATE') && e.status !== 'cancelled').length,
        overrun, unmatched,
      },
    }
  }, [db, T, settings.docWarnDays])

  const total = Math.max(1, m.own.length + m.hired.length)
  const ownPct = Math.round((m.own.length / total) * 100)
  const hiredPct = m.own.length + m.hired.length ? 100 - ownPct : 0
  const at = now()
  const veh = (id?: string) => db.vehicles.find(v => v.id === id)
  const drv = (id?: string) => db.drivers.find(d => d.id === id)

  const exceptions = ([
    ['Expired documents (vehicle/driver)', see.docs ? m.ex.expired : null, 'red', '/fleet', 'ex-expired', FileWarning],
    [`Documents expiring within ${settings.docWarnDays} days`, see.docs ? m.ex.expiring : null, 'amber', '/fleet', 'ex-expiring', FileClock],
    ['Drivers on leave / absent today', see.att ? m.ex.leave : null, 'amber', '/attendance', 'ex-leave', Users],
    ['Failed ERP syncs / postings', see.erp && see.trips ? m.ex.erpFailed : null, 'amber', '/integrations', 'ex-erp', RefreshCw],
    ['Duplicate expense entries', see.exp ? m.ex.duplicates : null, 'violet', '/expenses', 'ex-dup', Copy],
    ['Trips over KM target, no extension', see.trips ? m.ex.overrun : null, 'red', '/trips', 'ex-km', Clock],
    ['Unmatched FASTag transactions', see.exp && see.trips ? m.ex.unmatched : null, 'red', '/expenses', 'ex-fastag', CreditCard],
  ] as [string, number | null, 'red' | 'amber' | 'violet', string, string, LucideIcon][])
  const alerts = exceptions.filter(e => e[1]).length
  const ICON_TONE = { red: 'text-red-500', amber: 'text-amber-500', violet: 'text-violet-500' }

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-[26px] leading-9 font-semibold tracking-tight text-brand-950" data-testid="page-title">Daily Transport Dashboard</h1>
        <p className="mt-0.5 text-sm text-slate-500">Fleet operations, active trips and exceptions for today</p>
      </div>
      {!see.trips && <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600" data-testid="no-trip-access">Trip figures are not available to your role. The cards below show only what your role may view.</div>}

      {see.trips && <div className="mb-4 grid gap-4 lg:grid-cols-4">
        <div className="card relative flex min-h-[132px] items-center justify-between gap-4 overflow-hidden px-5 py-4 lg:col-span-3">
          <div className="relative z-10">
            <h2 className="text-lg font-semibold tracking-tight text-brand-950">Today's operations overview</h2>
            <p className="mt-1 text-sm text-slate-500">{plural(m.dayTrips.length, 'trip')} in today's window</p>
          </div>
          <RoadScene className="pointer-events-none absolute inset-y-0 right-36 hidden h-full w-[340px] xl:block" />
          {routeAllowed(role, '/trips') && <button className="btn-secondary relative z-10" onClick={() => go('/trips')}>View all trips<ArrowUpRight size={15} aria-hidden /></button>}
        </div>
        <div className="card flex flex-col justify-center px-5 py-4" data-testid="on-schedule">
          <div className="text-[13px] text-slate-500">Running trips on schedule</div>
          <div className="mt-1 text-2xl font-semibold tracking-tight text-brand-950">{m.running ? `${Math.round((m.onSchedule / m.running) * 100)}%` : '-'}</div>
          <div className="mt-0.5 text-xs text-slate-500">{m.running ? `${m.onSchedule} of ${m.running} within planned end time` : 'No trips running now'}</div>
        </div>
      </div>}

      {see.trips && <div className="grid grid-cols-2 md:grid-cols-4 2xl:grid-cols-8 gap-3 mb-4" data-testid="kpis">
        <StatCard label="Planned" value={m.planned} note={`${plural(m.planned, 'trip')} planned`} icon={Route} accent="blue" testid="kpi-planned" />
        <StatCard label="Allocated" value={m.allocated} note={`${plural(m.allocated, 'trip')} allocated`} icon={ClipboardList} accent="violet" testid="kpi-allocated" />
        <StatCard label="Started" value={m.started} note={`${plural(m.started, 'trip')} started`} icon={KeyRound} accent="cyan" testid="kpi-started" />
        <StatCard label="In transit" value={m.inTransit} note={`${plural(m.inTransit, 'trip')} en route`} icon={Truck} accent="violet" testid="kpi-in_transit" />
        <StatCard label="Delivered" value={m.delivered} note={`${m.delivered} awaiting closure`} icon={Package} accent="green" testid="kpi-delivered" />
        <StatCard label="Closed today" value={m.closed} note={`${plural(m.closed, 'trip')} closed`} icon={Archive} accent="green" testid="kpi-closed" />
        <StatCard label="Delayed" value={m.delayed} note={`${plural(m.delayed, 'delayed trip')}`} icon={Timer} accent="red" testid="kpi-delayed" />
        <StatCard label="Pending approval" value={m.pendingApproval} note={`${m.pendingApproval} pending`} icon={TriangleAlert} accent="amber" testid="kpi-pending" />
      </div>}

      <div className="grid lg:grid-cols-5 gap-4 mb-4">
        {see.trips && <section className="card min-w-0 p-5 lg:col-span-2" data-testid="own-hired">
          <h2 className="text-base font-semibold tracking-tight text-brand-950">Own vs hired (today)</h2>
          <p className="mt-0.5 text-[13px] text-slate-500">Trip split and distance closed</p>
          <div className="mt-4 flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
            <div className="bg-blue-500" style={{ width: `${ownPct}%` }} />
            <div className="bg-violet-500" style={{ width: `${hiredPct}%` }} />
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <div className="min-w-[220px] flex-1 space-y-2.5">
              {([['Own fleet', m.own.length, m.ownKm, ownPct, Truck, 'bg-blue-50 text-blue-600', 'text-blue-600'],
                ['Hired / vendor', m.hired.length, m.hiredKm, hiredPct, Store, 'bg-violet-50 text-violet-600', 'text-violet-600']] as const).map(([label, n, km, pct, Icon, chip, color]) => (
                <div key={label} className="flex items-center gap-3 rounded-xl border border-slate-200/80 px-3 py-2.5">
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${chip}`}><Icon size={17} aria-hidden /></span>
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="text-[13px] font-semibold text-slate-900">{label}</div>
                    <div className="mt-0.5 text-xs text-slate-500">{plural(n, 'trip')} · {km.toLocaleString('en-IN')} km closed</div>
                  </div>
                  <span className={`text-sm font-semibold tabular-nums ${color}`}>{pct}%</span>
                </div>
              ))}
            </div>
            <div className="mx-auto text-center">
              <div className="mx-auto grid h-[76px] w-[76px] place-items-center rounded-full" aria-hidden
                style={{ background: `conic-gradient(#3b82f6 0 ${ownPct}%, #8b5cf6 ${ownPct}% ${ownPct + hiredPct}%, #e2e8f0 0)` }}>
                <span className="h-[52px] w-[52px] rounded-full bg-white" />
              </div>
              <div className="mt-2 text-lg font-semibold leading-none text-brand-950">{m.own.length + m.hired.length}</div>
              <div className="mt-1 text-[11px] text-slate-500">trips today</div>
            </div>
          </div>
        </section>}

        <section className={`card min-w-0 p-5 ${see.trips ? 'lg:col-span-3' : 'lg:col-span-5'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-brand-950">Exceptions needing attention</h2>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs text-slate-600">{plural(alerts, 'alert')} requiring action</span>
          </div>
          <ul className="mt-3 text-sm" data-testid="exceptions">
            {exceptions.map(([label, n, tone, to, id, Icon]) => (
              <li key={id} className="flex items-center justify-between gap-3 py-1.5">
                <span className="flex min-w-0 items-center gap-3 text-slate-700"><Icon size={16} aria-hidden className={`shrink-0 ${ICON_TONE[tone]}`} />{label}</span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${PILL[n === null ? 'gray' : n ? tone : 'green']}`}>
                    {n === null ? <span data-testid={id}>not in your role</span> : <><span data-testid={id}>{n}</span> {n === 1 ? 'issue' : 'issues'}</>}
                  </span>
                  <span className="w-12 text-right">
                    {routeAllowed(role, to) && <button className="inline-flex items-center gap-0.5 text-xs font-medium text-blue-600 hover:underline" onClick={() => go(to)}>View<ArrowUpRight size={13} aria-hidden /></button>}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {see.trips && <Card title={`Trips in today's window (${m.dayTrips.length})`}>
        <DataTable testid="day-trips" rows={m.dayTrips} pageSize={8} empty="No trips in today's window"
          cols={[
            { key: 'tripNo', header: 'Trip', className: 'whitespace-nowrap', render: t => <b>{t.tripNo}</b> },
            { key: 'route', header: 'Route', render: t => <span>{t.plantName.replace('SFPL ', '')} → {t.destinationSummary}</span> },
            { key: 'veh', header: 'Vehicle', className: 'whitespace-nowrap', render: t => <span className="flex items-center gap-1.5">{veh(t.vehicleId)?.regNo ?? '-'} <OwnershipBadge o={t.ownership} /></span> },
            { key: 'drv', header: 'Driver', render: t => drv(t.driverId)?.name ?? <Badge tone="amber">Unallocated</Badge> },
            { key: 'start', header: 'Planned start', render: t => fmtDateTime(t.plannedStart) },
            { key: 'status', header: 'Status', render: t => <span className="flex gap-1"><Status value={t.status} />{isDelayed(t, at) && <Badge tone="red">delayed</Badge>}</span> },
          ]} />
      </Card>}
    </div>
  )
}
