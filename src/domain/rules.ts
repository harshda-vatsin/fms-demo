// Business-rule engine (BRD sheet rows BR-01..BR-14). Pure functions: no UI, no store.
// The store calls these before every mutation, so the rules hold regardless of which screen is used.
import { daysBetween } from '../lib/clock'
import type {
  Actor, Db, Doc, DocVersion, Expense, FeedTxn, OfflineEvent, Settings, Trip, Tyre, Vehicle,
} from './types'

export class RuleError extends Error {
  constructor(public code: string, message: string) { super(`${code}: ${message}`); this.name = 'RuleError' }
}

export interface Issue { code: string; severity: 'block' | 'warn'; message: string; overrideable?: boolean; kind?: 'overlap' | 'document' | 'other' }
export interface AllocationResult { ok: boolean; blocks: Issue[]; warns: Issue[] }

// ---------- Documents (BR-01, BR-02, FLT-004/005) ----------
export const VEHICLE_REQUIRED_DOCS = ['RC', 'Insurance', 'Permit', 'Fitness', 'PUC', 'Road Tax']
export const DRIVER_REQUIRED_DOCS = ['Driving Licence']

export const currentVersion = (doc?: Doc): DocVersion | undefined => doc?.versions[doc.versions.length - 1]

export type DocState = 'valid' | 'expiring' | 'expired' | 'missing'
export function docState(doc: Doc | undefined, asOf: string, warnDays: number): { state: DocState; daysLeft?: number } {
  const v = currentVersion(doc)
  if (!v) return { state: 'missing' }
  if (!v.expiryDate) return { state: 'valid' }
  const daysLeft = daysBetween(asOf, v.expiryDate)
  if (daysLeft < 0) return { state: 'expired', daysLeft }
  if (daysLeft <= warnDays) return { state: 'expiring', daysLeft }
  return { state: 'valid', daysLeft }
}

export function docIssues(ownerType: 'vehicle' | 'driver', ownerId: string, docs: Doc[], asOf: string, s: Settings, label: string): Issue[] {
  const required = ownerType === 'vehicle' ? VEHICLE_REQUIRED_DOCS : DRIVER_REQUIRED_DOCS
  const code = ownerType === 'vehicle' ? 'BR-01' : 'BR-02'
  const out: Issue[] = []
  for (const kind of required) {
    const d = docs.find(x => x.ownerType === ownerType && x.ownerId === ownerId && x.kind === kind)
    const { state, daysLeft } = docState(d, asOf, s.docWarnDays)
    if (state === 'missing') out.push({ code, severity: 'block', kind: 'document', message: `${label}: ${kind} is missing` })
    else if (state === 'expired') out.push({ code, severity: 'block', kind: 'document', message: `${label}: ${kind} expired ${Math.abs(daysLeft!)} day(s) before trip date` })
    else if (state === 'expiring') out.push({
      code, severity: s.expiringDocPolicy === 'block' ? 'block' : 'warn', kind: 'document',
      message: `${label}: ${kind} expires in ${daysLeft} day(s)`,
    })
  }
  return out
}

// ---------- Allocation (BR-01, BR-02, BR-03, TRP-006/007/008) ----------
const ACTIVE_TRIP: Trip['status'][] = ['planned', 'allocated', 'started', 'in_transit']
export const windowsOverlap = (aS: string, aE: string, bS: string, bE: string) =>
  new Date(aS).getTime() < new Date(bE).getTime() && new Date(bS).getTime() < new Date(aE).getTime()

export function checkAllocation(db: Db, s: Settings, trip: Trip, vehicleId: string, driverId: string, today: string): AllocationResult {
  const issues: Issue[] = []
  const tripDate = trip.plannedStart.slice(0, 10)
  const v = db.vehicles.find(x => x.id === vehicleId)
  const d = db.drivers.find(x => x.id === driverId)
  if (!v) issues.push({ code: 'BR-01', severity: 'block', message: 'Vehicle not found' })
  if (!d) issues.push({ code: 'BR-02', severity: 'block', message: 'Driver not found' })
  if (!v || !d) return split(issues)

  // Vehicle eligibility
  if (v.status !== 'active') issues.push({ code: 'BR-01', severity: 'block', message: `${v.regNo} is inactive` })
  const vday = db.vehicleDay.find(x => x.vehicleId === v.id && x.date === tripDate)
  if (vday && ['maintenance', 'breakdown', 'unavailable'].includes(vday.status))
    issues.push({ code: 'TRP-007', severity: 'block', message: `${v.regNo} is marked ${vday.status.toUpperCase()} on ${tripDate}${vday.note ? ` (${vday.note})` : ''}` })
  if (v.ownership !== trip.ownership)
    issues.push({ code: 'TRP-002', severity: 'block', message: `Trip requires ${trip.ownership} vehicle; ${v.regNo} is ${v.ownership}` })
  if (v.ownership === 'hired') {
    const ven = db.vendors.find(x => x.id === v.vendorId)
    if (!ven || ven.status === 'hold') issues.push({ code: 'FLT-003', severity: 'block', message: `Vendor ${ven?.name ?? '?'} is on HOLD` })
  }
  if (trip.loadT > v.capacityT) issues.push({ code: 'TRP-008', severity: 'block', message: `Load ${trip.loadT} t exceeds ${v.regNo} capacity ${v.capacityT} t` })
  if (v.type !== trip.vehicleType) issues.push({ code: 'TRP-008', severity: 'warn', message: `Trip asks for ${trip.vehicleType}; ${v.regNo} is ${v.type}` })
  issues.push(...docIssues('vehicle', v.id, db.docs, tripDate, s, v.regNo))

  // Driver eligibility
  if (d.status !== 'active') issues.push({ code: 'BR-02', severity: 'block', message: `${d.name} is inactive` })
  if (v.ownership === 'hired' && d.vendorId !== v.vendorId) issues.push({ code: 'TRP-002', severity: 'block', message: `${d.name} does not belong to vendor of ${v.regNo}` })
  if (v.ownership === 'own' && d.vendorId) issues.push({ code: 'TRP-002', severity: 'block', message: `${d.name} is a vendor driver; cannot drive an own vehicle` })
  const att = db.attendance.find(a => a.driverId === d.id && a.date === tripDate)
  if (att?.status === 'leave') issues.push({ code: 'TRP-006', severity: 'block', message: `${d.name} is ON LEAVE on ${tripDate}` })
  else if (att?.status === 'absent') issues.push({ code: 'TRP-006', severity: 'block', message: `${d.name} is marked ABSENT on ${tripDate}` })
  else if (att?.status === 'half_day') issues.push({ code: 'TRP-006', severity: 'warn', message: `${d.name} is HALF-DAY on ${tripDate}` })
  else if (!att && tripDate <= today) issues.push({ code: 'TRP-008', severity: 'block', message: `${d.name}: attendance not marked for ${tripDate}` })
  issues.push(...docIssues('driver', d.id, db.docs, tripDate, s, d.name))

  // Overlap (BR-03): overrideable only with a recorded, reasoned exception
  for (const o of db.trips) {
    if (o.id === trip.id || !ACTIVE_TRIP.includes(o.status)) continue
    if (!windowsOverlap(trip.plannedStart, trip.plannedEnd, o.plannedStart, o.plannedEnd)) continue
    if (o.vehicleId === v.id) issues.push({ code: 'BR-03', severity: 'block', overrideable: true, kind: 'overlap', message: `${v.regNo} already on ${o.tripNo} (overlapping window)` })
    if (o.driverId === d.id) issues.push({ code: 'BR-03', severity: 'block', overrideable: true, kind: 'overlap', message: `${d.name} already on ${o.tripNo} (overlapping window)` })
  }
  return split(issues)
}
function split(issues: Issue[]): AllocationResult {
  const blocks = issues.filter(i => i.severity === 'block'), warns = issues.filter(i => i.severity === 'warn')
  return { ok: blocks.length === 0, blocks, warns }
}
/** Blocks that no exception can clear (everything except BR-03 overlap). */
export const hardBlocks = (r: AllocationResult) => r.blocks.filter(b => !b.overrideable)
export const overridable = (r: AllocationResult) => r.blocks.filter(b => b.overrideable)

// ---------- Stop sequence (BR-04, TRP-013) ----------
export function assertCanChangeSequence(actor: Actor) {
  if (actor.kind === 'driver') throw new RuleError('BR-04', 'Driver cannot change the ERP/DC stop sequence. Ask the dispatcher to raise a sequence-change request.')
}
export function validateRevision(trip: Trip, revisedOrder: string[], reason: string) {
  if (!reason.trim()) throw new RuleError('TRP-013', 'A reason is mandatory for a stop-sequence change')
  const cur = trip.stops.map(s => s.id)
  if (revisedOrder.length !== cur.length || revisedOrder.some(id => !cur.includes(id))) throw new RuleError('TRP-013', 'Revised order must contain exactly the DC stops')
  if (trip.stops.some(s => s.status === 'delivered' && revisedOrder.indexOf(s.id) !== cur.indexOf(s.id)))
    throw new RuleError('TRP-013', 'Delivered stops cannot be re-sequenced')
}

// ---------- Kilometres (TRP-015/016/017, BR-06) ----------
export const tripKm = (t: Trip) => (t.closingKm != null && t.openingKm != null ? t.closingKm - t.openingKm : undefined)
export interface KmStatus { actual?: number; allowed: number; excess: number; state: 'within' | 'overrun' | 'extension_pending' | 'extension_approved' }
export function kmStatus(t: Trip, hasPendingExtension: boolean, currentOdo?: number): KmStatus {
  const actual = tripKm(t) ?? (t.openingKm != null && currentOdo != null ? currentOdo - t.openingKm : undefined)
  const allowed = t.targetKm + t.approvedExtraKm
  const excess = actual != null ? Math.max(0, actual - allowed) : 0
  let state: KmStatus['state'] = 'within'
  if (excess > 0) state = hasPendingExtension ? 'extension_pending' : 'overrun'
  else if (t.approvedExtraKm > 0 && actual != null && actual > t.targetKm) state = 'extension_approved'
  return { actual, allowed, excess, state }
}

// ---------- Trip-sheet amendment (BR-05, TRP-014) ----------
export const AMEND_FIELDS: Record<string, string> = {
  openingKm: 'Opening KM', closingKm: 'Closing KM', plannedStart: 'Planned start', plannedEnd: 'Planned end',
  vehicleId: 'Vehicle', driverId: 'Driver', destinationSummary: 'Route / destination', loadT: 'Load (t)', plannedKm: 'Planned KM',
}
/** Stop-level delivery details an office user may correct. Patch key format: `stop:<stopId>:<field>`. */
export const STOP_AMEND_FIELDS: Record<string, string> = { km: 'Delivery KM (from start)', deliveredAt: 'Delivered at', podNo: 'POD no.', proofNote: 'Proof note' }
export const parseStopKey = (k: string) => { const m = /^stop:([^:]+):(km|deliveredAt|podNo|proofNote)$/.exec(k); return m ? { stopId: m[1], field: m[2] } : null }
export type AmendMode = 'direct' | 'approval' | 'reversal_required'
export function planAmendment(trip: Trip, patch: Record<string, string | number | undefined>, display: (field: string, v: unknown) => string) {
  const changes: { field: string; label: string; oldValue: string; newValue: string; raw: string | number }[] = []
  for (const [field, nv] of Object.entries(patch)) {
    if (nv === undefined) continue
    const sk = parseStopKey(field)
    if (sk) {
      const stop = trip.stops.find(x => x.id === sk.stopId)
      if (!stop || stop.status !== 'delivered') continue
      const sov = (stop as unknown as Record<string, unknown>)[sk.field]
      if (String(sov ?? '') === String(nv)) continue
      changes.push({ field, label: `${stop.city}: ${STOP_AMEND_FIELDS[sk.field]}`, oldValue: display(field, sov), newValue: display(field, nv), raw: nv })
      continue
    }
    if (!(field in AMEND_FIELDS)) continue
    const ov = (trip as unknown as Record<string, unknown>)[field]
    if (String(ov ?? '') === String(nv)) continue
    changes.push({ field, label: AMEND_FIELDS[field], oldValue: display(field, ov), newValue: display(field, nv), raw: nv })
  }
  const mode: AmendMode = trip.sheetStatus === 'open' ? 'direct' : trip.sheetStatus === 'posted' ? 'reversal_required' : 'approval'
  return { mode, changes }
}

// ---------- Expenses (BR-08, BR-09, BR-10, TEX-004) ----------
type ExpKey = Pick<Expense, 'vehicleId' | 'dateTime' | 'amount' | 'head' | 'invoiceNo' | 'txnId'>
export const expenseRef = (e: ExpKey) => (e.txnId || e.invoiceNo || '').trim().toLowerCase()
const LIVE: Expense['status'][] = ['draft', 'submitted', 'verified', 'approved']
export function findDuplicate(existing: Expense[], c: ExpKey & { id?: string }): { exact?: Expense; probable?: Expense } {
  const day = c.dateTime.slice(0, 10)
  const same = existing.filter(e => e.id !== c.id && LIVE.includes(e.status) && e.vehicleId === c.vehicleId && e.dateTime.slice(0, 10) === day && e.amount === c.amount && e.head === c.head)
  const exact = same.find(e => expenseRef(e) && expenseRef(e) === expenseRef(c))
  return { exact, probable: exact ? undefined : same[0] }
}
export function overLimit(s: Settings, head: string, amount: number) {
  const limit = s.expenseLimits[head]
  return limit != null && amount > limit ? limit : undefined
}
export function assertNoHardDelete(entity: string): never {
  throw new RuleError('BR-09', `${entity} cannot be deleted. Use amend, cancel or reverse so the history is retained.`)
}

// ---------- Tyres (BR-11, FLT-014/015) ----------
export const TYRE_POSITIONS: Record<number, string[]> = {
  4: ['FL', 'FR', 'RL', 'RR', 'SP'],
  6: ['FL', 'FR', 'RLO', 'RLI', 'RRI', 'RRO', 'SP'],
  10: ['FL', 'FR', 'R1LO', 'R1LI', 'R1RI', 'R1RO', 'R2LO', 'R2LI', 'R2RI', 'R2RO', 'SP'],
}
export const normTyreNo = (n: string) => n.trim().toUpperCase().replace(/\s+/g, '')
export const isTyreNoTaken = (tyres: Tyre[], tyreNo: string) => tyres.some(t => normTyreNo(t.tyreNo) === normTyreNo(tyreNo))
export function validateTyreFit(tyres: Tyre[], vehicle: Vehicle, tyre: Tyre, position: string): Issue[] {
  const out: Issue[] = []
  if (!TYRE_POSITIONS[vehicle.wheels].includes(position)) out.push({ code: 'BR-11', severity: 'block', message: `${position} is not a valid position on a ${vehicle.wheels}-wheeler` })
  if (tyre.status === 'fitted') out.push({ code: 'BR-11', severity: 'block', message: `${tyre.tyreNo} is already ACTIVE at ${tyre.position} on another vehicle/position. Remove it first` })
  if (tyre.status === 'scrapped') out.push({ code: 'BR-11', severity: 'block', message: `${tyre.tyreNo} is scrapped` })
  if (tyre.status === 'retreading' || tyre.status === 'repair') out.push({ code: 'BR-11', severity: 'block', message: `${tyre.tyreNo} is out for ${tyre.status === 'repair' ? 'repair' : 'retreading'}; receive it back into store first` })
  const occ = tyres.find(t => t.status === 'fitted' && t.vehicleId === vehicle.id && t.position === position)
  if (occ) out.push({ code: 'BR-11', severity: 'block', message: `Position ${position} on ${vehicle.regNo} is occupied by ${occ.tyreNo}` })
  return out
}
export const tyreKmRun = (t: Tyre, vehicleOdo?: number) =>
  t.kmRunPrior + (t.status === 'fitted' && t.fitOdometer != null && vehicleOdo != null ? Math.max(0, vehicleOdo - t.fitOdometer) : 0)

// ---------- Stop sequence helpers, geo-fence, trip closure (TRP-005, TRP-012, TRP-015, BR-07) ----------
export const stopSig = (t: Trip) => t.stops.map(s => s.id).join('>')
export const nextStop = (t: Trip) => t.stops.find(s => s.status !== 'delivered' && s.status !== 'skipped')
/** Highest odometer reading recorded so far on the trip (absolute). */
export const lastReading = (t: Trip) =>
  Math.max(t.openingKm ?? 0, ...t.stops.map(s => (s.km != null && t.openingKm != null ? t.openingKm + s.km : 0)), ...t.milestones.map(m => m.km ?? 0))

export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371000, rad = (x: number) => (x * Math.PI) / 180
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}
/** Configurable geo-fence check (TRP-005). When the fence is disabled every position is valid. */
export function geoCheck(s: Settings, site: { lat: number; lng: number }, p: { lat: number; lng: number }) {
  const d = Math.round(distanceM(site, p))
  return { distanceM: d, valid: !s.geoFenceEnabled || d <= s.geoRadiusM }
}

export interface ClosureIssue { code: string; message: string; waivable: boolean; kind: 'block' | 'flag'; effective: 'block' | 'flag' }
/**
 * Trip closure control. Missing mandatory milestones / proofs block closure (BR-07) unless an approved
 * exception is recorded; inconsistent readings always block; KM above target is flagged (BR-06).
 */
export function closureIssues(t: Trip, closingKm: number, expenses: Expense[], hasException: boolean, requireLoading = false): ClosureIssue[] {
  const out: ClosureIssue[] = []
  const push = (message: string, waivable: boolean, kind: 'block' | 'flag' = 'block', code = 'BR-07') =>
    out.push({ code, message, waivable, kind, effective: kind === 'block' && waivable && hasException ? 'flag' : kind })
  if (t.openingKm == null || !t.milestones.some(m => m.type === 'trip_start')) push('Trip start milestone / opening odometer is missing', true)
  else {
    if (closingKm < t.openingKm) push(`Closing odometer ${closingKm} is below the opening reading ${t.openingKm}`, false, 'block', 'TRP-015')
    else if (closingKm < lastReading(t)) push(`Closing odometer ${closingKm} is below the last delivery reading ${lastReading(t)}`, false, 'block', 'TRP-016')
  }
  if (requireLoading && !t.milestones.some(m => m.type === 'dispatch')) push('Loading / dispatch milestones are missing', true, 'block', 'TRP-011')
  const undelivered = t.stops.filter(s => s.status !== 'delivered')
  if (undelivered.length) push(`${undelivered.length} stop(s) not delivered: ${undelivered.map(s => s.city).join(', ')}`, true)
  for (const s of t.stops.filter(x => x.status === 'delivered')) {
    if (!s.photo) push(`Delivery proof (photo) missing at ${s.city}`, true)
    if (s.km == null || !s.deliveredAt) push(`KM / time reading missing at ${s.city}`, true)
  }
  for (const e of expenses.filter(x => x.tripId === t.id && !['cancelled', 'rejected', 'reversed'].includes(x.status)))
    if (e.kind === 'trip' && e.head !== 'Driver Bata / Allowance' && e.evidence.length === 0) push(`Expense ${e.expNo} (${e.head}) has no bill or receipt`, true)
  if (t.openingKm != null && closingKm >= t.openingKm) {
    const total = closingKm - t.openingKm, allowed = t.targetKm + t.approvedExtraKm
    if (t.plannedKm && (total > t.plannedKm * 2.5 || total < t.plannedKm * 0.3)) push(`Total ${total} km is far from the planned ${t.plannedKm} km: verify the odometer`, false, 'flag', 'TRP-016')
    if (total > allowed) push(`${total - allowed} km over the approved target of ${allowed} km: extension approval required`, false, 'flag', 'BR-06')
  }
  return out
}

// ---------- Trip status helpers & provider-feed matching (BR-10, FLT-007, R-01, R-09) ----------
export const isInFlight = (t: Trip) => t.status === 'allocated' || t.status === 'started' || t.status === 'in_transit'
/** Delayed = still in flight after the planned end time. */
export const isDelayed = (t: Trip, at: Date) => isInFlight(t) && at.getTime() > new Date(t.plannedEnd).getTime()

/** Traceability: map a toll/fuel provider line to a vehicle and the trip that was running at that time. */
export function matchFeedToTrip(db: Db, f: FeedTxn): { vehicle?: Vehicle; trip?: Trip } {
  const vehicle = db.vehicles.find(v => v.regNo === f.regNo)
  if (!vehicle) return {}
  const ts = new Date(f.dateTime).getTime(), HOUR = 3600000
  const trip = db.trips.find(x => {
    if (x.vehicleId !== vehicle.id || x.status === 'cancelled' || x.status === 'planned') return false
    const from = new Date(x.startedAt ?? x.plannedStart).getTime() - HOUR
    const to = (x.closedAt ? new Date(x.closedAt).getTime() : new Date(x.plannedEnd).getTime() + 12 * HOUR) + HOUR
    return ts >= from && ts <= to
  })
  return { vehicle, trip }
}

// ---------- Inventory ----------
export const stockOf = (db: Db, itemId: string) =>
  db.stock.filter(t => t.itemId === itemId && t.status === 'posted').reduce((sum, t) => {
    const out = t.type === 'issue' || t.type === 'adjust_out' || t.type === 'clearance'
    return sum + (out ? -t.qty : t.qty)
  }, 0)

// ---------- Offline sync (BR-14, TRP-019/020) ----------
export interface SyncOptions {
  failAll?: boolean
  /** Network drops after this many events have been processed; the rest stay failed and are retried later. */
  failAfter?: number
  conflictFor?: (e: OfflineEvent) => string | undefined
  /** Applies the event to server state. A thrown error marks the event failed with the message. */
  apply?: (e: OfflineEvent) => void
}
/** Replays queued events in original event order. Idempotency keys already on the server are suppressed, never re-applied. */
export function applySync(events: OfflineEvent[], serverKeys: Set<string>, syncTime: string, opt: SyncOptions = {}) {
  const applied: OfflineEvent[] = []
  let processed = 0
  const next = [...events].sort((a, b) => a.eventTime.localeCompare(b.eventTime)).map(e => {
    if (e.status !== 'pending' && e.status !== 'failed') return e
    if (opt.failAll || (opt.failAfter != null && processed >= opt.failAfter)) return { ...e, status: 'failed' as const, attempts: e.attempts + 1, error: 'Network unreachable (simulated)' }
    processed++
    if (serverKeys.has(e.idempotencyKey)) return { ...e, status: 'duplicate_suppressed' as const, attempts: e.attempts + 1, syncTime, error: undefined }
    const conflict = opt.conflictFor?.(e)
    if (conflict) return { ...e, status: 'conflict' as const, attempts: e.attempts + 1, error: conflict }
    try { opt.apply?.(e) } catch (err) {
      return { ...e, status: 'failed' as const, attempts: e.attempts + 1, error: err instanceof Error ? err.message : String(err) }
    }
    serverKeys.add(e.idempotencyKey)
    const done = { ...e, status: 'synced' as const, attempts: e.attempts + 1, syncTime, error: undefined }
    applied.push(done)
    return done
  })
  return { events: next, applied }
}
