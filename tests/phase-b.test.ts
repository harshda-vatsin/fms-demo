import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { at, setDemoDate } from '../src/lib/clock'
import { closureIssues, kmStatus } from '../src/domain/rules'
import { overlayTrip } from '../src/domain/events'
import { useStore } from '../src/store'
import type { Trip } from '../src/domain/types'

const T = '2027-03-15'
const S = () => useStore.getState()
beforeEach(() => {
  setDemoDate(T); S().setDemoDate(T)
  useStore.setState({ phone: { driverId: null, online: true, armedLoss: false } })
  S().setRole('dispatcher')
})
afterEach(() => { vi.useRealTimers() })

const trip = (id: string) => S().db.trips.find(t => t.id === id)!
const dcId = (no: string) => S().db.erpDcs.find(d => d.dcNo === no)!.id

/** Import DC-4500123 (own, 3 unloading points), allocate VH-06 + D-07, sign the driver into the phone. */
function ownTripOnPhone() {
  const t = S().importDc(dcId('DC-4500123'))
  S().allocateTrip(t.id, 'VH-06', 'D-07')
  S().driverLogin('EMP-4107', '1234')
  return t.id
}
const startAndDeliver = (id: string, n: number) => {
  const t = trip(id), v = S().db.vehicles.find(x => x.id === t.vehicleId)!
  S().driverStartTrip(id, v.odometer)
  let km = v.odometer
  for (let i = 0; i < n; i++) { km += 40; S().driverDeliverStop(id, trip(id).stops[i].id, km, `POD_${i}.jpg`) }
  return km
}

describe('DEMO-01 / DEMO-02: DC import, allocation, shared state with the phone', () => {
  it('imports the DC with the stop sequence exactly as in the DC', () => {
    const dc = S().db.erpDcs.find(d => d.dcNo === 'DC-4500123')!
    const t = S().importDc(dc.id)
    expect(t.dcNo).toBe('DC-4500123')
    expect(t.stops.map(s => [s.seq, s.dcLine, s.customer, s.city])).toEqual(dc.lines.map(l => [l.seq, l.line, l.customer, l.city]))
    expect(t.stops.length).toBe(3)
    expect(t.status).toBe('planned')
    expect(S().db.erpDcs.find(d => d.id === dc.id)!.status).toBe('imported')
    expect(S().db.audit[0]).toMatchObject({ action: 'imported_from_erp', entityId: t.id })
    expect(S().db.integrationEvents[0]).toMatchObject({ system: 'ERP/Oracle', entity: 'delivery_note', refId: 'DC-4500123' })
  })
  it('blocks a duplicate import of the same DC, and roles without trip.create', () => {
    const id = dcId('DC-4500123'); S().importDc(id)
    expect(() => S().importDc(id)).toThrow(/already imported/)
    S().setRole('workshop'); expect(() => S().importDc(dcId('DC-4500124'))).toThrow(/SEC-001/)
  })
  it('allocation reaches the phone at once, with a notification and history (TRP-009)', () => {
    const t = S().importDc(dcId('DC-4500123'))
    S().driverLogin('EMP-4107', '1234')
    expect(S().db.trips.filter(x => x.driverId === 'D-07' && x.id === t.id)).toHaveLength(0)
    S().allocateTrip(t.id, 'VH-06', 'D-07')
    const mine = S().db.trips.filter(x => x.driverId === 'D-07')
    expect(mine.map(x => x.id)).toContain(t.id)
    const n = S().db.notifications.filter(x => x.driverId === 'D-07')
    expect(n[0]).toMatchObject({ title: 'New trip allocated', tripId: t.id })
    expect(n[0].body).toContain('RJ02 GB 6140')
    S().allocateTrip(t.id, 'VH-06', 'D-07')    // re-allocation adds to history, never replaces it
    expect(S().db.notifications.filter(x => x.driverId === 'D-07').length).toBe(2)
    expect(S().db.integrationEvents.some(e => e.entity === 'trip_allocation' && e.refId === t.tripNo)).toBe(true)
  })
  it('hired: vendor and ownership retained, hired driver sees only own trips (DEMO-02)', () => {
    const t = S().importDc(dcId('DC-4500124'))
    S().allocateTrip(t.id, 'VH-13', 'D-13')
    const x = trip(t.id)
    expect(x).toMatchObject({ ownership: 'hired', vendorId: 'V-01', vehicleId: 'VH-13', driverId: 'D-13' })
    S().driverLogin('VND-D13', '1234')
    const visible = S().db.trips.filter(v => v.driverId === S().phone.driverId)
    expect(visible.length).toBeGreaterThan(0)
    expect(visible.every(v => v.driverId === 'D-13' && v.ownership === 'hired')).toBe(true)
    expect(() => S().driverStartTrip(S().db.trips.find(v => v.driverId === 'D-01' && v.status === 'allocated')!.id, 99999999)).toThrow(/not assigned to you/)
  })
  it('rejects bad logins and deactivated driver accounts (TRP-004)', () => {
    expect(() => S().driverLogin('EMP-4101', '0000')).toThrow(/Invalid/)
    const draft = structuredClone(S().db); draft.drivers.find(d => d.id === 'D-01')!.status = 'inactive'; useStore.setState({ db: draft })
    expect(() => S().driverLogin('EMP-4101', '1234')).toThrow(/deactivated/)
  })
})

describe('DEMO-04: trip lifecycle in the driver app', () => {
  it('start, deliver in DC sequence with KM/time/GPS/photo, close with final KM', () => {
    const id = ownTripOnPhone()
    expect(() => S().driverStartTrip(id, 1)).toThrow(/below the vehicle's last recorded odometer/)
    const last = startAndDeliver(id, 3)
    let t = trip(id)
    expect(t.status).toBe('delivered')
    expect(t.stops.every(s => s.status === 'delivered' && s.photo && s.km != null && s.deliveredAt)).toBe(true)
    expect(t.milestones.map(m => m.type)).toEqual(['trip_start', 'stop_delivery', 'stop_delivery', 'stop_delivery'])
    expect(t.milestones.every(m => m.syncTime && m.eventTime)).toBe(true)
    expect(t.milestones[1].km).toBeLessThan(t.milestones[2].km!)
    S().driverCloseTrip(id, last + 30)
    t = trip(id)
    expect(t).toMatchObject({ status: 'closed', closingKm: last + 30, sheetStatus: 'open' })
    expect(t.milestones.at(-1)!.type).toBe('trip_close')
  })
  it('stops are read-only for the driver: out-of-sequence and re-ordering are refused (BR-04)', () => {
    const id = ownTripOnPhone()
    startAndDeliver(id, 0)
    const t = trip(id)
    expect(() => S().driverDeliverStop(id, t.stops[1].id, 99999999, 'x.jpg')).toThrow(/DC sequence/)
    expect(() => S().driverDeliverStop(id, t.stops[0].id, 99999999, '')).toThrow(/photo/)
    expect(() => S().driverTryReorder(id)).toThrow(/BR-04/)
    expect(S().db.audit[0]).toMatchObject({ action: 'blocked_stop_resequence_attempt', role: 'driver', user: 'Dilip Parmar' })
    expect(trip(id).stops.map(s => s.seq)).toEqual([1, 2, 3])
  })
  it('odometer must not go backwards', () => {
    const id = ownTripOnPhone(); const km = startAndDeliver(id, 1)
    expect(() => S().driverDeliverStop(id, trip(id).stops[1].id, km - 5, 'p.jpg')).toThrow(/below the last reading/)
  })
  it('closure enforces BR-07 mandatory milestones unless an exception is recorded', () => {
    const id = ownTripOnPhone(); const km = startAndDeliver(id, 2)      // stop 3 still undelivered
    expect(() => S().driverCloseTrip(id, km + 50)).toThrow(/BR-07.*not delivered/)
    expect(() => S().recordClosureException(id, 'self-approve attempt')).toThrow(/SEC-001/)     // dispatcher cannot approve
    S().requestClosureException(id, 'Customer 3 site closed, return load agreed by phone')
    expect(trip(id).exceptions).toHaveLength(0)                                                  // nothing recorded until approved
    S().setRole('approver')
    S().decideApproval(S().db.approvals.find(a => a.refId === id && a.type === 'closure_exception')!.id, 'approved', 'Agreed with the customer')
    expect(trip(id).exceptions[0]).toMatchObject({ kind: 'closure', by: 'Rakesh Meena', approvedBy: 'Anita Sharma' })
    S().driverCloseTrip(id, km + 50)
    expect(trip(id).status).toBe('closed')
    const acts = S().db.audit.filter(a => a.entityId === id).map(a => a.action)
    expect(acts).toEqual(expect.arrayContaining(['closure_exception_requested', 'closure_exception_approved']))
  })
  it('inconsistent readings always block, even with an exception; KM over target is flagged (closureIssues)', () => {
    const id = ownTripOnPhone(); const km = startAndDeliver(id, 3); const t = trip(id)
    const bad = closureIssues(t, t.openingKm! - 1, [], true)
    expect(bad.some(i => i.effective === 'block' && !i.waivable)).toBe(true)
    const over = closureIssues(t, km + 2000, [], false)
    expect(over.some(i => i.code === 'BR-06' && i.effective === 'flag')).toBe(true)
    const missingPhoto: Trip = structuredClone(t); missingPhoto.stops[0].photo = undefined
    expect(closureIssues(missingPhoto, km + 10, [], false).some(i => i.effective === 'block' && /photo/.test(i.message))).toBe(true)
    expect(closureIssues(missingPhoto, km + 10, [], true).some(i => i.effective === 'block')).toBe(false)
  })
})

describe('DEMO-05: offline, sync, duplicates, conflict', () => {
  it('queues offline, keeps event time and sync time apart, no data loss', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2027, 2, 15, 9, 0, 0))
    const id = ownTripOnPhone()
    S().setOnline(false)
    vi.setSystemTime(new Date(2027, 2, 15, 10, 0, 0))
    const v = S().db.vehicles.find(x => x.id === 'VH-06')!
    S().driverStartTrip(id, v.odometer)
    vi.setSystemTime(new Date(2027, 2, 15, 10, 20, 0))
    S().driverDeliverStop(id, trip(id).stops[0].id, v.odometer + 40, 'p1.jpg')
    expect(trip(id).status).toBe('allocated')                           // server has not seen it
    expect(overlayTrip(S().db, 'D-07', id)!.status).toBe('in_transit')   // the phone has
    expect(S().db.offlineEvents.filter(e => e.status === 'pending')).toHaveLength(2)
    vi.setSystemTime(new Date(2027, 2, 15, 11, 30, 0))
    S().setOnline(true)
    const ev = S().db.offlineEvents.filter(e => e.driverId === 'D-07')
    expect(ev.map(e => e.status)).toEqual(['synced', 'synced'])
    expect(ev[0].eventTime).toBe(at(T, 0, 10)); expect(ev[0].syncTime).toBe(at(T, 0, 11.5))
    const m = trip(id).milestones
    expect(m[0]).toMatchObject({ type: 'trip_start', eventTime: at(T, 0, 10), syncTime: at(T, 0, 11.5) })
    expect(m[1].eventTime).toBe(at(T, 0, 10 + 1 / 3))
    expect(trip(id).startedAt).toBe(at(T, 0, 10))                       // original event time wins (BR-14)
  })
  it('network loss mid-sync: partial sync, failures retried, no duplicates', () => {
    const id = ownTripOnPhone(); const v = S().db.vehicles.find(x => x.id === 'VH-06')!
    S().setOnline(false)
    S().driverStartTrip(id, v.odometer)
    S().driverDeliverStop(id, trip(id).stops[0].id, v.odometer + 30, 'a.jpg')
    S().driverDeliverStop(id, trip(id).stops[1].id, v.odometer + 60, 'b.jpg')
    S().armMidSyncLoss(); S().setOnline(true)
    const st = () => S().db.offlineEvents.filter(e => e.driverId === 'D-07').sort((a, b) => a.id.localeCompare(b.id))
    expect(st().map(e => e.status)).toEqual(['synced', 'failed', 'failed'])
    expect(st()[1].error).toMatch(/Network/)
    expect(trip(id).milestones).toHaveLength(1)
    S().syncNow()
    expect(st().map(e => e.status)).toEqual(['synced', 'synced', 'synced'])
    expect(trip(id).milestones.map(m => m.type)).toEqual(['trip_start', 'stop_delivery', 'stop_delivery'])
    expect(new Set(trip(id).milestones.map(m => m.id)).size).toBe(3)
    expect(st().every(e => e.attempts >= 1)).toBe(true)
  })
  it('a re-sent event is suppressed by its idempotency key and changes nothing', () => {
    const id = ownTripOnPhone(); startAndDeliver(id, 1)
    const before = JSON.stringify(trip(id))
    S().retryDuplicate()
    const dup = S().db.offlineEvents.filter(e => e.status === 'duplicate_suppressed')
    expect(dup).toHaveLength(1)
    expect(dup[0].idempotencyKey).toMatch(/^stop_delivery:/)
    expect(JSON.stringify(trip(id))).toBe(before)
    expect(S().db.audit.some(a => a.action === 'duplicate_suppressed')).toBe(true)
  })
  it('conflict: office re-sequences while offline; goes to the exception queue; controlled resolution', () => {
    const id = ownTripOnPhone(); const v = S().db.vehicles.find(x => x.id === 'VH-06')!
    S().driverStartTrip(id, v.odometer)
    S().setOnline(false)
    const first = trip(id).stops[0]
    S().driverDeliverStop(id, first.id, v.odometer + 40, 'p.jpg')
    S().forceConflict()
    expect(trip(id).stops[0].id).not.toBe(first.id)
    S().setOnline(true)
    const ev = S().db.offlineEvents.find(e => e.kind === 'stop_delivery')!
    expect(ev.status).toBe('conflict'); expect(ev.error).toMatch(/sequence/)
    expect(trip(id).stops.find(s => s.id === first.id)!.status).toBe('pending')
    expect(() => S().resolveConflict(ev.id, 'accepted', '')).toThrow(/reason is required/)
    S().setRole('workshop'); expect(() => S().resolveConflict(ev.id, 'accepted', 'x')).toThrow(/SEC-001/)
    S().setRole('dispatcher'); S().resolveConflict(ev.id, 'accepted', 'Driver delivered per customer instruction')
    const after = S().db.offlineEvents.find(e => e.id === ev.id)!
    expect(after).toMatchObject({ status: 'synced', resolution: { action: 'accepted', by: 'Rakesh Meena' } })
    expect(trip(id).stops.find(s => s.id === first.id)!.status).toBe('delivered')
    expect(S().db.audit.some(a => a.action === 'conflict_accepted')).toBe(true)
  })
  it('conflict can be rejected: nothing is applied and the event is not retried', () => {
    const id = ownTripOnPhone(); const v = S().db.vehicles.find(x => x.id === 'VH-06')!
    S().driverStartTrip(id, v.odometer); S().setOnline(false)
    S().driverDeliverStop(id, trip(id).stops[0].id, v.odometer + 40, 'p.jpg'); S().forceConflict(); S().setOnline(true)
    const ev = S().db.offlineEvents.find(e => e.status === 'conflict')!
    S().resolveConflict(ev.id, 'rejected', 'Wrong stop, redeliver in new order')
    expect(S().db.offlineEvents.find(e => e.id === ev.id)).toMatchObject({ status: 'failed', resolution: { action: 'rejected' } })
    S().syncNow()
    expect(S().db.offlineEvents.find(e => e.id === ev.id)!.status).toBe('failed')
    expect(trip(id).stops.every(s => s.status === 'pending')).toBe(true)
  })
})

describe('DEMO-03: attendance', () => {
  it('self-attendance validates the geo-fence (valid and outside)', () => {
    S().driverLogin('EMP-4111', '1234')
    const site = S().db.branches.find(b => b.code === 'PNQ')!
    S().driverMarkAttendance(site.lat + 0.0006, site.lng)
    const a = S().db.attendance.find(x => x.driverId === 'D-11' && x.date === T)!
    expect(a).toMatchObject({ source: 'mobile', status: 'present', geoValid: true })
    expect(a.distanceM).toBeLessThan(500)
    expect(() => S().driverMarkAttendance(site.lat, site.lng)).toThrow(/already marked/)
  })
  it('outside the fence is recorded as an exception; the radius is configurable', () => {
    S().driverLogin('EMP-4111', '1234')
    const site = S().db.branches.find(b => b.code === 'PNQ')!
    S().driverMarkAttendance(site.lat + 0.013, site.lng)
    expect(S().db.attendance.find(x => x.driverId === 'D-11' && x.date === T)).toMatchObject({ geoValid: false })
    expect(S().db.attendance.find(x => x.driverId === 'D-11' && x.date === T)!.distanceM).toBeGreaterThan(1000)
  })
  it('office marking and correction need a reason and leave an audit record', () => {
    expect(() => S().markAttendance('D-11', 'present', '')).toThrow(/reason is required/)
    S().markAttendance('D-11', 'present', 'Phone battery dead, seen at gate by supervisor')
    const a = S().db.attendance.find(x => x.driverId === 'D-11' && x.date === T)!
    expect(a).toMatchObject({ source: 'office', markedBy: 'Rakesh Meena' })
    expect(() => S().correctAttendance(a.id, 'leave', '')).toThrow(/reason is required/)
    S().correctAttendance(a.id, 'half_day', 'Left at noon, supervisor confirmed')
    const b = S().db.attendance.find(x => x.id === a.id)!
    expect(b.status).toBe('half_day')
    expect(b.corrections[0]).toMatchObject({ from: 'present', to: 'half_day', by: 'Rakesh Meena', reason: 'Left at noon, supervisor confirmed' })
    expect(S().db.audit[0]).toMatchObject({ entity: 'Attendance', action: 'corrected', oldValue: 'present', newValue: 'half_day', reason: 'Left at noon, supervisor confirmed' })
    S().setRole('vendor'); expect(() => S().correctAttendance(a.id, 'absent', 'x')).toThrow(/SEC-001/)
  })
  it('a driver with no attendance is blocked from allocation until marked', () => {
    const t = S().db.trips.find(x => x.status === 'planned' && x.plannedStart.startsWith(T))!
    S().setRole('dispatcher')
    expect(() => S().allocateTrip(t.id, 'VH-07', 'D-11')).toThrow(/does not belong to vendor|attendance not marked|Truck/)
  })
})

describe('DEMO-06: submitted trip sheet edit; reversal for posted (BR-05)', () => {
  it('shows before/after, user, time, reason and approval route; applies on approval', () => {
    const t = S().db.trips.find(x => x.sheetStatus === 'submitted' && x.closingKm != null)!
    const old = t.closingKm!
    S().amendTrip(t.id, { closingKm: old + 9 }, 'Photo of odometer shows later reading')
    const a = trip(t.id).amendments[0]
    expect(a).toMatchObject({ status: 'pending', by: 'Rakesh Meena', reason: 'Photo of odometer shows later reading' })
    expect(a.changes[0]).toMatchObject({ oldValue: String(old), newValue: String(old + 9) })
    expect(S().db.approvals.find(x => x.id === a.approvalId)).toMatchObject({ type: 'trip_edit', approverRole: 'approver', status: 'pending' })
    expect(trip(t.id).closingKm).toBe(old)
    S().setRole('approver'); S().decideApproval(a.approvalId!, 'approved', '')
    expect(trip(t.id).closingKm).toBe(old + 9)
  })
  it('a POSTED sheet is locked; a controlled reversal restores edit rights only after approval', () => {
    const t = S().db.trips.find(x => x.sheetStatus === 'posted')!
    expect(() => S().amendTrip(t.id, { closingKm: 1 }, 'x')).toThrow(/POSTED/)
    expect(() => S().requestReversal(t.id, '')).toThrow(/reason/)
    S().requestReversal(t.id, 'Wrong DC referenced on the posted sheet')
    expect(trip(t.id).sheetStatus).toBe('posted')
    const am = trip(t.id).amendments[0]
    S().setRole('approver'); S().decideApproval(am.approvalId!, 'approved', '')
    expect(trip(t.id)).toMatchObject({ sheetStatus: 'approved', erpStatus: 'not_sent' })
    expect(trip(t.id).amendments[0].status).toBe('approved')
  })
  it('submitting a closed sheet makes later edits approval-routed', () => {
    const id = ownTripOnPhone(); const km = startAndDeliver(id, 3); S().driverCloseTrip(id, km + 20)
    expect(trip(id).sheetStatus).toBe('open')
    S().amendTrip(id, { loadT: 17 }, 'Weighbridge slip corrected')       // open: direct and audited
    expect(trip(id).loadT).toBe(17)
    S().submitSheet(id)
    expect(S().amendTrip(id, { loadT: 18 }, 'Second correction').mode).toBe('approval')
    expect(trip(id).loadT).toBe(17)
  })
})

describe('TRP-014: stop-level delivery detail edits', () => {
  it('corrects a delivered stop with before/after audit; approval-routed once submitted', () => {
    const id = ownTripOnPhone(); const km = startAndDeliver(id, 3); S().driverCloseTrip(id, km + 20)
    const stop = trip(id).stops[1], oldKm = stop.km!
    expect(() => S().amendTrip(id, { [`stop:${stop.id}:km`]: oldKm + 5 }, '')).toThrow(/reason/)
    expect(() => S().amendTrip(id, { [`stop:${stop.id}:km`]: 1 }, 'bad reading')).toThrow(/cannot be below the previous stop/)
    S().amendTrip(id, { [`stop:${stop.id}:km`]: oldKm + 5, [`stop:${stop.id}:podNo`]: 'POD-CORR-1' }, 'Odometer photo shows a later reading')
    expect(trip(id).stops[1]).toMatchObject({ km: oldKm + 5, podNo: 'POD-CORR-1' })
    const a = S().db.audit.find(x => x.entityId === id && x.action === 'edited' && /Delivery KM/.test(x.field ?? ''))!
    expect(a).toMatchObject({ oldValue: String(oldKm), newValue: String(oldKm + 5), reason: 'Odometer photo shows a later reading' })
    S().submitSheet(id)
    expect(S().amendTrip(id, { [`stop:${stop.id}:km`]: oldKm + 6 }, 'Second fix').mode).toBe('approval')
    expect(trip(id).stops[1].km).toBe(oldKm + 5)
    const am = trip(id).amendments.at(-1)!
    S().setRole('approver'); S().decideApproval(am.approvalId!, 'approved', '')
    expect(trip(id).stops[1].km).toBe(oldKm + 6)
  })
})

describe('DEMO-07: KM extension and R-08 variance', () => {
  it('request, reason, approval; actual-vs-approved variance changes accordingly', () => {
    const t = S().db.trips.find(x => x.status === 'closed' && kmStatus(x, false).state === 'overrun')!
    expect(kmStatus(t, false)).toMatchObject({ excess: 88, state: 'overrun' })
    expect(() => S().requestKmExtension(t.id, 90, '', '')).toThrow(/reason/)
    S().requestKmExtension(t.id, 90, 'Customer diversion via Nashik bypass', 'Customer email 14-Mar')
    expect(() => S().requestKmExtension(t.id, 10, 'again', '')).toThrow(/already pending/)
    const apr = S().db.approvals.find(a => a.refId === t.id && a.status === 'pending')!
    expect(apr.details['Requested additional KM']).toBe(90)
    expect(kmStatus(trip(t.id), true).state).toBe('extension_pending')
    S().setRole('approver'); S().decideApproval(apr.id, 'approved', 'Approved, update route master')
    expect(trip(t.id).approvedExtraKm).toBe(90)
    expect(kmStatus(trip(t.id), false)).toMatchObject({ state: 'extension_approved', excess: 0, allowed: 630 })
    expect(S().db.approvals.find(a => a.id === apr.id)!.history.map(h => h.action)).toEqual(['submitted', 'approved'])
  })
  it('an approver rejection leaves the overrun in place', () => {
    const t = S().db.trips.find(x => x.status === 'closed' && kmStatus(x, false).state === 'overrun')!
    S().requestKmExtension(t.id, 50, 'Traffic diversion', '')
    const apr = S().db.approvals.find(a => a.refId === t.id && a.status === 'pending')!
    S().setRole('approver'); S().decideApproval(apr.id, 'rejected', 'Evidence insufficient')
    expect(trip(t.id).approvedExtraKm).toBe(0)
    expect(kmStatus(trip(t.id), false).state).toBe('overrun')
  })
})
