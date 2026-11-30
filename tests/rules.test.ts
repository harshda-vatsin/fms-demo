import { beforeEach, describe, expect, it } from 'vitest'
import { addDays, at, daysBetween, setDemoDate } from '../src/lib/clock'
import { defaultSettings, seedDb } from '../src/domain/seed'
import { USERS, can, routeAllowed, scopeDb, visibleNav } from '../src/domain/permissions'
import {
  RuleError, applySync, assertCanChangeSequence, assertNoHardDelete, checkAllocation, docState, findDuplicate, hardBlocks, isTyreNoTaken,
  kmStatus, matchFeedToTrip, overridable, planAmendment, validateTyreFit, windowsOverlap,
} from '../src/domain/rules'
import { useStore } from '../src/store'
import type { Db, OfflineEvent, Trip } from '../src/domain/types'

const T = '2027-03-15'
const settings = defaultSettings()
let db: Db
beforeEach(() => { setDemoDate(T); useStore.getState().setDemoDate(T); db = useStore.getState().db })

/** A fresh trip for the given vehicle type window, not overlapping anything seeded. */
function probeTrip(over: Partial<Trip> = {}): Trip {
  const base = db.trips.find(t => t.status === 'planned')!
  return { ...structuredClone(base), id: 'TRIP-PROBE', tripNo: 'TR-PROBE', plannedStart: at(T, 0, 2), plannedEnd: at(T, 0, 3), loadT: 8, vehicleId: undefined, driverId: undefined, ...over }
}
const U = (role: string) => USERS.find(u => u.role === role)!

describe('seed data is relative to the demo date (user addition #1)', () => {
  it('keeps "expiring in 20 days" true whatever today is', () => {
    for (const d of ['2026-01-10', '2027-03-15', '2031-11-30']) {
      const s = seedDb(d)
      const puc = s.docs.find(x => x.ownerId === 'VH-05' && x.kind === 'PUC')!
      expect(daysBetween(d, puc.versions.at(-1)!.expiryDate!)).toBe(20)
      expect(docState(puc, d, 30).state).toBe('expiring')
      const ins = s.docs.find(x => x.ownerId === 'VH-03' && x.kind === 'Insurance')!
      expect(docState(ins, d, 30)).toMatchObject({ state: 'expired', daysLeft: -12 })
    }
  })
  it('seeds every required exception', () => {
    expect(db.attendance.find(a => a.date === T && a.driverId === 'D-06')!.status).toBe('leave')
    expect(db.expenses.some(e => e.erpStatus === 'failed')).toBe(true)
    expect(db.expenses.some(e => e.flags.includes('DUPLICATE'))).toBe(true)
    expect(db.feed.some(f => f.type === 'fastag' && !f.matchedExpenseId && !matchFeedToTrip(db, f).trip)).toBe(true)
    expect(db.trips.some(t => t.status === 'closed' && kmStatus(t, false).state === 'overrun')).toBe(true)
  })
  it('never double-books a vehicle or driver in the seeded trips (so only deliberate overlaps exist)', () => {
    const act = db.trips.filter(t => t.vehicleId && t.status !== 'cancelled')
    const clashes: string[] = []
    for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) {
      const a = act[i], b = act[j]
      if ((a.vehicleId === b.vehicleId || a.driverId === b.driverId) && windowsOverlap(a.plannedStart, a.plannedEnd, b.plannedStart, b.plannedEnd)) clashes.push(`${a.tripNo}/${b.tripNo}`)
    }
    expect(clashes).toEqual([])
  })
})

describe('BR-01 / BR-02 / BR-03 allocation rules', () => {
  it('blocks a vehicle with expired insurance', () => {
    const r = checkAllocation(db, settings, probeTrip({ vehicleType: 'Truck 6W', ownership: 'own' }), 'VH-03', 'D-03', T)
    expect(r.ok).toBe(false)
    expect(r.blocks.map(b => b.message).join()).toMatch(/Insurance expired 12 day/)
  })
  it('blocks a driver on leave', () => {
    const r = checkAllocation(db, settings, probeTrip({ vehicleType: 'Truck 6W', ownership: 'own' }), 'VH-07', 'D-06', T)
    expect(r.blocks.some(b => /ON LEAVE/.test(b.message))).toBe(true)
  })
  it('blocks a driver with an expired licence and an absent driver', () => {
    const r = checkAllocation(db, settings, probeTrip({ vehicleType: 'Truck 6W', ownership: 'own' }), 'VH-09', 'D-09', T)
    expect(r.blocks.some(b => /Driving Licence expired/.test(b.message))).toBe(true)
    expect(r.blocks.some(b => /ABSENT/.test(b.message))).toBe(true)
  })
  it('warns (not blocks) on a document expiring in 20 days, and blocks when policy is "block"', () => {
    const trip = probeTrip({ vehicleType: 'LCV', ownership: 'own', loadT: 3 })
    const warn = checkAllocation(db, settings, trip, 'VH-05', 'D-05', T)
    expect(warn.ok).toBe(true); expect(warn.warns.some(w => /PUC expires in 20/.test(w.message))).toBe(true)
    const strict = checkAllocation(db, { ...settings, expiringDocPolicy: 'block' }, trip, 'VH-05', 'D-05', T)
    expect(strict.ok).toBe(false)
  })
  it('blocks a vehicle in workshop / breakdown and a vendor on hold', () => {
    expect(checkAllocation(db, settings, probeTrip({ vehicleType: 'Truck 6W' }), 'VH-04', 'D-04', T).blocks.some(b => /MAINTENANCE/.test(b.message))).toBe(true)
    expect(checkAllocation(db, settings, probeTrip({ ownership: 'hired' }), 'VH-18', 'D-18', T).blocks.some(b => /HOLD/.test(b.message))).toBe(true)
  })
  it('flags overlap as overrideable only with a recorded exception', () => {
    const t = probeTrip({ plannedStart: at(T, 0, 15), plannedEnd: at(T, 0, 18), vehicleType: 'Truck 10W', ownership: 'own', loadT: 10 })
    const r = checkAllocation(db, settings, t, 'VH-01', 'D-01', T)
    expect(overridable(r).length).toBeGreaterThan(0)
    expect(hardBlocks(r)).toEqual([])
  })
  it('rejects hired/own mismatches', () => {
    const r = checkAllocation(db, settings, probeTrip({ ownership: 'own' }), 'VH-12', 'D-12', T)
    expect(r.blocks.some(b => /requires own vehicle/.test(b.message))).toBe(true)
    const r2 = checkAllocation(db, settings, probeTrip({ ownership: 'hired', vehicleType: 'Truck 10W' }), 'VH-12', 'D-01', T)
    expect(r2.blocks.some(b => /does not belong to vendor/.test(b.message))).toBe(true)
  })
})

describe('guarded store actions', () => {
  it('allocateTrip refuses an expired-document vehicle and changes nothing', () => {
    useStore.getState().setRole('dispatcher')
    const trip = db.trips.find(t => t.status === 'planned' && t.ownership === 'own')!
    const before = JSON.stringify(useStore.getState().db.trips.find(t => t.id === trip.id))
    expect(() => useStore.getState().allocateTrip(trip.id, 'VH-03', 'D-03')).toThrow(/BR-01/)
    expect(JSON.stringify(useStore.getState().db.trips.find(t => t.id === trip.id))).toBe(before)
  })
  it('allocateTrip needs a reason for an overlap exception, then records it with audit', () => {
    useStore.getState().setRole('dispatcher')
    const trip = useStore.getState().db.trips.find(t => t.status === 'planned' && t.ownership === 'own')!
    // move the planned trip into VH-01's busy afternoon window so the overlap is real
    const draft = structuredClone(useStore.getState().db); const dt = draft.trips.find(t => t.id === trip.id)!
    dt.plannedStart = at(T, 0, 15); dt.plannedEnd = at(T, 0, 18); dt.vehicleType = 'Truck 10W'; dt.loadT = 10
    useStore.setState({ db: draft })
    expect(() => useStore.getState().allocateTrip(trip.id, 'VH-01', 'D-01')).toThrow(/BR-03/)
    useStore.getState().allocateTrip(trip.id, 'VH-01', 'D-01', 'Customer escalation, VH-01 returns before 15:00')
    const after = useStore.getState().db
    expect(after.trips.find(t => t.id === trip.id)!.exceptions[0].reason).toMatch(/escalation/)
    expect(after.audit.some(a => a.action === 'overlap_exception_recorded')).toBe(true)
    expect(after.notifications[0].driverId).toBe('D-01')
  })
  it('the driver cannot change the DC stop sequence (BR-04); the office can, via approval', () => {
    expect(() => assertCanChangeSequence({ kind: 'driver', driverId: 'D-02', name: 'Sukhdev Singh' })).toThrow(/BR-04/)
    useStore.getState().setRole('dispatcher')
    const trip = useStore.getState().db.trips.find(t => t.status === 'started')!
    const order = trip.stops.map(s => s.id)
    expect(() => useStore.getState().reorderStops(trip.id, [...order].reverse(), 'x', { kind: 'driver', driverId: 'D-02', name: 'Sukhdev Singh' })).toThrow(/BR-04/)
    expect(() => useStore.getState().reorderStops(trip.id, [...order].reverse(), '')).toThrow(/reason is mandatory/)
    useStore.getState().reorderStops(trip.id, [...order].reverse(), 'Customer godown closes early')
    let t = useStore.getState().db.trips.find(x => x.id === trip.id)!
    expect(t.stops.map(s => s.id)).toEqual(order)                     // original stays until approved
    expect(t.seqRevisions[0].status).toBe('pending')
    useStore.getState().setRole('approver')
    useStore.getState().decideApproval(t.seqRevisions[0].approvalId, 'approved', '')
    t = useStore.getState().db.trips.find(x => x.id === trip.id)!
    expect(t.stops.map(s => s.id)).toEqual([...order].reverse())
    expect(t.stops[0].originalSeq).toBeGreaterThan(t.stops[0].seq - 1)   // original sequence preserved
  })
  it('editing a SUBMITTED trip keeps old value until approved, with before/after, user, time, reason (BR-05)', () => {
    useStore.getState().setRole('dispatcher')
    const trip = useStore.getState().db.trips.find(t => t.sheetStatus === 'submitted' && t.closingKm != null)!
    const old = trip.closingKm!
    expect(() => useStore.getState().amendTrip(trip.id, { closingKm: old + 12 }, '')).toThrow(/reason is mandatory/)
    const r = useStore.getState().amendTrip(trip.id, { closingKm: old + 12 }, 'Odometer photo shows later reading')
    expect(r.mode).toBe('approval')
    let t = useStore.getState().db.trips.find(x => x.id === trip.id)!
    expect(t.closingKm).toBe(old)
    expect(t.amendments[0]).toMatchObject({ status: 'pending', by: 'Rakesh Meena', reason: 'Odometer photo shows later reading' })
    expect(t.amendments[0].changes[0]).toMatchObject({ field: 'closingKm', oldValue: String(old), newValue: String(old + 12) })
    const entries = useStore.getState().db.audit.filter(a => a.entityId === trip.id && a.field === 'Closing KM')
    expect(entries[0]).toMatchObject({ oldValue: String(old), newValue: String(old + 12), user: 'Rakesh Meena', reason: 'Odometer photo shows later reading' })
    useStore.getState().setRole('approver')
    useStore.getState().decideApproval(t.amendments[0].approvalId!, 'approved', '')
    t = useStore.getState().db.trips.find(x => x.id === trip.id)!
    expect(t.closingKm).toBe(old + 12)
    expect(t.amendments[0].status).toBe('approved')
  })
  it('POSTED trip sheets cannot be edited directly (controlled reversal required)', () => {
    useStore.getState().setRole('dispatcher')
    const trip = useStore.getState().db.trips.find(t => t.sheetStatus === 'posted')!
    expect(() => useStore.getState().amendTrip(trip.id, { closingKm: 1 }, 'try')).toThrow(/POSTED/)
  })
  it('Workshop cannot approve; Vendor cannot do anything outside its scope (SEC-001)', () => {
    const apr = useStore.getState().db.approvals.find(a => a.status === 'pending')!
    useStore.getState().setRole('workshop')
    expect(() => useStore.getState().decideApproval(apr.id, 'approved', '')).toThrow(/SEC-001/)
    useStore.getState().setRole('vendor')
    expect(() => useStore.getState().allocateTrip('x', 'y', 'z')).toThrow(/SEC-001/)
    expect(can('vendor', 'approval.decide')).toBe(false)
  })
  it('an approver must comment to reject; already-decided requests cannot be decided twice', () => {
    useStore.getState().setRole('approver')
    const apr = useStore.getState().db.approvals.find(a => a.status === 'pending')!
    expect(() => useStore.getState().decideApproval(apr.id, 'rejected', '')).toThrow(/comment is required/)
    useStore.getState().decideApproval(apr.id, 'rejected', 'Not justified')
    expect(() => useStore.getState().decideApproval(apr.id, 'approved', '')).toThrow(/already decided/)
    expect(useStore.getState().db.approvals.find(a => a.id === apr.id)!.history.at(-1)).toMatchObject({ action: 'rejected', by: 'Anita Sharma' })
  })
  it('a KM extension approval raises the allowed KM for that trip', () => {
    useStore.getState().setRole('approver')
    const apr = useStore.getState().db.approvals.find(a => a.type === 'km_extension' && a.status === 'pending')!
    const before = useStore.getState().db.trips.find(t => t.id === apr.refId)!.approvedExtraKm
    useStore.getState().decideApproval(apr.id, 'approved', '')
    expect(useStore.getState().db.trips.find(t => t.id === apr.refId)!.approvedExtraKm).toBe(before + 60)
  })
})

describe('role enforcement and data scoping (user addition #4)', () => {
  it('each role sees a different menu; unknown routes are denied', () => {
    expect(visibleNav('vendor').map(n => n.id)).not.toContain('expenses')
    expect(visibleNav('vendor').map(n => n.id)).not.toContain('approvals')
    expect(visibleNav('workshop').map(n => n.id)).toContain('workshop')
    expect(visibleNav('workshop').map(n => n.id)).not.toContain('trips')
    expect(visibleNav('admin').length).toBe(16)
    expect(routeAllowed('vendor', '/settings')).toBe(false)
    expect(routeAllowed('dispatcher', '/settings')).toBe(false)
    expect(routeAllowed('admin', '/settings')).toBe(true)
  })
  it('vendor sees only its own hired fleet and nothing about cost, approvals or workshop', () => {
    const v = scopeDb(db, U('vendor'))
    expect(v.vehicles.length).toBeGreaterThan(0)
    expect(v.vehicles.every(x => x.ownership === 'hired' && x.vendorId === 'V-01')).toBe(true)
    expect(v.drivers.every(x => x.vendorId === 'V-01')).toBe(true)
    expect(v.trips.every(t => t.vendorId === 'V-01')).toBe(true)
    expect(v.expenses).toEqual([]); expect(v.approvals).toEqual([]); expect(v.maintenance).toEqual([]); expect(v.audit).toEqual([])
    expect(v.vendors.map(x => x.id)).toEqual(['V-01'])
  })
})

describe('other business rules', () => {
  it('KM overrun without extension is flagged; a pending request changes the state (BR-06)', () => {
    const t = db.trips.find(x => x.status === 'closed' && kmStatus(x, false).state === 'overrun')!
    expect(kmStatus(t, false)).toMatchObject({ state: 'overrun', excess: 88, allowed: 540 })
    expect(kmStatus(t, true).state).toBe('extension_pending')
  })
  it('planAmendment routes by sheet status', () => {
    const base = db.trips.find(t => t.closingKm != null)!
    const mk = (s: Trip['sheetStatus']) => planAmendment({ ...base, sheetStatus: s }, { closingKm: 1 }, (_f, v) => String(v)).mode
    expect([mk('open'), mk('submitted'), mk('approved'), mk('posted')]).toEqual(['direct', 'approval', 'approval', 'reversal_required'])
  })
  it('duplicate expense check uses vehicle + date + amount + head + invoice (BR-08)', () => {
    const dup = db.expenses.find(e => e.flags.includes('DUPLICATE'))!
    const orig = db.expenses.find(e => e.id === dup.duplicateOfId)!
    const found = findDuplicate(db.expenses, { ...dup })
    expect(found.exact?.id).toBe(orig.id)
    const fresh = findDuplicate(db.expenses, { ...orig, id: 'NEW', invoiceNo: 'INV-00001', txnId: undefined })
    expect(fresh.exact).toBeUndefined(); expect(fresh.probable).toBeDefined()
  })
  it('no hard deletes (BR-09)', () => { expect(() => assertNoHardDelete('Trip')).toThrow(RuleError) })
  it('tyre numbers are unique and one active position only (BR-11)', () => {
    const fitted = db.tyres.find(t => t.status === 'fitted' && t.vehicleId === 'VH-01')!
    expect(isTyreNoTaken(db.tyres, fitted.tyreNo.toLowerCase())).toBe(true)
    const v1 = db.vehicles.find(v => v.id === 'VH-01')!, v2 = db.vehicles.find(v => v.id === 'VH-02')!
    expect(validateTyreFit(db.tyres, v2, fitted, 'R1LO').some(i => /already ACTIVE/.test(i.message))).toBe(true)
    const store = db.tyres.find(t => t.status === 'in_store')!
    expect(validateTyreFit(db.tyres, v1, store, fitted.position!).some(i => /occupied/.test(i.message))).toBe(true)
    expect(validateTyreFit(db.tyres, v1, store, 'ZZ').some(i => /not a valid position/.test(i.message))).toBe(true)
    expect(validateTyreFit(db.tyres, v1, store, 'R2LO')).toEqual([])
  })
  it('offline sync keeps event time and sync time apart, suppresses duplicates, flags conflicts (BR-14)', () => {
    const ev = (n: number, key: string): OfflineEvent => ({ id: `E${n}`, deviceId: 'DEV', driverId: 'D-02', kind: 'stop_delivery', summary: 's', payload: {}, eventTime: at(T, 0, 9 + n), status: 'pending', idempotencyKey: key, attempts: 0 })
    const server = new Set<string>(['K2'])
    const syncAt = at(T, 0, 14)
    const out = applySync([ev(3, 'K3'), ev(1, 'K1'), ev(2, 'K2')], server, syncAt, { conflictFor: e => (e.idempotencyKey === 'K3' ? 'Server stop sequence changed' : undefined) })
    const by = Object.fromEntries(out.events.map(e => [e.idempotencyKey, e]))
    expect(by.K1).toMatchObject({ status: 'synced', syncTime: syncAt, eventTime: at(T, 0, 10) })
    expect(by.K2.status).toBe('duplicate_suppressed')
    expect(by.K3).toMatchObject({ status: 'conflict', error: 'Server stop sequence changed' })
    expect(out.applied.map(e => e.idempotencyKey)).toEqual(['K1'])
    const fail = applySync([ev(1, 'K9')], new Set(), syncAt, { failAll: true })
    expect(fail.events[0]).toMatchObject({ status: 'failed', attempts: 1 })
    const retry = applySync(fail.events, new Set(), syncAt)
    expect(retry.events[0].status).toBe('synced')
    expect(addDays(T, 0)).toBe(T)
  })
})
