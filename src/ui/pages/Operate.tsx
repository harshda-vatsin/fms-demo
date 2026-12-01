import { useState } from 'react'
import { act, useScopedDb, useStore } from '../../store'
import { can } from '../../domain/permissions'
import { now, fmtDateTime, fmtINR, fmtNum, today } from '../../lib/clock'
import { isDelayed, kmStatus, matchFeedToTrip } from '../../domain/rules'
import { Badge, Card, DataTable, OwnershipBadge, PageHeader, Ribbon, Status, Tabs } from '../components/ui'
import { go } from '../router'
import type { AttendanceStatus } from '../../domain/types'

const okRun = (fn: () => unknown): boolean => {
  try { fn(); return true } catch (e) { useStore.getState().notify('error', e instanceof Error ? e.message : String(e)); return false }
}

export function TripsPage() {
  const db = useScopedDb()
  const [tab, setTab] = useState('all')
  const [own, setOwn] = useState<'all' | 'own' | 'hired'>('all')
  const [resReason, setResReason] = useState('')
  const user = useStore(s => s.user)
  const S = useStore.getState()
  const at = now()
  const importOne = (dcId?: string) => { const t = act(() => S.importDc(dcId)); if (t) go(`/trips/${t.id}`) }
  const [showManual, setShowManual] = useState(false)
  const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); d.setHours(7, 0, 0, 0); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T07:00` }
  const [mf, setMf] = useState({ branch: 'JPR', ownership: 'own' as 'own' | 'hired', vehicleType: 'Truck 6W', loadT: '10', material: '', plannedStart: inDays(1), plannedKm: '300', reason: '', c1: '', t1: '', c2: '', t2: '' })
  const submitManual = () => {
    const stops = [{ customer: mf.c1, city: mf.t1 }, { customer: mf.c2, city: mf.t2 }]
    const t = act(() => S.createManualTrip({ branch: mf.branch, ownership: mf.ownership, vehicleType: mf.vehicleType, loadT: Number(mf.loadT), material: mf.material, plannedStart: mf.plannedStart, plannedKm: Number(mf.plannedKm), stops, reason: mf.reason }))
    if (t) { setShowManual(false); go(`/trips/${t.id}`) }
  }
  const queue = db.offlineEvents.filter(e => e.status !== 'synced' || true).sort((a, b) => b.eventTime.localeCompare(a.eventTime))
  const conflicts = queue.filter(e => e.status === 'conflict' && !e.resolution)
  const veh = (id?: string) => db.vehicles.find(v => v.id === id)
  const drv = (id?: string) => db.drivers.find(d => d.id === id)
  const rows = [...db.trips].sort((a, b) => b.plannedStart.localeCompare(a.plannedStart)).filter(t => own === 'all' || t.ownership === own)

  return (
    <div>
      <PageHeader title="Trips" subtitle="Trip register, ERP import, allocation, trip sheet and KM control. Click a trip to open it." reqs="TRP-001 · TRP-002 · TRP-003 · TRP-008 · TRP-020 · R-02"
        actions={can(user.role, 'trip.create') && <><button className="btn-secondary" data-testid="manual-trip-btn" onClick={() => setShowManual(!showManual)}>New manual trip</button><button className="btn-primary" data-testid="import-erp-btn" onClick={() => importOne()}>Import from ERP (simulated)</button></>} />
      {showManual && can(user.role, 'trip.create') && (
        <Card title="Authorised manual trip entry (no ERP delivery note)" className="mb-4">
          <div className="p-4 space-y-3 text-sm" data-testid="manual-form">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <div><label className="label">Dispatch branch</label><select className="input" value={mf.branch} onChange={e => setMf({ ...mf, branch: e.target.value })} data-testid="mf-branch">{db.branches.map(b => <option key={b.code} value={b.code}>{b.name}</option>)}</select></div>
              <div><label className="label">Ownership</label><select className="input" value={mf.ownership} onChange={e => setMf({ ...mf, ownership: e.target.value as 'own' | 'hired' })} data-testid="mf-ownership"><option value="own">Own</option><option value="hired">Hired</option></select></div>
              <div><label className="label">Vehicle type</label><select className="input" value={mf.vehicleType} onChange={e => setMf({ ...mf, vehicleType: e.target.value })} data-testid="mf-vtype"><option>Truck 10W</option><option>Truck 6W</option><option>LCV</option></select></div>
              <div><label className="label">Load (t)</label><input className="input" value={mf.loadT} onChange={e => setMf({ ...mf, loadT: e.target.value })} data-testid="mf-load" /></div>
              <div><label className="label">Planned start</label><input type="datetime-local" className="input" value={mf.plannedStart} onChange={e => setMf({ ...mf, plannedStart: e.target.value })} data-testid="mf-start" /></div>
              <div><label className="label">Planned KM</label><input className="input" value={mf.plannedKm} onChange={e => setMf({ ...mf, plannedKm: e.target.value })} data-testid="mf-km" /></div>
              <div className="col-span-2"><label className="label">Material</label><input className="input" value={mf.material} onChange={e => setMf({ ...mf, material: e.target.value })} data-testid="mf-material" placeholder="e.g. uPVC pipes (urgent sample order)" /></div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">Unloading point 1: customer</label><input className="input" value={mf.c1} onChange={e => setMf({ ...mf, c1: e.target.value })} data-testid="mf-c1" /></div>
              <div><label className="label">City</label><input className="input" value={mf.t1} onChange={e => setMf({ ...mf, t1: e.target.value })} data-testid="mf-t1" /></div>
              <div><label className="label">Unloading point 2 (optional): customer</label><input className="input" value={mf.c2} onChange={e => setMf({ ...mf, c2: e.target.value })} data-testid="mf-c2" /></div>
              <div><label className="label">City</label><input className="input" value={mf.t2} onChange={e => setMf({ ...mf, t2: e.target.value })} data-testid="mf-t2" /></div>
            </div>
            <input className="input" placeholder="Authorisation reason (mandatory), e.g. approved by branch head, no DC raised yet" value={mf.reason} onChange={e => setMf({ ...mf, reason: e.target.value })} data-testid="mf-reason" />
            <button className="btn-primary" data-testid="mf-submit" onClick={submitManual}>Create manual trip</button>
          </div>
        </Card>)}
      <Ribbon real="import, allocation rules, trip lifecycle, edits, KM approval and offline sync logic" mocked="the ERP delivery notes are seeded sample data; there is no Oracle connection" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'all', label: 'All trips', count: rows.length }, { id: 'dc', label: 'ERP DC inbox', count: db.erpDcs.filter(d => d.status === 'new').length }, { id: 'sync', label: 'Offline sync & exceptions', count: conflicts.length || undefined }]} />
      {tab === 'all' && (
        <Card>
          <div className="px-3 pt-3 flex items-center gap-2 text-sm">
            <span className="text-slate-500">Ownership</span>
            <select className="input w-32" value={own} onChange={e => setOwn(e.target.value as 'all' | 'own' | 'hired')} data-testid="own-filter" aria-label="Ownership filter">
              <option value="all">All</option><option value="own">Own</option><option value="hired">Hired</option>
            </select>
          </div>
          <DataTable testid="trips-table" rows={rows} pageSize={12} onRow={t => go(`/trips/${t.id}`)} searchText={t => `${t.tripNo} ${t.dcNo} ${t.destinationSummary} ${veh(t.vehicleId)?.regNo} ${drv(t.driverId)?.name}`}
            cols={[
              { key: 'tripNo', header: 'Trip', className: 'whitespace-nowrap', sort: t => t.tripNo, render: t => <b>{t.tripNo}</b> },
              { key: 'dc', header: 'DC', render: t => <span className="font-mono text-xs">{t.dcNo ?? '-'}</span> },
              { key: 'route', header: 'Route', render: t => <span>{t.plantName.replace('SFPL ', '')} → {t.destinationSummary}</span> },
              { key: 'veh', header: 'Vehicle', className: 'whitespace-nowrap', render: t => <span className="flex items-center gap-1.5">{veh(t.vehicleId)?.regNo ?? '-'}<OwnershipBadge o={t.ownership} /></span> },
              { key: 'drv', header: 'Driver', render: t => drv(t.driverId)?.name ?? <Badge tone="amber">Unallocated</Badge> },
              { key: 'start', header: 'Planned start', sort: t => t.plannedStart, render: t => fmtDateTime(t.plannedStart) },
              { key: 'status', header: 'Status', render: t => <span className="flex gap-1"><Status value={t.status} />{isDelayed(t, at) && <Badge tone="red">delayed</Badge>}</span> },
              { key: 'sheet', header: 'Sheet', render: t => <Status value={t.sheetStatus} /> },
              {
                key: 'km', header: 'KM actual / allowed', render: t => {
                  const k = kmStatus(t, db.approvals.some(a => a.refId === t.id && a.type === 'km_extension' && a.status === 'pending'))
                  return <span>{k.actual != null ? fmtNum(k.actual) : '-'} / {fmtNum(k.allowed)} {k.state === 'overrun' && <Badge tone="red">+{k.excess} over</Badge>}{k.state === 'extension_pending' && <Badge tone="amber">ext. pending</Badge>}{k.state === 'extension_approved' && <Badge tone="green">ext. approved</Badge>}</span>
                },
              },
              { key: 'erp', header: 'ERP', render: t => <div><Status value={t.erpStatus} />{t.erpError && <div className="text-[11px] text-red-700 mt-0.5 max-w-[220px]">{t.erpError}</div>}</div> },
            ]} />
        </Card>
      )}
      {tab === 'dc' && (
        <Card title="Delivery notes received from ERP (not yet converted to trips)">
          <DataTable testid="dc-table" rows={db.erpDcs} empty="No delivery notes waiting"
            cols={[
              { key: 'dc', header: 'DC no.', render: d => <b className="font-mono">{d.dcNo}</b> },
              { key: 'plant', header: 'Plant', render: d => d.plantName },
              { key: 'lines', header: 'Unloading points', render: d => <span>{d.lines.map(l => `${l.seq}. ${l.city}`).join('  ')}</span> },
              { key: 'load', header: 'Load', render: d => `${d.loadT} t` },
              { key: 'vt', header: 'Vehicle type', render: d => d.vehicleType },
              { key: 'own', header: 'Ownership', render: d => <OwnershipBadge o={d.ownership} /> },
              { key: 'ps', header: 'Planned', render: d => fmtDateTime(d.plannedStart) },
              { key: 'st', header: 'Status', render: d => <Status value={d.status === 'new' ? 'pending' : 'closed'} label={d.status === 'new' ? 'new' : 'imported'} /> },
              { key: 'a', header: '', render: d => <button className="btn-secondary btn-sm" disabled={d.status !== 'new' || !can(user.role, 'trip.create')} data-testid={`import-dc-${d.dcNo}`} onClick={() => importOne(d.id)}>Import</button> },
            ]} />
        </Card>
      )}
      {tab === 'sync' && (
        <div className="space-y-4">
          <Card title={`Exception queue: sync conflicts (${conflicts.length})`}>
            <div className="p-4 space-y-3" data-testid="conflict-queue">
              {!conflicts.length && <div className="text-sm text-slate-500">No conflicts waiting. A conflict appears here when a device event clashes with a change the office made.</div>}
              {conflicts.map(e => (
                <div key={e.id} className="border border-red-200 bg-red-50/40 rounded-md p-3 text-sm" data-testid="conflict-row">
                  <div className="flex items-center gap-2"><Badge tone="red">conflict</Badge><b>{e.summary}</b><span className="text-slate-500">{db.drivers.find(d => d.id === e.driverId)?.name} · {e.deviceId}</span></div>
                  <div className="text-red-700 mt-1">{e.error}</div>
                  <div className="text-xs text-slate-500 mt-1">Event time {fmtDateTime(e.eventTime)} · not synced · attempts {e.attempts}</div>
                  {can(user.role, 'trip.edit') ? (
                    <div className="flex gap-2 mt-2"><input className="input" placeholder="Resolution reason (mandatory)" value={resReason} onChange={x => setResReason(x.target.value)} data-testid="conflict-reason" />
                      <button className="btn-primary whitespace-nowrap" data-testid={`accept-${e.id}`} onClick={() => { if (okRun(() => S.resolveConflict(e.id, 'accepted', resReason))) setResReason('') }}>Accept device event</button>
                      <button className="btn-danger whitespace-nowrap" data-testid={`reject-${e.id}`} onClick={() => { if (okRun(() => S.resolveConflict(e.id, 'rejected', resReason))) setResReason('') }}>Reject</button></div>
                  ) : <div className="text-xs text-slate-500 mt-2">Your role cannot resolve conflicts.</div>}
                </div>))}
            </div>
          </Card>
          <Card title="All device events (event time and sync time kept separate)">
            <DataTable testid="sync-table" rows={queue} pageSize={10} empty="No device events yet. Use the driver app on the right."
              cols={[
                { key: 'e', header: 'Event', render: e => e.summary },
                { key: 'd', header: 'Driver / device', render: e => `${db.drivers.find(d => d.id === e.driverId)?.name} · ${e.deviceId}` },
                { key: 'et', header: 'Event time', render: e => fmtDateTime(e.eventTime) },
                { key: 'st', header: 'Sync time', render: e => (e.syncTime ? fmtDateTime(e.syncTime) : <span className="text-slate-400">not synced</span>) },
                { key: 's', header: 'Status', render: e => <Status value={e.status} /> },
                { key: 'a', header: 'Attempts', render: e => e.attempts },
                { key: 'k', header: 'Idempotency key', render: e => <span className="font-mono text-[11px]">{e.idempotencyKey}</span> },
                { key: 'r', header: 'Note', render: e => <span className="text-xs">{e.error ?? ''}{e.resolution ? ` · ${e.resolution.by} ${e.resolution.action}: ${e.resolution.reason}` : ''}</span> },
              ]} />
          </Card>
        </div>
      )}
    </div>
  )
}

export function AttendancePage() {
  const db = useScopedDb()
  const [tab, setTab] = useState('drivers')
  const user = useStore(s => s.user)
  const S = useStore.getState()
  const [selId, setSelId] = useState<string | null>(null)
  const [newStatus, setNewStatus] = useState<AttendanceStatus>('present'), [reason, setReason] = useState(''), [markReason, setMarkReason] = useState('')
  const T = today()
  const drv = (id: string) => db.drivers.find(d => d.id === id)
  const todays = db.attendance.filter(a => a.date === T)
  const unmarked = db.drivers.filter(d => d.status === 'active' && !todays.some(a => a.driverId === d.id))
  const sel = db.attendance.find(a => a.id === selId)
  const mayMark = can(user.role, 'attendance.mark')
  return (
    <div>
      <PageHeader title="Attendance & Availability" subtitle="Driver attendance with geo-validation, and vehicle availability for the day." reqs="TRP-005 · TRP-006 · TRP-007 · R-04 · R-05" />
      <Ribbon real="status, geo-fence distance check and the allocation block on leave/absent are live" mocked="phone GPS coordinates are seeded" phase="mark / office correction with audit: Phase (b)" />
      <Tabs value={tab} onChange={setTab} tabs={[{ id: 'drivers', label: 'Drivers today', count: todays.length }, { id: 'vehicles', label: 'Vehicles today', count: db.vehicleDay.length }]} />
      {tab === 'drivers' && (
        <Card><DataTable testid="att-table" rows={todays} pageSize={20}
          cols={[
            { key: 'drv', header: 'Driver', render: a => <b>{drv(a.driverId)?.name}</b> },
            { key: 'br', header: 'Branch', render: a => a.branch },
            { key: 'status', header: 'Status', render: a => <Status value={a.status} /> },
            { key: 'src', header: 'Source', render: a => (a.source === 'office' ? <Badge tone="purple">Office</Badge> : 'Mobile') },
            { key: 'time', header: 'Marked at', render: a => fmtDateTime(a.eventTime) },
            { key: 'geo', header: 'Geo-fence', render: a => (a.geoValid == null ? <span className="text-slate-400">n/a</span> : a.geoValid ? <Badge tone="green">{a.distanceM} m, valid</Badge> : <Badge tone="red">{a.distanceM} m, outside</Badge>) },
            { key: 'cor', header: 'Corrections', render: a => a.corrections.length || '-' },
            { key: 'act', header: '', render: a => <button className="btn-secondary btn-sm" data-testid={`att-open-${a.driverId}`} onClick={() => { setSelId(a.id); setNewStatus(a.status); setReason('') }}>{mayMark ? 'Correct' : 'History'}</button> },
          ]} /></Card>
      )}
      {tab === 'drivers' && sel && (
        <Card title={`${drv(sel.driverId)?.name}: attendance record`} className="mt-4">
          <div className="p-4 grid lg:grid-cols-2 gap-4 text-sm" data-testid="att-detail">
            <div className="space-y-2">
              <div>Status <Status value={sel.status} /> · source {sel.source} · marked by <b>{sel.markedBy}</b> at {fmtDateTime(sel.eventTime)}{sel.syncTime && sel.syncTime !== sel.eventTime ? ` (synced ${fmtDateTime(sel.syncTime)})` : ''}</div>
              <div data-testid="att-geo">{sel.geoValid == null ? 'Location validation: not applicable (office entry)' : <>Location validation: <b>{sel.distanceM} m</b> from site, fence {sel.geoValid ? 'valid' : 'EXCEPTION (outside configured radius)'}</>}</div>
              {mayMark && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="label">Office correction (reason mandatory)</div>
                  <select className="input" value={newStatus} onChange={e => setNewStatus(e.target.value as AttendanceStatus)} data-testid="att-form-status"><option value="present">present</option><option value="half_day">half day</option><option value="leave">leave</option><option value="absent">absent</option></select>
                  <input className="input" placeholder="Reason (e.g. phone GPS failed, checked at gate)" value={reason} onChange={e => setReason(e.target.value)} data-testid="att-form-reason" />
                  <button className="btn-primary" data-testid="att-form-save" onClick={() => { if (okRun(() => S.correctAttendance(sel.id, newStatus, reason))) setReason('') }}>Save correction</button>
                </div>)}
            </div>
            <div data-testid="att-history"><div className="label">Corrections and audit history</div>
              {!sel.corrections.length && !db.audit.some(a => a.entityId === sel.id) && <div className="text-xs text-slate-500">No corrections yet.</div>}
              {sel.corrections.map((c, i) => <div key={i} className="text-xs border border-slate-200 rounded px-2 py-1 mb-1"><b>{c.from}</b> → <b>{c.to}</b> by {c.by} · {fmtDateTime(c.at)}<div className="text-slate-600">Reason: {c.reason}</div></div>)}
              {db.audit.filter(a => a.entityId === sel.id).map(a => <div key={a.id} className="text-xs text-slate-600 border-t border-slate-100 py-1" data-testid="att-audit-row">Audit: {a.action.replace(/_/g, ' ')} · {a.field}: {a.oldValue} → {a.newValue} · {a.user} ({a.role}) · {fmtDateTime(a.ts)} · {a.reason}</div>)}
            </div>
          </div>
        </Card>
      )}
      {tab === 'drivers' && (
        <Card title={`Drivers without attendance today (${unmarked.length})`} className="mt-4">
          <div className="p-3" data-testid="unmarked">
            {mayMark && <input className="input max-w-md mb-2" placeholder="Reason for office entry (mandatory)" value={markReason} onChange={e => setMarkReason(e.target.value)} data-testid="mark-reason" />}
            {!unmarked.length && <div className="text-sm text-slate-500">Everyone is marked.</div>}
            {unmarked.map(d => (
              <div key={d.id} className="flex items-center justify-between py-1.5 border-t border-slate-100 text-sm" data-testid="unmarked-row"><span><b>{d.name}</b> <span className="text-slate-400">{d.empNo} · {d.branch}</span></span>
                {mayMark ? <span className="flex gap-1"><button className="btn-secondary btn-sm" data-testid={`mark-present-${d.id}`} onClick={() => { if (okRun(() => S.markAttendance(d.id, 'present', markReason))) setMarkReason('') }}>Mark present</button><button className="btn-secondary btn-sm" onClick={() => { if (okRun(() => S.markAttendance(d.id, 'leave', markReason))) setMarkReason('') }}>Mark leave</button></span> : <Badge tone="amber">not marked</Badge>}</div>))}
          </div>
        </Card>
      )}
      {tab === 'vehicles' && (
        <Card><DataTable testid="vday-table" rows={db.vehicleDay} pageSize={20}
          cols={[
            { key: 'v', header: 'Vehicle', render: x => <b>{db.vehicles.find(v => v.id === x.vehicleId)?.regNo}</b> },
            { key: 'own', header: 'Ownership', render: x => <OwnershipBadge o={db.vehicles.find(v => v.id === x.vehicleId)!.ownership} /> },
            { key: 's', header: 'Day status', render: x => <Status value={x.status} /> },
            { key: 'n', header: 'Note', render: x => x.note ?? '-' },
            { key: 'm', header: 'Marked by', render: x => x.markedBy },
          ]} /></Card>
      )}
    </div>
  )
}
