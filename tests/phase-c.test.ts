import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { at, setDemoDate, today } from '../src/lib/clock'
import { checkAllocation, docState, matchFeedToTrip, stockOf, tyreKmRun } from '../src/domain/rules'
import { useStore } from '../src/store'
import { defaultSettings } from '../src/domain/seed'
import type { Expense } from '../src/domain/types'

const T = '2027-03-15'
const S = () => useStore.getState()
beforeEach(() => {
  setDemoDate(T); S().setDemoDate(T)
  useStore.setState({ settings: { ...defaultSettings(), demoDate: T }, phone: { driverId: null, online: true, armedLoss: false }, sim: { erpFail: false, apiFail: false } })
  S().setRole('dispatcher')
})
afterEach(() => { vi.useRealTimers() })

const trip = (id: string) => S().db.trips.find(t => t.id === id)!
const dcId = (no: string) => S().db.erpDcs.find(d => d.dcNo === no)!.id
function ownTripOnPhone() {
  const t = S().importDc(dcId('DC-4500123'))
  S().allocateTrip(t.id, 'VH-06', 'D-07')
  S().driverLogin('EMP-4107', '1234')
  return t.id
}
const odoOf = (id: string) => S().db.vehicles.find(v => v.id === trip(id).vehicleId)!.odometer
const startedTrip = () => S().db.trips.find(t => t.status === 'started')!       // VH-02, in progress today
const fuelInput = (over: Partial<Parameters<ReturnType<typeof S>['addExpense']>[0]> = {}) => {
  const t = startedTrip()
  return { kind: 'fuel' as const, vehicleId: t.vehicleId!, tripId: t.id, dateTime: at(T, 0, 9), amount: 9150, mode: 'cash' as const, litres: 100, rate: 91.5, invoiceNo: 'INV-90417', evidence: ['bill.jpg'], ...over }
}
const accountsAdd = (over = {}) => { S().setRole('accounts'); return S().addExpense(fuelInput(over)).expense }
/** submitted -> verified (accounts) -> approved (approver) and back to accounts, ready to post */
function approved(e: Expense) {
  S().setRole('accounts'); S().verifyExpense(e.id)
  S().setRole('approver'); S().approveExpense(e.id, 'ok')
  S().setRole('accounts')
}
const exp = (id: string) => S().db.expenses.find(e => e.id === id)!

describe('Phase (b) gap: TRP-011 loading and dispatch milestones', () => {
  it('captures arrival, loading complete with start-load KM + photo, and dispatch, in order', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2027, 2, 15, 9, 0, 0))
    const id = ownTripOnPhone(); const odo = odoOf(id)
    S().driverStartTrip(id, odo)
    expect(() => S().driverLoading(id, 'loading_done', odo, 'x.jpg')).toThrow(/arrival at the loading point first/)
    vi.setSystemTime(new Date(2027, 2, 15, 9, 30, 0)); S().driverLoading(id, 'loading_arrival', undefined, '')
    expect(() => S().driverLoading(id, 'loading_done', odo - 5, 'x.jpg')).toThrow(/at least/)
    expect(() => S().driverLoading(id, 'loading_done', odo + 2, '')).toThrow(/photo/)
    expect(() => S().driverLoading(id, 'dispatch', undefined, 'd.jpg')).toThrow(/loading complete before dispatch/)
    vi.setSystemTime(new Date(2027, 2, 15, 10, 15, 0)); S().driverLoading(id, 'loading_done', odo + 2, 'load.jpg')
    expect(() => S().driverLoading(id, 'dispatch', undefined, '')).toThrow(/dispatch document/)
    vi.setSystemTime(new Date(2027, 2, 15, 10, 45, 0)); S().driverLoading(id, 'dispatch', undefined, 'dispatch.jpg')
    const m = trip(id).milestones
    expect(m.map(x => x.type)).toEqual(['trip_start', 'loading_arrival', 'loading_done', 'dispatch'])
    expect(m[2]).toMatchObject({ km: odo + 2, photo: 'load.jpg', eventTime: at(T, 0, 10.25) })
    expect(m[3].eventTime).toBe(at(T, 0, 10.75))                                    // dispatch time recorded
    expect(() => S().driverLoading(id, 'loading_arrival', undefined, '')).toThrow()  // not repeatable
  })
  it('when the policy is ON, delivery and closure need dispatch (closure waivable by an approved exception)', () => {
    const id = ownTripOnPhone(); const odo = odoOf(id)
    S().setRole('admin'); S().updateSettings({ requireLoadingMilestones: true }); S().setRole('dispatcher')
    S().driverStartTrip(id, odo)
    S().driverDeliverStop(id, trip(id).stops[0].id, odo + 40, 'p.jpg')
    expect(S().db.offlineEvents.at(-1)).toMatchObject({ status: 'failed' })
    expect(S().db.offlineEvents.at(-1)!.error).toMatch(/dispatch before the first delivery/)
    expect(trip(id).stops[0].status).toBe('pending')
  })
})

describe('Phase (b) gap: TRP-001 manual trip entry', () => {
  const input = (over = {}) => ({ branch: 'JPR', ownership: 'own' as const, vehicleType: 'Truck 6W', loadT: 10, material: 'Pipes', plannedStart: '2027-03-20T07:00', plannedKm: 300, stops: [{ customer: 'ABC Traders', city: 'Sikar' }, { customer: '', city: '' }], reason: 'Approved by branch head; no DC raised yet', ...over })
  it('creates an authorised non-ERP trip, audited, allocatable and visible to the driver', () => {
    const t = S().createManualTrip(input())
    expect(t).toMatchObject({ origin: 'manual', status: 'planned', destinationSummary: 'Sikar', branch: 'JPR', plannedStart: '2027-03-20T07:00:00' })
    expect(t.dcNo).toBeUndefined()
    expect(t.stops).toHaveLength(1)
    expect(S().db.audit[0]).toMatchObject({ action: 'created_manually', reason: 'Approved by branch head; no DC raised yet', entityId: t.id })
    S().allocateTrip(t.id, 'VH-04', 'D-04')
    expect(trip(t.id)).toMatchObject({ vehicleId: 'VH-04', driverId: 'D-04' })
  })
  it('needs a reason, an unloading point, valid numbers and the right role', () => {
    expect(() => S().createManualTrip(input({ reason: ' ' }))).toThrow(/reason is required/)
    expect(() => S().createManualTrip(input({ stops: [{ customer: 'x', city: '' }] }))).toThrow(/at least one unloading point/)
    expect(() => S().createManualTrip(input({ plannedKm: 0 }))).toThrow(/positive/)
    expect(() => S().createManualTrip(input({ plannedStart: '' }))).toThrow(/start date/)
    S().setRole('workshop'); expect(() => S().createManualTrip(input())).toThrow(/SEC-001/)
  })
})

describe('Phase (b) gap: BR-07 approved exception to close with missing proof', () => {
  it('a delivery without a photo is allowed with a reason, blocks closure, and an approver-approved exception releases it', () => {
    const id = ownTripOnPhone(); const odo = odoOf(id)
    S().driverStartTrip(id, odo)
    expect(() => S().driverDeliverStop(id, trip(id).stops[0].id, odo + 40, '', '')).toThrow(/photo/)
    S().driverDeliverStop(id, trip(id).stops[0].id, odo + 40, '', 'Phone camera broken')
    S().driverDeliverStop(id, trip(id).stops[1].id, odo + 80, 'p2.jpg'); S().driverDeliverStop(id, trip(id).stops[2].id, odo + 120, 'p3.jpg')
    expect(trip(id).stops[0]).toMatchObject({ status: 'delivered', proofNote: 'Photo not captured: Phone camera broken' })
    expect(trip(id).stops[0].photo).toBeUndefined()
    expect(() => S().driverCloseTrip(id, odo + 150)).toThrow(/BR-07.*photo/)
    S().requestClosureException(id, 'Camera fault confirmed by phone call with the driver')
    expect(() => S().requestClosureException(id, 'again')).toThrow(/already pending/)
    S().setRole('approver')
    S().decideApproval(S().db.approvals.find(a => a.refId === id && a.type === 'closure_exception')!.id, 'approved', 'Accepted, proof by phone')
    expect(trip(id).exceptions[0]).toMatchObject({ kind: 'closure', by: 'Rakesh Meena', approvedBy: 'Anita Sharma', reason: 'Camera fault confirmed by phone call with the driver' })
    S().driverCloseTrip(id, odo + 150)
    expect(trip(id).status).toBe('closed')
    expect(S().db.vehicles.find(v => v.id === 'VH-06')!.odometer).toBe(odo + 150)    // vehicle master follows the closed trip
  })
})

describe('DEMO-08: FASTag and fuel capture, validation, approval, ERP posting, reconciliation', () => {
  it('enforces vehicle/trip linkage (BR-10) and mandatory fields on capture', () => {
    S().setRole('accounts')
    const t = startedTrip(), other = S().db.trips.find(x => x.vehicleId && x.vehicleId !== t.vehicleId)!
    expect(() => S().addExpense(fuelInput({ vehicleId: '' }))).toThrow(/traceable to a vehicle/)
    expect(() => S().addExpense(fuelInput({ tripId: '' }))).toThrow(/traceable to a trip/)
    expect(() => S().addExpense(fuelInput({ tripId: other.id }))).toThrow(/ran on this vehicle/)
    expect(() => S().addExpense(fuelInput({ evidence: [] }))).toThrow(/fuel bill/)
    expect(() => S().addExpense(fuelInput({ amount: 5000 }))).toThrow(/does not match litres/)
    expect(() => S().addExpense(fuelInput({ invoiceNo: '' }))).toThrow(/invoice number/)
    expect(() => S().addExpense({ kind: 'fastag', vehicleId: t.vehicleId!, tripId: t.id, dateTime: at(T, 0, 8), amount: 240, mode: 'fastag', plaza: 'X', evidence: [] })).toThrow(/transaction ID/)
    const e = S().addExpense(fuelInput()).expense
    expect(e).toMatchObject({ status: 'submitted', vehicleId: t.vehicleId, tripId: t.id, erpStatus: 'not_sent', fuelType: 'Diesel' })
    S().setRole('workshop'); expect(() => S().addExpense(fuelInput({ invoiceNo: 'INV-2' }))).toThrow(/SEC-001/)
  })
  it('duplicate check on vehicle, date, amount, head and reference: flagged, blocked, resolvable only with a reason (BR-08)', () => {
    const first = accountsAdd()
    const r = S().addExpense(fuelInput())
    expect(r.duplicate).toBe(true)
    expect(r.expense).toMatchObject({ flags: ['DUPLICATE'], duplicateOfId: first.id, status: 'submitted' })
    expect(S().db.audit.some(a => a.action === 'duplicate_detected' && a.entityId === r.expense.id)).toBe(true)
    expect(() => S().verifyExpense(r.expense.id)).toThrow(/BR-08.*duplicate/)
    expect(() => S().clearDuplicate(r.expense.id, '')).toThrow(/reason/)
    const probable = S().addExpense(fuelInput({ invoiceNo: 'INV-DIFFERENT' }))
    expect(probable.duplicate).toBe(false); expect(probable.expense.flags).toEqual(['POSSIBLE_DUPLICATE'])
    S().clearDuplicate(r.expense.id, 'Two genuine fills with the same bill number format')
    expect(exp(r.expense.id).flags).toEqual([])
    expect(S().db.audit.some(a => a.action === 'duplicate_flag_cleared' && a.reason?.startsWith('Two genuine'))).toBe(true)
  })
  it('flow: verify (Accounts) then approve (Transport Manager) then post; ERP document number recorded', () => {
    const e = accountsAdd()
    S().verifyExpense(e.id)
    expect(() => S().approveExpense(e.id, '')).toThrow(/SEC-001/)                  // Accounts cannot approve
    expect(() => S().postExpense(e.id)).toThrow(/Only an approved expense/)
    S().setRole('approver'); S().approveExpense(e.id, 'bill matches trip')
    S().setRole('dispatcher'); expect(() => S().postExpense(e.id)).toThrow(/SEC-001/)
    S().setRole('accounts'); S().postExpense(e.id)
    expect(exp(e.id)).toMatchObject({ status: 'approved', erpStatus: 'posted' })
    expect(exp(e.id).erpDocNo).toMatch(/^ERP-JV-\d+$/)
    expect(() => S().postExpense(e.id)).toThrow(/Already posted as .*idempotent/)    // no second ERP document
    const ev = S().db.integrationEvents.find(x => x.refId === e.expNo)!
    expect(ev).toMatchObject({ status: 'success', attempts: 1, entity: 'expense_posting', idempotencyKey: `ERP-expense_posting-${e.expNo}` })
  })
  it('Force ERP failure then Retry posting: traceable failure, one idempotent event, one document number', () => {
    const e = accountsAdd(); approved(e)
    S().setErpFail(true)
    S().postExpense(e.id)
    expect(exp(e.id)).toMatchObject({ erpStatus: 'failed', status: 'approved' })
    expect(exp(e.id).erpDocNo).toBeUndefined()
    expect(exp(e.id).erpError).toMatch(/ERP-503/)
    S().postExpense(e.id)                                                            // retry while still failing
    expect(S().db.integrationEvents.filter(x => x.refId === e.expNo)).toHaveLength(1)
    expect(S().db.integrationEvents.find(x => x.refId === e.expNo)).toMatchObject({ status: 'failed', attempts: 2, httpStatus: 503 })
    S().setErpFail(false)
    S().postExpense(e.id)
    expect(exp(e.id).erpStatus).toBe('posted'); expect(exp(e.id).erpError).toBeUndefined()
    expect(S().db.integrationEvents.find(x => x.refId === e.expNo)).toMatchObject({ status: 'success', attempts: 3 })
    expect(S().db.audit.filter(a => a.entityId === e.id).map(a => a.action)).toEqual(expect.arrayContaining(['erp_posting_failed', 'erp_posted']))
  })
  it('the seeded failed posting can be retried', () => {
    S().setRole('accounts')
    const f = S().db.expenses.find(x => x.erpStatus === 'failed')!
    S().postExpense(f.id)
    expect(exp(f.id).erpStatus).toBe('posted')
    expect(S().db.integrationEvents.find(x => x.refId === f.expNo)).toMatchObject({ status: 'success', attempts: 4 })
  })
  it('cancel keeps the record; posted expenses need a reversal; no hard delete (BR-09)', () => {
    const e = accountsAdd()
    expect(() => S().cancelExpense(e.id, '')).toThrow(/reason is required/)
    S().cancelExpense(e.id, 'Entered on the wrong trip')
    expect(exp(e.id).status).toBe('cancelled')
    expect(S().db.audit[0]).toMatchObject({ action: 'cancelled', reason: 'Entered on the wrong trip' })
    const p = accountsAdd({ invoiceNo: 'INV-77' }); approved(p); S().postExpense(p.id)
    expect(() => S().cancelExpense(p.id, 'x')).toThrow(/controlled reversal/)
    expect(() => S().attemptDelete('Expense')).toThrow(/BR-09/)
  })
  it('a trip expense over its head limit needs the limit approval before it can be verified', () => {
    S().setRole('accounts')
    const t = startedTrip()
    const r = S().addExpense({ kind: 'trip', head: 'Repair / Breakdown', vehicleId: t.vehicleId!, tripId: t.id, dateTime: at(T, 0, 10), amount: 9000, mode: 'cash', description: 'Alternator belt', evidence: ['bill.jpg'] })
    expect(r.expense.flags).toContain('OVER_LIMIT')
    const apr = S().db.approvals.find(a => a.refId === r.expense.id)!
    expect(apr).toMatchObject({ type: 'expense_over_limit', status: 'pending', amount: 9000 })
    expect(() => S().verifyExpense(r.expense.id)).toThrow(/over-limit approval/)
    S().setRole('approver'); S().decideApproval(apr.id, 'approved', 'Breakdown confirmed')
    S().setRole('accounts'); S().verifyExpense(r.expense.id)
    expect(exp(r.expense.id).status).toBe('verified')
  })
  it('statement lines import with vehicle/trip linkage; unmatched items need a reason or are refused; totals reconcile', () => {
    S().setRole('accounts')
    const feed = () => S().db.feed
    const withTrip = feed().find(f => !f.matchedExpenseId && f.type === 'fastag' && matchFeedToTrip(S().db, f).trip)!
    const noTrip = feed().find(f => !f.matchedExpenseId && f.type === 'fastag' && matchFeedToTrip(S().db, f).vehicle && !matchFeedToTrip(S().db, f).trip)!
    const unknown = feed().find(f => !f.matchedExpenseId && !matchFeedToTrip(S().db, f).vehicle)!
    const e = S().importFeed(withTrip.id)
    expect(e).toMatchObject({ kind: 'fastag', txnId: withTrip.ref, tripId: matchFeedToTrip(S().db, withTrip).trip!.id, source: 'fastag_feed' })
    expect(feed().find(f => f.id === withTrip.id)!.matchedExpenseId).toBe(e.id)
    expect(() => S().importFeed(withTrip.id)).toThrow(/Duplicate import blocked/)
    expect(() => S().importFeed(noTrip.id)).toThrow(/give a reason/)
    expect(() => S().importFeed(unknown.id, undefined, 'x')).toThrow(/not mapped to any vehicle/)
    const v = S().importFeed(noTrip.id, undefined, 'Vehicle on a local run, no trip raised')
    expect(v.flags).toContain('UNALLOCATED'); expect(v.tripId).toBeUndefined()
    const lines = feed().filter(f => f.type === 'fastag'), open = lines.filter(f => !f.matchedExpenseId)
    expect(open.map(f => f.id)).toContain(unknown.id)                                // unknown tag stays open: reconciliation difference
    expect(lines.reduce((s, f) => s + f.amount, 0)).toBe(lines.filter(f => f.matchedExpenseId).reduce((s, f) => s + f.amount, 0) + open.reduce((s, f) => s + f.amount, 0))
  })
})

describe('DEMO-09: statutory documents, versions, expiry, allocation control', () => {
  const doc = (kind: string, owner = 'VH-03') => S().db.docs.find(d => d.ownerId === owner && d.kind === kind)!
  const probe = () => { const t = S().db.trips.find(x => x.status === 'planned' && x.ownership === 'own')!; return checkAllocation(S().db, S().settings, { ...t, plannedStart: `${T}T16:00:00`, plannedEnd: `${T}T20:00:00` }, 'VH-03', 'D-03', today()) }
  it('an expired document blocks allocation; a renewed version clears it and history is kept', () => {
    expect(probe().blocks.some(b => /Insurance expired 12 day/.test(b.message))).toBe(true)
    const before = doc('Insurance').versions.length
    expect(() => S().uploadDoc({ ownerType: 'vehicle', ownerId: 'VH-03', kind: 'Insurance', number: '', issueDate: T, expiryDate: '2028-03-14', fileName: 'x.pdf' })).toThrow(/number is required/)
    expect(() => S().uploadDoc({ ownerType: 'vehicle', ownerId: 'VH-03', kind: 'Insurance', number: 'P1', issueDate: T, expiryDate: '2028-03-14', fileName: '' })).toThrow(/Attach/)
    expect(() => S().uploadDoc({ ownerType: 'vehicle', ownerId: 'VH-03', kind: 'Insurance', number: 'P1', issueDate: T, expiryDate: '2027-03-01', fileName: 'x.pdf' })).toThrow(/after the issue date|before the current/)
    S().uploadDoc({ ownerType: 'vehicle', ownerId: 'VH-03', kind: 'Insurance', number: 'POL/RJ14GC4412/2701', issueDate: T, expiryDate: '2028-03-14', fileName: 'Insurance_RJ14GC4412_v3.pdf' })
    const d = doc('Insurance')
    expect(d.versions).toHaveLength(before + 1)
    expect(d.versions.at(-1)).toMatchObject({ version: before + 1, expiryDate: '2028-03-14', uploadedBy: 'Rakesh Meena', fileName: 'Insurance_RJ14GC4412_v3.pdf' })
    expect(d.versions[before - 1].expiryDate).not.toBe('2028-03-14')                 // older versions retained
    expect(docState(d, T, 30).state).toBe('valid')
    expect(probe().blocks.some(b => /Insurance/.test(b.message))).toBe(false)
    expect(S().db.audit[0]).toMatchObject({ entity: 'Document', action: 'new_version_uploaded', field: 'expiry', newValue: '2028-03-14' })
  })
  it('a renewal cannot expire before the current version; a missing document type can be added', () => {
    const cur = doc('PUC', 'VH-05').versions.at(-1)!.expiryDate!
    expect(() => S().uploadDoc({ ownerType: 'vehicle', ownerId: 'VH-05', kind: 'PUC', number: 'N', issueDate: '2027-01-01', expiryDate: '2027-03-20', fileName: 'x.pdf' })).toThrow(/before the current one/)
    expect(cur > '2027-03-20').toBe(true)
    S().uploadDoc({ ownerType: 'driver', ownerId: 'D-01', kind: 'ID Proof', number: 'AADH-1', issueDate: '2020-01-01', expiryDate: null, fileName: 'id.pdf' })
    expect(S().db.docs.find(d => d.ownerId === 'D-01' && d.kind === 'ID Proof')!.versions).toHaveLength(1)
  })
  it('expiring documents warn, and block when the policy is switched; the same rule applies to drivers', () => {
    const t = S().db.trips.find(x => x.status === 'planned' && x.ownership === 'own')!
    const lcv = { ...t, vehicleType: 'LCV', loadT: 2, plannedStart: `${T}T16:00:00`, plannedEnd: `${T}T20:00:00` }
    expect(checkAllocation(S().db, S().settings, lcv, 'VH-05', 'D-05', T).warns.some(w => /PUC expires in 20/.test(w.message))).toBe(true)
    expect(checkAllocation(S().db, { ...S().settings, expiringDocPolicy: 'block' }, lcv, 'VH-05', 'D-05', T).ok).toBe(false)
    expect(checkAllocation(S().db, S().settings, { ...lcv, vehicleType: 'Truck 6W', loadT: 5 }, 'VH-09', 'D-09', T).blocks.some(b => /Driving Licence expired/.test(b.message))).toBe(true)
  })
  it('advancing the clock (without re-seeding) makes documents expire and keeps the data', () => {
    const expenses = S().db.expenses.length
    expect(docState(doc('PUC', 'VH-05'), today(), 30)).toMatchObject({ state: 'expiring', daysLeft: 20 })
    S().advanceClock(21)
    expect(today()).toBe('2027-04-05')
    expect(docState(doc('PUC', 'VH-05'), today(), 30)).toMatchObject({ state: 'expired', daysLeft: -1 })
    expect(S().db.expenses.length).toBe(expenses)
  })
  it('a vendor can upload only for its own vehicles and drivers', () => {
    S().setRole('vendor')
    S().uploadDoc({ ownerType: 'vehicle', ownerId: 'VH-13', kind: 'Fitness', number: 'FIT/NEW', issueDate: T, expiryDate: '2028-03-01', fileName: 'fit.pdf' })
    expect(() => S().uploadDoc({ ownerType: 'vehicle', ownerId: 'VH-15', kind: 'Fitness', number: 'X', issueDate: T, expiryDate: '2028-03-01', fileName: 'f.pdf' })).toThrow(/own vehicles and drivers/)
    expect(() => S().uploadDoc({ ownerType: 'vehicle', ownerId: 'VH-01', kind: 'Fitness', number: 'X', issueDate: T, expiryDate: '2028-03-01', fileName: 'f.pdf' })).toThrow(/own vehicles and drivers/)
  })
})

describe('DEMO-10: maintenance and accident records', () => {
  const m = (over = {}) => ({ vehicleId: 'VH-05', kind: 'repair' as const, date: T, odometer: 91000, workshop: 'Shree Auto Works', description: 'Radiator hose replaced', labour: 900, parts: 1850, downtimeHrs: 6, invoiceNo: 'SAW-5521', attachments: ['invoice_1.pdf', 'photo_1.jpg'], ...over })
  it('records appear in the vehicle history with cost and documents; the role is enforced', () => {
    S().setRole('workshop')
    expect(() => S().addMaintenance(m({ vehicleId: '' }))).toThrow(/Select the vehicle/)
    expect(() => S().addMaintenance(m({ description: '' }))).toThrow(/description/)
    expect(() => S().addMaintenance(m({ invoiceNo: '' }))).toThrow(/Invoice/)
    const n = S().db.maintenance.filter(x => x.vehicleId === 'VH-05').length
    S().addMaintenance(m())
    const rec = S().db.maintenance.filter(x => x.vehicleId === 'VH-05')
    expect(rec).toHaveLength(n + 1)
    expect(rec.at(-1)).toMatchObject({ labour: 900, parts: 1850, attachments: ['invoice_1.pdf', 'photo_1.jpg'], createdBy: 'Suresh Patil' })
    expect(S().db.audit[0]).toMatchObject({ entity: 'Maintenance', action: 'created', entityLabel: 'RJ14 GD 3095' })
    S().setRole('dispatcher'); expect(() => S().addMaintenance(m())).toThrow(/SEC-001/)
  })
  it('accident record keeps photos, invoices, references and estimate against the vehicle', () => {
    S().setRole('workshop')
    expect(() => S().addAccident({ vehicleId: 'VH-05', driverId: 'D-05', dateTime: at(T, 0, 10), location: '', type: 'Collision', severity: 'minor', description: 'x', estimate: 1, photos: [], invoices: [] })).toThrow(/Location/)
    S().addAccident({ vehicleId: 'VH-05', driverId: 'D-05', dateTime: at(T, 0, 10), location: 'NH48 near Shahpura', type: 'Collision', severity: 'major', description: 'Side swipe at a toll queue', thirdParty: 'Truck RJ27 AB 1234', policeRef: 'FIR/SHP/118', insuranceRef: 'CLM-9921', estimate: 41500, photos: ['p1.jpg', 'p2.jpg'], invoices: ['estimate.pdf'] })
    const a = S().db.accidents.find(x => x.vehicleId === 'VH-05')!
    expect(a).toMatchObject({ status: 'open', severity: 'major', estimate: 41500, photos: ['p1.jpg', 'p2.jpg'], invoices: ['estimate.pdf'], insuranceRef: 'CLM-9921' })
  })
})

describe('DEMO-11: tyres', () => {
  const reg = (no = 'MRF-27-009001') => S().registerTyre({ tyreNo: no, brand: 'MRF', size: '295/80 R22.5', purchaseDate: T, cost: 25500 })
  const tyre = (no: string) => S().db.tyres.find(t => t.tyreNo === no)!
  beforeEach(() => S().setRole('workshop'))
  it('tyre numbers are unique (case and space insensitive)', () => {
    reg()
    expect(() => reg('mrf-27-009001')).toThrow(/already exists/)
    expect(() => reg(' MRF-27-009001 ')).toThrow(/already exists/)
    expect(tyre('MRF-27-009001')).toMatchObject({ status: 'in_store', kmRunPrior: 0 })
    expect(tyre('MRF-27-009001').history[0].type).toBe('purchase')
  })
  it('a tyre cannot be active in two positions; occupied and invalid positions are refused (BR-11)', () => {
    reg(); const t = tyre('MRF-27-009001')
    S().fitTyre(t.id, 'VH-07', 'RLO')
    expect(tyre('MRF-27-009001')).toMatchObject({ status: 'fitted', vehicleId: 'VH-07', position: 'RLO' })
    expect(() => S().fitTyre(t.id, 'VH-07', 'RRO')).toThrow(/already ACTIVE at RLO/)
    expect(() => S().fitTyre(t.id, 'VH-06', 'FL')).toThrow(/already ACTIVE/)
    reg('MRF-27-009002'); const u = tyre('MRF-27-009002')
    expect(() => S().fitTyre(u.id, 'VH-07', 'RLO')).toThrow(/occupied by MRF-27-009001/)
    expect(() => S().fitTyre(u.id, 'VH-07', 'R1LO')).toThrow(/not a valid position on a 6-wheeler/)
    expect(S().db.tyres.filter(x => x.status === 'fitted' && x.vehicleId === 'VH-07' && x.position === 'RLO')).toHaveLength(1)
  })
  it('move between positions and vehicles keeps history and KM; KM run follows the vehicle odometer', () => {
    reg(); const t = tyre('MRF-27-009001')
    S().fitTyre(t.id, 'VH-07', 'RLO')
    const bump = (vid: string, km: number) => { const d = structuredClone(S().db); d.vehicles.find(v => v.id === vid)!.odometer += km; useStore.setState({ db: d }) }
    bump('VH-07', 500)
    expect(tyreKmRun(tyre('MRF-27-009001'), S().db.vehicles.find(v => v.id === 'VH-07')!.odometer)).toBe(500)
    expect(() => S().moveTyre(t.id, 'VH-07', 'RRO', '')).toThrow(/reason/)
    S().moveTyre(t.id, 'VH-07', 'RRO', 'Rotation after 500 km')
    expect(tyre('MRF-27-009001')).toMatchObject({ position: 'RRO', kmRunPrior: 500 })
    S().moveTyre(t.id, 'VH-06', 'FL', 'Moved to the 10-wheeler')
    bump('VH-06', 300)
    const x = tyre('MRF-27-009001')
    expect(tyreKmRun(x, S().db.vehicles.find(v => v.id === 'VH-06')!.odometer)).toBe(800)
    expect(x.history.map(h => h.type)).toEqual(['purchase', 'fit', 'rotate', 'move'])
    expect(x.history.at(-1)).toMatchObject({ vehicleId: 'VH-06', position: 'FL' })
    expect(x.history.at(-1)!.note).toMatch(/Moved from RJ02 GA 9013 · RRO/)
    expect(S().db.tyres.filter(y => y.id === t.id && y.status === 'fitted')).toHaveLength(1)
  })
  it('remove sends to store, retread or scrap; a tyre out for retread cannot be fitted', () => {
    reg(); const t = tyre('MRF-27-009001')
    S().fitTyre(t.id, 'VH-07', 'RLO')
    expect(() => S().removeTyre(t.id, 'retreading', '')).toThrow(/note is required/)
    S().removeTyre(t.id, 'retreading', 'Worn to 3 mm')
    expect(tyre('MRF-27-009001')).toMatchObject({ status: 'retreading', vehicleId: undefined, position: undefined })
    expect(() => S().fitTyre(t.id, 'VH-07', 'RLO')).toThrow(/out for retreading/)
    expect(() => S().removeTyre(t.id, 'in_store', 'x')).toThrow(/Only a fitted tyre/)
    S().setRole('dispatcher'); expect(() => reg('MRF-27-009777')).toThrow(/SEC-001/)
  })
})

describe('DEMO-12: workshop job card', () => {
  const open = (over = {}) => S().createJobCard({ vehicleId: 'VH-07', complaint: 'Engine overheating', inspection: 'Radiator hose cracked', odometer: S().db.vehicles.find(v => v.id === 'VH-07')!.odometer, technician: 'Gopal Sharma', expectedAt: `${T}T17:00`, estimate: 6000, ...over })
  const plannedToday = () => ({ ...S().db.trips.find(x => x.status === 'planned' && x.ownership === 'own')!, vehicleType: 'Truck 6W', loadT: 5, plannedStart: `${T}T16:00:00`, plannedEnd: `${T}T20:00:00` })
  beforeEach(() => S().setRole('workshop'))
  it('opening a job card takes the vehicle out of allocation; own vehicles only', () => {
    expect(checkAllocation(S().db, S().settings, plannedToday(), 'VH-07', 'D-07', T).ok).toBe(true)
    expect(() => open({ vehicleId: 'VH-12' })).toThrow(/own vehicles only/)
    expect(() => open({ complaint: '' })).toThrow(/Complaint/)
    const id = open()
    expect(S().db.jobCards.find(j => j.id === id)).toMatchObject({ status: 'open', vehicleId: 'VH-07' })
    expect(S().db.jobCards.find(j => j.id === id)!.jcNo).toBe('JC-0413')
    expect(checkAllocation(S().db, S().settings, plannedToday(), 'VH-07', 'D-07', T).blocks.some(b => /MAINTENANCE/.test(b.message))).toBe(true)
  })
  it('estimate within the limit starts work; above it needs approval, and Workshop cannot approve', () => {
    const a = open({ estimate: 6000 }); S().submitEstimate(a)
    expect(S().db.jobCards.find(j => j.id === a)!.status).toBe('wip')
    const b = open({ vehicleId: 'VH-09', estimate: 25000 }); S().submitEstimate(b)
    expect(S().db.jobCards.find(j => j.id === b)!.status).toBe('estimate_pending')
    const apr = S().db.approvals.find(x => x.refId === b)!
    expect(apr).toMatchObject({ type: 'job_card_estimate', status: 'pending', amount: 25000 })
    expect(() => S().addLabour(b, 'x', 1, 1)).toThrow(/in progress/)
    expect(() => S().decideApproval(apr.id, 'approved', '')).toThrow(/SEC-001/)
    S().setRole('approver'); S().decideApproval(apr.id, 'approved', 'Brake overhaul justified')
    expect(S().db.jobCards.find(j => j.id === b)!.status).toBe('wip')
  })
  it('labour, parts issue/return, QC and closure: job card cost, stock movement and vehicle history reconcile', () => {
    const id = open(); S().submitEstimate(id)
    const jc = () => S().db.jobCards.find(j => j.id === id)!
    const filter = S().db.items.find(i => i.code === 'FLT-OIL-TT')!, oil = S().db.items.find(i => i.code === 'ENG-15W40-L')!
    const filterBefore = stockOf(S().db, filter.id)
    expect(() => S().issuePart(id, filter.id, filterBefore + 1)).toThrow(/Only \d+ Nos/)
    expect(() => S().issuePart(id, filter.id, 0)).toThrow(/positive whole number/)
    expect(() => S().toQc(id)).toThrow(/Record labour or parts/)
    S().issuePart(id, filter.id, 3); S().issuePart(id, oil.id, 20)
    expect(stockOf(S().db, filter.id)).toBe(filterBefore - 3)
    const partId = jc().parts.find(p => p.itemId === filter.id)!.id
    S().returnPart(id, partId, 1)
    expect(stockOf(S().db, filter.id)).toBe(filterBefore - 2)
    expect(jc().parts.find(p => p.id === partId)!.qty).toBe(2)
    expect(() => S().returnPart(id, partId, 5)).toThrow(/Return between/)
    S().addLabour(id, 'Replace radiator hose', 3, 450); S().addLabour(id, 'Coolant flush', 1.5, 400)
    expect(() => S().closeJobCard(id)).toThrow(/Quality check must pass/)
    S().toQc(id); S().closeJobCard(id)
    const j = jc()
    const labour = 3 * 450 + 1.5 * 400, parts = 2 * filter.rate + 20 * oil.rate
    expect(j.status).toBe('closed')
    const mnt = S().db.maintenance.find(x => x.id === j.maintenanceId)!
    expect(mnt).toMatchObject({ labour, parts, vehicleId: 'VH-07', invoiceNo: j.jcNo, kind: 'repair' })
    const moves = S().db.stock.filter(t => t.jobCardId === id)
    const stockValue = moves.reduce((s, t) => s + (t.type === 'return' ? -1 : 1) * t.qty * t.rate, 0)
    expect(stockValue).toBe(parts)                                                  // stock movement = parts cost
    expect(mnt.labour + mnt.parts).toBe(labour + parts)                              // vehicle history = job card cost
    expect(S().db.vehicleDay.find(v => v.vehicleId === 'VH-07' && v.date === T)!.status).toBe('available')
    expect(checkAllocation(S().db, S().settings, plannedToday(), 'VH-07', 'D-07', T).ok).toBe(true)
    expect(S().db.audit.some(a => a.entityId === id && a.action === 'closed')).toBe(true)
  })
  it('the seeded closed job card already reconciles (JC-0405)', () => {
    const j = S().db.jobCards.find(x => x.jcNo === 'JC-0405')!
    const m = S().db.maintenance.find(x => x.id === j.maintenanceId)!
    const labour = j.labour.reduce((s, l) => s + l.hrs * l.rate, 0), parts = j.parts.reduce((s, p) => s + p.qty * p.rate, 0)
    expect(m.labour).toBe(labour); expect(m.parts).toBe(parts)
  })
})

describe('DEMO-13: stock adjustment and clearance', () => {
  const item = (code: string) => S().db.items.find(i => i.code === code)!
  const bal = (code: string) => stockOf(S().db, item(code).id)
  const adj = (code: string, over = {}) => S().adjustStock({ itemId: item(code).id, direction: 'out', qty: 5, reasonCode: 'Count variance', notes: 'Physical count short', evidence: ['count_sheet.pdf'], ...over })
  const clr = (code: string, over = {}) => S().clearStock({ itemId: item(code).id, direction: 'out', qty: 1, reasonCode: 'Obsolete', notes: 'Superseded model', evidence: ['writeoff.pdf'], ...over })
  beforeEach(() => S().setRole('workshop'))
  it('requires reason code, details and a supporting document; cannot reduce below zero', () => {
    expect(() => adj('WPR-BLD-24', { reasonCode: '' })).toThrow(/reason code/)
    expect(() => adj('WPR-BLD-24', { notes: ' ' })).toThrow(/Reason details/)
    expect(() => adj('WPR-BLD-24', { evidence: [] })).toThrow(/supporting document/)
    expect(() => adj('WPR-BLD-24', { qty: 0 })).toThrow(/positive whole number/)
    expect(() => adj('WPR-BLD-24', { qty: 9999 })).toThrow(/Only 18 Nos on hand/)
    S().setRole('dispatcher'); expect(() => adj('WPR-BLD-24')).toThrow(/SEC-001/)
  })
  it('below the limit it posts at once: balance, value, posting reference and audit update', () => {
    expect(bal('WPR-BLD-24')).toBe(18)
    adj('WPR-BLD-24', { qty: 5 })                                                    // 5 x 260 = 1,300, under the 5,000 limit
    expect(bal('WPR-BLD-24')).toBe(13)
    const tx = S().db.stock.at(-1)!
    expect(tx).toMatchObject({ type: 'adjust_out', status: 'posted', qty: 5, reasonCode: 'Count variance', evidence: ['count_sheet.pdf'], by: 'Suresh Patil' })
    expect(tx.postingRef).toMatch(/^ERP-SA-\d+$/)
    expect(S().db.audit[0]).toMatchObject({ entity: 'Stock', action: 'adjustment_posted', oldValue: '18', newValue: '13' })
    adj('WPR-BLD-24', { direction: 'in', qty: 2, reasonCode: 'Found stock' })
    expect(bal('WPR-BLD-24')).toBe(15)
  })
  it('above the limit it waits for approval; the balance changes only when the Transport Manager approves', () => {
    expect(bal('BAT-12V-150')).toBe(3)
    adj('BAT-12V-150', { qty: 1, notes: 'Battery failed load test, scrapped' })       // 9,800 > 5,000
    const tx = S().db.stock.at(-1)!
    expect(tx.status).toBe('pending_approval'); expect(bal('BAT-12V-150')).toBe(3)
    const apr = S().db.approvals.find(a => a.refId === tx.id)!
    expect(apr).toMatchObject({ type: 'stock_adjustment', status: 'pending', amount: 9800 })
    expect(() => S().decideApproval(apr.id, 'approved', '')).toThrow(/SEC-001/)     // Workshop cannot approve
    S().setRole('approver'); S().decideApproval(apr.id, 'approved', 'Verified with the failed unit')
    expect(S().db.stock.find(t => t.id === tx.id)).toMatchObject({ status: 'posted' })
    expect(S().db.stock.find(t => t.id === tx.id)!.postingRef).toMatch(/^ERP-SA-/)
    expect(bal('BAT-12V-150')).toBe(2)
    expect(S().db.audit.filter(a => a.entity === 'Stock' && a.entityId === item('BAT-12V-150').id).map(a => a.action)).toEqual(expect.arrayContaining(['adjustment_requested', 'stock_adjustment_approved']))
  })
  it('a rejected request leaves the balance and value unchanged', () => {
    adj('BAT-12V-150', { qty: 2 })
    const apr = S().db.approvals.find(a => a.type === 'stock_adjustment' && a.status === 'pending')!
    S().setRole('approver')
    expect(() => S().decideApproval(apr.id, 'rejected', '')).toThrow(/comment is required/)
    S().decideApproval(apr.id, 'rejected', 'Recount first')
    expect(S().db.stock.find(t => t.id === apr.refId)!.status).toBe('rejected')
    expect(bal('BAT-12V-150')).toBe(3)
  })
  it('clearance: reason, document, approval above its limit, then balance and value drop to the new figure', () => {
    expect(bal('FLT-AIR-TT')).toBe(9)
    clr('FLT-AIR-TT', { qty: 9, notes: 'Model discontinued, no matching vehicles' })   // 9 x 1,150 = 10,350 > 10,000
    const tx = S().db.stock.at(-1)!
    expect(tx).toMatchObject({ type: 'clearance', status: 'pending_approval' })
    expect(bal('FLT-AIR-TT')).toBe(9)
    S().setRole('approver'); S().decideApproval(S().db.approvals.find(a => a.refId === tx.id)!.id, 'approved', 'Write-off approved')
    expect(bal('FLT-AIR-TT')).toBe(0)
    expect(S().db.stock.find(t => t.id === tx.id)!.postingRef).toMatch(/^ERP-WO-/)
    expect(S().db.audit.some(a => a.action === 'stock_clearance_approved' && /clearance 9/.test(a.newValue ?? ''))).toBe(true)
  })
  it('stock consumed meanwhile blocks the approval (balance cannot go negative)', () => {
    clr('CLN-COOL-L', { qty: 55, notes: 'Expired coolant' })                         // 60 on hand; 55 x 190 = 10,450 -> approval
    const tx = S().db.stock.at(-1)!
    expect(tx.status).toBe('pending_approval')
    const d = structuredClone(S().db); d.stock.push({ id: 'STK-X', itemId: item('CLN-COOL-L').id, type: 'issue', qty: 30, rate: 190, date: T, ref: 'JC-X', by: 'x', status: 'posted' }); useStore.setState({ db: d })
    S().setRole('approver')
    expect(() => S().decideApproval(S().db.approvals.find(a => a.refId === tx.id)!.id, 'approved', '')).toThrow(/INV-004.*Only 30 on hand/)
    expect(S().db.stock.find(t => t.id === tx.id)!.status).toBe('pending_approval')
  })
})
