// In-memory application store. All writes go through guarded actions here, so the business rules
// (BR-01..BR-14) and role permissions hold no matter which screen triggers the change.
import { create } from 'zustand'
import { addHours, fmtDateTime, nowISO, setDemoDate as setClockDate, today } from './lib/clock'
import { defaultSettings, seedDb } from './domain/seed'
import { USERS, can, scopeDb, type Perm } from './domain/permissions'
import {
  RuleError, applySync, assertCanChangeSequence, assertNoHardDelete, checkAllocation, closureIssues, hardBlocks, kmStatus, lastReading, nextStop,
  overridable, planAmendment, stopSig, validateRevision, type AllocationResult,
} from './domain/rules'
import { applyEventToDb, conflictOf, overlayTrip } from './domain/events'
import type { Actor, Approval, AttendanceStatus, AuditEntry, Db, OfflineEvent, Role, Settings, Stop, Trip, User } from './domain/types'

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
  setDemoDate(iso: string | null): void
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
  setOnline(on: boolean): void
  driverStartTrip(tripId: string, openingKm: number): void
  driverDeliverStop(tripId: string, stopId: string, km: number, photo: string): void
  driverCloseTrip(tripId: string, closingKm: number): void
  driverMarkAttendance(lat: number, lng: number): void
  driverTryReorder(tripId: string): void
  // offline / sync scenario controls (DEMO-05)
  syncNow(): void
  armMidSyncLoss(): void
  forceConflict(): void
  retryDuplicate(): void
  resolveConflict(eventId: string, action: 'accepted' | 'rejected', reason: string): void
}

const NUMERIC_FIELDS = new Set(['openingKm', 'closingKm', 'loadT', 'plannedKm'])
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

    reset() { set({ db: seedDb(today()), toasts: [], phone: { ...get().phone, online: true, armedLoss: false, snapshot: undefined } }); get().notify('info', 'Demo data reset to the seeded state') },
    setRole(role) { set({ user: USERS.find(u => u.role === role)! }) },
    setDemoDate(iso) {
      setClockDate(iso)
      set({ settings: { ...get().settings, demoDate: iso }, db: seedDb(today()) })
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
        if (f === 'plannedStart' || f === 'plannedEnd') return fmtDateTime(String(v))
        return String(v)
      }
      const plan = planAmendment(trip, patch, display)
      if (plan.mode === 'reversal_required') throw new RuleError('BR-05', 'This trip sheet is POSTED to ERP. Use a controlled reversal, not a direct edit.')
      if (!plan.changes.length) throw new RuleError('TRP-014', 'Nothing changed')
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
          if (plan.mode === 'direct') (t as unknown as Record<string, unknown>)[c.field] = NUMERIC_FIELDS.has(c.field) ? Number(c.raw) : c.raw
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
      mutate((d, { user, audit }) => {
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
              (trip as unknown as Record<string, unknown>)[c.field] = NUMERIC_FIELDS.has(c.field) ? Number(c.raw) : c.raw
              audit({ entity: 'Trip', entityId: trip.id, entityLabel: trip.tripNo, action: 'edit_applied_after_approval', field: c.label, oldValue: c.oldValue, newValue: c.newValue, reason: a.reason })
            }
          }
        }
      })
    },

    // ---- DC import: TRP-001, TRP-003, ERP-002. The ERP side is SIMULATED (seeded delivery notes) ----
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
      need('trip.close')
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
    driverLogout() { set({ phone: { ...get().phone, driverId: null } }) },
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
    driverDeliverStop(tripId, stopId, km, photo) {
      const t = driverTrip(tripId)
      const stop = t.stops.find(s => s.id === stopId)
      if (!stop) throw new RuleError('TRP-012', 'Stop not found')
      const next = nextStop(t)
      if (!next || next.id !== stopId) throw new RuleError('TRP-012', `Stops must be delivered in the DC sequence. Next stop: ${next?.city ?? 'none'}`)
      if (!photo) throw new RuleError('TRP-012', 'Capture the delivery proof photo first')
      if (!(km >= lastReading(t))) throw new RuleError('TRP-016', `Odometer ${km || '?'} must not be below the last reading ${lastReading(t)}`)
      enqueue('stop_delivery', tripId, `Delivered ${stop.city} @ ${km} km`, { tripId, stopId, km, photo, gps: `${stop.lat.toFixed(4)},${stop.lng.toFixed(4)}`, seqSig: stopSig(t) }, `stop_delivery:${tripId}:${stopId}`)
    },
    driverCloseTrip(tripId, closingKm) {
      const t = driverTrip(tripId)
      const blocks = closureIssues(t, closingKm, get().db.expenses, t.exceptions.some(x => x.kind === 'closure')).filter(i => i.effective === 'block')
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
