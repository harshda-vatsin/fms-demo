import request from 'supertest'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { accountDefs, insertAccounts } from '../server/accounts'
import { createApp } from '../server/app'
import { loadConfig } from '../server/config'
import type { Db } from '../server/db'
import { COLLECTIONS } from '../server/domain'
import { memoryDb } from '../server/testdb'
import { READ_PERMS } from '../src/domain/permissions'
import type { Db as AppDb } from '../src/domain/types'

// Read restrictions: every role is sent only the modules it may view. These tests call the real HTTP API as each role and compare with a
// table written out by hand here (not derived from the server's own table), so a wrong rule cannot agree with itself.
const cfg = loadConfig({ JWT_SECRET: 'test-secret-test-secret-test-secret-0123', DEMO_MODE: '1', COOKIE_SECURE: '0', BCRYPT_COST: '4' })
const pw = (u: string) => `pw-${u}-S3cret`
const PIN = '4821'
const H = { 'X-Requested-With': 'sfpl' }
type Agent = ReturnType<typeof request.agent>
type Key = Exclude<keyof AppDb, 'counters'>
let db: Db, app: ReturnType<typeof createApp>
const officeAgent = async (username: string): Promise<Agent> => { const a = request.agent(app); await a.post('/api/auth/login').set(H).send({ username, password: pw(username) }).expect(200); return a }
const driverAgent = async (empNo: string): Promise<Agent> => { const a = request.agent(app); await a.post('/api/auth/driver-login').set(H).send({ empNo, pin: PIN }).expect(200); return a }
const stateOf = async (a: Agent, q = '') => (await a.get('/api/state' + q).expect(200)).body as { db: AppDb; rev: number }
const rpc = (a: Agent, action: string, args: unknown[] = [], extra: Record<string, unknown> = {}) => a.post('/api/rpc').set(H).send({ action, args, ...extra })

const ALL_KEYS = Object.keys(READ_PERMS) as Key[]
/** Collections each role must NOT receive (empty arrays), written out by hand from the role definitions. */
const HIDDEN: Record<string, Key[]> = {
  'neha.kulkarni': [],
  'rakesh.meena': ['apiClients', 'integrationHealth', 'apiCalls', 'webhooks', 'aiFlags', 'ocrDocs'],
  'anita.sharma': ['apiClients'],
  'vikram.joshi': ['attendance', 'pmSchedules', 'maintenance', 'accidents', 'tyres', 'jobCards', 'apiClients'],
  'suresh.patil': ['attendance', 'trips', 'erpDcs', 'offlineEvents', 'notifications', 'expenses', 'feed', 'advances', 'integrationEvents',
    'integrationHealth', 'apiCalls', 'webhooks', 'apiClients', 'aiFlags', 'ocrDocs'],
  'dinesh.rathore': ['expenses', 'feed', 'advances', 'approvals', 'pmSchedules', 'maintenance', 'accidents', 'tyres', 'jobCards', 'items', 'stock',
    'integrationEvents', 'integrationHealth', 'apiCalls', 'webhooks', 'apiClients', 'aiFlags', 'ocrDocs', 'erpDcs', 'notifications', 'offlineEvents'],
}

beforeAll(async () => {
  db = await memoryDb()
  await insertAccounts(db, accountDefs(), a => (a.kind === 'driver' ? PIN : pw(a.username)), 4)
  app = createApp(db, cfg)
}, 60000)
beforeEach(async () => {
  await db.query("update app_users set failed_attempts = 0, locked_until = null, status = 'active'")
  const admin = await officeAgent('neha.kulkarni')
  await admin.post('/api/demo/reset').set(H).send({ confirm: true }).expect(200)
}, 60000)

describe('each role receives only the modules it may view', () => {
  it('the read table lists every stored collection, so a new collection cannot be forgotten', () => {
    expect([...ALL_KEYS].sort()).toEqual(COLLECTIONS.map(c => c.key).sort())
  })

  for (const [user, hidden] of Object.entries(HIDDEN)) {
    it(`${user}: hidden modules are empty, every other module is present`, async () => {
      const admin = (await stateOf(await officeAgent('neha.kulkarni'))).db
      const s = (await stateOf(await officeAgent(user))).db
      for (const k of ALL_KEYS) {
        if (hidden.includes(k)) expect(s[k], `${user} must not receive ${k}`).toEqual([])
        else if (k !== 'audit' && user !== 'dinesh.rathore' && admin[k].length > 0) expect(s[k].length, `${user} should receive ${k}`).toBeGreaterThan(0)
      }
    })
  }

  it('a vendor still gets its own fleet and trips, and nothing of other vendors', async () => {
    const s = (await stateOf(await officeAgent('dinesh.rathore'))).db
    expect(s.vehicles.length).toBeGreaterThan(0)
    expect(s.vehicles.every(v => v.vendorId === 'V-01')).toBe(true)
    expect(s.trips.every(t => t.vendorId === 'V-01')).toBe(true)
    expect(s.vendors.map(v => v.id)).toEqual(['V-01'])
  })

  it('API client tokens go only to the API console role, and are in nobody else\'s JSON', async () => {
    const admin = (await stateOf(await officeAgent('neha.kulkarni'))).db
    expect(admin.apiClients.length).toBeGreaterThan(0)
    const token = JSON.stringify(admin.apiClients[0])
    for (const user of ['rakesh.meena', 'anita.sharma', 'vikram.joshi', 'suresh.patil', 'dinesh.rathore'])
      expect(JSON.stringify((await stateOf(await officeAgent(user))).db), user).not.toContain(token)
  })

  it('a non-admin cannot widen its view by asking to act as another role', async () => {
    const w = await officeAgent('suresh.patil')
    for (const as of ['admin', 'dispatcher', 'accounts']) {
      const v = (await stateOf(w, `?acting=${as}`)).db
      expect(v.trips, as).toEqual([]); expect(v.expenses, as).toEqual([])
    }
  })

  it('an administrator acting as a role gets exactly that role\'s view', async () => {
    const admin = await officeAgent('neha.kulkarni')
    const asWorkshop = (await stateOf(admin, '?acting=workshop')).db
    expect(asWorkshop.trips).toEqual([]); expect(asWorkshop.expenses).toEqual([])
    expect(asWorkshop.jobCards.length).toBeGreaterThan(0)
    const asAccounts = (await stateOf(admin, '?acting=accounts')).db
    expect(asAccounts.expenses.length).toBeGreaterThan(0); expect(asAccounts.jobCards).toEqual([])
  })

  it('a refused action returns no data at all', async () => {
    const w = await officeAgent('suresh.patil')
    const res = await rpc(w, 'allocateTrip', ['TRIP-2109', 'VH-06', 'D-03'])   // workshop may not allocate
    expect(res.status).toBe(422)
    expect(JSON.stringify(res.body)).not.toMatch(/"(expenses|trips|feed)":\[/)
  })

  it('an action by a restricted role returns a patch with only modules that role may read', async () => {
    const w = await officeAgent('suresh.patil')                               // workshop: may not read trips, expenses, notifications ...
    const vehicle = (await stateOf(w)).db.vehicles.find(v => v.ownership === 'own')!
    const res = await rpc(w, 'createJobCard', [{ vehicleId: vehicle.id, complaint: 'Brake pull', inspection: 'Pads worn', odometer: 120000, technician: 'R. Sharma', expectedAt: '2027-03-20T10:00:00', estimate: 5000 }]).expect(200)
    const keys = Object.keys(res.body.patch)
    expect(keys).toContain('jobCards')                                         // the action really changed something the workshop may read
    for (const k of keys) expect(HIDDEN['suresh.patil'], `patch carried ${k}`).not.toContain(k)
    expect(JSON.stringify(res.body)).not.toMatch(/"(trips|expenses|feed)":\[\{/)
  })

  it('a phone session still sees only its own driver', async () => {
    const d = await driverAgent('VND-D12')
    const s = (await stateOf(d, '?as=driver')).db
    expect(s.drivers.length).toBe(1)
    expect(s.drivers.every(x => x.pin === '')).toBe(true)
    expect(s.apiClients).toEqual([])
  })

  it('the revision check still answers "unchanged" for a restricted role', async () => {
    const w = await officeAgent('suresh.patil')
    const s = await stateOf(w)
    expect((await w.get(`/api/state?rev=${s.rev}`).expect(200)).body).toEqual({ rev: s.rev, unchanged: true })
  })
})
