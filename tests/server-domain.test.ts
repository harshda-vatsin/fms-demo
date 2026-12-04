import { beforeAll, describe, expect, it } from 'vitest'
import { seedDb } from '../src/domain/seed'
import type { Db as AppDb } from '../src/domain/types'
import type { Db } from '../server/db'
import { COLLECTIONS, loadDomain, saveDomain, seedDomain } from '../server/domain'
import { memoryDb } from '../server/testdb'

// Persistence of the application data: every module's collection round-trips through Postgres unchanged.
const DATE = '2027-03-15'
const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as object).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, sorted(x)])) : v

describe('domain persistence', () => {
  let db: Db
  beforeAll(async () => { db = await memoryDb(); await seedDomain(db, DATE) }, 60000)

  it('has a table for every collection in the data model', () => {
    const keys = Object.keys(seedDb(DATE)).filter(k => k !== 'counters').sort()
    expect(COLLECTIONS.map(c => c.key).sort()).toEqual(keys)
  })

  it('loads back exactly what was seeded, in the same order', async () => {
    const l = (await loadDomain(db))!
    const s = seedDb(DATE)
    for (const c of COLLECTIONS) expect(sorted((l.db as never)[c.key]), c.key).toEqual(sorted((s as never)[c.key]))
    expect(l.db.counters).toEqual(s.counters)
    expect((l.db.trips as { id: string }[]).map(t => t.id)).toEqual(s.trips.map(t => t.id))
  })

  it('writes nothing when nothing changed, and one row when one record changes', async () => {
    const l = (await loadDomain(db))!
    expect(await saveDomain(db, l, { db: structuredClone(l.db), settings: l.settings, sim: l.sim })).toEqual([])
    const next = structuredClone(l.db)
    next.vehicles[0].odometer += 10
    expect(await saveDomain(db, l, { db: next, settings: l.settings, sim: l.sim })).toEqual(['vehicles'])
    const again = (await loadDomain(db))!
    expect(again.db.vehicles[0].odometer).toBe(next.vehicles[0].odometer)
    expect(again.rev).toBe(l.rev + 1)
  })

  it('keeps newest-first lists in order when entries are added at the front, without rewriting the rest', async () => {
    const l = (await loadDomain(db))!
    const next = structuredClone(l.db) as AppDb
    next.audit.unshift({ id: 'AUD-9001', ts: '2027-03-15T10:00:00', user: 'T', role: 'admin', entity: 'Trip', entityId: 'x', entityLabel: 'x', action: 'a' } as never)
    next.audit.unshift({ id: 'AUD-9002', ts: '2027-03-15T10:01:00', user: 'T', role: 'admin', entity: 'Trip', entityId: 'x', entityLabel: 'x', action: 'b' } as never)
    expect(await saveDomain(db, l, { db: next, settings: l.settings, sim: l.sim })).toEqual(['audit'])
    const back = (await loadDomain(db))!
    expect(back.db.audit.slice(0, 2).map(a => a.id)).toEqual(['AUD-9002', 'AUD-9001'])
    expect(back.db.audit.length).toBe(l.db.audit.length + 2)
    // only the two new rows were written: the existing ones kept their order keys
    for (const a of l.db.audit) expect(back._ord.get('audit')!.get(a.id)).toBe(l._ord.get('audit')!.get(a.id))
  })

  it('removes a deleted row and keeps a middle insertion in order', async () => {
    const l = (await loadDomain(db))!
    const next = structuredClone(l.db) as AppDb
    const removed = next.items.splice(1, 1)[0]
    next.items.splice(2, 0, { ...next.items[0], id: 'ITM-NEW' })
    await saveDomain(db, l, { db: next, settings: l.settings, sim: l.sim })
    const back = (await loadDomain(db))!
    expect(back.db.items.map(i => i.id)).toEqual(next.items.map(i => i.id))
    expect(back.db.items.some(i => i.id === removed.id)).toBe(false)
  })

  it('persists settings and simulation switches, and the demo date is its own key', async () => {
    const l = (await loadDomain(db))!
    const settings = { ...l.settings, docWarnDays: 45 }
    await saveDomain(db, l, { db: structuredClone(l.db), settings, sim: { erpFail: true, apiFail: false } })
    const back = (await loadDomain(db))!
    expect(back.settings.docWarnDays).toBe(45)
    expect(back.sim.erpFail).toBe(true)
    expect(back.demoDate).toBeNull()
  })

  it('a demo-date reseed keeps settings and switches; a full reseed resets them', async () => {
    await seedDomain(db, '2027-04-01', 'settings')
    let l = (await loadDomain(db))!
    expect(l.settings.docWarnDays).toBe(45); expect(l.sim.erpFail).toBe(true)
    await seedDomain(db, '2027-04-01')
    l = (await loadDomain(db))!
    expect(l.settings.docWarnDays).toBe(30); expect(l.sim.erpFail).toBe(false)
  })
})
