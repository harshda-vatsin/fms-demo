import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

// Phase 1 acceptance (hosted): real sign-in for every role, driver ID + PIN with lockout, server audit log, server-side demo date.
// Credentials come from .seed/credentials.local.txt (git-ignored); against the local dev API they are the dev defaults.
interface Creds { office: { role: string; username: string; password: string; name: string }[]; pin: string }
function creds(): Creds {
  if (process.env.E2E_USE_SEED_CREDS) try {
    const t = readFileSync('.seed/credentials.local.txt', 'utf8')
    const office = [...t.matchAll(/^\s+(\w+)\s+([a-z.]+)\s+(\S+)\s+\((.+)\)\s*$/gm)].map(m => ({ role: m[1], username: m[2], password: m[3], name: m[4] }))
    const pin = /PIN (\d+)/.exec(t)?.[1]
    if (office.length === 6 && pin) return { office, pin }
  } catch { /* fall through to the dev defaults */ }
  const names: Record<string, [string, string]> = { dispatcher: ['rakesh.meena', 'Rakesh Meena'], approver: ['anita.sharma', 'Anita Sharma'], accounts: ['vikram.joshi', 'Vikram Joshi'], workshop: ['suresh.patil', 'Suresh Patil'], admin: ['neha.kulkarni', 'Neha Kulkarni'], vendor: ['dinesh.rathore', 'Dinesh Rathore'] }
  return { office: Object.entries(names).map(([role, [username, name]]) => ({ role, username, name, password: 'dev-password' })), pin: '1234' }
}
const C = creds()
const acct = (role: string) => C.office.find(o => o.role === role)!
const T = (page: Page, id: string) => page.getByTestId(id)

async function signIn(page: Page, role: string, password?: string) {
  const a = acct(role)
  await T(page, 'login-user').fill(a.username); await T(page, 'login-pass').fill(password ?? a.password); await T(page, 'login-submit').click()
}
const api = (page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(async ([m, p, b]) => {
    const r = await fetch(p as string, { method: m as string, headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sfpl' }, body: b === undefined ? undefined : JSON.stringify(b) })
    return { status: r.status, body: await r.json().catch(() => ({})) }
  }, [method, path, body] as const)

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(T(page, 'login-form')).toBeVisible()
})
// Leave the environment clean: clear any lockouts the tests caused (reset is admin-only, demo-only).
test.afterEach(async ({ page }) => {
  await page.goto('/')
  // wait until the server check has finished: isVisible() does not wait, and the page first shows "Connecting…"
  await expect(T(page, 'login-form').or(T(page, 'signed-in-as'))).toBeVisible()
  if (await T(page, 'login-form').isVisible()) await signIn(page, 'admin')
  await expect(T(page, 'signed-in-as')).toBeVisible()
  await api(page, 'POST', '/api/demo/reset', { confirm: true })
})

test('health is up and touches the database; the app needs a sign-in first', async ({ page }) => {
  const h = await api(page, 'GET', '/api/health')
  expect(h.status).toBe(200); expect(h.body).toMatchObject({ ok: true, db: 'up' })
  await expect(T(page, 'nav-dashboard')).toHaveCount(0)               // nothing of the app is visible before sign-in
  expect((await api(page, 'GET', '/api/audit')).status).toBe(401)
})

test('wrong password is refused with a clear message and stays on the login screen', async ({ page }) => {
  await signIn(page, 'dispatcher', 'definitely-wrong')
  await expect(T(page, 'login-error')).toContainText('Invalid')
  await expect(T(page, 'login-form')).toBeVisible()
})

for (const role of ['dispatcher', 'approver', 'accounts', 'workshop', 'admin', 'vendor']) {
  test(`${role}: signs in with a named account, lands in the right role, and signs out`, async ({ page }) => {
    const a = acct(role)
    await signIn(page, role)
    await expect(T(page, 'signed-in-as')).toContainText(a.name)
    await expect(T(page, 'role-switch')).toHaveValue(role)              // the role switcher is kept, starting at the account's role
    await expect(T(page, 'user-name')).toHaveText(a.name)
    await T(page, 'signout-btn').click()
    await expect(T(page, 'login-form')).toBeVisible()
    expect((await api(page, 'GET', '/api/auth/me')).status).toBe(401)   // the session is really gone
  })
}

test('the session survives a reload; only an administrator account can use the role switcher as a demo aid', async ({ page }) => {
  await signIn(page, 'dispatcher')
  await expect(T(page, 'signed-in-as')).toBeVisible()
  await page.reload()
  await expect(T(page, 'signed-in-as')).toContainText(acct('dispatcher').name)
  await expect(T(page, 'role-switch')).toBeDisabled()             // a named dispatcher account cannot view as another role
  await T(page, 'signout-btn').click()
  await expect(T(page, 'login-form')).toBeVisible()
  await signIn(page, 'admin')
  await expect(T(page, 'signed-in-as')).toContainText(acct('admin').name)
  await T(page, 'role-switch').selectOption('approver')
  await expect(T(page, 'role-switch')).toHaveValue('approver')
})

test('office lockout: repeated wrong passwords lock the account, even for the right password', async ({ page }) => {
  for (let i = 0; i < 5; i++) await api(page, 'POST', '/api/auth/login', { username: acct('workshop').username, password: `wrong-${i}` })
  await signIn(page, 'workshop')                                       // the correct password
  await expect(T(page, 'login-error')).toContainText(/locked|Too many/i)
})

test('driver phone: ID + PIN signs in, a wrong PIN is refused, and repeated wrong PINs lock the driver', async ({ page }) => {
  await signIn(page, 'dispatcher')
  await T(page, 'driver-toggle').click()                               // the driver preview starts closed
  await expect(T(page, 'ph-emp')).toBeVisible()
  await T(page, 'ph-emp').fill('VND-D12'); await T(page, 'ph-pin').fill('0000'); await T(page, 'ph-login').click()
  await expect(page.getByTestId('toast-error').last()).toContainText('Invalid')
  await T(page, 'ph-pin').fill(C.pin); await T(page, 'ph-login').click()
  await expect(T(page, 'ph-driver-name')).toHaveText('Mangilal Rathore')
  await T(page, 'ph-logout').click()
  for (let i = 0; i < 5; i++) await api(page, 'POST', '/api/auth/driver-login', { empNo: 'VND-D13', pin: '0000' })
  await T(page, 'ph-emp').fill('VND-D13'); await T(page, 'ph-pin').fill(C.pin); await T(page, 'ph-login').click()
  await expect(page.getByTestId('toast-error').last()).toContainText(/locked|Too many/i)
})

test('a driver cannot use office endpoints, and office and driver sessions coexist', async ({ page }) => {
  await signIn(page, 'dispatcher')
  await T(page, 'driver-toggle').click()                               // the driver preview starts closed
  await T(page, 'ph-emp').fill('EMP-4101'); await T(page, 'ph-pin').fill(C.pin); await T(page, 'ph-login').click()
  await expect(T(page, 'ph-driver-name')).toBeVisible()
  expect((await api(page, 'GET', '/api/auth/me?as=driver')).body.user.role).toBe('driver')
  expect((await api(page, 'GET', '/api/auth/me')).body.user.role).toBe('dispatcher')   // office session untouched by the driver sign-in
})

test('the audit page shows the server log of sign-ins (admin)', async ({ page }) => {
  await signIn(page, 'admin')
  await page.goto('/#/audit')
  await expect(T(page, 'server-audit')).toBeVisible()
  await expect(T(page, 'server-audit-row').first()).toContainText(/login/)
  await expect(T(page, 'server-audit')).toContainText('Neha Kulkarni')
})

test('server-side demo date: set by the admin, seen by the server and by a fresh page load, then cleared', async ({ page }) => {
  await signIn(page, 'admin')
  await expect(T(page, 'signed-in-as')).toBeVisible()
  expect((await api(page, 'PUT', '/api/demo/date', { date: '2027-03-15' })).status).toBe(200)
  await page.reload()
  await expect(T(page, 'today-label')).toContainText('DEMO DATE')
  await expect(T(page, 'today-label')).toContainText('15')
  expect((await api(page, 'GET', '/api/auth/me')).body).toMatchObject({ demoDate: '2027-03-15', today: '2027-03-15' })
  expect((await api(page, 'PUT', '/api/demo/date', { date: null })).status).toBe(200)
  await page.reload()
  await expect(T(page, 'today-label')).not.toContainText('DEMO DATE')
})

test('response times: health, login and me (printed for the report)', async ({ page }) => {
  const t = async (label: string, f: () => Promise<unknown>) => { const s = Date.now(); await f(); console.log(`   ${label}: ${Date.now() - s} ms`) }
  await t('GET /api/health', () => api(page, 'GET', '/api/health'))
  await t('POST /api/auth/login', () => api(page, 'POST', '/api/auth/login', { username: acct('dispatcher').username, password: acct('dispatcher').password }))
  await t('GET /api/auth/me', () => api(page, 'GET', '/api/auth/me'))
})
