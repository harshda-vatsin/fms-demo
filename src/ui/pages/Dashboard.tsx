import { useMemo } from 'react'
import { useScopedDb, useStore } from '../../store'
import { now, today, fmtDateTime } from '../../lib/clock'
import { docState, isDelayed, kmStatus, matchFeedToTrip } from '../../domain/rules'
import { routeAllowed } from '../../domain/permissions'
import { Badge, Card, DataTable, Kpi, OwnershipBadge, PageHeader, Ribbon, Status } from '../components/ui'
import { go } from '../router'

/** R-01 Daily transport dashboard + the exception summary that feeds R-22. */
export function Dashboard() {
  const db = useScopedDb()
  const settings = useStore(s => s.settings)
  const role = useStore(s => s.user.role)
  const T = today()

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
    return {
      dayTrips, planned: count('planned'), allocated: count('allocated'), started: count('started'), inTransit: count('in_transit'),
      delivered: count('delivered'), closed: count('closed'), delayed: dayTrips.filter(t => isDelayed(t, at)).length,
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
  const at = now()
  const veh = (id?: string) => db.vehicles.find(v => v.id === id)
  const drv = (id?: string) => db.drivers.find(d => d.id === id)

  return (
    <div>
      <PageHeader title="Daily Transport Dashboard" subtitle="Trips planned, allocated, started, in transit, delivered, closed, delayed and pending approval. Own vs hired split." reqs="R-01 · RPT-001 · TRP-002" />
      <Ribbon real="all counts are computed live from the trip, approval, document and attendance records" mocked="ERP, GPS, FASTag and fuel-card feeds are simulated data" />
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-3 mb-4" data-testid="kpis">
        <Kpi label="Planned" value={m.planned} tone="gray" testid="kpi-planned" />
        <Kpi label="Allocated" value={m.allocated} tone="blue" testid="kpi-allocated" />
        <Kpi label="Started" value={m.started} tone="blue" testid="kpi-started" />
        <Kpi label="In transit" value={m.inTransit} tone="blue" testid="kpi-in_transit" />
        <Kpi label="Delivered" value={m.delivered} tone="green" testid="kpi-delivered" />
        <Kpi label="Closed today" value={m.closed} tone="green" testid="kpi-closed" />
        <Kpi label="Delayed" value={m.delayed} tone={m.delayed ? 'red' : 'gray'} testid="kpi-delayed" />
        <Kpi label="Pending approval" value={m.pendingApproval} tone={m.pendingApproval ? 'amber' : 'gray'} testid="kpi-pending" />
      </div>

      <div className="grid lg:grid-cols-3 gap-4 mb-4">
        <Card title="Own vs hired (today)" className="lg:col-span-1">
          <div className="p-4 space-y-3" data-testid="own-hired">
            {[['Own fleet', m.own.length, m.ownKm, 'bg-blue-500'], ['Hired / vendor', m.hired.length, m.hiredKm, 'bg-violet-500']].map(([label, n, km, bar]) => (
              <div key={label as string}>
                <div className="flex justify-between gap-3 text-sm"><span className="whitespace-nowrap">{label}</span><span className="font-semibold">{n as number} trips · {(km as number).toLocaleString('en-IN')} km closed</span></div>
                <div className="h-2 bg-slate-100 rounded mt-1"><div className={`h-2 rounded ${bar}`} style={{ width: `${((n as number) / total) * 100}%` }} /></div>
              </div>
            ))}
          </div>
        </Card>
        <Card title="Exceptions needing attention" className="lg:col-span-2" right={<span className="text-[11px] text-slate-400">feeds R-22</span>}>
          <ul className="divide-y divide-slate-100 text-sm" data-testid="exceptions">
            {[
              ['Expired documents (vehicle/driver)', m.ex.expired, 'red', '/fleet', 'ex-expired'],
              [`Documents expiring within ${settings.docWarnDays} days`, m.ex.expiring, 'amber', '/fleet', 'ex-expiring'],
              ['Drivers on leave / absent today', m.ex.leave, 'amber', '/attendance', 'ex-leave'],
              ['Failed ERP syncs / postings', m.ex.erpFailed, 'red', '/integrations', 'ex-erp'],
              ['Duplicate expense entries', m.ex.duplicates, 'red', '/expenses', 'ex-dup'],
              ['Trips over KM target, no extension', m.ex.overrun, 'red', '/trips', 'ex-km'],
              ['Unmatched FASTag transactions', m.ex.unmatched, 'amber', '/expenses', 'ex-fastag'],
            ].map(([label, n, tone, to, id]) => (
              <li key={id as string} className="flex items-center justify-between px-4 py-2">
                <span>{label as string}</span>
                <span className="flex items-center gap-3">
                  <span data-testid={id as string}><Badge tone={(n as number) ? (tone as 'red' | 'amber') : 'green'}>{n as number}</Badge></span>
                  {routeAllowed(role, to as string) && <button className="text-xs text-brand-600 hover:underline" onClick={() => go(to as string)}>View</button>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <Card title={`Trips in today's window (${m.dayTrips.length})`}>
        <DataTable testid="day-trips" rows={m.dayTrips} pageSize={8} empty="No trips in today's window"
          cols={[
            { key: 'tripNo', header: 'Trip', className: 'whitespace-nowrap', render: t => <b>{t.tripNo}</b> },
            { key: 'route', header: 'Route', render: t => <span>{t.plantName.replace('SFPL ', '')} → {t.destinationSummary}</span> },
            { key: 'veh', header: 'Vehicle', className: 'whitespace-nowrap', render: t => <span className="flex items-center gap-1.5">{veh(t.vehicleId)?.regNo ?? '-'} <OwnershipBadge o={t.ownership} /></span> },
            { key: 'drv', header: 'Driver', render: t => drv(t.driverId)?.name ?? <Badge tone="amber">Unallocated</Badge> },
            { key: 'start', header: 'Planned start', render: t => fmtDateTime(t.plannedStart) },
            { key: 'status', header: 'Status', render: t => <span className="flex gap-1"><Status value={t.status} />{isDelayed(t, at) && <Badge tone="red">delayed</Badge>}</span> },
          ]} />
      </Card>
    </div>
  )
}
