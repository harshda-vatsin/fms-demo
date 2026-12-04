import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { allowed, expectedRefusal, isHosted, openApp } from './open'

// Phase (a) acceptance: shell, navigation, role enforcement, demo-date re-basing, seeded exceptions.
// The app is opened straight from disk (file://) with every non-file request aborted, proving it works with no internet.
const APP = pathToFileURL(path.resolve('dist/index.html')).href

let external: string[] = []
let consoleErrors: string[] = []

test.beforeEach(async ({ page }) => {
  external = []; consoleErrors = []
  await page.route('**/*', route => {
    const u = route.request().url()
    if (allowed(u)) return route.continue()
    external.push(u); return route.abort()
  })
  page.on('console', m => { if (m.type() === 'error' && !expectedRefusal(m.text())) consoleErrors.push(m.text()) })
  page.on('pageerror', e => consoleErrors.push(String(e)))
  await openApp(page, APP)
  await expect(page.getByTestId('page-title')).toHaveText('Daily Transport Dashboard')
})
test.afterEach(() => {
  expect(external, 'no network requests').toEqual([])
  expect(consoleErrors, 'no console errors').toEqual([])
})

const role = (page: Page, r: string) => page.getByTestId('role-switch').selectOption(r)
const num = async (page: Page, id: string) => Number(await page.getByTestId(id).innerText())

test('dashboard (R-01) shows the status counts, own/hired split and seeded exceptions', async ({ page }) => {
  for (const k of ['planned', 'allocated', 'started', 'in_transit', 'delivered', 'closed', 'delayed', 'pending']) await expect(page.getByTestId(`kpi-${k}`)).toBeVisible()
  expect(await page.getByTestId('kpi-delayed').innerText()).toContain('1')
  await expect(page.getByTestId('own-hired')).toContainText('Own fleet')
  await expect(page.getByTestId('own-hired')).toContainText('Hired / vendor')
  // every exception type the brief asked to seed is present
  for (const id of ['ex-expired', 'ex-expiring', 'ex-leave', 'ex-erp', 'ex-dup', 'ex-km', 'ex-fastag']) expect(await num(page, id), id).toBeGreaterThan(0)
  await page.screenshot({ path: 'test-results/phase-a-dashboard.png', fullPage: false })
})

test('every module in the navigation opens for the admin', async ({ page }) => {
  await role(page, 'admin')
  const items = await page.locator('nav a').allInnerTexts()
  expect(items).toHaveLength(16)
  for (const n of ['trips', 'attendance', 'expenses', 'fleet', 'maintenance', 'workshop', 'inventory', 'approvals', 'reports', 'ai', 'audit', 'integrations', 'settings', 'demo', 'coverage']) {
    await page.getByTestId(`nav-${n}`).click()
    await expect(page.getByTestId('page-title')).toBeVisible()
    await expect(page.getByTestId('restricted')).toHaveCount(0)
  }
})

test('seeded exception data is visible on the right screens', async ({ page }) => {
  await page.getByTestId('nav-fleet').click(); await page.getByTestId('tab-docs').click()
  const docs = page.getByTestId('doc-table')
  await expect(docs).toContainText('12 d ago')               // VH-03 insurance expired 12 days ago
  await expect(docs).toContainText('in 20 d')                // VH-05 PUC expiring in 20 days
  await expect(docs.locator('tr', { hasText: 'RJ14 GC 4412' }).first()).toContainText('BLOCKED')
  await page.getByTestId('nav-attendance').click()
  await expect(page.getByTestId('att-table').locator('tr', { hasText: 'Mohan Lal' })).toContainText('leave')
  await expect(page.getByTestId('att-table')).toContainText('1450 m, outside')
  await page.getByTestId('nav-expenses').click()
  await page.getByTestId('only-exceptions').check()
  await expect(page.getByTestId('exp-table')).toContainText('duplicate')
  await expect(page.getByTestId('exp-table')).toContainText('ERP-422')
  await page.getByTestId('tab-feed').click()
  await expect(page.getByTestId('feed-table')).toContainText('unmatched (no trip)')
  await expect(page.getByTestId('feed-table')).toContainText('unmatched (unknown tag)')
  await page.getByTestId('nav-trips').click()
  await expect(page.getByTestId('trips-table')).toContainText('over')
})

test('Vendor role: restricted menu, hired-only data, forbidden URL is denied (DEMO-14 enforcement)', async ({ page }) => {
  await role(page, 'vendor')
  const nav = (await page.locator('nav a').allInnerTexts()).join('|')
  for (const hidden of ['Expenses', 'Approvals', 'Inventory', 'Settings', 'Audit', 'Integrations', 'Maintenance']) expect(nav).not.toContain(hidden)
  await page.getByTestId('nav-fleet').click()
  const rows = page.getByTestId('veh-table').getByTestId('row')
  await expect(rows).toHaveCount(3)
  expect(await rows.allInnerTexts()).toEqual(expect.arrayContaining([expect.stringContaining('RJ19')]))
  for (const t of await rows.allInnerTexts()) { expect(t).toContain('Hired'); expect(t).not.toContain('RJ14') }
  await page.evaluate(() => { location.hash = '#/expenses' })
  await expect(page.getByTestId('restricted')).toBeVisible()
  await page.evaluate(() => { location.hash = '#/settings' })
  await expect(page.getByTestId('restricted')).toBeVisible()
  await page.getByTestId('nav-trips').click()
  for (const t of await page.getByTestId('trips-table').getByTestId('row').allInnerTexts()) expect(t).toContain('Hired')
})

test('Workshop cannot approve; Approver can, with full decision history (APR-001/002)', async ({ page }) => {
  await role(page, 'workshop')
  await page.getByTestId('nav-approvals').click()
  await expect(page.getByTestId('no-decide-note')).toBeVisible()
  await page.getByTestId('apr-table').getByTestId('row').first().click()
  await expect(page.getByTestId('apr-detail')).toBeVisible()
  await expect(page.getByTestId('apr-approve')).toHaveCount(0)

  await role(page, 'approver')
  await page.getByTestId('nav-approvals').click()
  await page.getByTestId('apr-table').getByTestId('row').filter({ hasText: 'KM extension' }).filter({ hasText: 'pending' }).first().click()
  await page.getByTestId('apr-reject').click()                                  // reject without comment must be refused
  await expect(page.getByTestId('toast-error')).toContainText('comment is required')
  await page.getByTestId('apr-comment').fill('Diversion not pre-approved')
  await page.getByTestId('apr-reject').click()
  await expect(page.getByTestId('apr-history')).toContainText('Anita Sharma')
  await expect(page.getByTestId('apr-history')).toContainText('Diversion not pre-approved')
  await expect(page.getByTestId('apr-approve')).toHaveCount(0)                  // decided requests cannot be decided again
})

test('demo-date override re-bases every seeded date (user addition #1)', async ({ page }) => {
  await role(page, 'admin')
  await page.getByTestId('nav-settings').click()
  await page.getByTestId('demo-date-input').fill('2028-06-01')
  await page.getByTestId('demo-date-apply').click()
  await expect(page.getByTestId('effective-date')).toHaveText('2028-06-01')
  await expect(page.getByTestId('today-label')).toContainText('01 Jun 2028')
  await expect(page.getByTestId('today-label')).toContainText('DEMO DATE')
  await page.getByTestId('nav-fleet').click(); await page.getByTestId('tab-docs').click()
  await expect(page.getByTestId('doc-table')).toContainText('12 d ago')
  await expect(page.getByTestId('doc-table')).toContainText('in 20 d')
  await page.getByTestId('nav-dashboard').click()
  for (const id of ['ex-expired', 'ex-leave', 'ex-erp', 'ex-dup', 'ex-km', 'ex-fastag']) expect(await num(page, id), id).toBeGreaterThan(0)
})

test('expiring-document policy toggle changes the allocation effect (BR-01 warn vs block)', async ({ page }) => {
  await role(page, 'admin')
  await page.getByTestId('nav-fleet').click(); await page.getByTestId('tab-docs').click()
  const puc = page.getByTestId('doc-table').locator('tr', { hasText: 'RJ14 GD 3095' }).filter({ hasText: 'PUC' })
  await expect(puc).toContainText('WARN')
  await page.getByTestId('nav-settings').click()
  await page.getByTestId('expiring-policy').selectOption('block')
  await page.getByTestId('nav-fleet').click(); await page.getByTestId('tab-docs').click()
  await expect(page.getByTestId('doc-table').locator('tr', { hasText: 'RJ14 GD 3095' }).filter({ hasText: 'PUC' })).toContainText('BLOCKED')
})

test('works fully offline and Reset restores seeded state', async ({ page, context }) => {
  if (!isHosted) await context.setOffline(true)   // hosted: the data is on the server, so only the Reset half applies
  await role(page, 'approver')
  await page.getByTestId('nav-approvals').click()
  await page.getByTestId('apr-table').getByTestId('row').filter({ hasText: 'pending' }).first().click()
  await page.getByTestId('apr-approve').click()
  await page.getByTestId('reset-btn').click()
  await expect(page.getByTestId('toast-info')).toContainText('reset')
  await page.getByTestId('apr-table').getByTestId('row').filter({ hasText: 'pending' }).first().click()
  await expect(page.getByTestId('apr-approve')).toBeVisible()
})
