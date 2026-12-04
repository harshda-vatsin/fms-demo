// Persistence for the application data (every module). The business rules run in the shared engine (src/store.ts);
// this file only moves its data in and out of Postgres, one table per collection (see migrations/002_domain.sql).
import { defaultSettings, seedDb } from '../src/domain/seed'
import type { Db as AppDb, Settings } from '../src/domain/types'
import type { Db } from './db'

type Key = Exclude<keyof AppDb, 'counters'>
interface Coll { key: Key; table: string; idField: string }
const snake = (s: string) => s.replace(/[A-Z]/g, m => '_' + m.toLowerCase())
const ID_FIELD: Partial<Record<Key, string>> = { branches: 'code', locations: 'code', integrationHealth: 'system' }
const KEYS: Key[] = [
  'branches', 'locations', 'vendors', 'vehicles', 'vehicleDay', 'drivers', 'docs', 'attendance', 'trips', 'erpDcs', 'expenses', 'feed', 'advances',
  'approvals', 'pmSchedules', 'maintenance', 'accidents', 'tyres', 'jobCards', 'items', 'stock', 'integrationEvents', 'integrationHealth',
  'apiClients', 'apiCalls', 'webhooks', 'offlineEvents', 'notifications', 'aiFlags', 'ocrDocs', 'audit',
]
export const COLLECTIONS: Coll[] = KEYS.map(key => ({ key, table: 'd_' + snake(key), idField: ID_FIELD[key] ?? 'id' }))

export interface Sim { erpFail: boolean; apiFail: boolean }
export interface Domain { db: AppDb; settings: Settings; sim: Sim; rev: number; demoDate: string | null }
/** What a load remembers, so a save can write only what changed. */
export interface Loaded extends Domain {
  _json: Map<Key, Map<string, string>>
  _ord: Map<Key, Map<string, number>>
  _blobs: { counters: string; settings: string; sim: string }
}

type Row = Record<string, unknown>
const meta = (key: Key, r: Row) => ({
  trip: key === 'trips' ? (r.id as string) : ((r.tripId as string | undefined) ?? null),
  vehicle: key === 'vehicles' ? (r.id as string) : ((r.vehicleId as string | undefined) ?? null),
  driver: key === 'drivers' ? (r.id as string) : ((r.driverId as string | undefined) ?? null),
  status: (r.status as string | undefined) ?? null,
})

const SETTING_KEYS = "('counters','settings','sim','rev','demo_date')"

/** The demo date lives in its own key (the server clock), so it is not part of the settings blob. */
const stored = (s: Settings) => ({ ...s, demoDate: null })

/** Reads everything in one round trip. Returns null when the demo data has not been seeded yet. */
export async function loadDomain(q: Db): Promise<Loaded | null> {
  const parts = COLLECTIONS.map(c => `select '${c.key}' as c, coalesce(jsonb_agg(jsonb_build_array(ord, data) order by ord), '[]'::jsonb) as v from ${c.table}`)
  parts.push(`select key as c, value as v from demo_settings where key in ${SETTING_KEYS}`)
  const res = await q.query<{ c: string; v: unknown }>(parts.join('\nunion all\n'))
  const by = new Map(res.rows.map(r => [r.c, r.v]))
  if (!by.has('rev')) return null
  const db = { counters: (by.get('counters') ?? {}) as Record<string, number> } as AppDb
  const _json = new Map<Key, Map<string, string>>(), _ord = new Map<Key, Map<string, number>>()
  for (const c of COLLECTIONS) {
    const pairs = (by.get(c.key) ?? []) as [number, Row][]
    const rows = pairs.map(p => p[1])
    ;(db as unknown as Record<string, unknown[]>)[c.key] = rows
    _json.set(c.key, new Map(rows.map(r => [String(r[c.idField]), JSON.stringify(r)])))
    _ord.set(c.key, new Map(pairs.map(p => [String(p[1][c.idField]), Number(p[0])])))
  }
  const demoDate = (by.get('demo_date') as string | undefined) ?? null
  const settings = { ...defaultSettings(), ...((by.get('settings') as Partial<Settings> | undefined) ?? {}), demoDate }
  const sim = { erpFail: false, apiFail: false, ...((by.get('sim') as Partial<Sim> | undefined) ?? {}) }
  return {
    db, settings, sim, rev: Number(by.get('rev')), demoDate, _json, _ord,
    _blobs: { counters: JSON.stringify(db.counters), settings: JSON.stringify(stored(settings)), sim: JSON.stringify(sim) },
  }
}

export async function currentRev(q: Db): Promise<number | null> {
  const r = await q.query<{ value: number }>("select value from demo_settings where key = 'rev'")
  return r.rows[0] ? Number(r.rows[0].value) : null
}

const setting = (q: Db, key: string, value: unknown) =>
  q.query(`insert into demo_settings (key, value) values ($1, $2::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()`, [key, JSON.stringify(value)])

/** Insert or update rows in bulk. */
async function upsertRows(q: Db, c: Coll, rows: { r: Row; ord: number }[]) {
  for (let i = 0; i < rows.length; i += 400) {
    const chunk = rows.slice(i, i + 400)
    const ms = chunk.map(x => meta(c.key, x.r))
    await q.query(
      `insert into ${c.table} (id, ord, trip_id, vehicle_id, driver_id, status, data)
       select id, ord, tid, vid, did, st, d::jsonb from unnest($1::text[], $2::bigint[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[]) as x(id, ord, tid, vid, did, st, d)
       on conflict (id) do update set ord = excluded.ord, trip_id = excluded.trip_id, vehicle_id = excluded.vehicle_id, driver_id = excluded.driver_id, status = excluded.status, data = excluded.data`,
      [chunk.map(x => String(x.r[c.idField])), chunk.map(x => x.ord), ms.map(m => m.trip), ms.map(m => m.vehicle), ms.map(m => m.driver), ms.map(m => m.status), chunk.map(x => JSON.stringify(x.r))],
    )
  }
}

/** Replaces all application data with the seed for `date`. `keep: 'settings'` leaves settings and simulation switches alone (a demo-date change). */
export async function seedDomain(q: Db, date: string, keep?: 'settings'): Promise<void> {
  const s = seedDb(date)
  for (const c of COLLECTIONS) {
    await q.query(`delete from ${c.table}`)
    await upsertRows(q, c, ((s as unknown as Record<string, Row[]>)[c.key]).map((r, i) => ({ r, ord: i })))
  }
  await setting(q, 'counters', s.counters)
  const haveSettings = keep ? (await q.query("select 1 from demo_settings where key = 'settings'")).rows.length > 0 : false
  if (!haveSettings) { await setting(q, 'settings', stored(defaultSettings())); await setting(q, 'sim', { erpFail: false, apiFail: false }) }
  await setting(q, 'rev', ((await currentRev(q)) ?? 0) + 1)
}

/**
 * Ordering keys. Existing rows keep theirs; a row added at the front or back gets a key beyond the current range, so adding one
 * (newest-first lists add at the front) is one write. Anything else renumbers the collection.
 */
function planOrds(before: Map<string, number>, ids: string[]): number[] {
  if (!ids.length) return []
  const known = ids.map(id => before.get(id))
  const ex = known.filter((v): v is number => v !== undefined)
  const renumber = () => ids.map((_, i) => i)
  if (!ex.length || !ex.every((v, i) => i === 0 || v > ex[i - 1])) return renumber()
  const first = known.findIndex(v => v !== undefined)
  const lastIdx = known.length - 1 - [...known].reverse().findIndex(v => v !== undefined)
  for (let i = first; i <= lastIdx; i++) if (known[i] === undefined) return renumber()   // a row inserted in the middle
  return ids.map((_, i) => (known[i] !== undefined ? known[i]! : i < first ? ex[0] - (first - i) : ex[ex.length - 1] + (i - lastIdx)))
}

/** Writes what changed between the loaded state and `after`, bumps the revision, and returns the names of what changed. */
export async function saveDomain(q: Db, loaded: Loaded, after: { db: AppDb; settings: Settings; sim: Sim }): Promise<string[]> {
  const changed: string[] = []
  for (const c of COLLECTIONS) {
    const rows = (after.db as unknown as Record<string, Row[]>)[c.key]
    const was = loaded._json.get(c.key)!, wasOrd = loaded._ord.get(c.key)!
    const ids = rows.map(r => String(r[c.idField]))
    if (new Set(ids).size !== ids.length) throw new Error(`duplicate id in ${c.key}`)
    const ords = planOrds(wasOrd, ids)
    const up: { r: Row; ord: number }[] = []
    rows.forEach((r, i) => { const id = ids[i]; if (was.get(id) !== JSON.stringify(r) || wasOrd.get(id) !== ords[i]) up.push({ r, ord: ords[i] }) })
    const now = new Set(ids)
    const gone = [...was.keys()].filter(id => !now.has(id))
    if (gone.length) await q.query(`delete from ${c.table} where id = any($1::text[])`, [gone])
    await upsertRows(q, c, up)
    if (up.length || gone.length) changed.push(c.key)
  }
  const blobs = { counters: JSON.stringify(after.db.counters), settings: JSON.stringify(stored(after.settings)), sim: JSON.stringify(after.sim) }
  if (blobs.counters !== loaded._blobs.counters) { await setting(q, 'counters', after.db.counters); changed.push('counters') }
  if (blobs.settings !== loaded._blobs.settings) { await setting(q, 'settings', stored(after.settings)); changed.push('settings') }
  if (blobs.sim !== loaded._blobs.sim) { await setting(q, 'sim', after.sim); changed.push('sim') }
  if (changed.length) await setting(q, 'rev', loaded.rev + 1)
  return changed
}
