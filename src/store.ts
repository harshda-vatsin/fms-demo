// In-memory application store. All writes go through guarded actions here, so the business rules
// (BR-01..BR-14) and role permissions hold no matter which screen triggers the change.
import { create } from 'zustand'
import { addDays, addHours, fmtDateTime, nowISO, setDemoDate as setClockDate, today } from './lib/clock'
import { api, HOSTED } from './lib/api'
import { EXPENSE_HEADS, defaultSettings, seedDb } from './domain/seed'
import { USERS, can, scopeDb, type Perm } from './domain/permissions'
import {
  RuleError, applySync, assertCanChangeSequence, assertNoHardDelete, checkAllocation, closureIssues, findDuplicate, hardBlocks, isTyreNoTaken, kmStatus,
  lastReading, matchFeedToTrip, nextStop, overLimit, overridable, parseStopKey, planAmendment, stockOf, stopSig, validateRevision, validateTyreFit, type AllocationResult,
} from './domain/rules'
import { applyEventToDb, conflictOf, overlayTrip } from './domain/events'
import { authorise, findEndpoint } from './domain/api'
import type { DemoResult } from './domain/scenarios'
import { cannedBill, ocrIssues, scanExpenses, OCR_FIELDS, parseNum } from './domain/ai'
import { advanceStatus, advanceView } from './domain/tex'
import { NO_FILTERS, buildReport } from './domain/reports'
import type {
  Accident, Actor, Advance, ApiCallLog, Approval, OcrDoc, Settlement, AttendanceStatus, AuditEntry, DayStatus, Db, DocOwner, Expense, ExpenseKind, Maintenance, OfflineEvent, Ownership, Role,
  Settings, Stop, StockTxn, Trip, User,
} from './domain/types'

export interface ManualTripInput { branch: string; ownership: Ownership; vehicleType: string; loadT: number; material: string; plannedStart: string; plannedKm: number; stops: { customer: string; city: string }[]; reason: string }
export interface ExpenseInput {
  kind: ExpenseKind; head?: string; vehicleId: string; tripId: string; dateTime: string; amount: number; mode: Expense['mode']
  litres?: number; rate?: number; odometer?: number; station?: string; plaza?: string; txnId?: string; invoiceNo?: string; description?: string; evidence: string[]
  source?: Expense['source']
}
export interface DriverExpenseInput { head: string; amount: number; litres?: number; rate?: number; invoiceNo?: string; description?: string; photo: string; clientRef: string }
export interface ExpensePatch { head?: string; amount?: number; description?: string; litres?: number; rate?: number; invoiceNo?: string }
export interface DocUploadInput { ownerType: DocOwner; ownerId: string; kind: string; number: string; issueDate: string; expiryDate: string | null; fileName: string }
export type MaintenanceInput = Omit<Maintenance, 'id' | 'createdBy'>
export type AccidentInput = Omit<Accident, 'id' | 'status'>
export interface JobCardInput { vehicleId: string; complaint: string; inspection: string; odometer: number; technician: string; expectedAt: string; estimate: number }
export interface StockInput { itemId: string; direction: 'in' | 'out'; qty: number; reasonCode: string; notes: string; evidence: string[] }

export interface ApiCallInput { method: 'GET' | 'POST'; path: string; token: string; idempotencyKey?: string; body?: string }
export interface Toast { id: number; kind: 'success' | 'error' | 'info' | 'warn'; text: string }

interface State {
  db: Db
  settings: Settings
  user: User
  toasts: Toast[]
  phoneOpen: boolean
  // session / settings
  reset(): void
  setRole(role: Role): void
  setDemoDate(iso: string | null, fromServer?: boolean): void
  updateSettings(patch: Partial<Settings>): void
  togglePhone(open?: boolean): void
  notify(kind: Toast['kind'], text: string): void
  dismissToast(id: number): void
  // guarded domain actions
  allocateTrip(tripId: string, vehicleId: string, driverId: string, exceptionReason?: string): AllocationResult
  reorderStops(tripId: string, revisedOrder: string[], reason: string, actor?: Actor): void
  amendTrip(tripId: string, patch: Record<string, string | number | undefined>, reason: string): { mode: string; changes: number }
  decideApproval(id: string, action: 'approved' | 'rejected' | 'returned', comment: string): void
  attemptDelete(entity: string): void
  // trip lifecycle (office)
  importDc(dcId?: string): Trip
  submitSheet(tripId: string): void
  recordClosureException(tripId: string, reason: string): void
  requestKmExtension(tripId: string, extraKm: number, reason: string, support: string): void
  requestReversal(tripId: string, reason: string): void
  markAttendance(driverId: string, status: AttendanceStatus, reason: string): void
  correctAttendance(attId: string, status: AttendanceStatus, reason: string): void
  // driver phone (same store as the office app)
  phone: { driverId: string | null; online: boolean; armedLoss: boolean; snapshot?: Trip[] }
  driverLogin(empNo: string, pin: string): void
  driverLogout(): void
  /** Hosted build: the server has already checked the ID and PIN; this just opens the phone session for that driver. */
  driverSignedIn(driverId: string): void
  setOnline(on: boolean): void
  driverStartTrip(tripId: string, openingKm: number): void
  driverDeliverStop(tripId: string, stopId: string, km: number, photo: string, noPhotoReason?: string): void
  driverCloseTrip(tripId: string, closingKm: number): void
  driverMarkAttendance(lat: number, lng: number): void
  driverTryReorder(tripId: string): void
  // offline / sync scenario controls (DEMO-05)
  syncNow(): void
  armMidSyncLoss(): void
  forceConflict(): void
  retryDuplicate(): void
  resolveConflict(eventId: string, action: 'accepted' | 'rejected', reason: string): void
  // simulation controls
  sim: { erpFail: boolean; apiFail: boolean }
  setErpFail(on: boolean): void
  setApiFail(on: boolean): void
  callApi(i: ApiCallInput): ApiCallLog
  replayApi(callId: string): ApiCallLog
  testWebhook(id: string): void

  // Demo Mode (phase e): evaluator results, kept in memory only
  demoResults: Record<string, DemoResult>
  setDemoResult(id: string, r: DemoResult): void
  resetDemoResults(): void

  // DEMO-17 / 18 / AI-006
  setAiEnabled(on: boolean): void
  aiScan(): number
  aiReview(flagId: string, action: 'confirmed' | 'overridden', note: string): void
  loadAnomalySamples(): void
  ocrUpload(): OcrDoc
  ocrValidate(id: string, values: Record<string, string>, checked: string[]): void
  ocrConfirm(id: string): Expense
  // DEMO-19 / 20
  driverAddExpense(tripId: string, i: DriverExpenseInput): void
  amendExpense(id: string, patch: ExpensePatch, reason: string): void
  issueAdvance(tripId: string, amount: number, mode: Advance['mode']): void
  requestSettlement(advId: string, returned: number, paid: number, note: string): void
  retrySettlement(advId: string, settlementId: string): void
  requestExpenseReversal(id: string, reason: string, replacementAmount?: number): void
  retryReversal(id: string): void
  advanceClock(days: number): void
  // Phase (b) gaps
  createManualTrip(i: ManualTripInput): Trip
  requestClosureException(tripId: string, reason: string): void
  driverLoading(tripId: string, kind: 'loading_arrival' | 'loading_done' | 'dispatch', km: number | undefined, photo: string): void
  // expenses (DEMO-08)
  addExpense(i: ExpenseInput): { expense: Expense; duplicate: boolean }
  importFeed(feedId: string, tripId?: string, reason?: string): Expense
  verifyExpense(id: string): void
  approveExpense(id: string, comment: string): void
  postExpense(id: string): void
  cancelExpense(id: string, reason: string): void
  clearDuplicate(id: string, reason: string): void
  // documents (DEMO-09)
  uploadDoc(i: DocUploadInput): void
  // maintenance, accidents, tyres (DEMO-10/11)
  addMaintenance(i: MaintenanceInput): void
  addAccident(i: AccidentInput): void
  registerTyre(i: { tyreNo: string; brand: string; size: string; purchaseDate: string; cost: number }): void
  fitTyre(tyreId: string, vehicleId: string, position: string): void
  moveTyre(tyreId: string, vehicleId: string, position: string, reason: string): void
  removeTyre(tyreId: string, destination: 'in_store' | 'retreading' | 'scrapped', note: string): void
  // workshop and inventory (DEMO-12/13)
  createJobCard(i: JobCardInput): string
  submitEstimate(jcId: string): void
  addLabour(jcId: string, op: string, hrs: number, rate: number): void
  issuePart(jcId: string, itemId: string, qty: number): void
  returnPart(jcId: string, partId: string, qty: number): void
  toQc(jcId: string): void
  closeJobCard(jcId: string): void
  adjustStock(i: StockInput): void
  clearStock(i: StockInput): void
}

const NUMERIC_FIELDS = new Set(['openingKm', 'closingKm', 'loadT', 'plannedKm'])
/** Applies one amendment change to a trip: a trip-header field, or a stop-level delivery detail (`stop:<id>:<field>`). */
function applyChange(trip: Trip, field: string, raw: string | number) {
  const sk = parseStopKey(field)
  if (sk) { const st = trip.stops.find(x => x.id === sk.stopId); if (st) (st as unknown as Record<string, unknown>)[sk.field] = sk.field === 'km' ? Number(raw) : raw; return }
  (trip as unknown as Record<string, unknown>)[field] = NUMERIC_FIELDS.has(field) ? Number(raw) : raw
}
let toastSeq = 1

export const useStore = create<State>((set, get) => {
  /** Run a mutation on a deep copy so React sees a new reference; the audit trail is appended inside. */
  const mutate = (fn: (db: Db, ctx: { user: User; id: (p: string) => string; audit: (e: Omit<AuditEntry, 'id' | 'ts' | 'user' | 'role'>) => void }) => void) => {
    const { db, user } = get()
    const draft = structuredClone(db)
    const id = (p: string) => { draft.counters[p] = (draft.counters[p] ?? 0) + 1; return `${p}-${String(draft.counters[p]).padStart(4, '0')}` }
    const audit = (e: Omit<AuditEntry, 'id' | 'ts' | 'user' | 'role'>) =>
      draft.audit.unshift({ id: id('AUD'), ts: nowISO(), user: user.name, role: user.role, ...e })
    fn(draft, { user, id, audit })
    set({ db: draft })   // only reached if fn did not throw, so a failed rule leaves state untouched
  }
  const need = (perm: Perm) => {
    const { user } = get()
    if (!can(user.role, perm)) throw new RuleError('SEC-001', `Role "${user.role}" is not permitted to perform this action (${perm}).`)
  }
  /** Stock adjustment / clearance: reason + supporting document are mandatory; above the configured value it needs approval (BR-12). */
  const stockRequest = (kind: 'adjustment' | 'clearance', i: StockInput) => {
    const { user, db, settings } = get()
    if (!can(user.role, 'inventory.request') && !can(user.role, 'inventory.approve')) throw new RuleError('SEC-001', `Role "${user.role}" is not permitted to request stock changes.`)
    const item = db.items.find(x => x.id === i.itemId)
    if (!item) throw new RuleError('INV-004', 'Select an item')
    if (!Number.isInteger(i.qty) || i.qty <= 0) throw new RuleError('INV-004', 'Quantity must be a positive whole number')
    if (!i.reasonCode) throw new RuleError('BR-12', 'A reason code is required')
    if (!i.notes.trim()) throw new RuleError('BR-12', 'Reason details are required')
    if (!i.evidence.length) throw new RuleError('BR-12', 'A supporting document is required')
    const out = kind === 'clearance' || i.direction === 'out'
    const onHand = stockOf(db, item.id)
    if (out && i.qty > onHand) throw new RuleError('INV-004', `Only ${onHand} ${item.uom} on hand; cannot reduce by ${i.qty}`)
    const value = i.qty * item.rate
    const limit = kind === 'clearance' ? settings.approvalThresholds.stockClearance : settings.approvalThresholds.stockAdjustment
    const needsApproval = value > limit
    mutate((d, { user: u, id, audit }) => {
      const tid = id('STK')
      const tx: StockTxn = {
        id: tid, itemId: item.id, type: kind === 'clearance' ? 'clearance' : out ? 'adjust_out' : 'adjust_in', qty: i.qty, rate: item.rate, date: today(),
        ref: `${kind === 'clearance' ? 'CLR' : 'ADJ'}-${tid.slice(-4)}`, by: u.name, reason: `${i.reasonCode}: ${i.notes.trim()}`, reasonCode: i.reasonCode, evidence: i.evidence,
        status: needsApproval ? 'pending_approval' : 'posted',
      }
      if (!needsApproval) tx.postingRef = `ERP-${kind === 'clearance' ? 'WO' : 'SA'}-${(d.counters.PSTK = (d.counters.PSTK ?? 8800) + 1)}`
      d.stock.push(tx)
      if (needsApproval) {
        const apr = id('APR'); tx.approvalId = apr
        d.approvals.unshift({ id: apr, type: kind === 'clearance' ? 'stock_clearance' : 'stock_adjustment', refId: tid, refLabel: `${item.code} ${kind}`, requestedBy: u.name, requestedAt: nowISO(), reason: tx.reason!, details: { Item: item.name, Change: `${out ? '-' : '+'}${i.qty} ${item.uom}`, Value: value, Limit: limit, 'Reason code': i.reasonCode, Document: i.evidence.join(', ') }, approverRole: 'approver', status: 'pending', history: [{ at: nowISO(), by: u.name, role: u.role, action: 'submitted', comment: tx.reason! }], amount: value })
      }
      audit({ entity: 'Stock', entityId: item.id, entityLabel: item.name, action: needsApproval ? `${kind}_requested` : `${kind}_posted`, field: 'quantity', oldValue: String(onHand), newValue: needsApproval ? `${onHand} (pending ${out ? '-' : '+'}${i.qty})` : String(onHand + (out ? -i.qty : i.qty)), reason: tx.reason })
    })
    get().notify('success', needsApproval ? `Value ₹${value} is over the ₹${limit} limit: sent for approval. Balance unchanged until approved.` : `Posted. New balance ${onHand + (out ? -i.qty : i.qty)} ${item.uom}.`)
  }
  /** Simulated webhook delivery: stamps the subscription and writes an interface event. No network call is made. */
  const deliverWebhook = (d: Db, nid: (p: string) => string, event: string, refId: string, httpStatus = 200) => {
    const w = d.webhooks.find(x => x.event === event && x.status === 'active')
    if (!w) return
    w.lastDelivery = nowISO(); w.lastStatus = httpStatus
    d.integrationEvents.unshift({ id: nid('INT'), system: 'ERP/Oracle', direction: 'out', entity: `webhook:${event}`, refId, ts: nowISO(), status: 'success', attempts: 1, idempotencyKey: `WH-${event}-${refId}`, payload: `{"event":"${event}","ref":"${refId}"}`, httpStatus, lastAttemptAt: nowISO() })
  }
  /** One request through the simulated gateway: authenticate, check scope, apply idempotency, execute, log with a reference ID. */
  const runApi = (i: ApiCallInput, replayOf?: string): ApiCallLog => {
    need('api.console')
    const { db, sim, settings } = get()
    const path = i.path.trim(), method = i.method
    const auth = authorise(db.apiClients, i.token, method, path)
    let status: number = auth.status, outcome: ApiCallLog['outcome'] = auth.ok ? 'ok' : 'rejected', createdExpNo: string | undefined
    let resp: Record<string, unknown> = auth.ok ? {} : { error: auth.status === 401 ? 'unauthorized' : auth.status === 403 ? 'forbidden' : 'not_found', message: auth.message }
    const key = i.idempotencyKey?.trim() || undefined
    let create: { trip: Trip; head: string; amount: number; description?: string } | undefined
    if (auth.ok && sim.apiFail) { status = 503; outcome = 'failed'; resp = { error: 'service_unavailable', message: 'Simulated upstream failure. The request was not processed; retry with the same Idempotency-Key.' } }
    else if (auth.ok) {
      const ep = findEndpoint(method, path)!
      const q = new URLSearchParams(path.split('?')[1] ?? '')
      if (ep.id === 'trips.list') { const ts = db.trips.filter(t => !q.get('status') || t.status === q.get('status')); resp = { count: ts.length, trips: ts.slice(0, 25).map(t => ({ tripNo: t.tripNo, status: t.status, vehicle: db.vehicles.find(v => v.id === t.vehicleId)?.regNo ?? null, km: t.closingKm != null && t.openingKm != null ? t.closingKm - t.openingKm : 0 })) } }
      else if (ep.id === 'masters.vehicles') resp = { count: db.vehicles.length, vehicles: db.vehicles.map(v => ({ regNo: v.regNo, ownership: v.ownership, type: v.type, status: v.status })) }
      else if (ep.id === 'reports.tripcost') { const r = buildReport(db, 'R-20', NO_FILTERS); resp = { trips: r.rows.length, totalCost: r.totals.total } }
      else {
        const seen = key ? db.apiCalls.find(c => c.idempotencyKey === key && c.clientId === auth.client!.clientId && c.createdExpNo) : undefined
        let b: { head?: string; amount?: number; description?: string } = {}
        try { b = i.body ? JSON.parse(i.body) : {} } catch { status = 400; outcome = 'rejected'; resp = { error: 'bad_request', message: 'Body is not valid JSON' } }
        const tripNo = decodeURIComponent(path.split('?')[0].split('/')[4] ?? '')
        const trip = db.trips.find(t => t.tripNo === tripNo)
        if (status === 400) { /* already set */ }
        else if (!key) { status = 400; outcome = 'rejected'; resp = { error: 'idempotency_key_required', message: 'POST requires an Idempotency-Key header' } }
        else if (seen) { status = 200; outcome = 'replayed'; createdExpNo = seen.createdExpNo; resp = { expNo: seen.createdExpNo, status: 'submitted', replayed: true, message: 'Idempotency-Key already used: original result returned, no duplicate created' } }
        else if (!trip) { status = 404; outcome = 'rejected'; resp = { error: 'not_found', message: `Trip ${tripNo} not found` } }
        else if (!b.head || !EXPENSE_HEADS.includes(b.head)) { status = 422; outcome = 'rejected'; resp = { error: 'invalid_head', message: `head must be one of: ${EXPENSE_HEADS.join(', ')}` } }
        else if (!(Number(b.amount) > 0)) { status = 422; outcome = 'rejected'; resp = { error: 'invalid_amount', message: 'amount must be greater than 0' } }
        else if (overLimit(settings, b.head, Number(b.amount))) { status = 422; outcome = 'rejected'; resp = { error: 'over_limit', message: `Amount exceeds the configured limit for "${b.head}". Enter it in the app so it goes for approval.` } }
        else { status = 201; outcome = 'created'; create = { trip, head: b.head, amount: Number(b.amount), description: b.description } }
      }
    }
    let log!: ApiCallLog
    mutate((d, { id, audit }) => {
      const refId = id('REQ').replace('REQ', 'REQ-API')
      if (create) {
        const eid = id('EXP'), v = d.vehicles.find(x => x.id === create!.trip.vehicleId)
        const x: Expense = { id: eid, expNo: eid.replace('EXP', 'EX'), kind: 'trip', head: create.head, vehicleId: create.trip.vehicleId, tripId: create.trip.id, driverId: create.trip.driverId, dateTime: nowISO(), amount: create.amount, mode: 'cash', description: create.description, evidence: ['api-request.json'], status: 'submitted', erpStatus: 'not_sent', costCentre: `CC-${create.trip.branch}01`, source: 'office', flags: [], createdBy: `API: ${auth.client!.name}`, eventTime: nowISO(), version: 1 }
        d.expenses.push(x); createdExpNo = x.expNo; resp = { expNo: x.expNo, status: 'submitted', amount: x.amount, replayed: false }
        audit({ entity: 'Expense', entityId: eid, entityLabel: x.expNo, action: 'submitted_via_api', field: create.head, newValue: `₹${create.amount} · ${v?.regNo ?? '-'} · ${create.trip.tripNo}`, reason: `${auth.client!.name} · ${refId} · key ${key}` })
        deliverWebhook(d, id, 'expense.created', x.expNo)
      }
      if (outcome === 'failed') deliverWebhook(d, id, 'sync.failed', refId)
      resp = { ...resp, referenceId: refId }
      log = { id: refId, ts: nowISO(), method, path, clientId: auth.client?.clientId ?? (i.token.trim() || '(none)'), status, refId, latencyMs: 38 + (d.apiCalls.length * 7) % 41, idempotencyKey: key, request: JSON.stringify({ method, path, token: i.token, idempotencyKey: key, body: i.body }), response: JSON.stringify(resp, null, 1), outcome, replayOf, createdExpNo }
      d.apiCalls.unshift(log)
      if (!auth.ok) audit({ entity: 'API', entityId: refId, entityLabel: `${method} ${path}`, action: status === 403 ? 'api_forbidden' : 'api_unauthorized', reason: auth.message })
    })
    get().notify(status < 300 ? 'success' : 'error', `${method} ${path} → ${status} · ${log.refId}${outcome === 'replayed' ? ' (replayed: no duplicate)' : ''}`)
    return log
  }
  const aiOn = () => {
    need('ai.use')
    if (!get().settings.aiEnabled) throw new RuleError('AI-006', 'AI features are switched off by the administrator (AI governance). Nothing was processed.')
  }
  const erpEvent = (d: Db, nid: (p: string) => string, entity: string, refId: string, key: string, ok: boolean, err?: string) => {
    let ev = d.integrationEvents.find(v => v.idempotencyKey === key)
    if (!ev) { ev = { id: nid('INT'), system: 'ERP/Oracle', direction: 'out', entity, refId, ts: nowISO(), status: 'pending', attempts: 0, idempotencyKey: key, payload: `{"ref":"${refId}"}` }; d.integrationEvents.unshift(ev) }
    ev.attempts += 1; ev.lastAttemptAt = nowISO()
    if (ok) { ev.status = 'success'; ev.error = undefined; ev.httpStatus = 201 } else { ev.status = 'failed'; ev.error = err; ev.httpStatus = 503 }
  }
  type Audit = (e: Omit<AuditEntry, 'id' | 'ts' | 'user' | 'role'>) => void
  const ERP_DOWN = 'ERP-503: Oracle posting service unavailable (simulated)'
  const postSettlementErp = (d: Db, nid: (p: string) => string, audit: Audit, adv: Advance, st: Settlement, fail: boolean) => {
    const key = `ERP-advance_settlement-${st.id}`, trip = d.trips.find(t => t.id === adv.tripId)
    if (fail) { st.erpStatus = 'failed'; st.erpError = ERP_DOWN; erpEvent(d, nid, 'advance_settlement', st.id, key, false, ERP_DOWN); audit({ entity: 'Advance', entityId: adv.id, entityLabel: `${trip?.tripNo} advance`, action: 'erp_posting_failed', field: 'ERP status', oldValue: 'not sent', newValue: 'failed', reason: ERP_DOWN }) }
    else { st.erpStatus = 'posted'; st.erpError = undefined; st.erpDocNo = `ERP-AS-${(d.counters.ERPAS = (d.counters.ERPAS ?? 7100) + 1)}`; erpEvent(d, nid, 'advance_settlement', st.id, key, true); audit({ entity: 'Advance', entityId: adv.id, entityLabel: `${trip?.tripNo} advance`, action: 'erp_posted', field: 'ERP document', oldValue: '-', newValue: st.erpDocNo }) }
  }
  /** TEX-009: ERP reversal of a posted expense after approval; optional corrected re-entry. Returns false when the (simulated) ERP is down. */
  const applyReversal = (d: Db, nid: (p: string) => string, audit: Audit, ex: Expense, apr: Approval, fail: boolean) => {
    const key = `ERP-expense_reversal-${ex.expNo}`
    if (fail) {
      ex.flags = [...new Set([...ex.flags, 'REVERSAL_ERP_FAILED'])]; ex.erpError = ERP_DOWN
      erpEvent(d, nid, 'expense_reversal', ex.expNo, key, false, ERP_DOWN)
      audit({ entity: 'Expense', entityId: ex.id, entityLabel: ex.expNo, action: 'erp_reversal_failed', field: 'ERP status', oldValue: 'posted', newValue: 'posted (reversal failed)', reason: ERP_DOWN })
      return false
    }
    ex.flags = ex.flags.filter(f => f !== 'REVERSAL_ERP_FAILED'); ex.erpError = undefined
    ex.status = 'reversed'; ex.version += 1; ex.erpReversalDocNo = `ERP-RV-${(d.counters.ERPRV = (d.counters.ERPRV ?? 9200) + 1)}`; ex.reversalNote = apr.reason
    erpEvent(d, nid, 'expense_reversal', ex.expNo, key, true)
    audit({ entity: 'Expense', entityId: ex.id, entityLabel: ex.expNo, action: 'reversed', field: 'status', oldValue: `posted ${ex.erpDocNo}`, newValue: `reversed ${ex.erpReversalDocNo}`, reason: apr.reason })
    const repl = Number(apr.details['Corrected amount'] ?? 0)
    if (repl > 0) {
      const eid = nid('EXP')
      const copy: Expense = { ...structuredClone(ex), id: eid, expNo: eid.replace('EXP', 'EX'), amount: repl, litres: ex.rate ? Math.round((repl / ex.rate) * 10) / 10 : ex.litres, status: 'submitted', erpStatus: 'not_sent', erpDocNo: undefined, erpReversalDocNo: undefined, erpError: undefined, reversalNote: undefined, flags: [], duplicateOfId: undefined, amendOfId: ex.id, createdBy: apr.requestedBy, eventTime: nowISO(), syncTime: undefined, version: 1 }
      d.expenses.push(copy)
      audit({ entity: 'Expense', entityId: eid, entityLabel: copy.expNo, action: 'created_as_amendment', field: 'amount', oldValue: `₹${ex.amount} (${ex.expNo})`, newValue: `₹${repl}`, reason: apr.reason })
    }
    return true
  }
  /** The signed-in driver's local view of an assigned trip (server state + unsynced device events). */
  const driverTrip = (tripId: string): Trip => {
    const { db, phone } = get()
    if (!phone.driverId) throw new RuleError('TRP-004', 'Sign in to the driver app first')
    const t = overlayTrip(db, phone.driverId, tripId, phone.online ? undefined : phone.snapshot?.find(x => x.id === tripId))
    if (!t || t.driverId !== phone.driverId) throw new RuleError('TRP-004', 'This trip is not assigned to you')
    return t
  }
  /** Save a driver action on the device. Online: syncs immediately. Offline: waits in the queue. */
  const enqueue = (kind: OfflineEvent['kind'], tripId: string | undefined, summary: string, payload: Record<string, string | number>, key: string) => {
    const { phone, db } = get()
    if (db.offlineEvents.some(e => e.idempotencyKey === key && e.status === 'pending')) throw new RuleError('TRP-020', 'Already saved on the device and waiting to sync')
    mutate((d, { id }) => { d.offlineEvents.push({ id: id('EVT'), deviceId: `DEV-${phone.driverId}`, driverId: phone.driverId!, tripId, kind, summary, payload, eventTime: nowISO(), status: 'pending', idempotencyKey: key, attempts: 0 }) })
    if (phone.online) get().syncNow()
    else get().notify('warn', 'Saved on the device. It will sync when you are back online.')
  }

  return {
    db: seedDb(today()),
    settings: defaultSettings(),
    user: USERS[0],
    toasts: [],
    phoneOpen: true,
    phone: { driverId: null, online: true, armedLoss: false },
    sim: { erpFail: false, apiFail: false },
    demoResults: {},
    setDemoResult(id, r) { set({ demoResults: { ...get().demoResults, [id]: r } }) },
    resetDemoResults() { set({ demoResults: {} }); get().notify('info', 'Demo results cleared') },

    reset() { set({ db: seedDb(today()), toasts: [], settings: { ...defaultSettings(), demoDate: get().settings.demoDate }, sim: { erpFail: false, apiFail: false }, phone: { ...get().phone, online: true, armedLoss: false, snapshot: undefined } }); get().notify('info', 'Demo data reset to the seeded state') },
    setRole(role) { set({ user: USERS.find(u => u.role === role)! }) },
    setDemoDate(iso, fromServer) {
      setClockDate(iso)
      set({ settings: { ...get().settings, demoDate: iso }, db: seedDb(today()) })
      // Hosted: the server holds the date override, so every client agrees. Keep it in step unless the change came from the server.
      if (HOSTED && !fromServer) void api('PUT', '/api/demo/date', { date: iso }).catch(e => get().notify('error', `Demo date not saved on the server: ${e instanceof Error ? e.message : String(e)}`))
      get().notify('info', iso ? `Demo date set to ${iso}. All seeded dates re-based.` : 'Demo date cleared (using system date)')
    },
    updateSettings(patch) { need('settings.admin'); set({ settings: { ...get().settings, ...patch } }) },
    togglePhone(open) { set({ phoneOpen: open ?? !get().phoneOpen }) },
    notify(kind, text) {
      const id = toastSeq++
      set({ toasts: [...get().toasts, { id, kind, text }].slice(-4) })
      setTimeout(() => get().dismissToast(id), kind === 'error' ? 9000 : 4500)
    },
    dismissToast(id) { set({ toasts: get().toasts.filter(t => t.id !== id) }) },

    // ---- Allocation: BR-01, BR-02, BR-03, TRP-006/007/008/009 ----
    allocateTrip(tripId, vehicleId, driverId, exceptionReason) {
      need('trip.allocate')
      const { db, settings } = get()
      const trip = db.trips.find(t => t.id === tripId)
      if (!trip) throw new RuleError('TRP-008', 'Trip not found')
      const result = checkAllocation(db, settings, trip, vehicleId, driverId, today())
      const hard = hardBlocks(result)
      if (hard.length) throw new RuleError(hard[0].code, hard.map(b => b.message).join(' · '))
      const ov = overridable(result)
      if (ov.length && !exceptionReason?.trim()) throw new RuleError('BR-03', `${ov.map(b => b.message).join(' · ')}. Record an authorised exception with a reason to proceed.`)
      mutate((d, { user, id, audit }) => {
        const t = d.trips.find(x => x.id === tripId)!
        const v = d.vehicles.find(x => x.id === vehicleId)!, dr = d.drivers.find(x => x.id === driverId)!
        const oldV = d.vehicles.find(x => x.id === t.vehicleId)?.regNo ?? '-', oldD = d.drivers.find(x => x.id === t.driverId)?.name ?? '-'
        audit({ entity: 'Trip', entityId: t.id, entityLabel: t.tripNo, action: 'allocated', field: 'vehicle', oldValue: oldV, newValue: v.regNo })
        audit({ entity: 'Trip', entityId: t.id, entityLabel: t.tripNo, action: 'allocated', field: 'driver', oldValue: oldD, newValue: dr.name })
        t.vehicleId = v.id; t.driverId = dr.id; t.vendorId = v.vendorId; t.ownership = v.ownership; t.status = 'allocated'; t.version += 1
        if (ov.length) {
          t.exceptions.push({ id: id('EXC'), kind: 'overlap', reason: exceptionReason!.trim(), by: user.name, at: nowISO(), detail: ov.map(b => b.message).join(' · ') })
          audit({ entity: 'Trip', entityId: t.id, entityLabel: t.tripNo, action: 'overlap_exception_recorded', reason: exceptionReason!.trim(), newValue: ov.map(b => b.message).join(' · ') })
        }
        d.notifications.unshift({ id: id('NTF'), driverId: dr.id, ts: nowISO(), title: 'New trip allocated', body: `${t.tripNo}: ${t.destinationSummary} on ${v.regNo}, start ${fmtDateTime(t.plannedStart)}`, tripId: t.id, read: false })
        if (t.dcNo) d.integrationEvents.unshift({ id: id('INT'), system: 'ERP/Oracle', direction: 'out', entity: 'trip_allocation', refId: t.tripNo, ts: nowISO(), status: 'success', attempts: 1, idempotencyKey: `ERP-trip_allocation-${t.tripNo}-v${t.version}`, payload: `{"dc":"${t.dcNo}","vehicle":"${v.regNo}","driver":"${dr.empNo}"}`, httpStatus: 201, lastAttemptAt: nowISO() })
      })
      get().notify('success', 'Allocation saved; driver app notified')
      return result
    },

    // ---- Stop sequence: BR-04, TRP-013 ----
    reorderStops(tripId, revisedOrder, reason, actor) {
      const a: Actor = actor ?? { kind: 'user', user: get().user }
      assertCanChangeSequence(a)             // drivers are rejected here
      need('trip.seqchange')
      const trip = get().db.trips.find(t => t.id === tripId)
      if (!trip) throw new RuleError('TRP-013', 'Trip not found')
      validateRevision(trip, revisedOrder, reason)
      mutate((d, { user, id, audit }) => {
        const t = d.trips.find(x => x.id === tripId)!
        const orig = t.stops.map(s => s.id)
        const names = (order: string[]) => order.map(sid => t.stops.find(s => s.id === sid)!.city).join(' → ')
        const apr: Approval = {
          id: id('APR'), type: 'stop_sequence', refId: t.id, refLabel: t.tripNo, requestedBy: user.name, requestedAt: nowISO(), reason: reason.trim(),
          details: { 'Original order': names(orig), 'Revised order': names(revisedOrder) }, approverRole: 'approver', status: 'pending',
          history: [{ at: nowISO(), by: user.name, role: user.role, action: 'submitted', comment: reason.trim() }],
        }
        d.approvals.unshift(apr)
        t.seqRevisions.push({ id: id('REV'), requestedBy: user.name, at: nowISO(), reason: reason.trim(), originalOrder: orig, revisedOrder, approvalId: apr.id, status: 'pending' })
        audit({ entity: 'Trip', entityId: t.id, entityLabel: t.tripNo, action: 'stop_sequence_change_requested', field: 'stop sequence', oldValue: names(orig), newValue: names(revisedOrder), reason: reason.trim() })
      })
      get().notify('info', 'Sequence change sent for approval. Current DC sequence stays active until approved.')
    },

    // ---- Trip-sheet edit: BR-05, TRP-014 ----
    amendTrip(tripId, patch, reason) {
      need('trip.edit')
      if (!reason.trim()) throw new RuleError('BR-05', 'A reason is mandatory for every trip-sheet edit')
      const { db } = get()
      const trip = db.trips.find(t => t.id === tripId)
      if (!trip) throw new RuleError('TRP-014', 'Trip not found')
      const display = (f: string, v: unknown) => {
        if (v == null || v === '') return '-'
        if (f === 'vehicleId') return db.vehicles.find(x => x.id === v)?.regNo ?? String(v)
        if (f === 'driverId') return db.drivers.find(x => x.id === v)?.name ?? String(v)
        if (f === 'plannedStart' || f === 'plannedEnd' || f.endsWith(':deliveredAt')) return fmtDateTime(String(v))
        return String(v)
      }
      const plan = planAmendment(trip, patch, display)
      if (plan.mode === 'reversal_required') throw new RuleError('BR-05', 'This trip sheet is POSTED to ERP. Use a controlled reversal, not a direct edit.')
      if (!plan.changes.length) throw new RuleError('TRP-014', 'Nothing changed')
      for (const c of plan.changes) {
        const sk = parseStopKey(c.field)
        if (sk?.field === 'km') {
          // stop.km is the distance from trip start: it must stay in delivery order and within the trip total
          const v = Number(c.raw), i = trip.stops.findIndex(x => x.id === sk.stopId)
          const prev = trip.stops.slice(0, i).reverse().find(x => x.km != null)?.km ?? 0
          const next = trip.stops.slice(i + 1).find(x => x.km != null)?.km
          const total = trip.openingKm != null && trip.closingKm != null ? trip.closingKm - trip.openingKm : undefined
          if (!Number.isFinite(v) || v < prev) throw new RuleError('TRP-016', `Delivery KM ${c.raw} cannot be below the previous stop (${prev} km from start)`)
          if ((next != null && v > next) || (total != null && v > total)) throw new RuleError('TRP-016', `Delivery KM ${c.raw} cannot exceed the next stop or the trip total (${next ?? total} km from start)`)
        }
        if (sk?.field === 'deliveredAt' && Number.isNaN(Date.parse(String(c.raw)))) throw new RuleError('TRP-014', 'Delivered-at must be a valid date and time')
      }
      mutate((d, { user, id, audit }) => {
        const t = d.trips.find(x => x.id === tripId)!
        const amId = id('AMD')
        let approvalId: string | undefined
        if (plan.mode === 'approval') {
          approvalId = id('APR')
          d.approvals.unshift({
            id: approvalId, type: 'trip_edit', refId: t.id, refLabel: t.tripNo, requestedBy: user.name, requestedAt: nowISO(), reason: reason.trim(),
            details: Object.fromEntries(plan.changes.map(c => [c.label, `${c.oldValue} → ${c.newValue}`])),
            approverRole: 'approver', status: 'pending', history: [{ at: nowISO(), by: user.name, role: user.role, action: 'submitted', comment: reason.trim() }],
          })
        }
        t.amendments.push({ id: amId, at: nowISO(), by: user.name, reason: reason.trim(), approvalId, status: plan.mode === 'direct' ? 'applied' : 'pending', changes: plan.changes })
        for (const c of plan.changes) {
          audit({ entity: 'Trip', entityId: t.id, entityLabel: t.tripNo, action: plan.mode === 'direct' ? 'edited' : 'edit_submitted_for_approval', field: c.label, oldValue: c.oldValue, newValue: c.newValue, reason: reason.trim() })
          if (plan.mode === 'direct') applyChange(t, c.field, c.raw)
        }
        t.version += 1
      })
      get().notify('success', plan.mode === 'direct' ? 'Trip sheet updated with audit trail' : 'Edit routed for approval. Old value retained until approved.')
      return { mode: plan.mode, changes: plan.changes.length }
    },

    // ---- Approvals: APR-001/002 ----
    decideApproval(id, action, comment) {
      need('approval.decide')
      if (!comment.trim() && action !== 'approved') throw new RuleError('APR-001', 'A comment is required to reject or return a request')
      mutate((d, { user, id: nid, audit }) => {
        const a = d.approvals.find(x => x.id === id)
        if (!a) throw new RuleError('APR-001', 'Approval not found')
        if (a.status !== 'pending') throw new RuleError('APR-001', 'This request is already decided')
        a.status = action
        a.history.push({ at: nowISO(), by: user.name, role: user.role, action, comment: comment.trim() })
        audit({ entity: 'Approval', entityId: a.id, entityLabel: a.refLabel, action, field: 'status', oldValue: 'pending', newValue: action, reason: comment.trim() })
        const trip = d.trips.find(t => t.id === a.refId)
        // the decision is part of the trip's own audit history, not only the approval record
        if (trip) audit({ entity: 'Trip', entityId: trip.id, entityLabel: trip.tripNo, action: `${a.type}_${action}`, field: 'approval', oldValue: 'pending', newValue: action, reason: comment.trim() || a.reason })
        if (a.type === 'km_extension' && trip && action === 'approved') trip.approvedExtraKm += Number(a.details['Requested additional KM'] ?? 0)
        if (a.type === 'stop_sequence' && trip) {
          const rev = trip.seqRevisions.find(r => r.approvalId === a.id)
          if (rev) {
            rev.status = action === 'approved' ? 'approved' : 'rejected'
            if (action === 'approved') { trip.stops.forEach(s => { s.seq = rev.revisedOrder.indexOf(s.id) + 1 }); trip.stops.sort((x, y) => x.seq - y.seq) }
          }
        }
        if (a.type === 'trip_edit' && trip) {
          const am = trip.amendments.find(x => x.approvalId === a.id)
          if (am) {
            am.status = action === 'approved' ? 'approved' : 'rejected'
            if (action === 'approved') for (const c of am.changes) {
              applyChange(trip, c.field, c.raw!)
              audit({ entity: 'Trip', entityId: trip.id, entityLabel: trip.tripNo, action: 'edit_applied_after_approval', field: c.label, oldValue: c.oldValue, newValue: c.newValue, reason: a.reason })
            }
          }
        }
        if (a.type === 'closure_exception' && trip && action === 'approved')
          trip.exceptions.push({ id: nid('EXC'), kind: 'closure', reason: a.reason, by: a.requestedBy, at: nowISO(), approvedBy: user.name, detail: 'Approved exception to BR-07 mandatory closure milestones' })
        if (a.type === 'job_card_estimate') { const jc = d.jobCards.find(x => x.id === a.refId); if (jc) jc.status = action === 'approved' ? 'wip' : 'open' }
        if (a.type === 'expense_over_limit') { const ex = d.expenses.find(x => x.id === a.refId); if (ex && action === 'rejected') ex.status = 'rejected' }
        if (a.type === 'advance_settlement') {
          const adv = d.advances.find(x => x.id === a.refId), st = adv?.settlements.find(x => x.approvalId === a.id)
          if (adv && st) {
            st.status = action === 'approved' ? 'approved' : 'rejected'
            if (action === 'approved') postSettlementErp(d, nid, audit, adv, st, get().sim.erpFail)
            adv.status = advanceStatus(d, adv)
          }
        }
        if (a.type === 'expense_reversal' && action === 'approved') {
          const ex = d.expenses.find(x => x.id === a.refId)
          if (ex) applyReversal(d, nid, audit, ex, a, get().sim.erpFail)
        }
        if (a.type === 'stock_adjustment' || a.type === 'stock_clearance') {
          const tx = d.stock.find(x => x.id === a.refId)
          if (tx) {
            if (action === 'approved') {
              const onHand = stockOf(d, tx.itemId)
              if (tx.type !== 'adjust_in' && tx.qty > onHand) throw new RuleError('INV-004', `Only ${onHand} on hand now; this ${tx.type.replace('_', ' ')} of ${tx.qty} can no longer be posted`)
              tx.status = 'posted'; tx.postingRef = `ERP-${a.type === 'stock_clearance' ? 'WO' : 'SA'}-${(d.counters.PSTK = (d.counters.PSTK ?? 8800) + 1)}`
            } else tx.status = 'rejected'
            audit({ entity: 'Stock', entityId: tx.itemId, entityLabel: d.items.find(x => x.id === tx.itemId)?.name ?? tx.itemId, action: `${a.type}_${action}`, field: 'quantity', newValue: `${tx.type.replace('_', ' ')} ${tx.qty}${tx.postingRef ? ` · ${tx.postingRef}` : ''}`, reason: comment.trim() || a.reason })
          }
        }
      })
    },

    // ---- Simulation controls (deterministic demo) ----
    setErpFail(on) {
      set({ sim: { ...get().sim, erpFail: on } })
      get().notify(on ? 'warn' : 'info', on ? 'ERP failure FORCED: the next posting will fail (simulated)' : 'ERP failure cleared: postings succeed again')
    },
    setApiFail(on) {
      need('api.console')
      set({ sim: { ...get().sim, apiFail: on } })
      get().notify(on ? 'warn' : 'info', on ? 'API failure FORCED: authorised calls return 503 (simulated upstream failure)' : 'API failure cleared')
    },
    callApi(i) { return runApi(i) },
    replayApi(callId) {
      need('api.console')
      const old = get().db.apiCalls.find(c => c.id === callId)
      if (!old) throw new RuleError('API-003', 'Request not found in the log')
      const r = JSON.parse(old.request) as ApiCallInput
      return runApi(r, old.id)
    },
    testWebhook(id) {
      need('api.console')
      const w = get().db.webhooks.find(x => x.id === id)
      if (!w) throw new RuleError('API-004', 'Webhook not found')
      mutate((d, { id: nid }) => deliverWebhook(d, nid, w.event, `TEST-${nid('WHT').slice(-4)}`))
      get().notify('success', `Test event "${w.event}" delivered (simulated: no external endpoint is contacted)`)
    },
    // ---- AI features (DEMO-17 / DEMO-18 / AI-006) ----
    setAiEnabled(on) {
      need('settings.admin')
      const was = get().settings.aiEnabled
      mutate((d, { audit }) => { audit({ entity: 'AI governance', entityId: 'AI', entityLabel: 'AI features', action: on ? 'ai_enabled' : 'ai_disabled', field: 'enabled', oldValue: String(was), newValue: String(on) }) })
      set({ settings: { ...get().settings, aiEnabled: on } })
      get().notify(on ? 'info' : 'warn', on ? 'AI features switched ON' : 'AI features switched OFF: anomaly flagging and OCR are disabled everywhere')
    },
    aiScan() {
      aiOn()
      const found = scanExpenses(get().db, get().settings)
      let added = 0
      mutate((d, { id, audit }) => {
        const keep = new Set(found.map(f => f.fingerprint))
        d.aiFlags = d.aiFlags.filter(f => f.status !== 'open' || keep.has(f.fingerprint))
        for (const f of found) {
          if (d.aiFlags.some(x => x.fingerprint === f.fingerprint)) continue
          d.aiFlags.push({ id: id('AIF'), expenseId: f.expenseId, score: f.score, reasons: f.reasons, sourceData: f.sourceData, rules: f.rules, fingerprint: f.fingerprint, minor: f.minor, sources: f.sources, status: 'open' }); added++
        }
        audit({ entity: 'AI', entityId: 'scan', entityLabel: 'Anomaly scan', action: 'ai_scan', field: 'flags', newValue: `${found.length} flagged, ${added} new`, reason: 'Rule-based scoring; no expense was changed' })
      })
      get().notify('info', `Scan complete: ${found.length} expense(s) flagged (${added} new). No expense was approved, rejected or posted.`)
      return added
    },
    aiReview(flagId, action, note) {
      aiOn()
      if (!note.trim()) throw new RuleError('AI-006', 'A note is mandatory to confirm or override a flag')
      const f = get().db.aiFlags.find(x => x.id === flagId)
      if (!f) throw new RuleError('AI-002', 'Flag not found')
      if (f.status !== 'open') throw new RuleError('AI-006', 'This flag has already been reviewed')
      mutate((d, { user, audit }) => {
        const x = d.aiFlags.find(v => v.id === flagId)!
        x.status = action; x.reviewedBy = user.name; x.reviewedAt = nowISO(); x.reviewNote = note.trim()
        const e = d.expenses.find(v => v.id === x.expenseId)
        audit({ entity: 'AI flag', entityId: x.id, entityLabel: e?.expNo ?? x.expenseId, action: `ai_flag_${action}`, field: 'status', oldValue: 'open', newValue: action, reason: note.trim() })
      })
      get().notify('success', action === 'overridden' ? 'Flag overridden with your note. The expense itself was not changed.' : 'Flag confirmed. Handle the expense through the normal workflow; it was not changed.')
    },
    loadAnomalySamples() {
      aiOn(); need('expense.enter')
      const { db } = get()
      if (db.expenses.some(e => e.invoiceNo === 'SAMPLE-INV-001')) throw new RuleError('AI-002', 'The sample anomalies are already loaded')
      const closed = db.trips.filter(t => t.status === 'closed' && t.vehicleId && t.openingKm != null && t.closingKm != null)
      const big = closed.find(t => db.vehicles.find(v => v.id === t.vehicleId)?.type === 'Truck 10W') ?? closed[0]
      const other = closed.find(t => t.id !== big?.id) ?? closed[0]
      if (!big || !other) throw new RuleError('AI-002', 'No closed trips to attach sample expenses to')
      const S = get()
      S.addExpense({ kind: 'fuel', vehicleId: big.vehicleId!, tripId: big.id, dateTime: big.closedAt ?? big.plannedStart, amount: Math.round(420 * 91.5), mode: 'cash', litres: 420, rate: 91.5, odometer: big.openingKm! + 40, station: 'Sample fuel stop', invoiceNo: 'SAMPLE-INV-001', evidence: ['sample_bill.jpg'], description: 'Sample (DEMO-17): fill larger than the tank' })
      S.addExpense({ kind: 'trip', head: 'Driver Bata / Allowance', vehicleId: other.vehicleId!, tripId: other.id, dateTime: other.closedAt ?? other.plannedStart, amount: 2400, mode: 'cash', evidence: [], description: 'Sample (DEMO-17): allowance claim far above usual' })
      S.addExpense({ kind: 'trip', head: 'Food', vehicleId: other.vehicleId!, tripId: other.id, dateTime: `${addDays(other.plannedStart.slice(0, 10), -9)}T12:00:00`, amount: 250, mode: 'cash', evidence: ['sample_receipt.jpg'], description: 'Sample (DEMO-17): dated before the trip' })
    },
    ocrUpload() {
      aiOn(); need('expense.enter')
      const n = (get().db.counters.OCR ?? 0) + 1
      const bill = cannedBill(get().db, n, today())
      if (!bill) throw new RuleError('AI-004', 'No running trip to attach a sample bill to')
      let docId = ''
      mutate((d, { id, audit }) => {
        d.counters.OCR = n
        const doc: OcrDoc = { id: id('OCRD'), ...bill, kind: 'fuel_bill', uploadedAt: nowISO(), status: 'extracted' }
        docId = doc.id
        d.ocrDocs.unshift(doc)
        audit({ entity: 'OCR', entityId: doc.id, entityLabel: bill.fileName, action: 'ocr_extracted', field: 'status', newValue: 'extracted (canned sample output)', reason: 'Awaiting human validation; original retained' })
      })
      get().notify('info', 'Sample bill "read". The extracted fields must be validated by an authorised user before anything is created.')
      return get().db.ocrDocs.find(x => x.id === docId)!
    },
    ocrValidate(id, values, checked) {
      aiOn(); need('expense.verify')
      const doc = get().db.ocrDocs.find(x => x.id === id)
      if (!doc) throw new RuleError('AI-004', 'Document not found')
      if (doc.status === 'posted' || doc.status === 'discarded') throw new RuleError('AI-004', `This document is already ${doc.status}`)
      const issues = ocrIssues(doc, values, checked)
      if (issues.length) throw new RuleError('AI-004', issues.map(i => i.message).join(' · '))
      mutate((d, { user, audit }) => {
        const x = d.ocrDocs.find(v => v.id === id)!
        x.validated = { ...values }; x.checkedLow = checked; x.status = 'validated'; x.validatedBy = user.name; x.validatedAt = nowISO()
        for (const f of OCR_FIELDS) if ((values[f.key] ?? '').trim() !== x.extracted[f.key]) audit({ entity: 'OCR', entityId: x.id, entityLabel: x.fileName, action: 'ocr_field_corrected', field: f.label, oldValue: x.extracted[f.key], newValue: values[f.key].trim(), reason: 'User correction against the original document' })
        audit({ entity: 'OCR', entityId: x.id, entityLabel: x.fileName, action: 'ocr_validated', field: 'status', oldValue: 'extracted', newValue: 'validated' })
      })
      get().notify('success', 'Fields validated. The expense can now be created by an authorised user.')
    },
    ocrConfirm(id) {
      aiOn(); need('expense.verify'); need('expense.enter')
      const { db } = get()
      const doc = db.ocrDocs.find(x => x.id === id)
      if (!doc) throw new RuleError('AI-004', 'Document not found')
      if (doc.status !== 'validated' || !doc.validated) throw new RuleError('AI-004', 'Posting is blocked: the extracted fields have not been validated by an authorised user yet')
      const v = doc.validated, veh = db.vehicles.find(x => x.regNo === v.regNo.trim())
      if (!veh) throw new RuleError('AI-004', `Vehicle ${v.regNo} is not in the vehicle master`)
      const trip = db.trips.find(t => t.vehicleId === veh.id && (t.status === 'started' || t.status === 'in_transit' || t.status === 'delivered')) ?? db.trips.find(t => t.vehicleId === veh.id)
      if (!trip) throw new RuleError('AI-004', `No trip found for ${veh.regNo}`)
      const res = get().addExpense({ kind: 'fuel', vehicleId: veh.id, tripId: trip.id, dateTime: v.date === today() ? nowISO() : `${v.date}T12:00:00`, amount: parseNum(v.amount), mode: 'cash', litres: parseNum(v.litres), rate: parseNum(v.rate), odometer: parseNum(v.odometer), station: v.vendor, invoiceNo: v.invoiceNo, evidence: [doc.fileName], source: 'ocr', description: `Created from OCR ${doc.id}, validated by ${doc.validatedBy}` })
      mutate((d, { user, audit }) => {
        const x = d.ocrDocs.find(q => q.id === id)!
        x.status = 'posted'; x.expenseId = res.expense.id; x.postedBy = user.name; x.postedAt = nowISO()
        audit({ entity: 'OCR', entityId: x.id, entityLabel: x.fileName, action: 'ocr_expense_created', field: 'expense', newValue: res.expense.expNo, reason: `Confirmed by ${user.name}; goes through verification, approval and ERP posting like any expense` })
      })
      return res.expense
    },

    // ---- Driver and office expense entry, amendment (DEMO-19: TEX-001..004, TRP-018/019) ----
    driverAddExpense(tripId, i) {
      const t = driverTrip(tripId)
      if (!['started', 'in_transit', 'delivered'].includes(t.status)) throw new RuleError('TEX-001', 'Expenses can be added while the trip is running (started, in transit or delivered)')
      const { settings } = get()
      if (!EXPENSE_HEADS.includes(i.head) || i.head === 'FASTag / Toll') throw new RuleError('TEX-002', 'Choose one of the configured expense heads (FASTag comes from the statement feed)')
      if (!(i.amount > 0)) throw new RuleError('TEX-001', 'Amount must be above 0')
      if (i.head === 'Fuel / Diesel') {
        if (!(Number(i.litres) > 0) || !(Number(i.rate) > 0)) throw new RuleError('FLT-008', 'Litres and rate are required for fuel')
        if (Math.abs(i.litres! * i.rate! - i.amount) > Math.max(1, i.amount * 0.01)) throw new RuleError('FLT-010', `Amount ${i.amount} does not match litres × rate (${Math.round(i.litres! * i.rate!)})`)
        if (!i.invoiceNo?.trim()) throw new RuleError('FLT-008', 'Fuel bill number is required')
      }
      if (i.head !== 'Driver Bata / Allowance' && !i.photo) throw new RuleError('FLT-010', 'Capture the bill photo first')
      const limit = overLimit(settings, i.head, i.amount)
      if (limit && !i.description?.trim()) throw new RuleError('TEX-004', `₹${i.amount} is over the ₹${limit} limit for "${i.head}". Add a reason; it will go to the Transport Manager for approval.`)
      enqueue('expense', tripId, `Expense · ${i.head} · ₹${i.amount}`, { tripId, head: i.head, amount: i.amount, litres: i.litres ?? 0, rate: i.rate ?? 0, invoiceNo: i.invoiceNo ?? '', description: i.description ?? '', photo: i.photo, clientRef: i.clientRef }, `expense:${tripId}:${i.clientRef}`)
    },
    amendExpense(id, patch, reason) {
      const { user, db, settings } = get()
      if (!can(user.role, 'expense.enter') && !can(user.role, 'expense.amend')) throw new RuleError('SEC-001', `Role "${user.role}" is not permitted to edit expenses.`)
      if (!reason.trim()) throw new RuleError('TEX-003', 'A reason is required for every edit')
      const e = db.expenses.find(x => x.id === id)
      if (!e) throw new RuleError('TEX-003', 'Expense not found')
      if (['cancelled', 'reversed', 'rejected'].includes(e.status)) throw new RuleError('TEX-003', `This expense is ${e.status} and cannot be edited`)
      if (e.erpStatus === 'posted') throw new RuleError('TEX-009', `${e.expNo} is posted to ERP (${e.erpDocNo}). It cannot be edited: request a controlled reversal, optionally with a corrected amount.`)
      const next = { head: patch.head ?? e.head, amount: patch.amount ?? e.amount, description: patch.description ?? e.description, litres: patch.litres ?? e.litres, rate: patch.rate ?? e.rate, invoiceNo: patch.invoiceNo ?? e.invoiceNo }
      if (!EXPENSE_HEADS.includes(next.head)) throw new RuleError('TEX-002', 'Choose a configured expense head')
      if (!(next.amount > 0)) throw new RuleError('TEX-003', 'Amount must be above 0')
      if (e.kind === 'fuel' && next.litres && next.rate && Math.abs(next.litres * next.rate - next.amount) > Math.max(1, next.amount * 0.01)) throw new RuleError('FLT-010', `Amount ${next.amount} does not match litres × rate (${Math.round(next.litres * next.rate)})`)
      const fields: [keyof typeof next, string][] = [['head', 'Head'], ['amount', 'Amount'], ['description', 'Description'], ['litres', 'Litres'], ['rate', 'Rate'], ['invoiceNo', 'Invoice no.']]
      const changes = fields.filter(([k]) => String(next[k] ?? '') !== String(e[k] ?? ''))
      if (!changes.length) throw new RuleError('TEX-003', 'Nothing was changed')
      const limit = e.kind === 'trip' ? overLimit(settings, next.head, next.amount) : undefined
      mutate((d, { user: u, id: nid, audit }) => {
        const x = d.expenses.find(v => v.id === id)!
        const was = x.status
        for (const [k, label] of changes) {
          audit({ entity: 'Expense', entityId: x.id, entityLabel: x.expNo, action: 'edited', field: label, oldValue: String(x[k] ?? '-'), newValue: String(next[k] ?? '-'), reason: reason.trim() })
          ;(x as unknown as Record<string, unknown>)[k] = next[k]
        }
        x.version += 1
        if (was === 'verified' || was === 'approved') { x.status = 'submitted'; x.erpStatus = 'not_sent'; x.erpError = undefined; audit({ entity: 'Expense', entityId: x.id, entityLabel: x.expNo, action: 'returned_for_reverification', field: 'status', oldValue: was, newValue: 'submitted', reason: 'Edited after verification/approval: must be verified and approved again' }) }
        x.flags = x.flags.filter(f => f !== 'OVER_LIMIT')
        if (limit) {
          x.flags.push('OVER_LIMIT')
          if (!d.approvals.some(a => a.refId === x.id && a.type === 'expense_over_limit' && a.status === 'pending')) {
            const apr = nid('APR')
            d.approvals.unshift({ id: apr, type: 'expense_over_limit', refId: x.id, refLabel: `${x.expNo} · ${x.head}`, requestedBy: u.name, requestedAt: nowISO(), reason: reason.trim(), details: { Head: x.head, Amount: x.amount, Limit: limit, 'Changed by edit': 'yes' }, approverRole: 'approver', status: 'pending', history: [{ at: nowISO(), by: u.name, role: u.role, action: 'submitted', comment: reason.trim() }], amount: x.amount })
          }
        }
      })
      get().notify('success', `${e.expNo} updated (${changes.map(c => c[1]).join(', ')}). Before/after values are in its history.${limit ? ` Over the ₹${limit} limit: sent for approval.` : ''}`)
    },

    // ---- Advances, settlement, reversal (DEMO-20: TEX-005..009) ----
    issueAdvance(tripId, amount, mode) {
      need('expense.post')
      const t = get().db.trips.find(x => x.id === tripId)
      if (!t || !t.driverId) throw new RuleError('TEX-005', 'Select a trip that has a driver')
      if (!(amount > 0)) throw new RuleError('TEX-005', 'Advance amount must be above 0')
      mutate((d, { id, audit }) => {
        const n = (d.counters.PAY = (d.counters.PAY ?? 29000) + 1)
        const a: Advance = { id: id('ADV'), tripId, driverId: t.driverId!, amount, paidOn: today(), ref: `PAY-${n}`, mode, status: 'open', settlements: [] }
        d.advances.push(a)
        audit({ entity: 'Advance', entityId: a.id, entityLabel: `${t.tripNo} advance`, action: 'advance_issued', field: 'amount', newValue: `₹${amount} · ${a.ref} · ${mode}` })
      })
      get().notify('success', `Advance of ₹${amount} issued for ${t.tripNo}`)
    },
    requestSettlement(advId, returned, paid, note) {
      need('expense.post')
      const { db } = get()
      const a = db.advances.find(x => x.id === advId)
      if (!a) throw new RuleError('TEX-006', 'Advance not found')
      const v = advanceView(db, a)
      if (v.pending.length) throw new RuleError('TEX-006', 'A settlement for this advance is already waiting for approval')
      if (!(returned >= 0) || !(paid >= 0) || (returned > 0 && paid > 0)) throw new RuleError('TEX-006', 'Enter either the cash returned by the driver or the amount paid to the driver')
      if (returned + paid <= 0) throw new RuleError('TEX-006', 'Enter an amount to settle')
      if (v.balance === 0) throw new RuleError('TEX-006', 'The advance balance is already nil')
      if (v.balance > 0 && (paid > 0 || returned > v.balance)) throw new RuleError('TEX-006', `The driver owes ₹${v.balance}. Record cash returned up to that amount.`)
      if (v.balance < 0 && (returned > 0 || paid > -v.balance)) throw new RuleError('TEX-006', `The company owes the driver ₹${-v.balance}. Record a payment up to that amount.`)
      const trip = db.trips.find(t => t.id === a.tripId)!
      mutate((d, { user, id, audit }) => {
        const x = d.advances.find(q => q.id === advId)!
        const apr = id('APR'), sid = id('STL')
        x.settlements.push({ id: sid, at: nowISO(), by: user.name, expensesTotal: v.expenses, returned, payable: paid, note: note.trim(), status: 'pending', approvalId: apr, erpStatus: 'not_sent' })
        const after = v.balance - returned + paid
        d.approvals.unshift({ id: apr, type: 'advance_settlement', refId: x.id, refLabel: `${trip.tripNo} advance settlement`, requestedBy: user.name, requestedAt: nowISO(), reason: note.trim() || 'Advance settlement', details: { Advance: x.amount, 'Approved expenses': v.expenses, 'Balance before': v.balance, ...(returned ? { 'Cash returned by driver': returned } : { 'Paid to driver': paid }), 'Balance after': after }, approverRole: 'approver', status: 'pending', history: [{ at: nowISO(), by: user.name, role: user.role, action: 'submitted', comment: note.trim() || 'Advance settlement' }], amount: returned || paid })
        audit({ entity: 'Advance', entityId: x.id, entityLabel: `${trip.tripNo} advance`, action: 'settlement_requested', field: 'balance', oldValue: String(v.balance), newValue: String(after), reason: note.trim() || undefined })
      })
      get().notify('info', 'Settlement sent to the Transport Manager. The balance changes only when it is approved.')
    },
    retrySettlement(advId, settlementId) {
      need('expense.post')
      const a = get().db.advances.find(x => x.id === advId), st = a?.settlements.find(x => x.id === settlementId)
      if (!a || !st || st.status !== 'approved' || st.erpStatus === 'posted') throw new RuleError('ERP-003', 'Only an approved settlement that is not yet posted can be retried')
      const fail = get().sim.erpFail
      mutate((d, { id: nid, audit }) => { const x = d.advances.find(q => q.id === advId)!; postSettlementErp(d, nid, audit, x, x.settlements.find(q => q.id === settlementId)!, fail) })
      const r = get().db.advances.find(x => x.id === advId)!.settlements.find(x => x.id === settlementId)!
      get().notify(r.erpStatus === 'posted' ? 'success' : 'error', r.erpStatus === 'posted' ? `Posted to ERP as ${r.erpDocNo}` : `${r.erpError}. Retry again once ERP is back.`)
    },
    requestExpenseReversal(id, reason, replacementAmount) {
      need('expense.amend')
      if (!reason.trim()) throw new RuleError('TEX-009', 'A reason is required for a reversal')
      const e = get().db.expenses.find(x => x.id === id)
      if (!e || e.erpStatus !== 'posted' || e.status === 'reversed') throw new RuleError('TEX-009', 'Only an expense posted to ERP needs a controlled reversal')
      if (get().db.approvals.some(a => a.refId === id && a.type === 'expense_reversal' && a.status === 'pending')) throw new RuleError('TEX-009', 'A reversal is already waiting for approval')
      if (replacementAmount != null && !(replacementAmount > 0)) throw new RuleError('TEX-009', 'Corrected amount must be above 0')
      mutate((d, { user, id: nid, audit }) => {
        const apr = nid('APR')
        d.approvals.unshift({ id: apr, type: 'expense_reversal', refId: id, refLabel: `${e.expNo} · ${e.head}`, requestedBy: user.name, requestedAt: nowISO(), reason: reason.trim(), details: { Expense: e.expNo, 'ERP document': e.erpDocNo ?? '-', Amount: e.amount, ...(replacementAmount ? { 'Corrected amount': replacementAmount } : {}) }, approverRole: 'approver', status: 'pending', history: [{ at: nowISO(), by: user.name, role: user.role, action: 'submitted', comment: reason.trim() }], amount: e.amount })
        audit({ entity: 'Expense', entityId: id, entityLabel: e.expNo, action: 'reversal_requested', field: 'status', oldValue: `posted ${e.erpDocNo}`, newValue: 'reversal requested', reason: reason.trim() })
      })
      get().notify('info', 'Reversal sent for approval. The posted expense stays as it is until the Transport Manager approves.')
    },
    retryReversal(id) {
      need('expense.amend')
      const e = get().db.expenses.find(x => x.id === id), apr = get().db.approvals.find(a => a.refId === id && a.type === 'expense_reversal' && a.status === 'approved')
      if (!e || !apr || !e.flags.includes('REVERSAL_ERP_FAILED')) throw new RuleError('TEX-009', 'No failed reversal to retry on this expense')
      const fail = get().sim.erpFail
      mutate((d, { id: nid, audit }) => { applyReversal(d, nid, audit, d.expenses.find(x => x.id === id)!, d.approvals.find(a => a.id === apr.id)!, fail) })
      const x = get().db.expenses.find(q => q.id === id)!
      get().notify(x.status === 'reversed' ? 'success' : 'error', x.status === 'reversed' ? `Reversed in ERP as ${x.erpReversalDocNo}` : `${x.erpError}. Retry again once ERP is back.`)
    },

    advanceClock(days) {
      const iso = addDays(today(), days)
      setClockDate(iso)
      set({ settings: { ...get().settings, demoDate: iso } })
      get().notify('info', `Clock advanced to ${iso}. Data kept, so documents age accordingly.`)
    },

    // ---- Manual trip entry: TRP-001 ----
    createManualTrip(i) {
      need('trip.create')
      if (!i.reason.trim()) throw new RuleError('TRP-001', 'A reason is required for a manual (non-ERP) trip entry')
      const br = get().db.branches.find(b => b.code === i.branch)
      if (!br) throw new RuleError('TRP-001', 'Select the dispatching branch')
      const stops = i.stops.filter(s => s.city.trim())
      if (!stops.length) throw new RuleError('TRP-001', 'Add at least one unloading point')
      if (!(i.loadT > 0) || !(i.plannedKm > 0)) throw new RuleError('TRP-001', 'Load (t) and planned KM must be positive')
      const startIso = i.plannedStart.length === 16 ? `${i.plannedStart}:00` : i.plannedStart
      if (Number.isNaN(new Date(startIso).getTime())) throw new RuleError('TRP-001', 'Planned start date and time are required')
      let newId = ''
      mutate((d, { user, id, audit }) => {
        newId = id('TRIP')
        const st: Stop[] = stops.map((s, k) => ({ id: id('STP'), seq: k + 1, originalSeq: k + 1, dcLine: `${(k + 1) * 10}`, customer: s.customer.trim() || s.city.trim(), city: s.city.trim(), address: s.city.trim(), lat: br.lat, lng: br.lng, qty: '-', status: 'pending' }))
        d.trips.push({
          id: newId, tripNo: newId.replace('TRIP', 'TR'), origin: 'manual', bu: 'Building Products', branch: br.code, plantCode: `P-${br.code}`, plantName: `SFPL ${br.name} Plant`,
          destinationSummary: stops.map(s => s.city.trim()).join(' → '), loadT: i.loadT, material: i.material.trim() || 'General cargo', plannedStart: startIso,
          plannedEnd: addHours(startIso, Math.max(6, i.plannedKm / 40 + 2)), vehicleType: i.vehicleType, ownership: i.ownership, status: 'planned', sheetStatus: 'open', stops: st,
          milestones: [], plannedKm: i.plannedKm, targetKm: i.plannedKm + 20, approvedExtraKm: 0, erpStatus: 'not_sent', exceptions: [], seqRevisions: [], amendments: [],
          createdBy: user.name, createdAt: nowISO(), version: 1,
        })
        audit({ entity: 'Trip', entityId: newId, entityLabel: newId.replace('TRIP', 'TR'), action: 'created_manually', field: 'route', newValue: stops.map(s => s.city.trim()).join(' → '), reason: i.reason.trim() })
      })
      get().notify('success', 'Manual trip created. It is marked as a non-ERP trip.')
      return get().db.trips.find(t => t.id === newId)!
    },

    // ---- Closure exception request: BR-07 (an approver then approves it in the inbox) ----
    requestClosureException(tripId, reason) {
      need('trip.close')
      if (!reason.trim()) throw new RuleError('BR-07', 'A reason is required to request a closure exception')
      const { db } = get()
      const t = db.trips.find(x => x.id === tripId)
      if (!t || t.status === 'closed') throw new RuleError('BR-07', 'This trip is already closed')
      if (db.approvals.some(a => a.refId === tripId && a.type === 'closure_exception' && a.status === 'pending')) throw new RuleError('BR-07', 'An exception request is already pending for this trip')
      mutate((d, { user, id, audit }) => {
        d.approvals.unshift({
          id: id('APR'), type: 'closure_exception', refId: t.id, refLabel: t.tripNo, requestedBy: user.name, requestedAt: nowISO(), reason: reason.trim(),
          details: { Trip: t.tripNo, 'Exception to': 'BR-07 mandatory closure milestones / documents', Vehicle: db.vehicles.find(v => v.id === t.vehicleId)?.regNo ?? '-' },
          approverRole: 'approver', status: 'pending', history: [{ at: nowISO(), by: user.name, role: user.role, action: 'submitted', comment: reason.trim() }],
        })
        audit({ entity: 'Trip', entityId: t.id, entityLabel: t.tripNo, action: 'closure_exception_requested', reason: reason.trim() })
      })
      get().notify('info', 'Exception request sent to the Transport Manager. The driver can close once it is approved.')
    },

    // ---- Loading / dispatch milestones: TRP-011 ----
    driverLoading(tripId, kind, km, photo) {
      const t = driverTrip(tripId)
      if (t.status !== 'started' && t.status !== 'in_transit') throw new RuleError('TRP-011', 'Start the trip before recording loading')
      const has = (m: string) => t.milestones.some(x => x.type === m)
      if (has(kind)) throw new RuleError('TRP-020', 'This loading milestone is already recorded')
      if (kind === 'loading_done') {
        if (!has('loading_arrival')) throw new RuleError('TRP-011', 'Record arrival at the loading point first')
        if (!(Number(km) >= lastReading(t))) throw new RuleError('TRP-011', `Start-load odometer must be at least ${lastReading(t)}`)
        if (!photo) throw new RuleError('TRP-011', 'Capture the loading photo / document')
      }
      if (kind === 'dispatch') {
        if (!has('loading_done')) throw new RuleError('TRP-011', 'Record loading complete before dispatch')
        if (!photo) throw new RuleError('TRP-011', 'Capture the dispatch document / photo')
      }
      const site = get().db.branches.find(b => b.code === t.branch)!
      const label = { loading_arrival: 'Arrived at loading point', loading_done: `Loading complete, start-load ${km} km`, dispatch: 'Dispatched' }[kind]
      enqueue(kind, tripId, label, { tripId, km: km ?? 0, photo, gps: `${site.lat.toFixed(4)},${site.lng.toFixed(4)}` }, `${kind}:${tripId}`)
    },

    // ---- Expenses: FLT-007..010, TEX-*, BR-08, BR-10 ----
    addExpense(i) {
      need('expense.enter')
      const { db, settings } = get()
      const v = db.vehicles.find(x => x.id === i.vehicleId)
      if (!v) throw new RuleError('BR-10', 'Select the vehicle: every expense must be traceable to a vehicle')
      const t = db.trips.find(x => x.id === i.tripId)
      if (!t || t.vehicleId !== v.id) throw new RuleError('BR-10', 'Select a trip that ran on this vehicle: every expense must be traceable to a trip')
      if (!(i.amount > 0)) throw new RuleError('FLT-010', 'Amount must be positive')
      const head = i.kind === 'fuel' ? 'Fuel / Diesel' : i.kind === 'fastag' ? 'FASTag / Toll' : (i.head ?? '')
      if (!head) throw new RuleError('TEX-001', 'Select the expense head')
      if (i.kind === 'fuel') {
        if (!(Number(i.litres) > 0) || !(Number(i.rate) > 0)) throw new RuleError('FLT-008', 'Litres and rate per litre are required')
        if (Math.abs(i.litres! * i.rate! - i.amount) > Math.max(1, i.amount * 0.01)) throw new RuleError('FLT-010', `Amount ${i.amount} does not match litres × rate (${Math.round(i.litres! * i.rate!)})`)
        if (!i.invoiceNo?.trim()) throw new RuleError('FLT-008', 'Fuel bill / invoice number is required')
        if (!i.evidence.length) throw new RuleError('FLT-010', 'Mandatory document missing: attach the fuel bill')
      }
      if (i.kind === 'fastag' && !i.txnId?.trim()) throw new RuleError('FLT-007', 'FASTag transaction ID is required')
      if (i.kind === 'trip' && head !== 'Driver Bata / Allowance' && !i.evidence.length) throw new RuleError('FLT-010', 'Mandatory document missing: attach the bill or receipt')
      const dup = findDuplicate(db.expenses, { vehicleId: v.id, dateTime: i.dateTime, amount: i.amount, head, invoiceNo: i.invoiceNo, txnId: i.txnId })
      const limit = i.kind === 'trip' ? overLimit(settings, head, i.amount) : undefined
      if (limit && !i.description?.trim()) throw new RuleError('TEX-004', `₹${i.amount} is over the ₹${limit} limit for "${head}". A reason is required, and the expense will go for approval.`)
      let out: Expense | undefined
      mutate((d, { user, id, audit }) => {
        const eid = id('EXP')
        const flags = [...(dup.exact ? ['DUPLICATE'] : dup.probable ? ['POSSIBLE_DUPLICATE'] : []), ...(limit ? ['OVER_LIMIT'] : [])]
        out = {
          id: eid, expNo: eid.replace('EXP', 'EX'), kind: i.kind, head, vehicleId: v.id, tripId: t.id, driverId: t.driverId, dateTime: i.dateTime, amount: i.amount, mode: i.mode,
          litres: i.litres, rate: i.rate, odometer: i.odometer, station: i.station, plaza: i.plaza, txnId: i.txnId, invoiceNo: i.invoiceNo, fuelType: i.kind === 'fuel' ? v.fuelType : undefined,
          description: i.description, evidence: i.evidence, status: 'submitted', erpStatus: 'not_sent', costCentre: `CC-${t.branch}01`, source: i.source ?? 'office', flags, duplicateOfId: dup.exact?.id,
          createdBy: user.name, eventTime: nowISO(), version: 1,
        }
        d.expenses.push(out)
        if (limit) {
          const apr = id('APR')
          d.approvals.unshift({ id: apr, type: 'expense_over_limit', refId: eid, refLabel: `${out.expNo} · ${head}`, requestedBy: user.name, requestedAt: nowISO(), reason: i.description?.trim() || 'Over the configured limit', details: { Head: head, Amount: i.amount, Limit: limit, Vehicle: v.regNo }, approverRole: 'approver', status: 'pending', history: [{ at: nowISO(), by: user.name, role: user.role, action: 'submitted', comment: i.description?.trim() || 'Over the configured limit' }], amount: i.amount })
        }
        audit({ entity: 'Expense', entityId: eid, entityLabel: out.expNo, action: 'submitted', field: head, newValue: `₹${i.amount} · ${v.regNo} · ${t.tripNo}` })
        if (dup.exact) audit({ entity: 'Expense', entityId: eid, entityLabel: out.expNo, action: 'duplicate_detected', reason: `Same vehicle, date, amount, head and reference as ${dup.exact.expNo}` })
      })
      if (dup.exact) get().notify('warn', `Duplicate detected: same vehicle, date, amount, head and invoice as ${dup.exact.expNo}. Held for review; it cannot be approved or posted.`)
      else get().notify('success', `${out!.expNo} submitted${limit ? ` (over the ₹${limit} limit: sent for approval)` : ''}`)
      return { expense: out!, duplicate: !!dup.exact }
    },
    importFeed(feedId, tripId, reason) {
      need('expense.verify')
      const { db } = get()
      const f = db.feed.find(x => x.id === feedId)
      if (!f) throw new RuleError('FLT-007', 'Statement line not found')
      if (f.matchedExpenseId) throw new RuleError('FLT-007', `Already imported as ${db.expenses.find(e => e.id === f.matchedExpenseId)?.expNo}. Duplicate import blocked.`)
      const { vehicle, trip: auto } = matchFeedToTrip(db, f)
      if (!vehicle) throw new RuleError('FLT-007', `Tag/vehicle ${f.regNo} is not mapped to any vehicle. Add it in the vehicle master before importing.`)
      const trip = tripId ? db.trips.find(t => t.id === tripId) : auto
      if (tripId && (!trip || trip.vehicleId !== vehicle.id)) throw new RuleError('BR-10', 'The selected trip did not run on this vehicle')
      if (!trip && !reason?.trim()) throw new RuleError('BR-10', 'No trip ran on this vehicle at that time. Choose a trip, or give a reason to book it to the vehicle only.')
      const head = f.type === 'fastag' ? 'FASTag / Toll' : 'Fuel / Diesel'
      const dup = findDuplicate(db.expenses, { vehicleId: vehicle.id, dateTime: f.dateTime, amount: f.amount, head, txnId: f.ref })
      let out: Expense | undefined
      mutate((d, { user, id, audit }) => {
        const eid = id('EXP')
        out = {
          id: eid, expNo: eid.replace('EXP', 'EX'), kind: f.type === 'fastag' ? 'fastag' : 'fuel', head, vehicleId: vehicle.id, tripId: trip?.id, driverId: trip?.driverId, dateTime: f.dateTime, amount: f.amount,
          mode: f.type === 'fastag' ? 'fastag' : 'fuel_card', plaza: f.type === 'fastag' ? f.where : undefined, station: f.type === 'fuel' ? f.where : undefined, txnId: f.ref, fuelType: f.type === 'fuel' ? vehicle.fuelType : undefined,
          description: trip ? undefined : reason!.trim(), evidence: [f.type === 'fastag' ? 'fastag-statement.csv' : 'fuel-card-statement.csv'], status: 'submitted', erpStatus: 'not_sent',
          costCentre: `CC-${(trip?.branch ?? vehicle.branch)}01`, source: f.type === 'fastag' ? 'fastag_feed' : 'fuel_card', flags: [...(dup.exact ? ['DUPLICATE'] : []), ...(trip ? [] : ['UNALLOCATED'])],
          duplicateOfId: dup.exact?.id, createdBy: user.name, eventTime: f.dateTime, syncTime: nowISO(), version: 1,
        }
        d.expenses.push(out)
        d.feed.find(x => x.id === f.id)!.matchedExpenseId = eid
        audit({ entity: 'Expense', entityId: eid, entityLabel: out.expNo, action: 'imported_from_statement', field: head, newValue: `₹${f.amount} · ${vehicle.regNo} · ${trip?.tripNo ?? 'no trip'} · ${f.ref}`, reason: trip ? undefined : reason!.trim() })
      })
      get().notify(dup.exact ? 'warn' : 'success', dup.exact ? `Imported as ${out!.expNo} but flagged as a duplicate of ${dup.exact.expNo}` : `Imported ${f.ref} as ${out!.expNo}${trip ? ` on ${trip.tripNo}` : ' (vehicle only)'}`)
      return out!
    },
    verifyExpense(id) {
      need('expense.verify')
      const { db } = get()
      const e = db.expenses.find(x => x.id === id)
      if (!e || e.status !== 'submitted') throw new RuleError('FLT-010', 'Only a submitted expense can be verified')
      if (e.flags.includes('DUPLICATE')) throw new RuleError('BR-08', `${e.expNo} is a duplicate of ${db.expenses.find(x => x.id === e.duplicateOfId)?.expNo}. Cancel it or clear the flag with a reason first.`)
      if (db.approvals.some(a => a.refId === e.id && a.type === 'expense_over_limit' && a.status === 'pending')) throw new RuleError('TEX-004', 'Waiting for the over-limit approval')
      if ((e.kind === 'fuel' || (e.kind === 'trip' && e.head !== 'Driver Bata / Allowance')) && !e.evidence.length) throw new RuleError('FLT-010', 'Mandatory document missing')
      mutate((d, { audit }) => {
        const x = d.expenses.find(v => v.id === id)!; x.status = 'verified'; x.version += 1
        audit({ entity: 'Expense', entityId: x.id, entityLabel: x.expNo, action: 'verified', field: 'status', oldValue: 'submitted', newValue: 'verified' })
      })
      get().notify('success', 'Expense verified against the bill, trip and vehicle')
    },
    approveExpense(id, comment) {
      need('approval.decide')
      const e = get().db.expenses.find(x => x.id === id)
      if (!e || e.status !== 'verified') throw new RuleError('FLT-010', 'Only a verified expense can be approved')
      if (e.flags.includes('DUPLICATE')) throw new RuleError('BR-08', 'A duplicate cannot be approved')
      mutate((d, { audit }) => {
        const x = d.expenses.find(v => v.id === id)!; x.status = 'approved'; x.version += 1
        audit({ entity: 'Expense', entityId: x.id, entityLabel: x.expNo, action: 'approved', field: 'status', oldValue: 'verified', newValue: 'approved', reason: comment.trim() || undefined })
      })
      get().notify('success', 'Expense approved. It can now be posted to ERP.')
    },
    postExpense(id) {
      need('expense.post')
      const e0 = get().db.expenses.find(x => x.id === id)
      if (!e0 || e0.status !== 'approved') throw new RuleError('ERP-003', 'Only an approved expense can be posted to ERP')
      if (e0.erpStatus === 'posted') throw new RuleError('ERP-003', `Already posted as ${e0.erpDocNo}. Re-posting is blocked (idempotent), so no duplicate ERP document is created.`)
      const fail = get().sim.erpFail
      mutate((d, { id: nid, audit }) => {
        const x = d.expenses.find(v => v.id === id)!
        const key = `ERP-expense_posting-${x.expNo}`
        let ev = d.integrationEvents.find(v => v.idempotencyKey === key)
        if (!ev) { ev = { id: nid('INT'), system: 'ERP/Oracle', direction: 'out', entity: 'expense_posting', refId: x.expNo, ts: nowISO(), status: 'pending', attempts: 0, idempotencyKey: key, payload: `{"exp":"${x.expNo}","amount":${x.amount},"costCentre":"${x.costCentre}"}` }; d.integrationEvents.unshift(ev) }
        ev.attempts += 1; ev.lastAttemptAt = nowISO()
        if (fail) {
          const msg = 'ERP-503: Oracle posting service unavailable (simulated)'
          ev.status = 'failed'; ev.error = msg; ev.httpStatus = 503; x.erpStatus = 'failed'; x.erpError = msg
          audit({ entity: 'Expense', entityId: x.id, entityLabel: x.expNo, action: 'erp_posting_failed', field: 'ERP status', oldValue: 'not sent', newValue: 'failed', reason: msg })
        } else {
          const doc = `ERP-JV-${(d.counters.ERPJV = (d.counters.ERPJV ?? 350000) + 1)}`
          ev.status = 'success'; ev.error = undefined; ev.httpStatus = 201; x.erpStatus = 'posted'; x.erpDocNo = doc; x.erpError = undefined
          audit({ entity: 'Expense', entityId: x.id, entityLabel: x.expNo, action: 'erp_posted', field: 'ERP document', oldValue: '-', newValue: doc, reason: ev.attempts > 1 ? `Posted on attempt ${ev.attempts} (same idempotency key)` : undefined })
        }
      })
      const x = get().db.expenses.find(v => v.id === id)!
      if (fail) get().notify('error', `${x.expNo}: ${x.erpError}. It stays approved; use Retry posting.`)
      else get().notify('success', `${x.expNo} posted to ERP as ${x.erpDocNo}`)
    },
    cancelExpense(id, reason) {
      need('expense.amend')
      if (!reason.trim()) throw new RuleError('BR-09', 'A reason is required to cancel an expense. Records are never deleted.')
      const e = get().db.expenses.find(x => x.id === id)
      if (!e || ['cancelled', 'reversed', 'rejected'].includes(e.status)) throw new RuleError('BR-09', 'This expense is already closed')
      if (e.erpStatus === 'posted') throw new RuleError('BR-09', `${e.expNo} is posted to ERP (${e.erpDocNo}). It needs a controlled reversal, not a cancellation.`)
      mutate((d, { audit }) => {
        const x = d.expenses.find(v => v.id === id)!; const old = x.status; x.status = 'cancelled'; x.version += 1
        audit({ entity: 'Expense', entityId: x.id, entityLabel: x.expNo, action: 'cancelled', field: 'status', oldValue: old, newValue: 'cancelled', reason: reason.trim() })
      })
      get().notify('success', 'Expense cancelled. The record and its history are kept.')
    },
    clearDuplicate(id, reason) {
      need('expense.verify')
      if (!reason.trim()) throw new RuleError('BR-08', 'A reason is required to clear a duplicate flag')
      const e = get().db.expenses.find(x => x.id === id)
      if (!e || !e.flags.includes('DUPLICATE')) throw new RuleError('BR-08', 'This expense is not flagged as a duplicate')
      mutate((d, { audit }) => {
        const x = d.expenses.find(v => v.id === id)!; x.flags = x.flags.filter(f => f !== 'DUPLICATE'); x.duplicateOfId = undefined
        audit({ entity: 'Expense', entityId: x.id, entityLabel: x.expNo, action: 'duplicate_flag_cleared', field: 'flags', oldValue: 'DUPLICATE', newValue: '-', reason: reason.trim() })
      })
      get().notify('info', 'Duplicate flag cleared with a recorded reason')
    },

    // ---- Statutory documents: FLT-004 / FLT-005 ----
    uploadDoc(i) {
      need('doc.upload')
      const { db, user } = get()
      if (user.role === 'vendor') {
        const ok = i.ownerType === 'vehicle' ? db.vehicles.some(v => v.id === i.ownerId && v.vendorId === user.vendorId) : i.ownerType === 'driver' ? db.drivers.some(x => x.id === i.ownerId && x.vendorId === user.vendorId) : i.ownerId === user.vendorId
        if (!ok) throw new RuleError('SEC-001', 'A vendor can only upload documents for its own vehicles and drivers')
      }
      if (!i.number.trim()) throw new RuleError('FLT-004', 'Document number is required')
      if (!i.issueDate) throw new RuleError('FLT-004', 'Issue date is required')
      if (!i.fileName.trim()) throw new RuleError('FLT-004', 'Attach the document file')
      if (i.expiryDate && i.expiryDate <= i.issueDate) throw new RuleError('FLT-004', 'Expiry date must be after the issue date')
      const cur = db.docs.find(x => x.ownerType === i.ownerType && x.ownerId === i.ownerId && x.kind === i.kind)
      const curV = cur?.versions[cur.versions.length - 1]
      if (curV?.expiryDate && i.expiryDate && i.expiryDate < curV.expiryDate) throw new RuleError('FLT-004', `The new version expires (${i.expiryDate}) before the current one (${curV.expiryDate}). Upload the renewed document.`)
      const label = i.ownerType === 'vehicle' ? db.vehicles.find(v => v.id === i.ownerId)?.regNo : i.ownerType === 'driver' ? db.drivers.find(x => x.id === i.ownerId)?.name : db.vendors.find(x => x.id === i.ownerId)?.name
      if (!label) throw new RuleError('FLT-004', 'Select the owner')
      mutate((d, { user: u, id, audit }) => {
        let doc = d.docs.find(x => x.ownerType === i.ownerType && x.ownerId === i.ownerId && x.kind === i.kind)
        if (!doc) { doc = { id: id('DOC'), ownerType: i.ownerType, ownerId: i.ownerId, kind: i.kind, versions: [] }; d.docs.push(doc) }
        doc.versions.push({ version: doc.versions.length + 1, number: i.number.trim(), issueDate: i.issueDate, expiryDate: i.expiryDate, uploadedBy: u.name, uploadedAt: nowISO(), fileName: i.fileName.trim() })
        audit({ entity: 'Document', entityId: doc.id, entityLabel: `${label} · ${i.kind}`, action: curV ? 'new_version_uploaded' : 'uploaded', field: 'expiry', oldValue: curV?.expiryDate ?? '-', newValue: i.expiryDate ?? 'no expiry', reason: `v${doc.versions.length} · ${i.fileName.trim()}` })
      })
      get().notify('success', `${i.kind} for ${label} saved as a new version. Allocation checks use it immediately.`)
    },

    // ---- Maintenance and accidents: FLT-012 / FLT-013 ----
    addMaintenance(i) {
      need('maint.edit')
      const v = get().db.vehicles.find(x => x.id === i.vehicleId)
      if (!v) throw new RuleError('FLT-012', 'Select the vehicle')
      if (!i.description.trim() || !i.workshop.trim()) throw new RuleError('FLT-012', 'Workshop and work description are required')
      if (!(i.odometer > 0)) throw new RuleError('FLT-012', 'Odometer reading is required')
      if (i.labour + i.parts < 0 || !i.invoiceNo.trim()) throw new RuleError('FLT-012', 'Invoice number is required')
      mutate((d, { user, id, audit }) => {
        const mid = id('MNT')
        d.maintenance.push({ ...i, id: mid, createdBy: user.name })
        audit({ entity: 'Maintenance', entityId: mid, entityLabel: v.regNo, action: 'created', field: i.kind, newValue: `₹${i.labour + i.parts} · ${i.description.trim()}`, reason: i.attachments.length ? `Attachments: ${i.attachments.join(', ')}` : undefined })
      })
      get().notify('success', `Maintenance record saved to ${v.regNo} history`)
    },
    addAccident(i) {
      need('maint.edit')
      const v = get().db.vehicles.find(x => x.id === i.vehicleId)
      if (!v) throw new RuleError('FLT-013', 'Select the vehicle')
      if (!i.location.trim() || !i.description.trim()) throw new RuleError('FLT-013', 'Location and description are required')
      mutate((d, { id, audit }) => {
        const aid = id('ACC')
        d.accidents.push({ ...i, id: aid, status: 'open' })
        audit({ entity: 'Accident', entityId: aid, entityLabel: v.regNo, action: 'created', field: i.severity, newValue: `${i.type} · est. ₹${i.estimate}`, reason: `Photos: ${i.photos.length}, invoices: ${i.invoices.length}` })
      })
      get().notify('success', `Incident recorded against ${v.regNo}`)
    },

    // ---- Tyres: FLT-014 / FLT-015 / BR-11 ----
    registerTyre(i) {
      need('tyre.edit')
      if (!i.tyreNo.trim()) throw new RuleError('BR-11', 'Tyre number is required')
      if (isTyreNoTaken(get().db.tyres, i.tyreNo)) throw new RuleError('BR-11', `Tyre number ${i.tyreNo.trim().toUpperCase()} already exists. Tyre numbers are unique.`)
      if (!(i.cost > 0) || !i.brand.trim() || !i.size.trim() || !i.purchaseDate) throw new RuleError('FLT-014', 'Brand, size, purchase date and cost are required')
      mutate((d, { user, id, audit }) => {
        const tid = `TY-${d.tyres.length + 1}`
        d.tyres.push({ id: tid, tyreNo: i.tyreNo.trim().toUpperCase(), brand: i.brand.trim(), size: i.size.trim(), purchaseDate: i.purchaseDate, cost: i.cost, status: 'in_store', kmRunPrior: 0, treadMm: 16,
          history: [{ id: id('TEV'), date: today(), type: 'purchase', note: `Registered, purchased ${i.purchaseDate}`, by: user.name }] })
        audit({ entity: 'Tyre', entityId: tid, entityLabel: i.tyreNo.trim().toUpperCase(), action: 'registered', field: 'cost', newValue: `₹${i.cost}` })
      })
      get().notify('success', `Tyre ${i.tyreNo.trim().toUpperCase()} registered in store`)
    },
    fitTyre(tyreId, vehicleId, position) {
      need('tyre.edit')
      const { db } = get()
      const tyre = db.tyres.find(x => x.id === tyreId), v = db.vehicles.find(x => x.id === vehicleId)
      if (!tyre || !v) throw new RuleError('BR-11', 'Select the tyre and the vehicle')
      const blocks = validateTyreFit(db.tyres, v, tyre, position)
      if (blocks.length) throw new RuleError('BR-11', blocks.map(b => b.message).join(' · '))
      mutate((d, { user, id, audit }) => {
        const t = d.tyres.find(x => x.id === tyreId)!
        t.status = 'fitted'; t.vehicleId = v.id; t.position = position; t.fitOdometer = v.odometer
        t.history.push({ id: id('TEV'), date: today(), type: 'fit', vehicleId: v.id, position, odometer: v.odometer, note: `Fitted at ${position}`, by: user.name })
        audit({ entity: 'Tyre', entityId: t.id, entityLabel: t.tyreNo, action: 'fitted', field: 'position', oldValue: 'store', newValue: `${v.regNo} · ${position}` })
      })
      get().notify('success', `Fitted at ${position} on ${v.regNo}`)
    },
    moveTyre(tyreId, vehicleId, position, reason) {
      need('tyre.edit')
      const { db } = get()
      const tyre = db.tyres.find(x => x.id === tyreId), v = db.vehicles.find(x => x.id === vehicleId)
      if (!tyre || !v) throw new RuleError('BR-11', 'Select the tyre and the target vehicle')
      if (tyre.status !== 'fitted') throw new RuleError('BR-11', 'Only a fitted tyre can be moved')
      if (!reason.trim()) throw new RuleError('FLT-015', 'A reason is required to move a tyre')
      const blocks = validateTyreFit(db.tyres.filter(x => x.id !== tyre.id), v, { ...tyre, status: 'in_store' }, position)
      if (blocks.length) throw new RuleError('BR-11', blocks.map(b => b.message).join(' · '))
      const oldV = db.vehicles.find(x => x.id === tyre.vehicleId)!
      mutate((d, { user, id, audit }) => {
        const t = d.tyres.find(x => x.id === tyreId)!
        const ran = Math.max(0, oldV.odometer - (t.fitOdometer ?? oldV.odometer))
        const from = `${oldV.regNo} · ${t.position}`
        t.kmRunPrior += ran; t.vehicleId = v.id; t.position = position; t.fitOdometer = v.odometer
        t.history.push({ id: id('TEV'), date: today(), type: oldV.id === v.id ? 'rotate' : 'move', vehicleId: v.id, position, odometer: v.odometer, note: `Moved from ${from} (ran ${ran} km there): ${reason.trim()}`, by: user.name })
        audit({ entity: 'Tyre', entityId: t.id, entityLabel: t.tyreNo, action: 'moved', field: 'position', oldValue: from, newValue: `${v.regNo} · ${position}`, reason: reason.trim() })
      })
      get().notify('success', `Moved to ${position} on ${v.regNo}. History keeps both positions.`)
    },
    removeTyre(tyreId, destination, note) {
      need('tyre.edit')
      const tyre = get().db.tyres.find(x => x.id === tyreId)
      if (!tyre || tyre.status !== 'fitted') throw new RuleError('BR-11', 'Only a fitted tyre can be removed')
      if (!note.trim()) throw new RuleError('FLT-015', 'A note is required when removing a tyre')
      const oldV = get().db.vehicles.find(x => x.id === tyre.vehicleId)!
      mutate((d, { user, id, audit }) => {
        const t = d.tyres.find(x => x.id === tyreId)!
        const ran = Math.max(0, oldV.odometer - (t.fitOdometer ?? oldV.odometer))
        const from = `${oldV.regNo} · ${t.position}`
        t.kmRunPrior += ran
        t.history.push({ id: id('TEV'), date: today(), type: destination === 'scrapped' ? 'scrap' : destination === 'retreading' ? 'retread' : 'remove', vehicleId: oldV.id, position: t.position, odometer: oldV.odometer, note: `Removed from ${from} (ran ${ran} km): ${note.trim()}`, by: user.name })
        t.status = destination; t.vehicleId = undefined; t.position = undefined; t.fitOdometer = undefined
        audit({ entity: 'Tyre', entityId: t.id, entityLabel: t.tyreNo, action: 'removed', field: 'status', oldValue: `fitted ${from}`, newValue: destination, reason: note.trim() })
      })
      get().notify('success', `Tyre removed (${destination.replace('_', ' ')}); its history is kept`)
    },

    // ---- Workshop job cards: WS-001..003 ----
    createJobCard(i) {
      need('jobcard.edit')
      const v = get().db.vehicles.find(x => x.id === i.vehicleId)
      if (!v) throw new RuleError('WS-001', 'Select the vehicle')
      if (v.ownership !== 'own') throw new RuleError('WS-001', 'Workshop job cards are for own vehicles only. Hired vehicles are repaired by the vendor.')
      if (!i.complaint.trim() || !i.technician.trim()) throw new RuleError('WS-001', 'Complaint and technician are required')
      if (!(i.odometer > 0)) throw new RuleError('WS-001', 'Odometer reading is required')
      let jid = ''
      mutate((d, { user, id, audit }) => {
        jid = id('JC')
        const n = (d.counters.JCNO = (d.counters.JCNO ?? 412) + 1)
        const jcNo = `JC-${String(n).padStart(4, '0')}`
        d.jobCards.push({ id: jid, jcNo, vehicleId: v.id, complaint: i.complaint.trim(), inspection: i.inspection.trim(), odometer: i.odometer, openedAt: nowISO(), technician: i.technician.trim(), status: 'open', expectedAt: i.expectedAt.length === 16 ? `${i.expectedAt}:00` : i.expectedAt, estimate: i.estimate, labour: [], parts: [] })
        const T = today(), vd = d.vehicleDay.find(x => x.vehicleId === v.id && x.date === T)
        const note = `${jcNo} open: ${i.complaint.trim()}`
        if (vd) { vd.status = 'maintenance'; vd.note = note; vd.markedBy = user.name } else { const k = id('VDS'); d.vehicleDay.push({ id: k, vehicleId: v.id, date: T, status: 'maintenance', markedBy: user.name, note }) }
        audit({ entity: 'JobCard', entityId: jid, entityLabel: jcNo, action: 'opened', field: 'vehicle', newValue: `${v.regNo} · ${i.complaint.trim()}` })
      })
      get().notify('success', 'Job card opened. The vehicle is now unavailable for allocation.')
      return jid
    },
    submitEstimate(jcId) {
      need('jobcard.edit')
      const { db, settings } = get()
      const jc = db.jobCards.find(x => x.id === jcId)
      if (!jc || jc.status !== 'open') throw new RuleError('WS-003', 'Only an open job card can submit an estimate')
      if (!(jc.estimate > 0)) throw new RuleError('WS-003', 'Enter the estimate first')
      const needs = jc.estimate > settings.jobCardApprovalLimit
      mutate((d, { user, id, audit }) => {
        const x = d.jobCards.find(v => v.id === jcId)!
        if (needs) {
          const apr = id('APR'); x.approvalId = apr; x.status = 'estimate_pending'
          d.approvals.unshift({ id: apr, type: 'job_card_estimate', refId: x.id, refLabel: `${x.jcNo} estimate`, requestedBy: user.name, requestedAt: nowISO(), reason: x.complaint, details: { 'Job card': x.jcNo, Vehicle: db.vehicles.find(v => v.id === x.vehicleId)?.regNo ?? '-', Estimate: x.estimate, Limit: settings.jobCardApprovalLimit }, approverRole: 'approver', status: 'pending', history: [{ at: nowISO(), by: user.name, role: user.role, action: 'submitted', comment: x.complaint }], amount: x.estimate })
        } else x.status = 'wip'
        audit({ entity: 'JobCard', entityId: x.id, entityLabel: x.jcNo, action: needs ? 'estimate_sent_for_approval' : 'work_started', field: 'status', oldValue: 'open', newValue: x.status })
      })
      get().notify('success', needs ? `Estimate ₹${jc.estimate} is over the ₹${settings.jobCardApprovalLimit} limit: sent for approval` : 'Estimate within limit. Work can start.')
    },
    addLabour(jcId, op, hrs, rate) {
      need('jobcard.edit')
      const jc = get().db.jobCards.find(x => x.id === jcId)
      if (!jc || jc.status !== 'wip') throw new RuleError('WS-002', 'Labour can be added while the job card is in progress')
      if (!op.trim() || !(hrs > 0) || !(rate > 0)) throw new RuleError('WS-002', 'Operation, hours and rate are required')
      mutate((d, { id, audit }) => {
        const x = d.jobCards.find(v => v.id === jcId)!
        x.labour.push({ id: id('LB'), op: op.trim(), hrs, rate })
        audit({ entity: 'JobCard', entityId: x.id, entityLabel: x.jcNo, action: 'labour_added', field: 'labour', newValue: `${op.trim()} · ${hrs} h × ₹${rate}` })
      })
    },
    issuePart(jcId, itemId, qty) {
      need('jobcard.edit')
      const { db } = get()
      const jc = db.jobCards.find(x => x.id === jcId), item = db.items.find(x => x.id === itemId)
      if (!jc || jc.status !== 'wip') throw new RuleError('WS-002', 'Parts can be issued while the job card is in progress')
      if (!item) throw new RuleError('WS-002', 'Select the item')
      if (!Number.isInteger(qty) || qty <= 0) throw new RuleError('INV-002', 'Quantity must be a positive whole number')
      const onHand = stockOf(db, itemId)
      if (qty > onHand) throw new RuleError('INV-002', `Only ${onHand} ${item.uom} of ${item.name} in stock`)
      mutate((d, { user, id, audit }) => {
        const x = d.jobCards.find(v => v.id === jcId)!
        const tid = id('STK')
        d.stock.push({ id: tid, itemId, type: 'issue', qty, rate: item.rate, date: today(), ref: x.jcNo, jobCardId: x.id, vehicleId: x.vehicleId, by: user.name, status: 'posted' })
        x.parts.push({ id: id('JP'), itemId, qty, rate: item.rate, txnId: tid })
        audit({ entity: 'JobCard', entityId: x.id, entityLabel: x.jcNo, action: 'part_issued', field: item.name, oldValue: `${onHand}`, newValue: `${onHand - qty} on hand (issued ${qty})` })
      })
    },
    returnPart(jcId, partId, qty) {
      need('jobcard.edit')
      const jc = get().db.jobCards.find(x => x.id === jcId)
      const part = jc?.parts.find(x => x.id === partId)
      if (!jc || !part || jc.status !== 'wip') throw new RuleError('WS-002', 'Parts can be returned while the job card is in progress')
      if (!Number.isInteger(qty) || qty <= 0 || qty > part.qty) throw new RuleError('INV-002', `Return between 1 and ${part.qty}`)
      mutate((d, { user, id, audit }) => {
        const x = d.jobCards.find(v => v.id === jcId)!, p = x.parts.find(v => v.id === partId)!
        d.stock.push({ id: id('STK'), itemId: p.itemId, type: 'return', qty, rate: p.rate, date: today(), ref: x.jcNo, jobCardId: x.id, vehicleId: x.vehicleId, by: user.name, status: 'posted' })
        p.qty -= qty
        if (p.qty === 0) x.parts = x.parts.filter(v => v.id !== partId)
        audit({ entity: 'JobCard', entityId: x.id, entityLabel: x.jcNo, action: 'part_returned', field: d.items.find(i => i.id === p.itemId)?.name, newValue: `returned ${qty}` })
      })
    },
    toQc(jcId) {
      need('jobcard.edit')
      const jc = get().db.jobCards.find(x => x.id === jcId)
      if (!jc || jc.status !== 'wip') throw new RuleError('WS-003', 'Only a job card in progress can go to quality check')
      if (!jc.labour.length && !jc.parts.length) throw new RuleError('WS-003', 'Record labour or parts before quality check')
      mutate((d, { audit }) => { const x = d.jobCards.find(v => v.id === jcId)!; x.status = 'qc'; audit({ entity: 'JobCard', entityId: x.id, entityLabel: x.jcNo, action: 'sent_to_qc', field: 'status', oldValue: 'wip', newValue: 'qc' }) })
    },
    closeJobCard(jcId) {
      need('jobcard.edit')
      const jc = get().db.jobCards.find(x => x.id === jcId)
      if (!jc || jc.status !== 'qc') throw new RuleError('WS-003', 'Quality check must pass before the vehicle is released and the job card closed')
      mutate((d, { user, id, audit }) => {
        const x = d.jobCards.find(v => v.id === jcId)!
        const labour = x.labour.reduce((s, l) => s + l.hrs * l.rate, 0), parts = x.parts.reduce((s, p) => s + p.qty * p.rate, 0)
        const downtime = Math.max(1, Math.round(((new Date(nowISO()).getTime() - new Date(x.openedAt).getTime()) / 3600000) * 10) / 10)
        const mid = id('MNT')
        d.maintenance.push({ id: mid, vehicleId: x.vehicleId, kind: 'repair', date: today(), odometer: x.odometer, workshop: 'SFPL Workshop', description: `${x.complaint} (${x.labour.map(l => l.op).join(', ') || 'parts only'})`, labour, parts, downtimeHrs: downtime, invoiceNo: x.jcNo, attachments: ['jobcard.pdf'], createdBy: user.name })
        x.status = 'closed'; x.closedAt = nowISO(); x.maintenanceId = mid
        const T = today(), vd = d.vehicleDay.find(v => v.vehicleId === x.vehicleId && v.date === T)
        if (vd && vd.status === 'maintenance') { vd.status = 'available'; vd.note = `Released after ${x.jcNo}` }
        audit({ entity: 'JobCard', entityId: x.id, entityLabel: x.jcNo, action: 'closed', field: 'cost', newValue: `labour ₹${labour} + parts ₹${parts} = ₹${labour + parts} (estimate ₹${x.estimate})` })
      })
      get().notify('success', 'Job card closed. A maintenance record was added to the vehicle history and the vehicle is released.')
    },

    // ---- Inventory adjustment and clearance: INV-004 / INV-005 / BR-12 ----
    adjustStock(i) { stockRequest('adjustment', i) },
    clearStock(i) { stockRequest('clearance', i) },

    // ---- BR-09: no hard deletes ----
    importDc(dcId) {
      need('trip.create')
      const cur = get().db
      const dc = dcId ? cur.erpDcs.find(x => x.id === dcId) : cur.erpDcs.find(x => x.status === 'new')
      if (!dc) throw new RuleError('ERP-002', 'No new delivery notes in the ERP inbox')
      if (dc.status === 'imported' || cur.trips.some(t => t.dcNo === dc.dcNo && t.status !== 'cancelled'))
        throw new RuleError('ERP-002', `DC ${dc.dcNo} is already imported. Duplicate import blocked.`)
      let newId = ''
      mutate((d, { user, id, audit }) => {
        const x = d.erpDcs.find(v => v.id === dc.id)!
        x.status = 'imported'
        newId = id('TRIP')
        const stops: Stop[] = x.lines.map(l => ({ id: id('STP'), seq: l.seq, originalSeq: l.seq, dcLine: l.line, customer: l.customer, city: l.city, address: l.address, lat: l.lat, lng: l.lng, qty: l.qty, status: 'pending' }))
        d.trips.push({
          id: newId, tripNo: newId.replace('TRIP', 'TR'), dcNo: x.dcNo, origin: 'erp', bu: x.bu, branch: x.branch, plantCode: x.plantCode, plantName: x.plantName,
          destinationSummary: x.lines.map(l => l.city).join(' → '), loadT: x.loadT, material: x.material, plannedStart: x.plannedStart,
          plannedEnd: addHours(x.plannedStart, Math.max(6, x.plannedKm / 40 + 2)), vehicleType: x.vehicleType, ownership: x.ownership,
          status: 'planned', sheetStatus: 'open', stops, milestones: [], plannedKm: x.plannedKm, targetKm: x.plannedKm + 20, approvedExtraKm: 0,
          erpStatus: 'not_sent', exceptions: [], seqRevisions: [], amendments: [], createdBy: user.name, createdAt: nowISO(), version: 1,
        })
        d.integrationEvents.unshift({ id: id('INT'), system: 'ERP/Oracle', direction: 'in', entity: 'delivery_note', refId: x.dcNo, ts: nowISO(), status: 'success', attempts: 1, idempotencyKey: `ERP-delivery_note-${x.dcNo}`, payload: `{"dc":"${x.dcNo}","lines":${x.lines.length}}`, httpStatus: 200, lastAttemptAt: nowISO() })
        audit({ entity: 'Trip', entityId: newId, entityLabel: newId.replace('TRIP', 'TR'), action: 'imported_from_erp', field: 'DC', newValue: `${x.dcNo} · ${x.lines.length} unloading points`, reason: 'Simulated ERP delivery note' })
      })
      get().notify('success', `Imported ${dc.dcNo} with ${dc.lines.length} unloading points (simulated ERP)`)
      return get().db.trips.find(t => t.id === newId)!
    },

    submitSheet(tripId) {
      need('trip.submit')
      const t = get().db.trips.find(x => x.id === tripId)
      if (!t || t.status !== 'closed' || t.sheetStatus !== 'open') throw new RuleError('TRP-014', 'Only a closed trip with an open sheet can be submitted')
      mutate((d, { audit }) => {
        const x = d.trips.find(v => v.id === tripId)!
        x.sheetStatus = 'submitted'; x.version += 1
        audit({ entity: 'Trip', entityId: x.id, entityLabel: x.tripNo, action: 'sheet_submitted', field: 'Sheet status', oldValue: 'open', newValue: 'submitted' })
      })
      get().notify('success', 'Trip sheet submitted. Further edits now need approval.')
    },

    recordClosureException(tripId, reason) {
      need('approval.decide')   // only an approver can approve an exception; others use requestClosureException
      if (!reason.trim()) throw new RuleError('BR-07', 'A reason is required to record an exception')
      mutate((d, { user, id, audit }) => {
        const x = d.trips.find(v => v.id === tripId)!
        x.exceptions.push({ id: id('EXC'), kind: 'closure', reason: reason.trim(), by: user.name, at: nowISO(), approvedBy: user.name, detail: 'Approved exception to BR-07 mandatory closure milestones' })
        audit({ entity: 'Trip', entityId: x.id, entityLabel: x.tripNo, action: 'closure_exception_recorded', reason: reason.trim() })
      })
      get().notify('info', 'Closure exception recorded. The driver can now close with the missing items flagged.')
    },

    // ---- KM extension: TRP-017, BR-06 ----
    requestKmExtension(tripId, extraKm, reason, support) {
      need('trip.edit')
      if (!Number.isFinite(extraKm) || extraKm <= 0) throw new RuleError('TRP-017', 'Enter the additional kilometres requested')
      if (!reason.trim()) throw new RuleError('TRP-017', 'A reason is required for a KM extension request')
      const { db } = get()
      const t = db.trips.find(x => x.id === tripId)
      if (!t) throw new RuleError('TRP-017', 'Trip not found')
      if (db.approvals.some(a => a.refId === tripId && a.type === 'km_extension' && a.status === 'pending')) throw new RuleError('TRP-017', 'A KM extension request is already pending for this trip')
      const k = kmStatus(t, false)
      mutate((d, { user, id, audit }) => {
        const apr: Approval = {
          id: id('APR'), type: 'km_extension', refId: t.id, refLabel: t.tripNo, requestedBy: user.name, requestedAt: nowISO(), reason: reason.trim(),
          details: { 'Current target KM': t.targetKm + t.approvedExtraKm, 'Requested additional KM': extraKm, 'Actual KM': k.actual ?? '-', Vehicle: db.vehicles.find(v => v.id === t.vehicleId)?.regNo ?? '-', 'Supporting details': support.trim() || '-' },
          approverRole: 'approver', status: 'pending', history: [{ at: nowISO(), by: user.name, role: user.role, action: 'submitted', comment: reason.trim() }],
        }
        d.approvals.unshift(apr)
        audit({ entity: 'Trip', entityId: t.id, entityLabel: t.tripNo, action: 'km_extension_requested', field: 'Target KM', oldValue: String(t.targetKm + t.approvedExtraKm), newValue: `+${extraKm} requested`, reason: reason.trim() })
      })
      get().notify('success', 'KM extension sent to the Transport Manager for approval')
    },

    // ---- Controlled reversal of a POSTED trip sheet: BR-05 ----
    requestReversal(tripId, reason) {
      need('trip.edit')
      if (!reason.trim()) throw new RuleError('BR-05', 'A reason is required for a reversal')
      const t = get().db.trips.find(x => x.id === tripId)
      if (!t || t.sheetStatus !== 'posted') throw new RuleError('BR-05', 'Only a posted trip sheet needs a reversal')
      mutate((d, { user, id, audit }) => {
        const x = d.trips.find(v => v.id === tripId)!
        const apr = id('APR'), am = id('AMD')
        d.approvals.unshift({
          id: apr, type: 'trip_edit', refId: x.id, refLabel: x.tripNo, requestedBy: user.name, requestedAt: nowISO(), reason: reason.trim(),
          details: { Action: 'Reversal of posted trip sheet', 'ERP reference': x.erpTripRef ?? '-' }, approverRole: 'approver', status: 'pending',
          history: [{ at: nowISO(), by: user.name, role: user.role, action: 'submitted', comment: reason.trim() }],
        })
        x.amendments.push({ id: am, at: nowISO(), by: user.name, reason: reason.trim(), approvalId: apr, status: 'pending', changes: [
          { field: 'sheetStatus', label: 'Sheet status', oldValue: 'posted', newValue: 'approved (ERP posting reversed)', raw: 'approved' },
          { field: 'erpStatus', label: 'ERP status', oldValue: 'posted', newValue: 'not sent (reversal)', raw: 'not_sent' },
        ] })
        audit({ entity: 'Trip', entityId: x.id, entityLabel: x.tripNo, action: 'reversal_requested', field: 'Sheet status', oldValue: 'posted', newValue: 'reversal requested', reason: reason.trim() })
      })
      get().notify('info', 'Reversal sent for approval. The posted sheet stays locked until it is approved.')
    },

    // ---- Attendance: TRP-005 / TRP-006 ----
    markAttendance(driverId, status, reason) {
      need('attendance.mark')
      if (!reason.trim()) throw new RuleError('TRP-005', 'A reason is required when the office marks attendance')
      const T = today(), db = get().db
      const drv = db.drivers.find(x => x.id === driverId)
      if (!drv) throw new RuleError('TRP-005', 'Driver not found')
      if (db.attendance.some(a => a.driverId === driverId && a.date === T)) throw new RuleError('TRP-005', 'Attendance is already marked for today. Use Correct instead.')
      mutate((d, { user, id, audit }) => {
        const rec = id('ATT')
        d.attendance.push({ id: rec, driverId, date: T, status, branch: drv.branch, source: 'office', markedBy: user.name, eventTime: nowISO(), syncTime: nowISO(), corrections: [] })
        audit({ entity: 'Attendance', entityId: rec, entityLabel: drv.name, action: 'marked_by_office', field: 'status', oldValue: 'not marked', newValue: status, reason: reason.trim() })
      })
      get().notify('success', `Attendance marked ${status.replace('_', ' ')} for ${drv.name}`)
    },
    correctAttendance(attId, status, reason) {
      need('attendance.mark')
      if (!reason.trim()) throw new RuleError('TRP-005', 'A reason is required for an attendance correction')
      const a0 = get().db.attendance.find(x => x.id === attId)
      if (!a0) throw new RuleError('TRP-005', 'Attendance record not found')
      if (a0.status === status) throw new RuleError('TRP-005', 'Status is unchanged')
      mutate((d, { user, audit }) => {
        const a = d.attendance.find(x => x.id === attId)!
        const drv = d.drivers.find(x => x.id === a.driverId)!
        a.corrections.push({ at: nowISO(), by: user.name, from: a.status, to: status, reason: reason.trim() })
        audit({ entity: 'Attendance', entityId: a.id, entityLabel: drv.name, action: 'corrected', field: 'status', oldValue: a.status, newValue: status, reason: reason.trim() })
        a.status = status
      })
      get().notify('success', 'Attendance corrected and recorded in the audit trail')
    },

    // ---- Driver phone ----
    driverLogin(empNo, pin) {
      const d = get().db.drivers.find(x => x.empNo.toLowerCase() === empNo.trim().toLowerCase())
      if (!d || d.pin !== pin) throw new RuleError('TRP-004', 'Invalid employee ID or PIN')
      if (d.status !== 'active') throw new RuleError('TRP-004', 'This driver account is deactivated. Contact the office.')
      const { phone, db } = get()
      set({ phone: { ...phone, driverId: d.id, snapshot: phone.online ? undefined : structuredClone(db.trips.filter(t => t.driverId === d.id)) } })
    },
    driverLogout() {
      if (HOSTED) void api('POST', '/api/auth/logout', { kind: 'driver' }).catch(() => undefined)
      set({ phone: { ...get().phone, driverId: null } })
    },
    driverSignedIn(driverId) {
      const { phone, db } = get()
      set({ phone: { ...phone, driverId, snapshot: phone.online ? undefined : structuredClone(db.trips.filter(t => t.driverId === driverId)) } })
    },
    setOnline(on) {
      const { phone: ph, db: cur } = get()
      set({ phone: { ...ph, online: on, snapshot: on ? undefined : structuredClone(cur.trips.filter(t => t.driverId === ph.driverId)) } })
      get().notify('info', on ? 'Back online. Syncing queued events…' : 'Device is now offline. Actions will be queued.')
      if (on) get().syncNow()
    },

    driverStartTrip(tripId, openingKm) {
      const t = driverTrip(tripId)
      if (t.status !== 'allocated') throw new RuleError('TRP-010', `${t.tripNo} is ${t.status.replace('_', ' ')}; only an allocated trip can be started`)
      const v = get().db.vehicles.find(x => x.id === t.vehicleId)!
      if (!(openingKm > 0)) throw new RuleError('TRP-010', 'Enter the opening odometer reading')
      if (openingKm < v.odometer) throw new RuleError('TRP-016', `Opening reading ${openingKm} is below the vehicle's last recorded odometer ${v.odometer}`)
      const site = get().db.branches.find(b => b.code === t.branch)!
      enqueue('trip_start', tripId, `Trip started @ ${openingKm} km`, { tripId, openingKm, gps: `${site.lat.toFixed(4)},${site.lng.toFixed(4)}` }, `trip_start:${tripId}`)
    },
    driverDeliverStop(tripId, stopId, km, photo, noPhotoReason) {
      const t = driverTrip(tripId)
      const stop = t.stops.find(s => s.id === stopId)
      if (!stop) throw new RuleError('TRP-012', 'Stop not found')
      const next = nextStop(t)
      if (!next || next.id !== stopId) throw new RuleError('TRP-012', `Stops must be delivered in the DC sequence. Next stop: ${next?.city ?? 'none'}`)
      if (!photo && !noPhotoReason?.trim()) throw new RuleError('TRP-012', 'Capture the delivery proof photo, or state why it cannot be captured')
      if (!(km >= lastReading(t))) throw new RuleError('TRP-016', `Odometer ${km || '?'} must not be below the last reading ${lastReading(t)}`)
      enqueue('stop_delivery', tripId, `Delivered ${stop.city} @ ${km} km${photo ? '' : ' (no photo)'}`, { tripId, stopId, km, photo, noPhotoReason: noPhotoReason?.trim() ?? '', gps: `${stop.lat.toFixed(4)},${stop.lng.toFixed(4)}`, seqSig: stopSig(t) }, `stop_delivery:${tripId}:${stopId}`)
    },
    driverCloseTrip(tripId, closingKm) {
      const t = driverTrip(tripId)
      const blocks = closureIssues(t, closingKm, get().db.expenses, t.exceptions.some(x => x.kind === 'closure'), get().settings.requireLoadingMilestones).filter(i => i.effective === 'block')
      if (blocks.length) throw new RuleError('BR-07', `${blocks.map(b => b.message).join(' · ')}. If this cannot be fixed, ask the office to record an approved exception.`)
      const site = get().db.branches.find(b => b.code === t.branch)!
      enqueue('trip_close', tripId, `Trip closed @ ${closingKm} km`, { tripId, closingKm, gps: `${site.lat.toFixed(4)},${site.lng.toFixed(4)}` }, `trip_close:${tripId}`)
    },
    driverMarkAttendance(lat, lng) {
      const { phone, db } = get()
      if (!phone.driverId) throw new RuleError('TRP-004', 'Sign in first')
      if (db.attendance.some(a => a.driverId === phone.driverId && a.date === today())) throw new RuleError('TRP-005', 'Attendance is already marked for today')
      enqueue('attendance', undefined, 'Attendance check-in', { lat, lng }, `attendance:${phone.driverId}:${today()}`)
    },
    driverTryReorder(tripId) {
      const { phone, db } = get()
      const drv = db.drivers.find(x => x.id === phone.driverId)
      const t = db.trips.find(x => x.id === tripId)
      if (!drv || !t) return
      // BR-13: the blocked attempt is itself attributable and audited
      const draft = structuredClone(db)
      draft.counters.AUD = (draft.counters.AUD ?? 0) + 1
      draft.audit.unshift({ id: `AUD-${String(draft.counters.AUD).padStart(4, '0')}`, ts: nowISO(), entity: 'Trip', entityId: t.id, entityLabel: t.tripNo, action: 'blocked_stop_resequence_attempt', field: 'stop sequence', user: drv.name, role: 'driver', device: `DEV-${drv.id}`, reason: 'BR-04: drivers cannot change the DC stop sequence' })
      set({ db: draft })
      assertCanChangeSequence({ kind: 'driver', driverId: drv.id, name: drv.name })
    },

    // ---- Offline sync (TRP-019 / TRP-020 / BR-14) ----
    syncNow() {
      const { db, phone, settings } = get()
      if (!phone.driverId) return
      if (!phone.online) { get().notify('warn', 'Device is offline. Nothing can sync yet.'); return }
      const driver = db.drivers.find(d => d.id === phone.driverId)!
      const draft = structuredClone(db)
      const mine = draft.offlineEvents.filter(e => e.driverId === driver.id && (e.status === 'pending' || e.status === 'failed') && !e.resolution)
      if (!mine.length) return
      const serverKeys = new Set(draft.offlineEvents.filter(e => e.status === 'synced').map(e => e.idempotencyKey))
      const syncTime = nowISO()
      const res = applySync(mine, serverKeys, syncTime, {
        failAfter: phone.armedLoss ? 1 : undefined,
        conflictFor: e => conflictOf(draft, e),
        apply: e => { applyEventToDb(draft, settings, e, syncTime, false, driver.name) },
      })
      const byId = new Map(res.events.map(e => [e.id, e]))
      draft.offlineEvents = draft.offlineEvents.map(e => byId.get(e.id) ?? e)
      const aud = (e: OfflineEvent, action: string, reason?: string) => {
        draft.counters.AUD = (draft.counters.AUD ?? 0) + 1
        const trip = draft.trips.find(t => t.id === e.tripId)
        draft.audit.unshift({ id: `AUD-${String(draft.counters.AUD).padStart(4, '0')}`, ts: syncTime, entity: trip ? 'Trip' : 'Attendance', entityId: e.tripId ?? driver.id, entityLabel: trip?.tripNo ?? driver.name, action, field: e.kind, newValue: e.summary, user: driver.name, role: 'driver', device: e.deviceId, reason })
      }
      res.events.forEach(e => {
        if (e.status === 'synced' && mine.some(m => m.id === e.id)) aud(e, 'synced_from_device', `event ${fmtDateTime(e.eventTime)} · synced ${fmtDateTime(syncTime)}`)
        if (e.status === 'duplicate_suppressed' && mine.some(m => m.id === e.id)) aud(e, 'duplicate_suppressed', `idempotency key ${e.idempotencyKey} already applied`)
        if (e.status === 'conflict' && mine.some(m => m.id === e.id)) aud(e, 'sync_conflict', e.error)
      })
      set({ db: draft, phone: { ...phone, armedLoss: false } })
      const n = (s: string) => res.events.filter(e => mine.some(m => m.id === e.id) && e.status === s).length
      if (phone.armedLoss && n('failed')) get().notify('error', `Network lost mid-sync: ${n('synced')} synced, ${n('failed')} failed. Failed events stay on the device and retry.`)
      else if (n('conflict')) get().notify('warn', `${n('synced')} synced, ${n('conflict')} in conflict: sent to the office exception queue`)
      else if (n('failed')) get().notify('error', `${n('failed')} event(s) rejected: ${res.events.find(e => e.status === 'failed')?.error}`)
      else get().notify('success', `${n('synced')} event(s) synced${n('duplicate_suppressed') ? `, ${n('duplicate_suppressed')} duplicate suppressed` : ''}`)
    },
    armMidSyncLoss() {
      set({ phone: { ...get().phone, armedLoss: true } })
      get().notify('info', 'Armed: the network will drop after the first event of the next sync (needs 2 or more queued events).')
    },
    forceConflict() {
      const { phone, db } = get()
      if (!phone.driverId) throw new RuleError('TRP-020', 'Sign in to the driver app first')
      const trip = db.trips.find(t => t.driverId === phone.driverId && (t.status === 'started' || t.status === 'in_transit') && t.stops.filter(s => s.status !== 'delivered').length >= 2)
      if (!trip) throw new RuleError('TRP-020', 'Needs a started trip with at least two undelivered stops for the signed-in driver')
      mutate((d, { id, audit }) => {
        const t = d.trips.find(x => x.id === trip.id)!
        const pend = t.stops.filter(s => s.status !== 'delivered')
        const orig = t.stops.map(s => s.id)
        ;[pend[0].seq, pend[1].seq] = [pend[1].seq, pend[0].seq]
        t.stops.sort((a, b) => a.seq - b.seq); t.version += 1
        t.seqRevisions.push({ id: id('REV'), requestedBy: 'Office (simulated)', at: nowISO(), reason: 'Simulated: office re-sequenced while the driver was offline', originalOrder: orig, revisedOrder: t.stops.map(s => s.id), approvalId: '-', status: 'approved' })
        audit({ entity: 'Trip', entityId: t.id, entityLabel: t.tripNo, action: 'stop_sequence_changed', field: 'stop sequence', oldValue: `${pend[1].city} → ${pend[0].city}`, newValue: `${pend[0].city} → ${pend[1].city}`, reason: 'Simulated office re-sequence (scenario control)' })
      })
      get().notify('warn', 'Office re-sequenced the next two stops. Any offline delivery of the old next stop will now conflict.')
    },
    retryDuplicate() {
      const { phone, db } = get()
      if (!phone.driverId) throw new RuleError('TRP-020', 'Sign in to the driver app first')
      const last = db.offlineEvents.filter(e => e.driverId === phone.driverId && e.status === 'synced').sort((a, b) => (b.syncTime ?? '').localeCompare(a.syncTime ?? '') || b.id.localeCompare(a.id))[0]
      if (!last) throw new RuleError('TRP-020', 'No synced event to re-send yet. Perform an action first.')
      mutate((d, { id }) => { d.offlineEvents.push({ ...last, id: id('EVT'), status: 'pending', attempts: 0, syncTime: undefined, error: undefined, resolution: undefined }) })
      if (phone.online) get().syncNow()
      else get().notify('warn', 'Duplicate queued. Go online to send it.')
    },
    resolveConflict(eventId, action, reason) {
      need('trip.edit')
      if (!reason.trim()) throw new RuleError('TRP-020', 'A reason is required to resolve a sync conflict')
      const { db, settings } = get()
      const ev = db.offlineEvents.find(e => e.id === eventId)
      if (!ev || ev.status !== 'conflict') throw new RuleError('TRP-020', 'This event is not in conflict')
      const drv = db.drivers.find(d => d.id === ev.driverId)!
      mutate((d, { user, audit }) => {
        const e = d.offlineEvents.find(x => x.id === eventId)!
        const at = nowISO()
        if (action === 'accepted') { applyEventToDb(d, settings, e, at, true, drv.name); e.status = 'synced'; e.syncTime = at; e.error = undefined } else { e.status = 'failed'; e.error = `Rejected by office: ${reason.trim()}` }
        e.resolution = { by: user.name, at, action, reason: reason.trim() }
        const trip = d.trips.find(t => t.id === e.tripId)
        audit({ entity: trip ? 'Trip' : 'Attendance', entityId: e.tripId ?? drv.id, entityLabel: trip?.tripNo ?? drv.name, action: `conflict_${action}`, field: e.kind, newValue: e.summary, reason: reason.trim(), device: e.deviceId })
      })
      get().notify('success', action === 'accepted' ? 'Device event accepted and applied' : 'Device event rejected')
    },

    // ---- BR-09: no hard deletes ----
    attemptDelete(entity) { assertNoHardDelete(entity) },
  }
})

/** Role-scoped view of the data. Vendor users only ever see their own hired fleet. */
export function useScopedDb(): Db {
  const db = useStore(s => s.db)
  const user = useStore(s => s.user)
  return scopeDb(db, user)
}

/** Run a guarded action; rule violations surface as an error toast instead of crashing the UI. */
export function act<T>(fn: () => T): T | undefined {
  try { return fn() } catch (e) {
    useStore.getState().notify('error', e instanceof Error ? e.message : String(e))
    return undefined
  }
}
