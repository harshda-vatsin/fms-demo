// Hosted build only: the data lives on the server. Every store action still runs locally first, so the screen answers at once
// (and throws the same rule errors), then the SAME action is sent to the server, which runs it again as the signed-in user and is
// the only thing that saves. When the server answers, its result replaces the local prediction; if it refuses, the screen is
// put back to the server's state and the reason is shown.
import { DEVICE_ACTIONS, DRIVER_ACTIONS, LOCAL_ONLY, SEND_WHEN_REFUSED } from '../domain/actions'
import type { Db, OfflineEvent, Role, Settings } from '../domain/types'
import { setDemoDate as setClockDate } from './clock'
import { api, ApiError, HOSTED, type SessionUser } from './api'
import { useStore } from '../store'

interface Sim { erpFail: boolean; apiFail: boolean }
interface StateRes { rev: number; db: Db; settings: Settings; sim: Sim; demoDate: string | null; today: string }
interface RpcRes { rev: number; changed: string[]; patch: Record<string, unknown>; refresh?: boolean }

let installed = false, session: SessionUser | null = null
let rev = -1, inflight = 0, epoch = 0, needFull = false, chain: Promise<unknown> = Promise.resolve()   // epoch: counts actions sent, so an older snapshot can be recognised
let timer: ReturnType<typeof setInterval> | undefined
/** Phone events saved while the phone was offline: they exist only on the device until it syncs (Phase 3 moves this to IndexedDB). */
const deviceOnly = new Set<string>()
let pending: Record<string, unknown> = {}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
const notify = (kind: 'error' | 'warn' | 'info' | 'success', text: string) => useStore.getState().notify(kind, text)
const actingParam = () => { const r = useStore.getState().user.role; return session && r !== session.role ? `acting=${encodeURIComponent(r)}` : '' }

function setFull(s: StateRes) {
  const cur = useStore.getState()
  const keep = cur.db.offlineEvents.filter(e => deviceOnly.has(e.id))   // not on the server yet: keep them on the device
  setClockDate(s.demoDate)
  useStore.setState({ db: { ...s.db, offlineEvents: [...s.db.offlineEvents, ...keep] }, settings: s.settings, sim: s.sim })
  rev = s.rev; needFull = false
}

/** Replace the screen's copy with the server's. A snapshot that was requested before a newer action was sent is out of date, so it is dropped. */
export async function refresh(): Promise<void> {
  const q = [actingParam()].filter(Boolean).join('&')
  const mine = epoch
  const s = await api<StateRes>('GET', `/api/state${q ? '?' + q : ''}`)
  if (mine !== epoch || inflight > 0) { needFull = true; return }   // an action was sent meanwhile: the next drain or poll fetches again
  setFull(s)
}

function applyPatch(p: Record<string, unknown>) {
  const { counters, settings, sim, ...cols } = p as { counters?: Record<string, number>; settings?: Settings; sim?: Sim } & Record<string, unknown>
  const s = useStore.getState()
  const keep = 'offlineEvents' in cols ? s.db.offlineEvents.filter(e => deviceOnly.has(e.id)) : []
  const db = { ...s.db, ...cols, ...(counters ? { counters } : {}) } as Db
  if (keep.length) db.offlineEvents = [...db.offlineEvents, ...keep]
  useStore.setState({ db, ...(settings ? { settings } : {}), ...(sim ? { sim } : {}) })
  if (settings) setClockDate(settings.demoDate)
}

function drained() {
  if (inflight > 0) return
  const p = pending; pending = {}
  if (needFull) { void refresh().catch(e => notify('error', `Could not refresh from the server: ${errText(e)}`)); return }
  if (Object.keys(p).length) applyPatch(p)
}

function send(name: string, args: unknown[], online: boolean, armedLoss: boolean, queue: OfflineEvent[] | undefined) {
  inflight++; epoch++
  const body = { action: name, args, phone: { online, armedLoss }, queue, actingRole: useStore.getState().user.role }
  const sentIds = (queue ?? []).map(e => e.id)
  chain = chain.then(() => api<RpcRes>('POST', '/api/rpc', body)).then(
    res => {
      if (res.refresh || (res.changed.length && res.rev !== rev + 1)) needFull = true   // a phone action, or someone else changed data in between: fetch our view again
      rev = res.rev
      pending = { ...pending, ...res.patch }
      sentIds.forEach(id => deviceOnly.delete(id))
    },
    (e: unknown) => {
      needFull = true
      if (e instanceof ApiError && e.status === 401) notify('error', 'Your session has ended. Sign in again.')
      else if (e instanceof ApiError) notify('error', `${e.message} (the server did not save this)`)
      else notify('error', `The server could not be reached, so this was not saved: ${errText(e)}`)
    },
  ).finally(() => { inflight--; drained() })
}

/** Wrap every server-owned action, and take over the few screen-level actions that also touch the server. */
export function installRemote(user: SessionUser) {
  session = user
  if (installed) return
  installed = true
  const st = useStore
  const orig = st.getState() as unknown as Record<string, (...a: unknown[]) => unknown>
  let depth = 0
  const patch: Record<string, unknown> = {}
  for (const [name, fn] of Object.entries(orig)) {
    if (typeof fn !== 'function' || LOCAL_ONLY.has(name)) continue
    patch[name] = (...args: unknown[]) => {
      const top = depth === 0
      const before = st.getState()
      const preEvents = before.db.offlineEvents
      depth++
      let out: unknown
      try { out = fn(...args) }
      catch (e) {
        // refused on the device; the server still records the blocked attempt for the few actions that are audited when refused
        if (top && SEND_WHEN_REFUSED.has(name) && before.phone.online) send(name, args, true, before.phone.armedLoss, undefined)
        throw e
      }
      finally { depth-- }
      if (!top) return out   // an action that calls another: only the outer one is sent, the server repeats the inner one itself
      const { phone } = before
      const isDriver = DRIVER_ACTIONS.has(name)
      if (isDriver && !phone.online && name !== 'forceConflict') {
        // offline: the event stays on the device until the phone syncs
        if (DEVICE_ACTIONS.has(name)) {
          const known = new Set(preEvents.map(p => p.id))
          for (const e of st.getState().db.offlineEvents) if (!known.has(e.id)) deviceOnly.add(e.id)
        }
        return out
      }
      const queue = isDriver ? preEvents.filter(e => deviceOnly.has(e.id) && e.driverId === phone.driverId && (e.status === 'pending' || e.status === 'failed')) : undefined
      send(name, args, phone.online, phone.armedLoss, queue)
      return out
    }
  }
  // the role switcher is a demo aid: the server honours it only for an administrator account
  patch.setRole = (role: Role) => {
    if (session && session.role !== 'admin' && role !== session.role) { notify('warn', `You are signed in as ${session.role}. Only an administrator account can view as another role.`); return }
    orig.setRole(role)
    void refresh().catch(e => notify('error', `Could not refresh from the server: ${errText(e)}`))
  }
  patch.setDemoDate = (iso: string | null, fromServer?: boolean) => {
    if (fromServer) return orig.setDemoDate(iso, true)
    api('PUT', '/api/demo/date', { date: iso }).then(() => refresh()).then(
      () => notify('info', iso ? `Demo date set to ${iso}. All seeded dates re-based.` : 'Demo date cleared (using the real date)'),
      (e: unknown) => notify('error', `Demo date not changed: ${errText(e)}`))
  }
  patch.reset = () => {
    api('POST', '/api/demo/reset', { confirm: true, keepDate: true }).then(() => { deviceOnly.clear(); return refresh() }).then(
      () => notify('info', 'Demo data reset to the seed'),
      (e: unknown) => notify('error', `Reset failed: ${errText(e)}`))
  }
  st.setState(patch)
}

/** Load the server's data and keep it fresh. Call after sign-in. */
export async function startSync(user: SessionUser): Promise<void> {
  if (!HOSTED) return
  installRemote(user)
  await refresh()
  stopPolling()
  timer = setInterval(() => {
    if (document.hidden || inflight > 0) return
    const q = [`rev=${needFull ? -1 : rev}`, actingParam()].filter(Boolean).join('&')
    const mine = epoch
    api<StateRes | { unchanged: true }>('GET', `/api/state?${q}`).then(s => { if (!('unchanged' in s) && inflight === 0 && mine === epoch) setFull(s) }, () => undefined)
  }, 4000)
}
function stopPolling() { if (timer) clearInterval(timer); timer = undefined }
export function stopSync() { stopPolling(); session = null; rev = -1; deviceOnly.clear(); pending = {}; needFull = false }
