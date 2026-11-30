// In-memory application store. All writes go through guarded actions here, so the business rules
// (BR-01..BR-14) and role permissions hold no matter which screen triggers the change.
import { create } from 'zustand'
import { fmtDateTime, nowISO, setDemoDate as setClockDate, today } from './lib/clock'
import { defaultSettings, seedDb } from './domain/seed'
import { USERS, can, scopeDb, type Perm } from './domain/permissions'
import {
  RuleError, assertCanChangeSequence, assertNoHardDelete, checkAllocation, hardBlocks, overridable, planAmendment, validateRevision,
  type AllocationResult,
} from './domain/rules'
import type { Actor, Approval, AuditEntry, Db, Role, Settings, User } from './domain/types'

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

  return {
    db: seedDb(today()),
    settings: defaultSettings(),
    user: USERS[0],
    toasts: [],
    phoneOpen: true,

    reset() { set({ db: seedDb(today()), toasts: [] }); get().notify('info', 'Demo data reset to the seeded state') },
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
            if (action === 'approved') for (const c of am.changes) (trip as unknown as Record<string, unknown>)[c.field] = NUMERIC_FIELDS.has(c.field) ? Number(c.raw) : c.raw
          }
        }
      })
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
