import { useState } from 'react'
import { useStore } from '../store'
import { overlayTrip, phoneTripsFor } from '../domain/events'
import { api, HOSTED, type SessionUser } from '../lib/api'
import { closureIssues, currentVersion, docState, lastReading, nextStop, overLimit } from '../domain/rules'
import { EXPENSE_HEADS } from '../domain/seed'
import { fmtDate, fmtDateTime, today } from '../lib/clock'
import { Badge, Status } from './components/ui'
import type { OfflineEvent, Trip } from '../domain/types'

/** Run a guarded store action from the phone; rule violations become an error toast. Returns success. */
function run(fn: () => void): boolean {
  try { fn(); return true } catch (e) { useStore.getState().notify('error', e instanceof Error ? e.message : String(e)); return false }
}
const MS_LABEL: Record<string, string> = { trip_start: 'Trip started', loading_arrival: 'Arrived at loading', loading_done: 'Loading done', dispatch: 'Dispatched', stop_arrival: 'Arrived at stop', stop_delivery: 'Delivered', return: 'Returned', trip_close: 'Trip closed' }
const QUICK = ['D-01', 'D-02', 'D-07', 'D-11', 'D-12', 'D-13', 'D-18']

export function PhoneApp() {
  const driverId = useStore(s => s.phone.driverId)
  return <div className="h-full flex flex-col text-[12px]" data-testid="phone-screen">{driverId ? <Home driverId={driverId} /> : <Login />}</div>
}

function Login() {
  const drivers = useStore(s => s.db.drivers), login = useStore(s => s.driverLogin)
  const [emp, setEmp] = useState(''), [pin, setPin] = useState('')
  const signIn = async () => {
    if (!HOSTED) { run(() => login(emp, pin)); return }
    try {
      const r = await api<{ user: SessionUser }>('POST', '/api/auth/driver-login', { empNo: emp, pin })
      useStore.getState().driverSignedIn(r.user.driverId!)
    } catch (e) { useStore.getState().notify('error', e instanceof Error ? e.message : String(e)); setPin('') }
  }
  return (
    <>
      <div className="bg-brand-700 text-white px-4 pt-7 pb-3"><div className="text-[11px] opacity-80">SFPL Driver</div><div className="font-semibold text-sm">Sign in</div></div>
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        <input className="input" placeholder="Employee / vendor ID" value={emp} onChange={e => setEmp(e.target.value)} data-testid="ph-emp" />
        <input className="input" placeholder="PIN" type="password" value={pin} onChange={e => setPin(e.target.value)} data-testid="ph-pin" />
        <button className="btn-primary w-full" data-testid="ph-login" onClick={() => void signIn()}>Sign in</button>
        <div className="pt-2 text-[10px] uppercase font-semibold text-slate-400">{HOSTED ? 'Driver IDs (the PIN comes from the presenter)' : 'Demo drivers (PIN 1234)'}</div>
        {QUICK.map(id => drivers.find(x => x.id === id)).filter(<T,>(d: T | undefined): d is T => !!d).map(d => { const id = d.id; return (
          <button key={id} className="btn-secondary w-full justify-between" data-testid={`ph-quick-${d.empNo}`} onClick={() => (HOSTED ? setEmp(d.empNo) : run(() => login(d.empNo, '1234')))}>
            <span>{d.name}</span><span className="text-[10px] text-slate-500">{d.vendorId ? 'hired' : 'own'} · {d.empNo}</span>
          </button>) })}
      </div>
    </>
  )
}

function Home({ driverId }: { driverId: string }) {
  const db = useStore(s => s.db), phone = useStore(s => s.phone), logout = useStore(s => s.driverLogout)
  const [tab, setTab] = useState<'trips' | 'alerts' | 'docs' | 'sync'>('trips')
  const [tripId, setTripId] = useState<string | null>(null)
  const drv = db.drivers.find(d => d.id === driverId)!
  const pending = db.offlineEvents.filter(e => e.driverId === driverId && ['pending', 'failed', 'conflict'].includes(e.status) && !e.resolution).length

  return (
    <>
      <div className="bg-brand-700 text-white px-3 pt-7 pb-2">
        <div className="flex items-center justify-between">
          <div><div className="font-semibold text-sm" data-testid="ph-driver-name">{drv.name}</div><div className="text-[10px] opacity-80">{drv.empNo}{drv.vendorId ? ` · ${db.vendors.find(v => v.id === drv.vendorId)?.name}` : ' · SFPL employee'}</div></div>
          <button className="text-[10px] underline opacity-90" data-testid="ph-logout" onClick={() => { setTripId(null); logout() }}>Sign out</button>
        </div>
        <div className="flex items-center gap-1.5 mt-1.5">
          <span data-testid="ph-online-pill" className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${phone.online ? 'bg-emerald-400/90 text-emerald-950' : 'bg-red-400 text-red-950'}`}>{phone.online ? 'Online' : 'Offline'}</span>
          <span data-testid="ph-pending-count" className="px-1.5 py-0.5 rounded-full text-[10px] bg-white/20">{pending} unsynced</span>
        </div>
      </div>
      {tripId ? <TripScreen driverId={driverId} tripId={tripId} onBack={() => setTripId(null)} /> : (
        <>
          <div className="flex border-b border-slate-200 text-[11px]">
            {([['trips', 'Trips'], ['alerts', 'Alerts'], ['docs', 'Docs'], ['sync', 'Sync']] as const).map(([k, l]) => (
              <button key={k} data-testid={`ph-tab-${k}`} onClick={() => setTab(k)} className={`flex-1 py-2 ${tab === k ? 'border-b-2 border-brand-600 text-brand-700 font-semibold' : 'text-slate-500'}`}>{l}</button>))}
          </div>
          <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
            {tab === 'trips' && <TripsTab driverId={driverId} open={setTripId} />}
            {tab === 'alerts' && <AlertsTab driverId={driverId} />}
            {tab === 'docs' && <DocsTab driverId={driverId} />}
            {tab === 'sync' && <SyncTab driverId={driverId} />}
          </div>
        </>
      )}
    </>
  )
}

function TripsTab({ driverId, open }: { driverId: string; open: (id: string) => void }) {
  const db = useStore(s => s.db), mark = useStore(s => s.driverMarkAttendance)
  const T = today()
  const att = db.attendance.find(a => a.driverId === driverId && a.date === T)
  const queued = db.offlineEvents.some(e => e.driverId === driverId && e.kind === 'attendance' && e.status !== 'synced' && !e.resolution)
  const site = db.branches.find(b => b.code === db.drivers.find(d => d.id === driverId)!.branch)!
  const phone = useStore(s => s.phone)
  const mine = phoneTripsFor(db, phone, driverId)
  const live = mine.filter(t => t.status !== 'closed').sort((a, b) => a.plannedStart.localeCompare(b.plannedStart))
  const recent = mine.filter(t => t.status === 'closed').sort((a, b) => b.plannedStart.localeCompare(a.plannedStart)).slice(0, 2)
  return (
    <>
      <div className="rounded-lg border border-slate-200 p-2" data-testid="ph-attendance">
        <div className="font-semibold mb-1">Today’s attendance</div>
        {att ? <div className="flex items-center gap-1.5"><Status value={att.status} />{att.geoValid != null && <Badge tone={att.geoValid ? 'green' : 'red'}>{att.distanceM} m {att.geoValid ? 'inside' : 'OUTSIDE'} geo-fence</Badge>}{att.source === 'office' && <Badge tone="purple">marked by office</Badge>}</div>
          : queued ? <Badge tone="amber">check-in saved, waiting to sync</Badge>
            : <div className="space-y-1"><div className="text-slate-500">Not marked yet. GPS is simulated: pick a position.</div>
              <button className="btn-primary w-full" data-testid="ph-attend-ok" onClick={() => run(() => mark(site.lat + 0.0006, site.lng))}>Check in at plant</button>
              <button className="btn-secondary w-full" data-testid="ph-attend-out" onClick={() => run(() => mark(site.lat + 0.013, site.lng))}>Check in from 1.4 km away</button></div>}
      </div>
      {!phone.online && <div className="rounded-lg bg-amber-50 border border-amber-200 text-amber-800 p-2" data-testid="ph-offline-note">Offline: showing trips as of the last sync. New or changed allocations appear when you reconnect.</div>}
      <div className="text-[10px] uppercase font-semibold text-slate-400 pt-1">My trips</div>
      {[...live, ...recent].map(t => (
        <button key={t.id} className="w-full text-left rounded-lg border border-slate-200 p-2 hover:bg-slate-50" data-testid={`ph-trip-${t.tripNo}`} onClick={() => open(t.id)}>
          <div className="flex justify-between"><b>{t.tripNo}</b><Status value={t.status} /></div>
          <div className="text-slate-600">{t.destinationSummary}</div>
          <div className="text-[10px] text-slate-400">{db.vehicles.find(v => v.id === t.vehicleId)?.regNo} · {fmtDateTime(t.plannedStart)}</div>
        </button>))}
      {!live.length && !recent.length && <div className="text-center text-slate-500 py-6" data-testid="ph-no-trips">No trips assigned to you yet.</div>}
    </>
  )
}

function AlertsTab({ driverId }: { driverId: string }) {
  const list = useStore(s => s.db.notifications).filter(n => n.driverId === driverId)
  return (
    <div data-testid="ph-alerts" className="space-y-2">
      {!list.length && <div className="text-center text-slate-500 py-6">No notifications.</div>}
      {list.map(n => <div key={n.id} className="rounded-lg border border-slate-200 p-2"><div className="font-semibold">{n.title}</div><div className="text-slate-600">{n.body}</div><div className="text-[10px] text-slate-400 mt-0.5">{fmtDateTime(n.ts)}</div></div>)}
    </div>
  )
}

function DocsTab({ driverId }: { driverId: string }) {
  const db = useStore(s => s.db), warn = useStore(s => s.settings.docWarnDays)
  const vIds = new Set(db.trips.filter(t => t.driverId === driverId && t.status !== 'closed' && t.status !== 'cancelled').map(t => t.vehicleId))
  const docs = db.docs.filter(d => (d.ownerType === 'driver' && d.ownerId === driverId) || (d.ownerType === 'vehicle' && vIds.has(d.ownerId)))
  return (
    <div data-testid="ph-docs" className="space-y-2">
      <div className="text-[10px] text-slate-500">Permitted documents only: your own and your assigned vehicle’s.</div>
      {docs.map(d => { const v = currentVersion(d)!, st = docState(d, today(), warn)
        return <div key={d.id} className="rounded-lg border border-slate-200 p-2 flex justify-between gap-2"><div><div className="font-semibold">{d.kind}</div><div className="text-slate-500 text-[10px]">{d.ownerType === 'driver' ? 'You' : db.vehicles.find(x => x.id === d.ownerId)?.regNo} · {v.expiryDate ? `exp ${fmtDate(v.expiryDate)}` : 'no expiry'}</div></div><Status value={st.state} /></div> })}
    </div>
  )
}

const EV_TONE: Record<OfflineEvent['status'], string> = { pending: 'amber', synced: 'green', failed: 'red', conflict: 'red', duplicate_suppressed: 'purple' }
function SyncTab({ driverId }: { driverId: string }) {
  const list = useStore(s => s.db.offlineEvents).filter(e => e.driverId === driverId).sort((a, b) => b.eventTime.localeCompare(a.eventTime))
  return (
    <div data-testid="ph-sync-list" className="space-y-2">
      {!list.length && <div className="text-center text-slate-500 py-6">Nothing captured yet.</div>}
      {list.map(e => (
        <div key={e.id} className="rounded-lg border border-slate-200 p-2" data-testid="ph-event">
          <div className="flex justify-between gap-2"><span className="font-semibold">{e.summary}</span><Badge tone={EV_TONE[e.status] as 'amber'}>{e.status === 'duplicate_suppressed' ? 'duplicate suppressed' : e.status === 'pending' ? 'pending' : e.status}</Badge></div>
          <div className="text-[10px] text-slate-500 mt-0.5">Event time: <b>{fmtDateTime(e.eventTime)}</b></div>
          <div className="text-[10px] text-slate-500">Sync time: <b>{e.syncTime ? fmtDateTime(e.syncTime) : 'not synced yet'}</b> · attempts {e.attempts}</div>
          {e.error && <div className="text-[10px] text-red-700 mt-0.5">{e.error}</div>}
          {e.resolution && <div className="text-[10px] text-slate-600 mt-0.5">Office {e.resolution.action}: {e.resolution.reason}</div>}
        </div>))}
    </div>
  )
}

function TripScreen({ driverId, tripId, onBack }: { driverId: string; tripId: string; onBack: () => void }) {
  const db = useStore(s => s.db)
  const { driverStartTrip, driverDeliverStop, driverCloseTrip, driverTryReorder, driverLoading } = useStore.getState()
  const requireLoading = useStore(s => s.settings.requireLoadingMilestones)
  const phone = useStore(s => s.phone)
  const t = overlayTrip(db, driverId, tripId, phone.online ? undefined : phone.snapshot?.find(x => x.id === tripId)) as Trip
  const v = db.vehicles.find(x => x.id === t.vehicleId)!
  const vendor = db.vendors.find(x => x.id === t.vendorId)
  const next = nextStop(t)
  const [openKm, setOpenKm] = useState(String(v.odometer))
  const [delKm, setDelKm] = useState('')
  const [photo, setPhoto] = useState('')
  const [closeKm, setCloseKm] = useState('')
  const [loadKm, setLoadKm] = useState(''), [loadPhoto, setLoadPhoto] = useState('')
  const [noPhoto, setNoPhoto] = useState(false), [noPhotoReason, setNoPhotoReason] = useState('')
  const pendingStops = new Set(db.offlineEvents.filter(e => e.driverId === driverId && e.kind === 'stop_delivery' && e.status !== 'synced' && !e.resolution).map(e => String(e.payload.stopId)))
  const issues = t.status === 'delivered' ? closureIssues(t, Number(closeKm) || 0, db.expenses, t.exceptions.some(x => x.kind === 'closure'), requireLoading) : []
  const loadStep = t.milestones.some(m => m.type === 'dispatch') ? 3 : t.milestones.some(m => m.type === 'loading_done') ? 2 : t.milestones.some(m => m.type === 'loading_arrival') ? 1 : 0
  const blocked = issues.some(i => i.effective === 'block')

  return (
    <div className="flex-1 overflow-y-auto p-2.5 space-y-2" data-testid="ph-trip">
      <button className="text-brand-600 text-[11px]" onClick={onBack} data-testid="ph-back">‹ My trips</button>
      <div className="rounded-lg border border-slate-200 p-2">
        <div className="flex justify-between"><b className="text-sm">{t.tripNo}</b><Status value={t.status} /></div>
        <div className="text-slate-600">{t.plantName.replace('SFPL ', '')} → {t.destinationSummary}</div>
        <div className="mt-1 flex flex-wrap gap-1 items-center"><span className="font-semibold">{v.regNo}</span><Badge tone={v.ownership === 'own' ? 'blue' : 'purple'}>{v.ownership === 'own' ? 'Own' : 'Hired'}</Badge>{vendor && <span className="text-slate-500">{vendor.name}</span>}</div>
        <div className="text-[10px] text-slate-400 mt-0.5">DC {t.dcNo ?? '-'} · {t.loadT} t · starts {fmtDateTime(t.plannedStart)}</div>
      </div>

      <div className="rounded-lg border border-slate-200 p-2" data-testid="ph-stops">
        <div className="flex items-center justify-between mb-1"><b>Stops (DC sequence)</b><span className="text-[10px] text-slate-500" data-testid="ph-lock">🔒 read-only</span></div>
        <div className="text-[10px] text-slate-500 mb-1.5">Sequence is set by ERP/DC. Only the office can change it, with a reason and approval.</div>
        {t.stops.map(s => (
          <div key={s.id} className={`flex gap-2 py-1.5 border-t border-slate-100 ${next?.id === s.id ? 'bg-amber-50 -mx-1 px-1 rounded' : ''}`} data-testid="ph-stop">
            <div className="w-5 h-5 shrink-0 rounded-full bg-slate-800 text-white text-[10px] flex items-center justify-center">{s.seq}</div>
            <div className="flex-1 min-w-0"><div className="font-semibold truncate">{s.customer}</div><div className="text-slate-500">{s.city} · DC line {s.dcLine} · {s.qty}</div>
              {s.status === 'delivered' && <div className="text-[10px] text-emerald-700">Delivered {fmtDateTime(s.deliveredAt)} · +{s.km} km · {s.photo ?? <b className="text-red-700">{s.proofNote ?? 'no photo'}</b>}{pendingStops.has(s.id) && <b className="text-amber-700"> · pending sync</b>}</div>}</div>
            <Status value={s.status} />
          </div>))}
        <button className="btn-secondary btn-sm w-full mt-1.5" data-testid="ph-reorder-try" onClick={() => run(() => driverTryReorder(t.id))}>Try to reorder stops</button>
      </div>

      {t.status === 'allocated' && (
        <div className="rounded-lg border border-slate-200 p-2 space-y-1.5">
          <b>Start trip</b>
          <label className="label">Opening odometer (km)</label>
          <input className="input" inputMode="numeric" value={openKm} onChange={e => setOpenKm(e.target.value)} data-testid="ph-open-km" />
          <div className="text-[10px] text-slate-400">GPS and time are captured automatically (GPS simulated).</div>
          <button className="btn-primary w-full" data-testid="ph-start" onClick={() => run(() => driverStartTrip(t.id, Number(openKm)))}>Start trip</button>
        </div>)}

      {t.status === 'started' && (
        <div className="rounded-lg border border-slate-200 p-2 space-y-1.5" data-testid="ph-loading">
          <b>Loading and dispatch</b>
          <div className="text-[10px] text-slate-500" data-testid="ph-load-step">{['Step 1 of 3: arrive at the loading point', 'Step 2 of 3: loading complete (start-load KM and photo)', 'Step 3 of 3: dispatch (document photo)', 'Dispatched ✓'][loadStep]}</div>
          {loadStep === 0 && <button className="btn-secondary w-full" data-testid="ph-arrive" onClick={() => run(() => driverLoading(t.id, 'loading_arrival', undefined, ''))}>Arrived at loading point</button>}
          {loadStep === 1 && (<>
            <input className="input" inputMode="numeric" placeholder={`Start-load odometer (≥ ${lastReading(t)})`} value={loadKm} onChange={e => setLoadKm(e.target.value)} data-testid="ph-load-km" />
            <button className={loadPhoto ? 'btn-secondary w-full' : 'btn-secondary w-full border-dashed'} data-testid="ph-load-photo" onClick={() => setLoadPhoto(`LOAD_${t.tripNo}.jpg`)}>{loadPhoto ? `📷 ${loadPhoto}` : '📷 Capture loading photo (simulated)'}</button>
            <button className="btn-primary w-full" data-testid="ph-load-done" onClick={() => { if (run(() => driverLoading(t.id, 'loading_done', Number(loadKm), loadPhoto))) { setLoadKm(''); setLoadPhoto('') } }}>Loading complete</button></>)}
          {loadStep === 2 && (<>
            <button className={loadPhoto ? 'btn-secondary w-full' : 'btn-secondary w-full border-dashed'} data-testid="ph-disp-photo" onClick={() => setLoadPhoto(`DISPATCH_${t.tripNo}.jpg`)}>{loadPhoto ? `📷 ${loadPhoto}` : '📷 Capture dispatch document (simulated)'}</button>
            <button className="btn-primary w-full" data-testid="ph-dispatch" onClick={() => { if (run(() => driverLoading(t.id, 'dispatch', undefined, loadPhoto))) setLoadPhoto('') }}>Dispatch</button></>)}
          {requireLoading && loadStep < 3 && <div className="text-[10px] text-amber-700">Dispatch is mandatory before the first delivery (policy ON).</div>}
        </div>)}

      {(t.status === 'started' || t.status === 'in_transit') && next && (
        <div className="rounded-lg border-2 border-amber-300 p-2 space-y-1.5">
          <b>Next stop: {next.city}</b>
          <div className="text-slate-500">{next.customer}</div>
          <label className="label">Odometer at delivery (≥ {lastReading(t)})</label>
          <input className="input" inputMode="numeric" value={delKm} onChange={e => setDelKm(e.target.value)} data-testid="ph-del-km" />
          <button className={photo ? 'btn-secondary w-full' : 'btn-secondary w-full border-dashed'} data-testid="ph-photo" onClick={() => setPhoto(`POD_${next.dcLine}_${t.tripNo}.jpg`)}>{photo ? `📷 ${photo}` : '📷 Capture delivery photo (simulated)'}</button>
          <button className="text-[10px] text-brand-600 underline" data-testid="ph-nophoto-toggle" onClick={() => { setNoPhoto(!noPhoto); setPhoto('') }}>{noPhoto ? 'Capture a photo instead' : 'Photo not possible?'}</button>
          {noPhoto && <input className="input" placeholder="Why can't a photo be taken? (flagged for the office)" value={noPhotoReason} onChange={e => setNoPhotoReason(e.target.value)} data-testid="ph-nophoto-reason" />}
          <div className="text-[10px] text-slate-400">GPS {next.lat.toFixed(4)}, {next.lng.toFixed(4)} (simulated) · time captured on confirm</div>
          <button className="btn-primary w-full" data-testid="ph-deliver" onClick={() => { if (run(() => driverDeliverStop(t.id, next.id, Number(delKm), photo, noPhoto ? noPhotoReason : undefined))) { setDelKm(''); setPhoto(''); setNoPhoto(false); setNoPhotoReason('') } }}>Confirm delivery</button>
        </div>)}

      {t.status === 'delivered' && (
        <div className="rounded-lg border-2 border-emerald-300 p-2 space-y-1.5">
          <b>Close trip</b>
          <label className="label">Final odometer (km)</label>
          <input className="input" inputMode="numeric" value={closeKm} onChange={e => setCloseKm(e.target.value)} data-testid="ph-close-km" />
          <div data-testid="ph-close-issues" className="space-y-1">
            {issues.map((i, k) => <div key={k} className={`text-[11px] rounded px-1.5 py-1 ${i.effective === 'block' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-800'}`}>{i.effective === 'block' ? '⛔' : '⚠'} {i.message}{i.kind === 'block' && i.effective === 'flag' ? ' (approved exception recorded)' : ''}</div>)}
            {blocked && issues.some(i => i.effective === 'block' && i.waivable) && <div className="text-[10px] text-slate-500">Cannot be fixed? Ask the office to record an approved exception.</div>}
          </div>
          <button className="btn-primary w-full" disabled={blocked || !closeKm} data-testid="ph-close" onClick={() => run(() => driverCloseTrip(t.id, Number(closeKm)))}>Close trip</button>
        </div>)}

      {t.status === 'closed' && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2" data-testid="ph-closed">
          <b>Trip closed</b>
          <div>Opening {t.openingKm} km · Final {t.closingKm} km · <b>{(t.closingKm ?? 0) - (t.openingKm ?? 0)} km</b></div>
          <div className="text-[10px] text-slate-500">Trip sheet is now with the office.</div>
        </div>)}

      {['started', 'in_transit', 'delivered'].includes(t.status) && <ExpenseCard driverId={driverId} tripId={t.id} />}

      <div className="rounded-lg border border-slate-200 p-2" data-testid="ph-milestones">
        <b>Milestones</b>
        {!t.milestones.length && <div className="text-slate-500 text-[11px]">None yet.</div>}
        {t.milestones.map(m => (
          <div key={m.id} className="border-t border-slate-100 py-1" data-testid="ph-milestone">
            <div className="flex justify-between"><span>{MS_LABEL[m.type]}{m.stopId ? ` · ${t.stops.find(s => s.id === m.stopId)?.city}` : ''}</span>{m.km != null && <span className="text-slate-500">{m.km} km</span>}</div>
            <div className="text-[10px] text-slate-500">Event {fmtDateTime(m.eventTime)} · {m.syncTime ? `Synced ${fmtDateTime(m.syncTime)}` : <b className="text-amber-700">pending sync</b>}</div>
          </div>))}
      </div>
    </div>
  )
}

/** DEMO-19: driver expense entry. Saved to the phone queue first; the server applies the same duplicate and limit rules on sync. */
function ExpenseCard({ driverId, tripId }: { driverId: string; tripId: string }) {
  const db = useStore(s => s.db), settings = useStore(s => s.settings), { driverAddExpense } = useStore.getState()
  const heads = EXPENSE_HEADS.filter(h => h !== 'FASTag / Toll')
  const blank = { head: heads[0], amount: '', litres: '', rate: '', invoice: '', desc: '', photo: '' }
  const [f, setF] = useState(blank), [ref, setRef] = useState(() => `c${Date.now().toString(36)}`)
  const fuel = f.head === 'Fuel / Diesel', amt = Number(f.amount) || 0, limit = overLimit(settings, f.head, amt)
  const queued = db.offlineEvents.filter(e => e.driverId === driverId && e.kind === 'expense' && e.tripId === tripId && !e.resolution)
  const synced = db.expenses.filter(e => e.tripId === tripId && e.source === 'driver_app')
  const save = () => { if (run(() => driverAddExpense(tripId, { head: f.head, amount: amt, litres: Number(f.litres) || undefined, rate: Number(f.rate) || undefined, invoiceNo: f.invoice, description: f.desc, photo: f.photo, clientRef: ref }))) { setF(blank); setRef(`c${Date.now().toString(36)}`) } }
  return (
    <div className="rounded-lg border border-slate-200 p-2 space-y-1.5" data-testid="ph-expense">
      <b>Add expense</b>
      <select className="input" value={f.head} onChange={e => setF({ ...f, head: e.target.value })} data-testid="ph-exp-head">{heads.map(h => <option key={h}>{h}</option>)}</select>
      <input className="input" inputMode="decimal" placeholder="Amount (₹)" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} data-testid="ph-exp-amount" />
      {fuel && <div className="grid grid-cols-2 gap-1.5"><input className="input" inputMode="decimal" placeholder="Litres" value={f.litres} onChange={e => setF({ ...f, litres: e.target.value })} data-testid="ph-exp-litres" /><input className="input" inputMode="decimal" placeholder="Rate / L" value={f.rate} onChange={e => setF({ ...f, rate: e.target.value })} data-testid="ph-exp-rate" /><input className="input col-span-2" placeholder="Bill number" value={f.invoice} onChange={e => setF({ ...f, invoice: e.target.value })} data-testid="ph-exp-invoice" /></div>}
      {limit && <div className="text-[11px] bg-amber-50 text-amber-800 rounded px-1.5 py-1" data-testid="ph-exp-limit">Over the ₹{limit} limit for this head. A reason is required and the Transport Manager must approve.</div>}
      <input className="input" placeholder={limit ? 'Reason (required)' : 'Note (optional)'} value={f.desc} onChange={e => setF({ ...f, desc: e.target.value })} data-testid="ph-exp-desc" />
      <button className={f.photo ? 'btn-secondary w-full' : 'btn-secondary w-full border-dashed'} data-testid="ph-exp-photo" onClick={() => setF({ ...f, photo: `BILL_${ref}.jpg` })}>{f.photo ? `📷 ${f.photo}` : '📷 Capture bill photo (simulated)'}</button>
      <button className="btn-primary w-full" data-testid="ph-exp-save" onClick={save}>Save expense</button>
      <div className="text-[10px] text-slate-400">Saved on the phone first. It syncs when online; saving twice with the same entry never creates two expenses.</div>
      <div data-testid="ph-exp-list">
        {queued.filter(e => ['pending', 'failed', 'conflict'].includes(e.status)).map(e => <div key={e.id} className="border-t border-slate-100 py-1 flex justify-between" data-testid="ph-exp-item"><span>{e.summary}</span><b className="text-amber-700">pending sync</b></div>)}
        {synced.map(e => <div key={e.id} className="border-t border-slate-100 py-1 flex justify-between" data-testid="ph-exp-item"><span>{e.head} · ₹{e.amount}</span><span className="text-emerald-700">synced · {e.expNo}{e.flags.includes('OVER_LIMIT') ? ' · awaiting approval' : ''}</span></div>)}
      </div>
    </div>
  )
}

/** Deterministic scenario controls: the demo never depends on luck (user addition #3). */
export function ScenarioControls() {
  const { phone, setOnline, armMidSyncLoss, forceConflict, retryDuplicate, syncNow } = useStore()
  const db = useStore(s => s.db)
  const pending = phone.driverId ? db.offlineEvents.filter(e => e.driverId === phone.driverId && ['pending', 'failed'].includes(e.status) && !e.resolution).length : 0
  return (
    <div className="w-[300px] mt-3 card p-2.5 text-xs space-y-1.5" data-testid="scenario-controls">
      <div className="font-semibold text-slate-700">Scenario controls <span className="font-normal text-slate-400">(simulated network)</span></div>
      <button className={`btn w-full ${phone.online ? 'btn-secondary' : 'btn-primary'}`} data-testid="sc-offline" onClick={() => setOnline(!phone.online)}>{phone.online ? 'Go offline' : 'Go online (auto-sync)'}</button>
      <button className="btn-secondary w-full" data-testid="sc-loss" onClick={() => armMidSyncLoss()}>Simulate network loss mid-sync{phone.armedLoss ? ' (armed)' : ''}</button>
      <button className="btn-secondary w-full" data-testid="sc-conflict" onClick={() => run(forceConflict)}>Force sync conflict</button>
      <button className="btn-secondary w-full" data-testid="sc-dup" onClick={() => run(retryDuplicate)}>Retry duplicate</button>
      <button className="btn-secondary w-full" data-testid="sc-sync" disabled={!phone.driverId || !phone.online || !pending} onClick={() => syncNow()}>Sync / retry now ({pending} queued)</button>
    </div>
  )
}
