import { useState, type ReactNode } from 'react'
import { act, useScopedDb, useStore } from '../../store'
import { can } from '../../domain/permissions'
import { checkAllocation, hardBlocks, isDelayed, kmStatus, overridable } from '../../domain/rules'
import { fmtDateTime, fmtNum, now, today } from '../../lib/clock'
import { Badge, Card, OwnershipBadge, PageHeader, Status } from '../components/ui'
import { go } from '../router'

const MS_LABEL: Record<string, string> = { trip_start: 'Trip started', loading_arrival: 'Arrived at loading', loading_done: 'Loading done', dispatch: 'Dispatched', stop_arrival: 'Arrived at stop', stop_delivery: 'Delivered', return: 'Returned', trip_close: 'Trip closed' }

function Section({ title, children, testid, right }: { title: string; children: ReactNode; testid?: string; right?: ReactNode }) {
  return <Card title={title} right={right}><div className="p-4 text-sm space-y-3 overflow-x-auto" data-testid={testid}>{children}</div></Card>
}
const Th = ({ children }: { children: ReactNode }) => <th className="th">{children}</th>
/** Runs a guarded action; returns true on success so forms clear only when the rule engine accepted the change. */
const ok = (fn: () => unknown): boolean => {
  try { fn(); return true } catch (e) { useStore.getState().notify('error', e instanceof Error ? e.message : String(e)); return false }
}

export function TripDetail({ id }: { id: string }) {
  const db = useScopedDb()
  const settings = useStore(s => s.settings), user = useStore(s => s.user)
  const S = useStore.getState()
  const trip = db.trips.find(t => t.id === id)

  const [vehicleId, setVehicleId] = useState(''), [driverId, setDriverId] = useState(''), [excReason, setExcReason] = useState('')
  const [order, setOrder] = useState<string[] | null>(null), [seqReason, setSeqReason] = useState('')
  const [kmExtra, setKmExtra] = useState(''), [kmReason, setKmReason] = useState(''), [kmSupport, setKmSupport] = useState('')
  const [eClose, setEClose] = useState(''), [eOpen, setEOpen] = useState(''), [eLoad, setELoad] = useState(''), [eDest, setEDest] = useState(''), [eReason, setEReason] = useState(''), [eStop, setEStop] = useState(''), [eStopKm, setEStopKm] = useState(''), [eStopAt, setEStopAt] = useState(''), [eStopPod, setEStopPod] = useState('')
  const [revReason, setRevReason] = useState(''), [closeExc, setCloseExc] = useState('')

  if (!trip) return <div className="card p-8 text-center" data-testid="trip-missing">Trip not found in your scope. <button className="text-brand-600 underline" onClick={() => go('/trips')}>Back to trips</button></div>

  const veh = (vid?: string) => db.vehicles.find(v => v.id === vid)
  const drv = (did?: string) => db.drivers.find(d => d.id === did)
  const vendor = db.vendors.find(v => v.id === trip.vendorId)
  const canAlloc = can(user.role, 'trip.allocate') && (trip.status === 'planned' || trip.status === 'allocated')
  const canEdit = can(user.role, 'trip.edit')
  const pendingExt = db.approvals.some(a => a.refId === trip.id && a.type === 'km_extension' && a.status === 'pending')
  const km = kmStatus(trip, pendingExt)

  const vehicles = db.vehicles.filter(v => v.ownership === trip.ownership)
  const selV = veh(vehicleId)
  const drivers = db.drivers.filter(d => (trip.ownership === 'own' ? !d.vendorId : !!d.vendorId && (!selV?.vendorId || d.vendorId === selV.vendorId)))
  const result = vehicleId && driverId ? checkAllocation(db, settings, trip, vehicleId, driverId, today()) : null
  const hard = result ? hardBlocks(result) : []
  const ovl = result ? overridable(result) : []

  const ids = trip.stops.map(s => s.id)
  const eff = order ?? ids
  const city = (sid: string) => trip.stops.find(s => s.id === sid)?.city ?? '?'
  const move = (i: number, d: number) => { const o = [...eff]; const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; setOrder(o) }

  const audit = db.audit.filter(a => a.entityId === trip.id)
  const events = db.offlineEvents.filter(e => e.tripId === trip.id)
  const notes = db.notifications.filter(n => n.tripId === trip.id)
  const kmReqs = db.approvals.filter(a => a.refId === trip.id && a.type === 'km_extension')

  const submitEdit = () => {
    const patch: Record<string, string | number | undefined> = {}
    const num = (v: string, cur?: number) => (v.trim() !== '' && Number(v) !== cur ? Number(v) : undefined)
    patch.closingKm = num(eClose, trip.closingKm); patch.openingKm = num(eOpen, trip.openingKm); patch.loadT = num(eLoad, trip.loadT)
    if (eDest.trim() && eDest.trim() !== trip.destinationSummary) patch.destinationSummary = eDest.trim()
    const st = trip.stops.find(x => x.id === eStop)
    if (st) {
      const n = num(eStopKm, st.km); if (n !== undefined) patch[`stop:${st.id}:km`] = n
      if (eStopAt && eStopAt !== (st.deliveredAt ?? '').slice(0, 16)) patch[`stop:${st.id}:deliveredAt`] = new Date(eStopAt).toISOString()
      if (eStopPod.trim() && eStopPod.trim() !== st.podNo) patch[`stop:${st.id}:podNo`] = eStopPod.trim()
    }
    const r = act(() => S.amendTrip(trip.id, patch, eReason))
    if (r) { setEClose(''); setEOpen(''); setELoad(''); setEDest(''); setEReason(''); setEStop(''); setEStopKm(''); setEStopAt(''); setEStopPod('') }
  }

  return (
    <div>
      <button className="text-xs text-brand-600 mb-2" onClick={() => go('/trips')} data-testid="back-trips">‹ All trips</button>
      <PageHeader title={trip.tripNo} subtitle={`${trip.plantName} → ${trip.destinationSummary}`} reqs="TRP-001 · TRP-008 · TRP-013 · TRP-014 · TRP-017 · BR-03 · BR-05 · BR-07" />
      <div className="flex flex-wrap items-center gap-2 mb-4" data-testid="trip-title">
        <Status value={trip.status} />{isDelayed(trip, now()) && <Badge tone="red">delayed</Badge>}<OwnershipBadge o={trip.ownership} />
        <Badge tone="gray">Sheet: {trip.sheetStatus}</Badge><Status value={trip.erpStatus} label={`ERP ${trip.erpStatus.replace('_', ' ')}`} />
        {trip.dcNo && <span className="text-xs font-mono text-slate-500">{trip.dcNo}{trip.origin === 'erp' ? ' · from ERP (simulated)' : ''}</span>}
        {trip.origin === 'manual' && <Badge tone="amber">Manual entry (non-ERP)</Badge>}
        {vendor && <span className="text-xs text-slate-600">Vendor: <b data-testid="trip-vendor">{vendor.name}</b> ({vendor.code})</span>}
        <span className="text-xs text-slate-500">Load {trip.loadT} t · planned {fmtDateTime(trip.plannedStart)}</span>
      </div>

      <div className="grid xl:grid-cols-2 gap-4">
        <Section title="Allocation" testid="alloc-panel">
          <div className="text-slate-600">Current: <b data-testid="alloc-current">{veh(trip.vehicleId)?.regNo ?? 'unallocated'}</b> · <b>{drv(trip.driverId)?.name ?? 'no driver'}</b></div>
          {canAlloc ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <div><label className="label">Vehicle ({trip.ownership})</label>
                  <select className="input" value={vehicleId} onChange={e => { setVehicleId(e.target.value); setDriverId('') }} data-testid="alloc-vehicle"><option value="">Select…</option>{vehicles.map(v => <option key={v.id} value={v.id}>{v.regNo} · {v.type}</option>)}</select></div>
                <div><label className="label">Driver</label>
                  <select className="input" value={driverId} onChange={e => setDriverId(e.target.value)} data-testid="alloc-driver"><option value="">Select…</option>{drivers.map(d => <option key={d.id} value={d.id}>{d.name} ({d.empNo})</option>)}</select></div>
              </div>
              {result && (
                <div className="space-y-1" data-testid="alloc-preview">
                  {result.blocks.map((b, i) => <div key={i} className="text-xs rounded px-2 py-1 bg-red-50 text-red-700">⛔ <b>{b.code}</b> {b.message}{b.overrideable ? ' (needs a recorded exception)' : ''}</div>)}
                  {result.warns.map((b, i) => <div key={i} className="text-xs rounded px-2 py-1 bg-amber-50 text-amber-800">⚠ <b>{b.code}</b> {b.message}</div>)}
                  {result.ok && !result.warns.length && <div className="text-xs rounded px-2 py-1 bg-emerald-50 text-emerald-700">✓ Vehicle and driver are eligible</div>}
                </div>)}
              {ovl.length > 0 && hard.length === 0 && <div><label className="label">Authorised exception: reason (BR-03)</label><input className="input" value={excReason} onChange={e => setExcReason(e.target.value)} data-testid="alloc-exception-reason" placeholder="Why is an overlapping allocation acceptable?" /></div>}
              <button className="btn-primary" disabled={!vehicleId || !driverId} data-testid="alloc-btn" onClick={() => { if (act(() => S.allocateTrip(trip.id, vehicleId, driverId, excReason))) { setVehicleId(''); setDriverId(''); setExcReason('') } }}>Allocate and notify driver</button>
            </>) : <div className="text-xs text-slate-500">{can(user.role, 'trip.allocate') ? 'Allocation is closed for this trip status.' : `Your role (${user.role}) cannot allocate.`}</div>}
          {trip.exceptions.length > 0 && <div data-testid="exceptions-list"><div className="label">Recorded exceptions</div>{trip.exceptions.map(x => <div key={x.id} className="text-xs border border-slate-200 rounded px-2 py-1 mb-1"><Badge tone="amber">{x.kind}</Badge> {x.detail}<div className="text-slate-600">Reason: {x.reason} · requested by {x.by} · {fmtDateTime(x.at)}{x.approvedBy && <> · <b>approved by {x.approvedBy}</b></>}</div></div>)}</div>}
        </Section>

        <Section title="Unloading points and sequence (TRP-003, TRP-013)" testid="stops-panel">
          <table className="w-full text-xs" data-testid="stops-table"><thead><tr><Th>Seq</Th><Th>DC line</Th><Th>Customer</Th><Th>City</Th><Th>Status</Th><Th>Delivered</Th><Th>KM</Th><Th>Proof</Th></tr></thead>
            <tbody>{trip.stops.map(s => (
              <tr key={s.id} data-testid="stop-row"><td className="td font-semibold">{s.seq}{s.originalSeq !== s.seq && <span className="text-amber-700"> (orig {s.originalSeq})</span>}</td><td className="td">{s.dcLine}</td><td className="td">{s.customer}</td><td className="td">{s.city}</td><td className="td"><Status value={s.status} /></td><td className="td">{s.deliveredAt ? fmtDateTime(s.deliveredAt) : '-'}</td><td className="td">{s.km ?? '-'}</td><td className="td">{s.photo ?? (s.status === 'delivered' ? <span className="text-red-700" data-testid="proof-missing">{s.proofNote ?? 'missing'}</span> : '-')}</td></tr>))}</tbody></table>
          {can(user.role, 'trip.seqchange') && trip.status !== 'closed' && trip.stops.length > 1 && (
            <div className="border-t border-slate-100 pt-3 space-y-2" data-testid="seq-panel">
              <div className="label">Request a sequence change (office only; needs reason + approval)</div>
              {eff.map((sid, i) => <div key={sid} className="flex items-center gap-2 text-xs"><span className="w-5 text-center font-semibold">{i + 1}</span><span className="flex-1">{city(sid)}</span>
                <button className="btn-secondary btn-sm" data-testid={`seq-up-${i}`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button><button className="btn-secondary btn-sm" data-testid={`seq-down-${i}`} disabled={i === eff.length - 1} onClick={() => move(i, 1)}>↓</button></div>)}
              <input className="input" placeholder="Reason (mandatory)" value={seqReason} onChange={e => setSeqReason(e.target.value)} data-testid="seq-reason" />
              <button className="btn-secondary" data-testid="seq-submit" onClick={() => { if (ok(() => S.reorderStops(trip.id, eff, seqReason))) { setOrder(null); setSeqReason('') } }}>Send for approval</button>
            </div>)}
          {trip.seqRevisions.length > 0 && <div data-testid="seq-revisions"><div className="label">Sequence history (original and revised preserved)</div>{trip.seqRevisions.map(r => (
            <div key={r.id} className="text-xs border border-slate-200 rounded px-2 py-1 mb-1"><Status value={r.status} /> <span className="text-slate-500">{r.requestedBy} · {fmtDateTime(r.at)}</span><div>Original: {r.originalOrder.map(city).join(' → ')}</div><div>Revised: {r.revisedOrder.map(city).join(' → ')}</div><div className="text-slate-600">Reason: {r.reason}</div></div>))}</div>}
        </Section>

        <Section title="Kilometres and extension (TRP-017, BR-06)" testid="km-panel">
          <dl className="grid grid-cols-3 gap-2 text-xs">
            {[['Opening KM', trip.openingKm != null ? fmtNum(trip.openingKm) : '-'], ['Closing KM', trip.closingKm != null ? fmtNum(trip.closingKm) : '-'], ['Actual KM', km.actual != null ? fmtNum(km.actual) : '-'],
              ['Target KM', fmtNum(trip.targetKm)], ['Approved extra KM', fmtNum(trip.approvedExtraKm)], ['Allowed KM', fmtNum(km.allowed)]].map(([k, v]) => <div key={k} className="border border-slate-200 rounded p-2"><dt className="text-slate-500">{k}</dt><dd className="font-semibold text-base" data-testid={`km-${k}`}>{v}</dd></div>)}
          </dl>
          <div data-testid="km-state">{km.state === 'overrun' && <Badge tone="red">{km.excess} km over target: extension approval required</Badge>}{km.state === 'extension_pending' && <Badge tone="amber">Extension pending approval ({km.excess} km over)</Badge>}{km.state === 'extension_approved' && <Badge tone="green">Within approved extension</Badge>}{km.state === 'within' && <Badge tone="green">Within target</Badge>}</div>
          {canEdit && trip.vehicleId && (
            <div className="border-t border-slate-100 pt-3 space-y-2">
              <div className="label">Request additional target KM</div>
              <div className="grid grid-cols-3 gap-2"><div><label className="label">Additional KM</label><input className="input" inputMode="numeric" value={kmExtra} onChange={e => setKmExtra(e.target.value)} data-testid="km-extra" placeholder={km.excess ? String(km.excess) : ''} /></div>
                <div className="col-span-2"><label className="label">Reason</label><input className="input" value={kmReason} onChange={e => setKmReason(e.target.value)} data-testid="km-reason" /></div></div>
              <input className="input" placeholder="Supporting details (e.g. customer email, diversion order)" value={kmSupport} onChange={e => setKmSupport(e.target.value)} data-testid="km-support" />
              <button className="btn-primary" data-testid="km-submit" onClick={() => { if (ok(() => S.requestKmExtension(trip.id, Number(kmExtra), kmReason, kmSupport))) { setKmExtra(''); setKmReason(''); setKmSupport('') } }}>Send for approval</button>
            </div>)}
          {kmReqs.length > 0 && <div data-testid="km-requests">{kmReqs.map(a => (
            <div key={a.id} className="text-xs border border-slate-200 rounded px-2 py-1 mb-1"><Status value={a.status} /> +{String(a.details['Requested additional KM'])} km · {a.reason}<div className="text-slate-500">{a.history.map(h => `${h.by} ${h.action}${h.comment ? ` ("${h.comment}")` : ''}`).join(' → ')}</div></div>))}</div>}
        </Section>

        <Section title="Trip sheet: edit, approval route and amendments (TRP-014, BR-05)" testid="sheet-panel">
          <div className="text-xs text-slate-600" data-testid="sheet-mode">
            {trip.sheetStatus === 'open' && 'Sheet is OPEN: edits apply immediately and are audited with old value, new value, user, time and reason.'}
            {(trip.sheetStatus === 'submitted' || trip.sheetStatus === 'approved') && <>Sheet is <b>{trip.sheetStatus.toUpperCase()}</b>: an edit keeps the old value and is routed to the <b>Transport Manager</b> for approval before it takes effect.</>}
            {trip.sheetStatus === 'posted' && <>Sheet is <b>POSTED to ERP ({trip.erpTripRef})</b>: it is locked. Only a controlled amendment / reversal with approval is allowed.</>}
          </div>
          {trip.status === 'closed' && trip.sheetStatus === 'open' && can(user.role, 'trip.submit') && <button className="btn-primary" data-testid="submit-sheet-btn" onClick={() => act(() => S.submitSheet(trip.id))}>Submit trip sheet</button>}
          {canEdit && trip.sheetStatus !== 'posted' && (
            <div className="space-y-2" data-testid="edit-form">
              <div className="grid grid-cols-3 gap-2">
                <div><label className="label">Opening KM</label><input className="input" placeholder={String(trip.openingKm ?? '')} value={eOpen} onChange={e => setEOpen(e.target.value)} data-testid="edit-openingKm" /></div>
                <div><label className="label">Closing KM</label><input className="input" placeholder={String(trip.closingKm ?? '')} value={eClose} onChange={e => setEClose(e.target.value)} data-testid="edit-closingKm" /></div>
                <div><label className="label">Load (t)</label><input className="input" placeholder={String(trip.loadT)} value={eLoad} onChange={e => setELoad(e.target.value)} data-testid="edit-loadT" /></div>
              </div>
              <input className="input" placeholder={`Route: ${trip.destinationSummary}`} value={eDest} onChange={e => setEDest(e.target.value)} data-testid="edit-dest" />
              {trip.stops.some(x => x.status === 'delivered') && (
                <div className="border border-slate-200 rounded p-2 space-y-2" data-testid="edit-stop-form">
                  <label className="label">Correct a delivery detail (stop level)</label>
                  <select className="input" value={eStop} onChange={e => setEStop(e.target.value)} data-testid="edit-stop-select"><option value="">Select a delivered stop…</option>{trip.stops.filter(x => x.status === 'delivered').map(x => <option key={x.id} value={x.id}>{x.seq}. {x.city} · {x.customer}</option>)}</select>
                  {eStop && <div className="grid grid-cols-3 gap-2">
                    <input className="input" placeholder={`KM: ${trip.stops.find(x => x.id === eStop)?.km ?? ''}`} value={eStopKm} onChange={e => setEStopKm(e.target.value)} data-testid="edit-stop-km" />
                    <input className="input" type="datetime-local" value={eStopAt} onChange={e => setEStopAt(e.target.value)} data-testid="edit-stop-at" />
                    <input className="input" placeholder={`POD: ${trip.stops.find(x => x.id === eStop)?.podNo ?? ''}`} value={eStopPod} onChange={e => setEStopPod(e.target.value)} data-testid="edit-stop-pod" />
                  </div>}
                </div>)}
              <input className="input" placeholder="Reason for the change (mandatory)" value={eReason} onChange={e => setEReason(e.target.value)} data-testid="edit-reason" />
              <button className="btn-primary" data-testid="edit-submit" onClick={submitEdit}>Save edit</button>
            </div>)}
          {canEdit && trip.sheetStatus === 'posted' && (
            <div className="space-y-2" data-testid="reversal-form">
              <button className="btn-secondary" data-testid="direct-edit-try" onClick={() => act(() => S.amendTrip(trip.id, { closingKm: (trip.closingKm ?? 0) + 1 }, 'Direct edit attempt on posted sheet'))}>Try a direct edit (blocked)</button>
              <input className="input" placeholder="Reason for reversal (mandatory)" value={revReason} onChange={e => setRevReason(e.target.value)} data-testid="reversal-reason" />
              <button className="btn-primary" data-testid="reversal-btn" onClick={() => { if (ok(() => S.requestReversal(trip.id, revReason))) setRevReason('') }}>Request controlled reversal</button>
            </div>)}
          {trip.amendments.length > 0 && (
            <div data-testid="amend-list"><div className="label">Amendment history</div>{[...trip.amendments].reverse().map(a => (
              <div key={a.id} className="text-xs border border-slate-200 rounded p-2 mb-1.5">
                <div className="flex items-center gap-2"><Status value={a.status === 'applied' ? 'closed' : a.status === 'approved' ? 'approved' : a.status === 'pending' ? 'pending' : 'rejected'} label={a.status} /><span className="text-slate-500">{a.by} · {fmtDateTime(a.at)}</span>{a.approvalId && <button className="text-brand-600 underline" onClick={() => go('/approvals')}>Approval route: Transport Manager ({a.approvalId})</button>}</div>
                {a.changes.map(c => <div key={c.field} className="mt-0.5"><b>{c.label}</b>: <span className="line-through text-red-700">{c.oldValue}</span> → <span className="text-emerald-700 font-semibold">{c.newValue}</span></div>)}
                <div className="text-slate-600 mt-0.5">Reason: {a.reason}</div></div>))}</div>)}
        </Section>

        {trip.status !== 'closed' && can(user.role, 'trip.close') && (
          <Section title="Closure exception (BR-07)" testid="closure-panel">
            <div className="text-xs text-slate-600">Closure needs the start odometer, every delivery with photo and KM, and expense bills. If one is genuinely missing, an <b>approved exception</b> lets the driver close with it flagged. The approver and reason are recorded.</div>
            {db.approvals.filter(a => a.refId === trip.id && a.type === 'closure_exception' && a.status === 'pending').map(a => <div key={a.id} className="text-xs rounded px-2 py-1 bg-amber-50 text-amber-800" data-testid="closure-exc-pending">Exception request pending with the Transport Manager ({a.id}): {a.reason}</div>)}
            <div className="flex gap-2"><input className="input" placeholder="Reason for exception (mandatory)" value={closeExc} onChange={e => setCloseExc(e.target.value)} data-testid="closure-exc-reason" />
              {can(user.role, 'approval.decide')
                ? <button className="btn-primary whitespace-nowrap" data-testid="closure-exc-btn" onClick={() => { if (ok(() => S.recordClosureException(trip.id, closeExc))) setCloseExc('') }}>Approve and record</button>
                : <button className="btn-secondary whitespace-nowrap" data-testid="closure-exc-btn" onClick={() => { if (ok(() => S.requestClosureException(trip.id, closeExc))) setCloseExc('') }}>Request approval</button>}</div>
          </Section>)}

        <Section title="Milestones (event time and sync time kept separate, BR-14)" testid="milestones">
          <table className="w-full text-xs"><thead><tr><Th>Milestone</Th><Th>KM</Th><Th>Event time</Th><Th>Sync time</Th><Th>By / device</Th></tr></thead>
            <tbody>{trip.milestones.map(m => <tr key={m.id} data-testid="milestone-row"><td className="td">{MS_LABEL[m.type]}{m.stopId ? ` · ${city(m.stopId)}` : ''}</td><td className="td">{m.km != null ? fmtNum(m.km) : '-'}</td><td className="td">{fmtDateTime(m.eventTime)}</td><td className="td">{m.syncTime ? fmtDateTime(m.syncTime) : '-'}</td><td className="td">{m.by}{m.device ? ` · ${m.device}` : ''}</td></tr>)}
              {!trip.milestones.length && <tr><td className="td text-slate-500" colSpan={5}>No milestones yet.</td></tr>}</tbody></table>
        </Section>

        <Section title="Driver app notifications (TRP-009)" testid="notif-list">
          {!notes.length && <div className="text-xs text-slate-500">None sent yet. Allocating a driver notifies the app.</div>}
          {notes.map(n => <div key={n.id} className="text-xs border border-slate-200 rounded px-2 py-1" data-testid="notif-row"><b>{n.title}</b> to {drv(n.driverId)?.name} · {fmtDateTime(n.ts)}<div className="text-slate-600">{n.body}</div></div>)}
        </Section>

        <Section title="Device events for this trip" testid="events-panel">
          <table className="w-full text-xs"><thead><tr><Th>Event</Th><Th>Event time</Th><Th>Sync time</Th><Th>Status</Th></tr></thead>
            <tbody>{events.map(e => <tr key={e.id} data-testid="event-row"><td className="td">{e.summary}</td><td className="td">{fmtDateTime(e.eventTime)}</td><td className="td">{e.syncTime ? fmtDateTime(e.syncTime) : '-'}</td><td className="td"><Status value={e.status} />{e.error && <div className="text-red-700">{e.error}</div>}</td></tr>)}
              {!events.length && <tr><td className="td text-slate-500" colSpan={4}>No device events.</td></tr>}</tbody></table>
        </Section>
      </div>

      <div className="mt-4"><Section title="Audit trail for this trip (NFR-06, BR-13)" testid="audit-panel">
        <div className="overflow-x-auto"><table className="w-full text-xs" data-testid="audit-table"><thead><tr><Th>When</Th><Th>User</Th><Th>Action</Th><Th>Field</Th><Th>Old value</Th><Th>New value</Th><Th>Reason</Th></tr></thead>
          <tbody>{audit.map(a => <tr key={a.id} data-testid="audit-row"><td className="td whitespace-nowrap">{fmtDateTime(a.ts)}</td><td className="td whitespace-nowrap">{a.user} <span className="text-slate-400">{a.role}{a.device ? ` · ${a.device}` : ''}</span></td><td className="td">{a.action.replace(/_/g, ' ')}</td><td className="td">{a.field ?? '-'}</td><td className="td">{a.oldValue ?? '-'}</td><td className="td">{a.newValue ?? '-'}</td><td className="td">{a.reason ?? '-'}</td></tr>)}
            {!audit.length && <tr><td className="td text-slate-500" colSpan={7}>No audit entries yet for this trip.</td></tr>}</tbody></table></div>
      </Section></div>
    </div>
  )
}
