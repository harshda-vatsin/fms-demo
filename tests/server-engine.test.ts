import request from 'supertest'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { accountDefs, insertAccounts } from '../server/accounts'
import { createApp } from '../server/app'
import { loadConfig } from '../server/config'
import type { Db } from '../server/db'
import { memoryDb } from '../server/testdb'
import type { Db as AppDb, Trip } from '../src/domain/types'

// The server runs the same rule engine as the offline build. These tests go through the real HTTP API with real sessions.
const cfg = loadConfig({ JWT_SECRET: 'test-secret-test-secret-test-secret-0123', DEMO_MODE: '1', COOKIE_SECURE: '0', BCRYPT_COST: '4' })
const pw = (u: string) => `pw-${u}-S3cret`
const PIN = '4821'
const H = { 'X-Requested-With': 'sfpl' }
const DATE = '2027-03-15'

let db: Db, app: ReturnType<typeof createApp>
type Agent = ReturnType<typeof request.agent>
const officeAgent = async (username: string): Promise<Agent> => { const a = request.agent(app); await a.post('/api/auth/login').set(H).send({ username, password: pw(username) }).expect(200); return a }
const driverAgent = async (empNo: string): Promise<Agent> => { const a = request.agent(app); await a.post('/api/auth/driver-login').set(H).send({ empNo, pin: PIN }).expect(200); return a }
const rpc = (a: Agent, action: string, args: unknown[] = [], extra: Record<string, unknown> = {}) => a.post('/api/rpc').set(H).send({ action, args, ...extra })
const state = async (a: Agent, q = '') => (await a.get('/api/state' + q).expect(200)).body as { rev: number; db: AppDb; settings: { demoDate: string | null; docWarnDays: number }; sim: { erpFail: boolean }; today: string }
const trip = (s: { db: AppDb }, id: string) => s.db.trips.find(t => t.id === id) as Trip

beforeAll(async () => {
  db = await memoryDb()
  await insertAccounts(db, accountDefs(), a => (a.kind === 'driver' ? PIN : pw(a.username)), 4)
  app = createApp(db, cfg)
}, 60000)
beforeEach(async () => {
  await db.query("update app_users set failed_attempts = 0, locked_until = null, status = 'active'")
  const admin = await officeAgent('neha.kulkarni')
  await admin.post('/api/demo/reset').set(H).send({ confirm: true }).expect(200)
  await admin.put('/api/demo/date').set(H).send({ date: DATE }).expect(200)   // reseeds every module for a known date
}, 60000)

describe('reading the data', () => {
  it('needs a signed-in session, and a driver cookie cannot read the office data', async () => {
    await request(app).get('/api/state').expect(401)
    const d = await driverAgent('VND-D12')
    await d.get('/api/state').expect(401)                        // the office state needs an office session
    await request(app).post('/api/rpc').set(H).send({ action: 'allocateTrip', args: [] }).expect(401)
  })

  it('serves every module seeded in the database, and never a driver PIN', async () => {
    const s = await state(await officeAgent('neha.kulkarni'))
    expect(s.db.trips.length).toBeGreaterThan(100)
    expect(s.db.expenses.length).toBeGreaterThan(500)
    expect(s.db.vehicles.length).toBe(18); expect(s.db.drivers.length).toBe(18)
    expect(s.db.docs.length).toBeGreaterThan(100); expect(s.db.items.length).toBeGreaterThan(0)
    expect(s.db.drivers.every(d => d.pin === '')).toBe(true)
    expect(JSON.stringify(s).length).toBeLessThan(2_000_000)     // far below the 4.5 MB hosting cap
  })

  it('answers "unchanged" cheaply for a screen that already has the latest revision', async () => {
    const a = await officeAgent('rakesh.meena')
    const s = await state(a)
    const again = (await a.get(`/api/state?rev=${s.rev}`).expect(200)).body
    expect(again).toEqual({ rev: s.rev, unchanged: true })
  })

  it('a vendor receives only its own fleet, and nothing financial or audit', async () => {
    const s = await state(await officeAgent('dinesh.rathore'))
    expect(s.db.vehicles.length).toBeGreaterThan(0)
    expect(s.db.vehicles.every(v => v.vendorId === 'V-01')).toBe(true)
    expect(s.db.trips.every(t => t.vendorId === 'V-01')).toBe(true)
    expect(s.db.expenses).toEqual([]); expect(s.db.audit).toEqual([]); expect(s.db.approvals).toEqual([]); expect(s.db.stock).toEqual([])
  })

  it('audit history is limited to the modules a role may view; only the audit permission shows all of it', async () => {
    const admin = await state(await officeAgent('neha.kulkarni'))
    expect(admin.db.audit.length).toBeGreaterThan(0)
    const workshop = (await state(await officeAgent('suresh.patil'))).db.audit
    expect(workshop.length).toBeGreaterThan(0)                                                       // the workshop sees stock and job-card history
    expect(workshop.some(a => a.entity === 'Trip' || a.entity === 'Expense')).toBe(false)            // not trips or expenses, which it cannot view
    expect(workshop.length).toBeLessThan(admin.db.audit.length)
    expect((await state(await officeAgent('dinesh.rathore'))).db.audit).toEqual([])                  // a vendor sees none
  })

  it('a driver session receives only that driver\'s trips', async () => {
    const d = await driverAgent('VND-D12')
    const s = (await d.get('/api/state?as=driver').expect(200)).body as { db: AppDb }
    expect(s.db.trips.length).toBeGreaterThan(0)
    expect(s.db.trips.every(t => t.driverId === 'D-12')).toBe(true)
    expect(s.db.drivers.map(x => x.id)).toEqual(['D-12'])
    expect(s.db.audit).toEqual([]); expect(s.db.approvals).toEqual([]); expect(s.db.apiClients).toEqual([])
  })
})

describe('a trip from allocation to the phone (DEMO-01, 04, 05)', () => {
  it('allocation by the dispatcher is saved, audited, notified, and visible on the driver\'s phone', async () => {
    const disp = await officeAgent('rakesh.meena')
    const res = await rpc(disp, 'allocateTrip', ['TRIP-2109', 'VH-06', 'D-03']).expect(200)
    expect(res.body.changed).toEqual(expect.arrayContaining(['trips', 'audit', 'notifications', 'counters']))
    // a fresh read, as another screen or device would do
    const s = await state(await officeAgent('neha.kulkarni'))
    expect(trip(s, 'TRIP-2109')).toMatchObject({ driverId: 'D-03', vehicleId: 'VH-06', status: 'allocated' })
    expect(s.db.audit.some(a => a.entityId === 'TRIP-2109' && /alloc/i.test(a.action))).toBe(true)
    expect(s.db.notifications.some(n => n.driverId === 'D-03' && n.tripId === 'TRIP-2109')).toBe(true)
    // the driver, signing in on a separate device, sees it (the reported "trip missing on the phone" bug, now through the server)
    const phone = await driverAgent('EMP-4103')
    const ps = (await phone.get('/api/state?as=driver').expect(200)).body as { db: AppDb }
    expect(trip(ps, 'TRIP-2109')).toMatchObject({ driverId: 'D-03', status: 'allocated' })
  })

  it('the driver starts the trip on the phone and the office sees it started', async () => {
    const disp = await officeAgent('rakesh.meena')
    await rpc(disp, 'allocateTrip', ['TRIP-2109', 'VH-06', 'D-03']).expect(200)
    const phone = await driverAgent('EMP-4103')
    const odo = (await state(disp)).db.vehicles.find(v => v.id === 'VH-06')!.odometer
    const r = await rpc(phone, 'driverStartTrip', ['TRIP-2109', odo + 5], { phone: { online: true } }).expect(200)
    expect(r.body.changed).toEqual(expect.arrayContaining(['trips', 'offlineEvents']))
    expect(trip(await state(disp), 'TRIP-2109')).toMatchObject({ status: 'started', openingKm: odo + 5 })
  })

  it('offline events sync once: a re-sent event is suppressed and never applied twice', async () => {
    const disp = await officeAgent('rakesh.meena')
    await rpc(disp, 'allocateTrip', ['TRIP-2109', 'VH-06', 'D-03']).expect(200)
    const phone = await driverAgent('EMP-4103')
    const odo = (await state(disp)).db.vehicles.find(v => v.id === 'VH-06')!.odometer
    // the phone was offline: the event was saved on the device and arrives later, with its original time
    const queue = [{ kind: 'trip_start', tripId: 'TRIP-2109', summary: 'Trip started', payload: { tripId: 'TRIP-2109', openingKm: odo + 5, gps: '0,0' }, eventTime: '2027-03-15T06:10:00', idempotencyKey: 'trip_start:TRIP-2109', attempts: 0 }]
    const first = await rpc(phone, 'syncNow', [], { phone: { online: true }, queue }).expect(200)
    expect(first.body.refresh).toBe(true); expect(first.body.patch).toEqual({})   // a phone action's response carries no view: the screen refetches its own
    const synced = (await state(await officeAgent('neha.kulkarni'))).db.offlineEvents
    expect(synced.some(e => e.status === 'synced' && e.eventTime === '2027-03-15T06:10:00' && e.driverId === 'D-03')).toBe(true)
    expect(trip(await state(disp), 'TRIP-2109').status).toBe('started')
    // the same event arrives again (a retry after a lost response)
    await rpc(phone, 'syncNow', [], { phone: { online: true }, queue }).expect(200)
    const evs = (await state(await officeAgent('neha.kulkarni'))).db.offlineEvents.filter(e => e.idempotencyKey === 'trip_start:TRIP-2109')
    expect(evs.filter(e => e.status === 'synced').length).toBe(1)
    expect(evs.some(e => e.status === 'duplicate_suppressed')).toBe(true)
    expect((await state(await officeAgent('neha.kulkarni'))).db.audit.filter(a => a.action === 'duplicate_suppressed').length).toBeGreaterThan(0)
  })

  it('a delivery moves the trip along, in stop order', async () => {
    const disp = await officeAgent('rakesh.meena')
    await rpc(disp, 'allocateTrip', ['TRIP-2109', 'VH-06', 'D-03']).expect(200)
    const phone = await driverAgent('EMP-4103')
    const odo = (await state(disp)).db.vehicles.find(v => v.id === 'VH-06')!.odometer
    await rpc(phone, 'driverStartTrip', ['TRIP-2109', odo + 5], { phone: { online: true } }).expect(200)
    const t = trip(await state(disp), 'TRIP-2109')
    const [first, second] = [...t.stops].sort((a, b) => a.seq - b.seq)
    expect((await rpc(phone, 'driverDeliverStop', ['TRIP-2109', second.id, odo + 30, 'pod.jpg', ''], { phone: { online: true } }).expect(422)).body.error.code).toBe('TRP-012')   // out of sequence
    await rpc(phone, 'driverDeliverStop', ['TRIP-2109', first.id, odo + 30, 'pod.jpg', ''], { phone: { online: true } }).expect(200)
    expect(trip(await state(disp), 'TRIP-2109').stops.find(s => s.id === first.id)?.status).toBe('delivered')
  })
})

describe('the rules are enforced on the server, whatever the browser sends', () => {
  it('blocks an unsafe allocation (DEMO-01/03): an absent driver is refused with the rule code', async () => {
    const disp = await officeAgent('rakesh.meena')
    const r = await rpc(disp, 'allocateTrip', ['TRIP-2109', 'VH-06', 'D-09']).expect(422)
    expect(r.body.error.code).toBe('TRP-006')
    expect(trip(await state(disp), 'TRIP-2109').driverId).toBeUndefined()
  })

  it('a role without the permission is refused even if the browser skips its own check', async () => {
    const vendor = await officeAgent('dinesh.rathore')
    expect((await rpc(vendor, 'allocateTrip', ['TRIP-2109', 'VH-06', 'D-03']).expect(422)).body.error.code).toBe('SEC-001')
    const accounts = await officeAgent('vikram.joshi')
    expect((await rpc(accounts, 'allocateTrip', ['TRIP-2109', 'VH-06', 'D-03']).expect(422)).body.error.code).toBe('SEC-001')
    expect((await rpc(accounts, 'updateSettings', [{ docWarnDays: 1 }]).expect(422)).body.error.code).toBe('SEC-001')
    expect((await state(await officeAgent('neha.kulkarni'))).settings.docWarnDays).not.toBe(1)
  })

  it('claiming another role in the request does nothing for a non-admin account', async () => {
    const disp = await officeAgent('rakesh.meena')
    const r = await rpc(disp, 'updateSettings', [{ docWarnDays: 1 }], { actingRole: 'admin' }).expect(422)
    expect(r.body.error.code).toBe('SEC-001')
  })

  it('an administrator can switch role as a demo aid, and then has only that role\'s permissions', async () => {
    const admin = await officeAgent('neha.kulkarni')
    await rpc(admin, 'allocateTrip', ['TRIP-2109', 'VH-06', 'D-03'], { actingRole: 'dispatcher' }).expect(200)
    expect((await rpc(admin, 'updateSettings', [{ docWarnDays: 1 }], { actingRole: 'dispatcher' }).expect(422)).body.error.code).toBe('SEC-001')
    await rpc(admin, 'updateSettings', [{ docWarnDays: 45 }]).expect(200)
    expect((await state(admin)).settings.docWarnDays).toBe(45)
  })

  it('phone actions need a driver session, and the phone cannot perform office actions', async () => {
    const disp = await officeAgent('rakesh.meena')
    expect((await rpc(disp, 'driverStartTrip', ['TRIP-2106', 1]).expect(401)).body.error.code).toBe('UNAUTHENTICATED')   // no driver cookie
    const phone = await driverAgent('VND-D12')
    expect((await rpc(phone, 'allocateTrip', ['TRIP-2109', 'VH-06', 'D-03']).expect(401)).body.error.code).toBe('UNAUTHENTICATED')   // no office cookie
    const both = request.agent(app)
    await both.post('/api/auth/driver-login').set(H).send({ empNo: 'VND-D12', pin: PIN }).expect(200)
    await both.post('/api/auth/login').set(H).send({ username: 'neha.kulkarni', password: pw('neha.kulkarni') }).expect(200)
    // with both cookies, a phone action is read as the driver
    expect((await rpc(both, 'driverStartTrip', ['TRIP-2109', 1]).expect(422)).body.error.code).toBe('TRP-004')   // not this driver's trip
  })

  it('a driver cannot act on another driver\'s trip', async () => {
    const phone = await driverAgent('VND-D12')
    const theirs = (await state(await officeAgent('neha.kulkarni'))).db.trips.find(t => t.driverId && t.driverId !== 'D-12' && t.status === 'allocated')!
    expect((await rpc(phone, 'driverStartTrip', [theirs.id, 99999]).expect(422)).body.error.code).toBe('TRP-004')
  })

  it('a blocked stop re-sequence attempt by a driver is refused and still audited (BR-13)', async () => {
    const phone = await driverAgent('VND-D12')
    const r = await rpc(phone, 'driverTryReorder', ['TRIP-2106'], { phone: { online: true } }).expect(422)
    expect(r.body.error.code).toBe('BR-04')
    const audit = (await state(await officeAgent('neha.kulkarni'))).db.audit
    expect(audit.some(a => a.action === 'blocked_stop_resequence_attempt' && a.entityId === 'TRIP-2106')).toBe(true)
  })

  it('bad queued events are refused', async () => {
    const phone = await driverAgent('EMP-4103')
    await rpc(phone, 'syncNow', [], { queue: [{ kind: 'nonsense', summary: 's', payload: {}, eventTime: 't', idempotencyKey: 'k' }] }).expect(400)
    await rpc(phone, 'syncNow', [], { queue: [{ summary: 's' }] }).expect(400)
    await rpc(phone, 'syncNow', [], { queue: Array.from({ length: 201 }, (_, i) => ({ kind: 'attendance', summary: 's', payload: { lat: 0, lng: 0 }, eventTime: 't', idempotencyKey: `k${i}` })) }).expect(413)
  })

  it('unknown, screen-only and prototype names are not callable', async () => {
    const admin = await officeAgent('neha.kulkarni')
    for (const a of ['nope', 'setRole', 'notify', 'reset', 'constructor', '__proto__', 'toString', 'hasOwnProperty'])
      expect((await rpc(admin, a, ['admin']).expect(404)).body.error.code).toBe('UNKNOWN_ACTION')
    await rpc(admin, 'allocateTrip', 'not-a-list' as never).expect(400)
  })

  it('demo scenario controls are refused when demo mode is off', async () => {
    const prod = createApp(db, loadConfig({ JWT_SECRET: 'test-secret-test-secret-test-secret-0123', COOKIE_SECURE: '0', BCRYPT_COST: '4' }))
    const a = request.agent(prod)
    await a.post('/api/auth/login').set(H).send({ username: 'neha.kulkarni', password: pw('neha.kulkarni') }).expect(200)
    expect((await rpc(a, 'setErpFail', [true]).expect(404)).body.error.code).toBe('NOT_FOUND')
    expect((await rpc(a, 'advanceClock', [1]).expect(404)).body.error.code).toBe('NOT_FOUND')
    expect((await a.put('/api/demo/date').set(H).send({ date: '2027-01-01' }).expect(404)).body.error.code).toBe('NOT_FOUND')
  })
})

describe('shared state across screens and devices', () => {
  it('two simultaneous actions both succeed and never reuse an id', async () => {
    const disp = await officeAgent('rakesh.meena'), admin = await officeAgent('neha.kulkarni')
    const input = (n: number) => [{ branch: 'JPR', ownership: 'own', vehicleType: 'Truck 6W', loadT: 8, material: 'Steel', plannedStart: `${DATE}T0${n}:00:00`, plannedKm: 100, stops: [{ customer: `C${n}`, city: `City${n}` }], reason: `parallel ${n}` }]
    const [a, b] = await Promise.all([rpc(disp, 'createManualTrip', input(7)), rpc(admin, 'createManualTrip', input(8))])
    expect([a.status, b.status]).toEqual([200, 200])
    const s = await state(admin)
    expect(s.db.trips.filter(t => t.stops.some(x => x.city === 'City7' || x.city === 'City8')).length).toBe(2)
    expect(new Set(s.db.trips.map(t => t.id)).size).toBe(s.db.trips.length)
    expect(new Set(s.db.audit.map(x => x.id)).size).toBe(s.db.audit.length)
  })

  it('a failed action changes nothing (no partial writes)', async () => {
    const disp = await officeAgent('rakesh.meena')
    const before = await state(disp)
    await rpc(disp, 'allocateTrip', ['TRIP-2109', 'VH-06', 'D-09']).expect(422)
    const after = await state(disp)
    expect(after.rev).toBe(before.rev)
    expect(after.db.counters).toEqual(before.db.counters)
  })

  it('simulation switches are shared: forcing an ERP failure applies for everyone (DEMO-08)', async () => {
    const admin = await officeAgent('neha.kulkarni')
    await rpc(admin, 'setErpFail', [true]).expect(200)
    expect((await state(await officeAgent('vikram.joshi'))).sim.erpFail).toBe(true)
    await rpc(admin, 'setErpFail', [false]).expect(200)
    expect((await state(admin)).sim.erpFail).toBe(false)
  })
})

describe('demo date and reset (DEMO-09)', () => {
  it('advancing the clock is server-side and shared, admin only', async () => {
    const admin = await officeAgent('neha.kulkarni')
    expect((await rpc(await officeAgent('rakesh.meena'), 'advanceClock', [5]).expect(403)).body.error.code).toBe('FORBIDDEN')
    await rpc(admin, 'advanceClock', [10]).expect(200)
    const s = await state(await officeAgent('anita.sharma'))
    expect(s.today).toBe('2027-03-25'); expect(s.settings.demoDate).toBe('2027-03-25')
  })

  it('changing the demo date re-bases every seeded date; reset reseeds all modules and clears what was done', async () => {
    const admin = await officeAgent('neha.kulkarni')
    await rpc(admin, 'allocateTrip', ['TRIP-2109', 'VH-06', 'D-03'], { actingRole: 'dispatcher' }).expect(200)
    await admin.post('/api/demo/reset').set(H).send({ confirm: true, keepDate: true }).expect(200)
    const s = await state(admin)
    expect(trip(s, 'TRIP-2109').driverId).toBeUndefined()
    expect(s.settings.demoDate).toBe(DATE)
    await admin.put('/api/demo/date').set(H).send({ date: '2027-06-01' }).expect(200)
    const moved = await state(admin)
    expect(trip(moved, 'TRIP-2109').plannedStart.slice(0, 10)).toBe('2027-06-01')
  })
})
