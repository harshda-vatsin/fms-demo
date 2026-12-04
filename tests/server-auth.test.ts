import jwt from 'jsonwebtoken'
import request from 'supertest'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { accountDefs, insertAccounts } from '../server/accounts'
import { createApp } from '../server/app'
import { loadConfig } from '../server/config'
import type { Db } from '../server/db'
import { memoryDb } from '../server/testdb'
import { can, USERS } from '../src/domain/permissions'
import type { Role } from '../src/domain/types'

const SECRET = 'test-secret-test-secret-test-secret-0123'
const cfg = loadConfig({ JWT_SECRET: SECRET, DEMO_MODE: '1', COOKIE_SECURE: '0', BCRYPT_COST: '4', MAX_FAILED_LOGINS: '3', LOCK_MINUTES: '15' })
const PIN = '4821'
const pwOf = (username: string) => `pw-${username}-S3cret`
const H = { 'X-Requested-With': 'sfpl' }

let db: Db, app: ReturnType<typeof createApp>
beforeAll(async () => {
  db = await memoryDb()
  await insertAccounts(db, accountDefs(), a => (a.kind === 'driver' ? PIN : pwOf(a.username)), 4)
  app = createApp(db, cfg)
}, 60000)
beforeEach(async () => {
  await db.query("update app_users set failed_attempts = 0, locked_until = null, status = 'active'")
  await db.query('truncate table audit_log restart identity')
  await db.query('delete from demo_settings')
})

const office = (username: string) => request(app).post('/api/auth/login').set(H).send({ username, password: pwOf(username) })
const agentAs = async (username: string) => { const a = request.agent(app); await a.post('/api/auth/login').set(H).send({ username, password: pwOf(username) }).expect(200); return a }
const actions = async () => (await db.query<{ action: string }>('select action from audit_log order by id')).rows.map(r => r.action)

describe('accounts', () => {
  it('has one named office account per role and one driver account per seeded driver, with hashed secrets only', async () => {
    const r = await db.query<{ kind: string; n: number }>('select kind, count(*)::int as n from app_users group by kind')
    expect(Object.fromEntries(r.rows.map(x => [x.kind, x.n]))).toEqual({ office: USERS.length, driver: 18 })
    const h = await db.query<{ secret_hash: string }>('select secret_hash from app_users')
    for (const x of h.rows) expect(x.secret_hash).toMatch(/^\$2[aby]\$/)
    expect(JSON.stringify(h.rows)).not.toContain(PIN)
  })
})

describe('office login', () => {
  it('signs in with a httpOnly session cookie and never returns the hash', async () => {
    const res = await office('rakesh.meena')
    expect(res.status).toBe(200)
    expect(res.body.user).toMatchObject({ name: 'Rakesh Meena', role: 'dispatcher', kind: 'office' })
    expect(JSON.stringify(res.body)).not.toMatch(/secret|hash|\$2/)
    const cookie = String(res.headers['set-cookie'])
    expect(cookie).toMatch(/sfpl_office=/); expect(cookie).toMatch(/HttpOnly/i); expect(cookie).toMatch(/SameSite=Lax/i)
    expect(await actions()).toEqual(['login'])
  })
  it('refuses a wrong password and an unknown user with the same message', async () => {
    const wrong = await request(app).post('/api/auth/login').set(H).send({ username: 'rakesh.meena', password: 'nope' })
    const none = await request(app).post('/api/auth/login').set(H).send({ username: 'nobody.here', password: 'nope' })
    expect(wrong.status).toBe(401); expect(none.status).toBe(401)
    expect(wrong.body.error.message).toBe(none.body.error.message)
    expect(await actions()).toEqual(['login_failed', 'login_failed'])
  })
  it('locks after the configured number of failures, even for the right password, and unlocks when the time passes', async () => {
    for (let i = 0; i < 2; i++) await request(app).post('/api/auth/login').set(H).send({ username: 'anita.sharma', password: 'bad' }).expect(401)
    const third = await request(app).post('/api/auth/login').set(H).send({ username: 'anita.sharma', password: 'bad' })
    expect(third.status).toBe(423)
    await office('anita.sharma').expect(423)                          // correct password is refused while locked
    expect(await actions()).toEqual(['login_failed', 'login_failed', 'account_locked', 'login_blocked_locked'])
    await db.query("update app_users set locked_until = now() - interval '1 minute' where username = 'anita.sharma'")
    await office('anita.sharma').expect(200)                          // lock expired
    const row = (await db.query<{ failed_attempts: number }>("select failed_attempts from app_users where username = 'anita.sharma'")).rows[0]
    expect(row.failed_attempts).toBe(0)
  })
  it('a successful login resets earlier failures', async () => {
    await request(app).post('/api/auth/login').set(H).send({ username: 'vikram.joshi', password: 'bad' }).expect(401)
    await office('vikram.joshi').expect(200)
    for (let i = 0; i < 2; i++) await request(app).post('/api/auth/login').set(H).send({ username: 'vikram.joshi', password: 'bad' }).expect(401)
    await office('vikram.joshi').expect(200)                          // would be locked if the first failure still counted
  })
  it('rejects malformed input and requests without the CSRF header', async () => {
    await request(app).post('/api/auth/login').set(H).send({ username: 'x' }).expect(400)
    await request(app).post('/api/auth/login').set(H).send({ username: ['a'], password: 'b' }).expect(400)
    await request(app).post('/api/auth/login').send({ username: 'rakesh.meena', password: pwOf('rakesh.meena') }).expect(403)
  })
})

describe('driver login (ID + PIN)', () => {
  it('signs in a hired driver by vendor ID and an own driver by employee ID', async () => {
    const hired = await request(app).post('/api/auth/driver-login').set(H).send({ empNo: 'VND-D12', pin: PIN })
    expect(hired.status).toBe(200)
    expect(hired.body.user).toMatchObject({ name: 'Mangilal Rathore', role: 'driver', kind: 'driver', driverId: 'D-12', vendorId: 'V-01' })
    await request(app).post('/api/auth/driver-login').set(H).send({ empNo: 'emp-4101', pin: PIN }).expect(200)   // case-insensitive ID
  })
  it('locks a driver after repeated wrong PINs', async () => {
    for (let i = 0; i < 2; i++) await request(app).post('/api/auth/driver-login').set(H).send({ empNo: 'EMP-4105', pin: '0000' }).expect(401)
    await request(app).post('/api/auth/driver-login').set(H).send({ empNo: 'EMP-4105', pin: '0000' }).expect(423)
    await request(app).post('/api/auth/driver-login').set(H).send({ empNo: 'EMP-4105', pin: PIN }).expect(423)
  })
  it('keeps the two login kinds apart', async () => {
    await request(app).post('/api/auth/login').set(H).send({ username: 'EMP-4101', password: PIN }).expect(401)
    await request(app).post('/api/auth/driver-login').set(H).send({ empNo: 'rakesh.meena', pin: pwOf('rakesh.meena') }).expect(401)
  })
})

describe('sessions and deactivation', () => {
  it('me needs a session; a tampered or wrongly signed token is refused', async () => {
    await request(app).get('/api/auth/me').expect(401)
    const forged = jwt.sign({ sub: '00000000-0000-0000-0000-000000000000' }, 'some-other-secret-some-other-secret-1234')
    await request(app).get('/api/auth/me').set('Cookie', `sfpl_office=${forged}`).expect(401)
    await request(app).get('/api/auth/me').set('Cookie', 'sfpl_office=not.a.jwt').expect(401)
    const a = await agentAs('rakesh.meena')
    expect((await a.get('/api/auth/me').expect(200)).body.user.username).toBe('rakesh.meena')
  })
  it('an expired token is refused', async () => {
    const id = (await db.query<{ id: string }>("select id from app_users where username = 'rakesh.meena'")).rows[0].id
    const old = jwt.sign({ sub: id }, SECRET, { expiresIn: -10 })
    await request(app).get('/api/auth/me').set('Cookie', `sfpl_office=${old}`).expect(401)
  })
  it('deactivating an account blocks new logins and ends the live session at once', async () => {
    const a = await agentAs('suresh.patil')
    await a.get('/api/auth/me').expect(200)
    await db.query("update app_users set status = 'inactive' where username = 'suresh.patil'")
    await a.get('/api/auth/me').expect(401)
    const res = await office('suresh.patil')
    expect(res.status).toBe(403); expect(res.body.error.code).toBe('ACCOUNT_INACTIVE')
    await db.query("update app_users set status = 'inactive' where username = 'EMP-4102'")
    await request(app).post('/api/auth/driver-login').set(H).send({ empNo: 'EMP-4102', pin: PIN }).expect(403)
  })
  it('logout is audited and clears the cookie', async () => {
    const a = await agentAs('rakesh.meena')
    const res = await a.post('/api/auth/logout').set(H).expect(200)
    expect(String(res.headers['set-cookie'])).toMatch(/sfpl_office=;/)
    expect(await actions()).toEqual(['login', 'logout'])
  })
})

describe('roles and the audit log', () => {
  it('only roles with audit.view can read the log, using the same permission table as the web app', async () => {
    for (const u of USERS) {
      const username = u.name.toLowerCase().replace(/[^a-z]+/g, '.')
      const a = await agentAs(username)
      const res = await a.get('/api/audit')
      expect(res.status, u.role).toBe(can(u.role as Role, 'audit.view') ? 200 : 403)
    }
  })
  it('a driver session can never read the audit log or use office endpoints', async () => {
    const a = request.agent(app)
    await a.post('/api/auth/driver-login').set(H).send({ empNo: 'VND-D12', pin: PIN }).expect(200)
    await a.get('/api/audit').expect(401)                                   // no office session
    await a.get('/api/auth/me').expect(401)                                 // office me, not the driver's
    expect((await a.get('/api/auth/me?as=driver').expect(200)).body.user.driverId).toBe('D-12')
  })
  it('an office session and a driver session coexist in one browser and stay separate', async () => {
    const a = await agentAs('rakesh.meena')
    await a.post('/api/auth/driver-login').set(H).send({ empNo: 'EMP-4101', pin: PIN }).expect(200)
    expect((await a.get('/api/auth/me').expect(200)).body.user.username).toBe('rakesh.meena')
    expect((await a.get('/api/auth/me?as=driver').expect(200)).body.user.username).toBe('EMP-4101')
    await a.post('/api/auth/logout').set(H).send({ kind: 'driver' }).expect(200)
    await a.get('/api/auth/me?as=driver').expect(401)
    await a.get('/api/auth/me').expect(200)                                 // office session untouched
  })
  it('returns entries newest first in the shape the web audit screen uses, and can filter', async () => {
    const a = await agentAs('neha.kulkarni')
    const res = await a.get('/api/audit?entity=Session').expect(200)
    expect(res.body.entries[0]).toMatchObject({ entity: 'Session', action: 'login', user: 'Neha Kulkarni', role: 'admin' })
    expect(Object.keys(res.body.entries[0])).toEqual(expect.arrayContaining(['id', 'ts', 'entityId', 'entityLabel', 'user', 'role']))
    expect((await a.get('/api/audit?entity=Nothing').expect(200)).body.entries).toEqual([])
  })
  it('the audit log is append-only at the database level', async () => {
    await office('rakesh.meena')
    await expect(db.query("update audit_log set action = 'edited'")).rejects.toThrow(/append-only/)
    await expect(db.query('delete from audit_log')).rejects.toThrow(/append-only/)
  })
})

describe('health and demo controls', () => {
  it('health touches the database and needs no sign-in', async () => {
    const res = await request(app).get('/api/health').expect(200)
    expect(res.body).toMatchObject({ ok: true, db: 'up' })
    expect(typeof res.body.ms).toBe('number')
  })
  it('server-side date override: admin sets it, everyone sees it, bad dates are refused, null clears it', async () => {
    const admin = await agentAs('neha.kulkarni'), dsp = await agentAs('rakesh.meena')
    await dsp.put('/api/demo/date').set(H).send({ date: '2027-03-15' }).expect(403)
    await admin.put('/api/demo/date').set(H).send({ date: '2027-02-30' }).expect(400)
    await admin.put('/api/demo/date').set(H).send({ date: '15-03-2027' }).expect(400)
    await admin.put('/api/demo/date').set(H).send({ date: '2027-03-15' }).expect(200)
    expect((await dsp.get('/api/auth/me').expect(200)).body).toMatchObject({ today: '2027-03-15', demoDate: '2027-03-15' })
    expect((await dsp.get('/api/demo/date').expect(200)).body.today).toBe('2027-03-15')
    expect((await admin.get('/api/audit?entity=Demo').expect(200)).body.entries[0]).toMatchObject({ action: 'demo_date_set', newValue: '2027-03-15' })
    await admin.put('/api/demo/date').set(H).send({ date: null }).expect(200)
    expect((await dsp.get('/api/auth/me').expect(200)).body.demoDate).toBeNull()
  })
  it('reset needs an admin and an explicit confirm; it clears the log, lockouts and the date, then records itself', async () => {
    const admin = await agentAs('neha.kulkarni'), dsp = await agentAs('rakesh.meena')
    await admin.put('/api/demo/date').set(H).send({ date: '2027-03-15' }).expect(200)
    for (let i = 0; i < 3; i++) await request(app).post('/api/auth/login').set(H).send({ username: 'vikram.joshi', password: 'bad' })
    await dsp.post('/api/demo/reset').set(H).send({ confirm: true }).expect(403)
    await admin.post('/api/demo/reset').set(H).send({}).expect(400)
    await admin.post('/api/demo/reset').set(H).send({ confirm: true }).expect(200)
    expect(await actions()).toEqual(['demo_reset'])
    await office('vikram.joshi').expect(200)                           // lockout was cleared
    expect((await admin.get('/api/auth/me').expect(200)).body.demoDate).toBeNull()
  })
  it('demo endpoints do not exist when demo mode is off', async () => {
    const prod = createApp(db, loadConfig({ JWT_SECRET: SECRET, COOKIE_SECURE: '0', BCRYPT_COST: '4' }))
    const a = request.agent(prod)
    await a.post('/api/auth/login').set(H).send({ username: 'neha.kulkarni', password: pwOf('neha.kulkarni') }).expect(200)
    await a.post('/api/demo/reset').set(H).send({ confirm: true }).expect(404)
    await a.put('/api/demo/date').set(H).send({ date: '2027-03-15' }).expect(404)
    await a.get('/api/demo/date').expect(404)
  })
  it('refuses to start without a strong JWT secret', () => {
    expect(() => loadConfig({})).toThrow(/JWT_SECRET/)
    expect(() => loadConfig({ JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/)
  })
})
