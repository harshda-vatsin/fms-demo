// The server-side rule engine. The business rules are the SAME code the offline build runs (src/store.ts): the server loads the
// data from Postgres, runs the requested action as the signed-in user, and writes back what changed. A client can predict the
// outcome locally for a snappy screen, but only what passes here is saved, whatever a tampered client sends.
import { ADMIN_ONLY, DEMO_ONLY, DRIVER_ACTIONS, LOCAL_ONLY } from '../src/domain/actions'
import { RuleError } from '../src/domain/rules'
import { USERS, can, scopeDb, type Perm } from '../src/domain/permissions'
import { setDemoDate as setClock } from '../src/lib/clock'
import { useStore } from '../src/store'
import type { Db as AppDb, OfflineEvent, Role, User } from '../src/domain/types'
import type { PublicUser } from './auth'
import type { Config } from './config'
import type { Db } from './db'
import { COLLECTIONS, currentRev, loadDomain, saveDomain, seedDomain, type Sim } from './domain'
import { ApiError } from './errors'

export { DRIVER_ACTIONS }

// The demo's home time zone, so "today" and the time of day agree with the people using it, wherever the function runs.
process.env.TZ = process.env.DEMO_TZ || 'Asia/Kolkata'

const LOCK_KEY = 7_251_001   // one advisory lock serialises every change to the demo data, across function instances
export const realToday = () => new Date().toLocaleDateString('en-CA', { timeZone: process.env.TZ })

export interface RpcRequest {
  action: string
  args?: unknown[]
  /** The phone's own switches (they live on the device). */
  phone?: { online?: boolean; armedLoss?: boolean }
  /** Events the phone saved while offline that the server has not seen yet. */
  queue?: unknown[]
  /** The role-switcher choice. Only honoured for an administrator account in demo mode. */
  actingRole?: string
}
export interface StateView { rev: number; db: AppDb; settings: unknown; sim: Sim; demoDate: string | null; today: string }
/** `refresh`: the caller's own view is not what changed (a phone action), so it must fetch its view again instead of merging `patch`. */
export interface RpcOk { rev: number; changed: string[]; patch: Record<string, unknown>; refresh?: boolean }

/** Who the engine acts as. A phone session is always the driver; a role switch is only honoured for an administrator in demo mode. */
export function actingUser(s: PublicUser, acting: unknown, demo: boolean): User {
  if (s.kind === 'driver') return { id: s.driverId ?? s.id, name: s.name, role: 'driver', branch: s.branch ?? '', title: 'Driver (phone app)' }
  let role = s.role as Role
  if (demo && s.role === 'admin' && typeof acting === 'string' && USERS.some(u => u.role === acting)) role = acting as Role
  const base = USERS.find(u => u.role === role)
  if (!base) throw new ApiError(403, 'FORBIDDEN', `Unknown role ${s.role}`)
  const own = role === s.role
  return { ...base, id: own ? s.id : base.id, name: own ? s.name : base.name, branch: (own ? s.branch : undefined) ?? base.branch, vendorId: role === 'vendor' ? (own ? s.vendorId : base.vendorId) : undefined }
}

const EMPTY = () => Object.fromEntries(COLLECTIONS.map(c => [c.key, []])) as unknown as AppDb

/** A driver only ever receives their own trips and what hangs off them. */
function scopeForDriver(db: AppDb, driverId: string): AppDb {
  const trips = db.trips.filter(t => t.driverId === driverId)
  const tIds = new Set(trips.map(t => t.id)), vIds = new Set(trips.map(t => t.vehicleId))
  const me = db.drivers.filter(d => d.id === driverId)
  return {
    ...EMPTY(), counters: db.counters, branches: db.branches, locations: db.locations, drivers: me, trips,
    vehicles: db.vehicles.filter(v => vIds.has(v.id)), vendors: db.vendors.filter(v => me.some(m => m.vendorId === v.id)),
    docs: db.docs.filter(d => (d.ownerType === 'driver' && d.ownerId === driverId) || (d.ownerType === 'vehicle' && vIds.has(d.ownerId))),
    attendance: db.attendance.filter(a => a.driverId === driverId), expenses: db.expenses.filter(e => !!e.tripId && tIds.has(e.tripId)),
    advances: db.advances.filter(a => tIds.has(a.tripId)), notifications: db.notifications.filter(n => n.driverId === driverId),
    offlineEvents: db.offlineEvents.filter(e => e.driverId === driverId),
  }
}

/** An audit entry is visible to whoever may view the module it belongs to (the screens show a record's own history). Anything else needs the audit permission. */
const AUDIT_VIEW: Record<string, Perm> = {
  Trip: 'trip.view', Attendance: 'attendance.view', Expense: 'expense.view', Advance: 'expense.view', Settlement: 'expense.view',
  Stock: 'inventory.view', JobCard: 'maint.view', Tyre: 'maint.view', Maintenance: 'maint.view', Accident: 'maint.view',
  Approval: 'approval.view', Document: 'fleet.view', OCR: 'ai.use', 'AI flag': 'ai.use', AI: 'ai.use', 'AI governance': 'ai.use', API: 'integration.view',
}

/** What a session may see. Vendors see their own fleet only, drivers their own trips, and each role the audit history of the modules it can view. */
export function viewFor(s: PublicUser, user: User, db: AppDb): AppDb {
  const v = s.kind === 'driver' ? scopeForDriver(db, s.driverId ?? '') : scopeDb(db, user)
  const all = can(user.role, 'audit.view')
  const api = can(user.role, 'api.console')
  return {
    ...v, audit: v.audit.filter(a => all || can(user.role, AUDIT_VIEW[a.entity] ?? 'audit.view')), drivers: v.drivers.map(d => ({ ...d, pin: '' })),
    // API client tokens are credentials: only for those who run the API console. Webhooks and the call log are visible to those who watch integrations.
    apiClients: api ? v.apiClients : [], webhooks: api || can(user.role, 'integration.view') ? v.webhooks : [], apiCalls: api || can(user.role, 'integration.view') ? v.apiCalls : [],
  }
}

const lock = (q: Db) => q.query('select pg_advisory_xact_lock($1)', [LOCK_KEY])
const putDate = (q: Db, date: string | null) => date === null
  ? q.query("delete from demo_settings where key = 'demo_date'")
  : q.query(`insert into demo_settings (key, value) values ('demo_date', to_jsonb($1::text)) on conflict (key) do update set value = excluded.value, updated_at = now()`, [date])

export async function ensureSeeded(db: Db): Promise<void> {
  if ((await currentRev(db)) !== null) return
  await db.tx(async q => {
    await lock(q)
    if ((await currentRev(q)) === null) await seedDomain(q, realToday())
  })
}

export async function readState(db: Db, s: PublicUser, acting: unknown, cfg: Config): Promise<StateView> {
  await ensureSeeded(db)
  const l = (await loadDomain(db))!
  const user = actingUser(s, acting, cfg.demoMode)
  return { rev: l.rev, db: viewFor(s, user, l.db), settings: l.settings, sim: l.sim, demoDate: l.demoDate, today: l.demoDate ?? realToday() }
}

const pad4 = (n: number) => String(n).padStart(4, '0')
const EVENT_KINDS = new Set<string>(['trip_start', 'stop_delivery', 'odometer', 'expense', 'trip_close', 'attendance', 'loading_arrival', 'loading_done', 'dispatch'])

/** The phone's offline queue reaches the server only when the phone is back online. The server dedupes by idempotency key. */
function mergeQueue(d: AppDb, driverId: string, queue: unknown[]) {
  if (queue.length > 200) throw new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Too many queued events in one sync')
  for (const raw of queue) {
    const e = raw as Partial<OfflineEvent>
    if (!e || typeof e.idempotencyKey !== 'string' || typeof e.eventTime !== 'string' || typeof e.kind !== 'string' || typeof e.summary !== 'string' || !e.payload || typeof e.payload !== 'object')
      throw new ApiError(400, 'BAD_REQUEST', 'Malformed queued event')
    if (!EVENT_KINDS.has(e.kind)) throw new ApiError(400, 'BAD_REQUEST', `Unknown event kind ${e.kind}`)
    if (d.offlineEvents.some(x => x.idempotencyKey === e.idempotencyKey && x.status === 'pending' && x.driverId === driverId)) continue
    d.counters.EVT = (d.counters.EVT ?? 0) + 1
    // always attributed to the signed-in driver, whatever the client claims
    d.offlineEvents.push({
      id: `EVT-${pad4(d.counters.EVT)}`, deviceId: `DEV-${driverId}`, driverId, tripId: typeof e.tripId === 'string' ? e.tripId : undefined,
      kind: e.kind, summary: e.summary, payload: e.payload as OfflineEvent['payload'], eventTime: e.eventTime, status: 'pending',
      idempotencyKey: e.idempotencyKey, attempts: Number(e.attempts) || 0, baseVersion: typeof e.baseVersion === 'number' ? e.baseVersion : undefined,
    })
  }
}

/** Runs one action as `s` and persists the result. Throws ApiError for anything the rules refuse. */
export async function runAction(db: Db, cfg: Config, s: PublicUser, req: RpcRequest): Promise<RpcOk> {
  const name = req.action
  const state = useStore.getState() as unknown as Record<string, unknown>
  if (typeof name !== 'string' || !Object.hasOwn(state, name) || typeof state[name] !== 'function' || LOCAL_ONLY.has(name))
    throw new ApiError(404, 'UNKNOWN_ACTION', `Unknown action: ${String(name).slice(0, 40)}`)
  const isDriver = DRIVER_ACTIONS.has(name)
  if (isDriver && s.kind !== 'driver') throw new ApiError(403, 'FORBIDDEN', 'This is a phone-app action: sign in to the driver app')
  if (!isDriver && s.kind !== 'office') throw new ApiError(403, 'FORBIDDEN', 'The driver app cannot perform office actions')
  if (DEMO_ONLY.has(name) && !cfg.demoMode) throw new ApiError(404, 'NOT_FOUND', 'Demo controls are switched off')
  if (ADMIN_ONLY.has(name) && s.role !== 'admin') throw new ApiError(403, 'FORBIDDEN', 'Only a system administrator can do this')
  if (req.args !== undefined && !Array.isArray(req.args)) throw new ApiError(400, 'BAD_REQUEST', 'args must be a list')
  const args = req.args ?? []
  if (args.length > 8) throw new ApiError(400, 'BAD_REQUEST', 'Too many arguments')
  if (req.queue !== undefined && !Array.isArray(req.queue)) throw new ApiError(400, 'BAD_REQUEST', 'queue must be a list')

  await ensureSeeded(db)
  const res = await db.tx(async q => {
    await lock(q)
    const l = (await loadDomain(q))!
    const user = actingUser(s, req.actingRole, cfg.demoMode)
    const date = l.demoDate ?? realToday()

    // ---- the synchronous section: nothing here awaits, so the shared store and clock cannot interleave with another request ----
    setClock(date)
    if (s.kind === 'driver') {
      if (!s.driverId) throw new ApiError(403, 'FORBIDDEN', 'This account is not linked to a driver')
      mergeQueue(l.db, s.driverId, req.queue ?? [])
    }
    useStore.setState({
      db: l.db, settings: l.settings, sim: l.sim, user, toasts: [], notify: () => undefined,   // no screen on the server: no toasts, no timers
      phone: { driverId: s.kind === 'driver' ? s.driverId ?? null : null, online: req.phone?.online !== false, armedLoss: req.phone?.armedLoss === true },
    })
    // A rule refusal rolls back the action, except for what it deliberately recorded first: the blocked-attempt audit entry (BR-13)
    // is written before the refusal, so whatever the engine holds is saved, and the refusal is reported after the commit.
    let refused: ApiError | undefined
    try { (useStore.getState() as unknown as Record<string, (...a: unknown[]) => unknown>)[name](...args) }
    catch (e) {
      if (!(e instanceof RuleError)) throw e
      refused = new ApiError(422, e.code, e.message)
    }
    const after = useStore.getState()
    const out = { db: after.db, settings: after.settings, sim: after.sim }
    // ---- end of the synchronous section ----

    const changed = await saveDomain(q, l, out)
    if (out.settings.demoDate !== l.demoDate) {   // the clock was advanced: the date is its own key, so every client agrees
      await putDate(q, out.settings.demoDate)
      if (!changed.length) await q.query(`insert into demo_settings (key, value) values ('rev', to_jsonb($1::int)) on conflict (key) do update set value = excluded.value`, [l.rev + 1])
      changed.push('settings')
    }
    const view = viewFor(s, user, out.db)
    const patch: Record<string, unknown> = {}
    // A phone session sees only its own driver's data, but the screen that sent the action also shows the office view: no patch, refetch.
    if (s.kind === 'driver') return { rev: changed.length ? l.rev + 1 : l.rev, changed, patch, refresh: true, refused }
    for (const k of changed) {
      if (k === 'counters') patch.counters = view.counters
      else if (k === 'settings') patch.settings = out.settings
      else if (k === 'sim') patch.sim = out.sim
      else patch[k] = (view as unknown as Record<string, unknown>)[k]
    }
    return { rev: changed.length ? l.rev + 1 : l.rev, changed, patch, refused }
  })
  if (res.refused) throw res.refused
  return { rev: res.rev, changed: res.changed, patch: res.patch, refresh: res.refresh }
}

/** Demo reset: all data, settings and switches back to the seed (the demo date is kept unless `keepDate` is false). */
export async function resetDemoData(db: Db, keepDate: boolean): Promise<void> {
  await db.tx(async q => {
    await lock(q)
    const l = await loadDomain(q)
    if (!keepDate) await putDate(q, null)
    await seedDomain(q, (keepDate ? l?.demoDate : null) ?? realToday())
  })
}

/** Set or clear the demo date. Every seeded date is re-based to it, exactly as the offline build does. */
export async function setDemoDateAndReseed(db: Db, date: string | null): Promise<void> {
  await db.tx(async q => {
    await lock(q)
    await putDate(q, date)
    await seedDomain(q, date ?? realToday(), 'settings')
  })
}
