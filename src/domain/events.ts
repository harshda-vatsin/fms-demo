// Driver-app events (TRP-010..012, TRP-015, TRP-019/020, BR-07, BR-14).
// One pure engine is used twice: (1) by the phone, to show the device's local state before sync,
// and (2) by the server sync, to apply the event for real. Event time and sync time are never merged.
import { RuleError, closureIssues, findDuplicate, geoCheck, lastReading, nextStop, overLimit, stopSig } from './rules'
import type { AuditEntry, Db, Expense, OfflineEvent, Settings, Trip } from './types'

export interface ApplyCtx { by: string; expenses: Expense[]; skipSeqCheck?: boolean; requireLoading?: boolean }

export function applyEventToTrip(trip: Trip, e: OfflineEvent, syncTime: string | undefined, ctx: ApplyCtx): Trip {
  const t = structuredClone(trip)
  const p = e.payload
  const ms = (type: Trip['milestones'][number]['type'], extra: Partial<Trip['milestones'][number]> = {}) =>
    t.milestones.push({ id: `MS-${e.id}`, type, eventTime: e.eventTime, syncTime, by: ctx.by, device: e.deviceId, gps: String(p.gps ?? ''), ...extra })

  switch (e.kind) {
    case 'trip_start': {
      if (t.status !== 'allocated') throw new RuleError('TRP-010', `${t.tripNo} is ${t.status}; only an allocated trip can be started`)
      const km = Number(p.openingKm)
      if (!Number.isFinite(km) || km <= 0) throw new RuleError('TRP-010', 'Opening odometer is required')
      t.status = 'started'; t.openingKm = km; t.startedAt = e.eventTime
      ms('trip_start', { km })
      break
    }
    case 'stop_delivery': {
      const stop = t.stops.find(s => s.id === p.stopId)
      if (!stop) throw new RuleError('TRP-012', 'Stop not found on this trip')
      if (stop.status === 'delivered') throw new RuleError('TRP-020', `${stop.city} is already delivered`)
      if (t.openingKm == null) throw new RuleError('TRP-012', 'Start the trip (opening odometer) before delivering')
      const next = nextStop(t)
      if (!ctx.skipSeqCheck && next && next.id !== stop.id) throw new RuleError('TRP-012', `Deliver in DC sequence: the next stop is ${next.city}`)
      const km = Number(p.km)
      if (!Number.isFinite(km) || km < lastReading(t)) throw new RuleError('TRP-016', `Odometer ${p.km} is below the last reading ${lastReading(t)}`)
      if (!p.photo && !p.noPhotoReason) throw new RuleError('TRP-012', 'Delivery proof photo is required (or a reason why it cannot be captured)')
      if (ctx.requireLoading && !t.milestones.some(m => m.type === 'dispatch')) throw new RuleError('TRP-011', 'Record loading complete and dispatch before the first delivery')
      stop.status = 'delivered'; stop.deliveredAt = e.eventTime; stop.arrivedAt = stop.arrivedAt ?? e.eventTime
      stop.km = km - t.openingKm; stop.photo = p.photo ? String(p.photo) : undefined; stop.lastGps = String(p.gps ?? ''); stop.podNo = `POD-${e.id.slice(-4)}`
      stop.proofNote = p.photo ? undefined : `Photo not captured: ${p.noPhotoReason}`
      t.status = t.stops.every(s => s.status === 'delivered') ? 'delivered' : 'in_transit'
      ms('stop_delivery', { stopId: stop.id, km, photo: p.photo ? String(p.photo) : undefined })
      break
    }
    case 'loading_arrival': {
      if (t.status !== 'started' && t.status !== 'in_transit') throw new RuleError('TRP-011', 'Start the trip before recording loading')
      if (t.milestones.some(m => m.type === 'loading_arrival')) throw new RuleError('TRP-020', 'Arrival at the loading point is already recorded')
      ms('loading_arrival', { photo: p.photo ? String(p.photo) : undefined })
      break
    }
    case 'loading_done': {
      if (!t.milestones.some(m => m.type === 'loading_arrival')) throw new RuleError('TRP-011', 'Record arrival at the loading point first')
      if (t.milestones.some(m => m.type === 'loading_done')) throw new RuleError('TRP-020', 'Loading is already recorded as complete')
      const km = Number(p.km)
      if (!Number.isFinite(km) || km < lastReading(t)) throw new RuleError('TRP-011', `Start-load odometer ${p.km} is below the last reading ${lastReading(t)}`)
      if (!p.photo) throw new RuleError('TRP-011', 'Loading photo / document is required')
      ms('loading_done', { km, photo: String(p.photo) })
      break
    }
    case 'dispatch': {
      if (!t.milestones.some(m => m.type === 'loading_done')) throw new RuleError('TRP-011', 'Record loading complete before dispatch')
      if (t.milestones.some(m => m.type === 'dispatch')) throw new RuleError('TRP-020', 'Dispatch is already recorded')
      if (!p.photo) throw new RuleError('TRP-011', 'Dispatch document / photo is required')
      ms('dispatch', { photo: String(p.photo) })
      break
    }
    case 'trip_close': {
      const km = Number(p.closingKm)
      if (!Number.isFinite(km)) throw new RuleError('TRP-015', 'Final odometer is required')
      const hasExc = t.exceptions.some(x => x.kind === 'closure')
      const blocks = closureIssues(t, km, ctx.expenses, hasExc, !!ctx.requireLoading).filter(i => i.effective === 'block')
      if (blocks.length) throw new RuleError('BR-07', blocks.map(b => b.message).join(' · '))
      t.status = 'closed'; t.sheetStatus = 'open'; t.closingKm = km; t.closedAt = e.eventTime
      ms('trip_close', { km })
      break
    }
    default:
      throw new RuleError('TRP-019', `${e.kind} events are not applied to a trip`)
  }
  t.version += 1
  return t
}

/** Server-side conflict detection between an offline event and the current server state (TRP-020). */
export function conflictOf(db: Db, e: OfflineEvent): string | undefined {
  if (e.kind === 'attendance') {
    return db.attendance.some(a => a.driverId === e.driverId && a.date === e.eventTime.slice(0, 10))
      ? 'Attendance for this day was already recorded by the office' : undefined
  }
  const trip = db.trips.find(t => t.id === e.tripId)
  if (!trip) return 'Trip no longer exists'
  if (trip.driverId !== e.driverId) return `Trip was reassigned to another driver while the device was offline`
  if (e.kind === 'stop_delivery' && e.payload.seqSig && e.payload.seqSig !== stopSig(trip))
    return 'The office changed the stop sequence while the device was offline. Review before applying.'
  return undefined
}

const nextId = (d: Db, p: string) => { d.counters[p] = (d.counters[p] ?? 0) + 1; return `${p}-${String(d.counters[p]).padStart(4, '0')}` }

/** TEX-001..004 / TRP-018: a driver's expense reaches the server with the same duplicate and limit rules as office entry. */
function applyDriverExpense(d: Db, s: Settings, e: OfflineEvent, syncTime: string, by: string): string {
  const t = d.trips.find(x => x.id === e.tripId)
  const v = t && d.vehicles.find(x => x.id === t.vehicleId)
  if (!t || !v) throw new RuleError('TRP-020', 'Trip not found')
  const p = e.payload, head = String(p.head), amount = Number(p.amount), invoiceNo = String(p.invoiceNo ?? '').trim() || undefined
  if (d.expenses.some(x => x.createdBy === by && x.tripId === t.id && x.eventTime === e.eventTime && x.amount === amount && x.head === head)) throw new RuleError('TRP-020', 'This expense already exists on the server')
  const dup = findDuplicate(d.expenses, { vehicleId: v.id, dateTime: e.eventTime, amount, head, invoiceNo })
  const limit = overLimit(s, head, amount)
  const eid = nextId(d, 'EXP'), expNo = eid.replace('EXP', 'EX'), litres = Number(p.litres) || undefined, rate = Number(p.rate) || undefined
  const flags = [...(dup.exact ? ['DUPLICATE'] : dup.probable ? ['POSSIBLE_DUPLICATE'] : []), ...(limit ? ['OVER_LIMIT'] : [])]
  d.expenses.push({
    id: eid, expNo, kind: head === 'Fuel / Diesel' ? 'fuel' : 'trip', head, vehicleId: v.id, tripId: t.id, driverId: t.driverId, dateTime: e.eventTime, amount, mode: 'cash', litres, rate,
    station: undefined, invoiceNo, fuelType: head === 'Fuel / Diesel' ? v.fuelType : undefined, description: String(p.description ?? '') || undefined, evidence: p.photo ? [String(p.photo)] : [],
    status: 'submitted', erpStatus: 'not_sent', costCentre: `CC-${t.branch}01`, source: 'driver_app', flags, duplicateOfId: dup.exact?.id, createdBy: by, eventTime: e.eventTime, syncTime, version: 1,
  })
  const audit = (action: string, extra: Partial<AuditEntry> = {}) => d.audit.unshift({ id: nextId(d, 'AUD'), ts: syncTime, entity: 'Expense', entityId: eid, entityLabel: expNo, action, user: by, role: 'driver', device: e.deviceId, ...extra })
  audit('submitted', { field: head, newValue: `₹${amount} · ${v.regNo} · ${t.tripNo}`, reason: `entered offline ${e.eventTime}, synced ${syncTime}` })
  if (limit) {
    const apr = nextId(d, 'APR'), why = String(p.description ?? '').trim() || 'Over the configured limit'
    d.approvals.unshift({ id: apr, type: 'expense_over_limit', refId: eid, refLabel: `${expNo} · ${head}`, requestedBy: by, requestedAt: syncTime, reason: why, details: { Head: head, Amount: amount, Limit: limit, Vehicle: v.regNo }, approverRole: 'approver', status: 'pending', history: [{ at: syncTime, by, role: 'driver', action: 'submitted', comment: why }], amount })
  }
  if (dup.exact) audit('duplicate_detected', { reason: `Same vehicle, date, amount, head and reference as ${dup.exact.expNo}` })
  return `${expNo} · ${head} · ₹${amount}${limit ? ' (over limit: sent for approval)' : ''}${dup.exact ? ' (held as duplicate)' : ''}`
}

/** Applies an event to a (draft) Db. Returns a short description for the audit trail. */
export function applyEventToDb(d: Db, s: Settings, e: OfflineEvent, syncTime: string, skipSeqCheck: boolean, by: string): string {
  if (e.kind === 'attendance') {
    const drv = d.drivers.find(x => x.id === e.driverId)!
    const site = d.branches.find(b => b.code === drv.branch)!
    const geo = geoCheck(s, site, { lat: Number(e.payload.lat), lng: Number(e.payload.lng) })
    const n = (d.counters.ATT = (d.counters.ATT ?? 0) + 1)
    d.attendance.push({
      id: `ATT-${String(n).padStart(4, '0')}`, driverId: drv.id, date: e.eventTime.slice(0, 10), status: 'present', branch: drv.branch,
      source: 'mobile', markedBy: by, eventTime: e.eventTime, syncTime, lat: Number(e.payload.lat), lng: Number(e.payload.lng),
      distanceM: geo.distanceM, geoValid: geo.valid, corrections: [],
    })
    return geo.valid ? `Present, ${geo.distanceM} m from site (valid)` : `Present, ${geo.distanceM} m from site (OUTSIDE geo-fence)`
  }
  if (e.kind === 'expense') return applyDriverExpense(d, s, e, syncTime, by)
  const idx = d.trips.findIndex(t => t.id === e.tripId)
  if (idx < 0) throw new RuleError('TRP-020', 'Trip not found')
  d.trips[idx] = applyEventToTrip(d.trips[idx], e, syncTime, { by, expenses: d.expenses, skipSeqCheck, requireLoading: s.requireLoadingMilestones })
  if (e.kind === 'trip_close') {   // the vehicle master odometer follows the closed trip (feeds tyre KM and maintenance due)
    const v = d.vehicles.find(x => x.id === d.trips[idx].vehicleId), km = Number(e.payload.closingKm)
    if (v && km > v.odometer) v.odometer = km
  }
  return e.summary
}

/** The phone's own view of a trip: server state plus this device's not-yet-confirmed events. */
export function overlayTrip(db: Db, driverId: string, tripId: string, deviceSnapshot?: Trip): Trip | undefined {
  // While offline the device only knows its last-synced snapshot, not what the office changed since.
  const base = deviceSnapshot ?? db.trips.find(t => t.id === tripId)
  if (!base) return undefined
  const pending = db.offlineEvents
    .filter(e => e.driverId === driverId && e.tripId === tripId && ['pending', 'failed', 'conflict'].includes(e.status) && !e.resolution)
    .sort((a, b) => a.eventTime.localeCompare(b.eventTime))
  let t = base
  for (const e of pending) {
    try { t = applyEventToTrip(t, e, undefined, { by: 'device', expenses: [], skipSeqCheck: true }) } catch { /* invalid on device: ignore in the local view */ }
  }
  return t
}

/** Trips the phone shows for a driver: live server state while online, the last-synced snapshot while offline. */
export function phoneTripsFor(db: Db, phone: { online: boolean; snapshot?: Trip[] }, driverId: string): Trip[] {
  return (phone.online ? db.trips : (phone.snapshot ?? db.trips)).filter(t => t.driverId === driverId && t.status !== 'cancelled')
}
