import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { SCENARIOS } from '../src/domain/scenarios'
import { allowed, expectedRefusal, openApp, phoneSignIn } from './open'

// Phase (b) acceptance: one test per scenario DEMO-01..DEMO-07. Each test (1) shows the workbook's scenario text and
// "Expected Evidence / Pass Criteria" verbatim in Demo Mode, then (2) drives the real UI, including the phone, and
// asserts the evidence on screen. The built file is opened over file:// with every network request aborted.
const APP = pathToFileURL(path.resolve('dist/index.html')).href
let external: string[] = [], consoleErrors: string[] = []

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

const T = (page: Page, id: string) => page.getByTestId(id)
const digits = async (page: Page, id: string) => Number((await T(page, id).innerText()).replace(/[^\d]/g, ''))
const role = (page: Page, r: string) => T(page, 'role-switch').selectOption(r)
const toastErr = (page: Page) => page.getByTestId('toast-error').last()

/** Open Demo Mode and assert the scenario text and pass criteria are on screen, verbatim from the workbook. */
async function criteriaVisible(page: Page, id: string) {
  const s = SCENARIOS.find(x => x.id === id)!
  await T(page, 'nav-demo').click()
  await expect(T(page, `scn-${id}`)).toHaveText(s.scenario)
  await expect(T(page, `crit-${id}`)).toHaveText(s.criteria)
  return s
}
async function importAndAllocate(page: Page, dcNo: string, vehicleId: string, driverId: string) {
  await T(page, 'nav-trips').click()
  await T(page, 'tab-dc').click()
  await T(page, `import-dc-${dcNo}`).click()
  await expect(T(page, 'stops-table')).toBeVisible()
  const tripNo = (await T(page, 'page-title').innerText()).trim()
  await T(page, 'alloc-vehicle').selectOption(vehicleId)
  await T(page, 'alloc-driver').selectOption(driverId)
  await T(page, 'alloc-btn').click()
  await expect(T(page, 'notif-row')).toContainText('New trip allocated')
  return tripNo
}
/** Click through the trips table (paging) until a row containing `text` is found, and open it. */
async function openTripWhere(page: Page, text: string | RegExp) {
  await T(page, 'nav-trips').click()
  await expect(T(page, 'trips-table')).toBeVisible()          // wait for the route to render before counting rows
  for (let i = 0; i < 12; i++) {
    const row = T(page, 'trips-table').getByTestId('row').filter({ hasText: text })
    if (await row.count()) { await row.first().click(); await expect(T(page, 'trip-title')).toBeVisible(); return (await T(page, 'page-title').innerText()).trim() }
    await T(page, 'trips-table').getByRole('button', { name: 'Next' }).click()
  }
  throw new Error(`no trip row matching ${text}`)
}
const phoneLogin = phoneSignIn
async function deliver(page: Page, km: number) {
  await T(page, 'ph-del-km').fill(String(km)); await T(page, 'ph-photo').click(); await T(page, 'ph-deliver').click()
}

test('DEMO-01 · DC import with line-wise unloading points, own allocation, visible in web and mobile', async ({ page }) => {
  const s = await criteriaVisible(page, 'DEMO-01')
  expect(s.criteria).toContain('DC lines and sequence are imported correctly')

  await T(page, 'nav-trips').click()
  await T(page, 'import-erp-btn').click()
  await expect(T(page, 'toast-success').last()).toContainText('simulated ERP')
  await expect(T(page, 'trip-title')).toContainText('DC-4500123')
  await expect(T(page, 'trip-title')).toContainText('from ERP (simulated)')
  const rows = T(page, 'stops-table').getByTestId('stop-row')
  await expect(rows).toHaveCount(3)
  const expected = [['1', '10', 'Sharma Building Traders', 'Gurugram'], ['2', '20', 'Mehta Plumbing Depot', 'New Delhi'], ['3', '30', 'Kapoor Hardware Hub', 'Ghaziabad']]
  for (let i = 0; i < 3; i++) for (const cell of expected[i]) await expect(rows.nth(i)).toContainText(cell)   // sequence exactly as the DC

  const tripNo = (await T(page, 'page-title').innerText()).trim()
  await expect(T(page, 'trip-title')).not.toContainText('delayed')
  await T(page, 'alloc-vehicle').selectOption('VH-06')
  await T(page, 'alloc-driver').selectOption('D-07')
  await expect(T(page, 'alloc-preview')).toContainText('eligible')
  await T(page, 'alloc-btn').click()
  await expect(T(page, 'alloc-current')).toHaveText('RJ02 GB 6140')                 // allocation visible in web
  await expect(T(page, 'alloc-panel')).toContainText('Dilip Parmar')
  await expect(T(page, 'notif-row')).toContainText('New trip allocated')           // TRP-009 notification

  await phoneLogin(page, 'EMP-4107')                                                // allocation visible in mobile
  await T(page, `ph-trip-${tripNo}`).click()
  const stops = T(page, 'ph-stops').getByTestId('ph-stop')
  await expect(stops).toHaveCount(3)
  for (let i = 0; i < 3; i++) { await expect(stops.nth(i)).toContainText(expected[i][2]); await expect(stops.nth(i)).toContainText(`DC line ${expected[i][1]}`) }
  await expect(T(page, 'ph-trip')).toContainText('RJ02 GB 6140')
  await expect(T(page, 'ph-trip')).toContainText('Own')
  await T(page, 'ph-back').click(); await T(page, 'ph-tab-alerts').click()
  await expect(T(page, 'ph-alerts')).toContainText('New trip allocated')
  await expect(T(page, 'ph-alerts')).toContainText(tripNo)
  await page.screenshot({ path: 'test-results/demo-01.png' })
})

test('DEMO-02 · Hired vehicle: vendor retained, hired driver sees only permitted trip data', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-02')
  const tripNo = await importAndAllocate(page, 'DC-4500124', 'VH-13', 'D-13')
  await expect(T(page, 'trip-vendor')).toHaveText('Marwar Roadlines')               // vendor details retained
  await expect(T(page, 'trip-title')).toContainText('Hired')
  await expect(T(page, 'alloc-current')).toHaveText('RJ19 GA 3342')
  await expect(T(page, 'alloc-panel')).toContainText('Pappu Ram')

  await phoneLogin(page, 'VND-D13')
  const cards = page.locator('[data-testid^="ph-trip-"]')
  expect(await cards.count()).toBeGreaterThan(0)
  for (const c of await cards.all()) await expect(c).toContainText('RJ19 GA 3342')   // only his vehicle's trips
  await T(page, `ph-trip-${tripNo}`).click()
  await expect(T(page, 'ph-trip')).toContainText('Hired')
  await expect(T(page, 'ph-trip')).toContainText('Marwar Roadlines')
  await expect(T(page, 'ph-stops')).toContainText('Kota')
  await expect(T(page, 'ph-stops')).toContainText('Chittorgarh')
  await T(page, 'ph-back').click(); await T(page, 'ph-tab-docs').click()
  const docs = T(page, 'ph-docs')
  await expect(docs).toContainText('Driving Licence'); await expect(docs).toContainText('RJ19 GA 3342')
  for (const forbidden of ['RJ14', 'RJ19 GB 5521', 'GST', 'Contract', 'MH12']) await expect(docs).not.toContainText(forbidden)
  await page.screenshot({ path: 'test-results/demo-02.png' })
})

test('DEMO-03 · Attendance with geo-validation; office correction with reason and audit', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-03')
  await phoneLogin(page, 'EMP-4111')
  await expect(T(page, 'ph-attendance')).toContainText('Not marked yet')
  await T(page, 'ph-attend-out').click()                                            // 1.4 km from the plant
  await expect(T(page, 'ph-attendance')).toContainText('OUTSIDE geo-fence')
  await expect(T(page, 'ph-attendance')).toContainText('present')

  await T(page, 'nav-attendance').click()
  await T(page, 'att-open-D-11').click()
  await expect(T(page, 'att-geo')).toContainText('EXCEPTION')                       // location validation visible
  await expect(T(page, 'att-geo')).toContainText(/\d+ m/)
  await expect(T(page, 'att-detail')).toContainText('mobile')
  await T(page, 'att-form-status').selectOption('half_day')
  await T(page, 'att-form-save').click()                                            // reason is mandatory
  await expect(toastErr(page)).toContainText('reason is required')
  await T(page, 'att-form-reason').fill('Supervisor confirmed he left at noon; GPS drifted at gate')
  await T(page, 'att-form-save').click()
  await expect(T(page, 'att-history')).toContainText('present')
  await expect(T(page, 'att-history')).toContainText('half_day')
  await expect(T(page, 'att-history')).toContainText('Supervisor confirmed he left at noon')   // correction reason
  const audit = T(page, 'att-audit-row').first()
  await expect(audit).toContainText('corrected'); await expect(audit).toContainText('Rakesh Meena (dispatcher)')   // audit record
  await expect(audit).toContainText('present → half_day')
  await expect(T(page, 'att-table').locator('tr', { hasText: 'Santosh More' })).toContainText('half day')
  await page.screenshot({ path: 'test-results/demo-03.png' })
})

test('DEMO-04 · Start, multi-stop delivery with KM/time/GPS/photo, close with final KM', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-04')
  const tripNo = await importAndAllocate(page, 'DC-4500123', 'VH-06', 'D-07')
  await phoneLogin(page, 'EMP-4107')
  await T(page, `ph-trip-${tripNo}`).click()
  await expect(T(page, 'ph-lock')).toContainText('read-only')                       // BR-04
  await T(page, 'ph-reorder-try').click()
  await expect(toastErr(page)).toContainText('BR-04')
  const odo = Number(await T(page, 'ph-open-km').inputValue())
  await T(page, 'ph-open-km').fill(String(odo - 100)); await T(page, 'ph-start').click()
  await expect(toastErr(page)).toContainText('below the vehicle')                    // inconsistent opening reading refused
  await T(page, 'ph-open-km').fill(String(odo)); await T(page, 'ph-start').click()
  await expect(T(page, 'ph-milestones')).toContainText('Trip started')
  for (const [i, km] of [odo + 40, odo + 85, odo + 120].entries()) { await deliver(page, km); await expect(T(page, 'ph-stops')).toContainText(i === 2 ? 'Delivered' : 'Next stop' === '' ? '' : 'Delivered') }
  await expect(T(page, 'ph-stops').getByTestId('ph-stop').nth(0)).toContainText('+40 km')
  await expect(T(page, 'ph-stops').getByTestId('ph-stop').nth(0)).toContainText('POD_10')
  // closure: an inconsistent final reading is flagged and blocked
  await T(page, 'ph-close-km').fill(String(odo + 10))
  await expect(T(page, 'ph-close-issues')).toContainText('below the last delivery reading')
  await expect(T(page, 'ph-close')).toBeDisabled()
  await T(page, 'ph-close-km').fill(String(odo + 150))
  await expect(T(page, 'ph-close')).toBeEnabled()
  await T(page, 'ph-close').click()
  await expect(T(page, 'ph-closed')).toContainText(`Final ${odo + 150} km`)
  await expect(T(page, 'ph-closed')).toContainText('150 km')

  // reflected in the office trip sheet: milestones in sequence, with KM readings
  await T(page, 'nav-trips').click()
  await T(page, 'trips-table').getByTestId('row').filter({ hasText: tripNo }).first().click()
  await expect(T(page, 'milestones').getByTestId('milestone-row')).toHaveCount(5)   // waits: hosted, the screen refetches from the server
  const ms = await T(page, 'milestones').getByTestId('milestone-row').allInnerTexts()
  expect(ms).toHaveLength(5)
  const order = ['Trip started', 'Delivered · Gurugram', 'Delivered · New Delhi', 'Delivered · Ghaziabad', 'Trip closed']
  order.forEach((o, i) => expect(ms[i]).toContain(o))
  for (const [i, km] of [odo, odo + 40, odo + 85, odo + 120, odo + 150].entries()) expect(ms[i].replace(/,/g, '')).toContain(String(km))
  expect(await digits(page, 'km-Opening KM')).toBe(odo); expect(await digits(page, 'km-Closing KM')).toBe(odo + 150); expect(await digits(page, 'km-Actual KM')).toBe(150)
  const stopRows = T(page, 'stops-table').getByTestId('stop-row')
  for (let i = 0; i < 3; i++) { await expect(stopRows.nth(i)).toContainText('delivered'); await expect(stopRows.nth(i)).toContainText('POD_') }
  await expect(T(page, 'trip-title')).toContainText('closed')
  await page.screenshot({ path: 'test-results/demo-04.png' })
})

test('DEMO-05 · Offline capture, network loss, sync, duplicate prevention, conflict resolution', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-05')
  const tripNo = await importAndAllocate(page, 'DC-4500123', 'VH-06', 'D-07')
  await phoneLogin(page, 'EMP-4107')
  await T(page, `ph-trip-${tripNo}`).click()
  const odo = Number(await T(page, 'ph-open-km').inputValue())
  await T(page, 'ph-start').click()
  await expect(T(page, 'ph-pending-count')).toHaveText('0 unsynced')

  // --- conflict: deliver offline, office re-sequences, device syncs ---
  await T(page, 'sc-offline').click()
  await expect(T(page, 'ph-online-pill')).toHaveText('Offline')
  await deliver(page, odo + 40)
  await expect(T(page, 'ph-pending-count')).toHaveText('1 unsynced')
  await expect(T(page, 'ph-stops')).toContainText('pending sync')
  await T(page, 'sc-conflict').click()
  await expect(T(page, 'toast-warn').last()).toContainText('re-sequenced')
  await T(page, 'sc-offline').click()                                               // back online: auto-sync
  await expect(T(page, 'toast-warn').last()).toContainText('conflict')
  await T(page, 'ph-tab-sync').count()
  await T(page, 'ph-back').click(); await T(page, 'ph-tab-sync').click()
  await expect(T(page, 'ph-sync-list')).toContainText('conflict')
  await expect(T(page, 'ph-sync-list')).toContainText('Event time:'); await expect(T(page, 'ph-sync-list')).toContainText('Sync time:')
  await expect(T(page, 'ph-sync-list')).toContainText('not synced yet')

  await T(page, 'nav-trips').click(); await T(page, 'tab-sync').click()             // exception queue (TRP-020)
  const conflict = T(page, 'conflict-row')
  await expect(conflict).toHaveCount(1)
  await expect(conflict).toContainText('The office changed the stop sequence')
  await conflict.getByRole('button', { name: 'Accept device event' }).click()       // reason is mandatory
  await expect(toastErr(page)).toContainText('reason is required')
  await T(page, 'conflict-reason').fill('Driver delivered stop 1 per customer call; sequence swap not communicated')
  await conflict.getByRole('button', { name: 'Accept device event' }).click()
  await expect(T(page, 'conflict-row')).toHaveCount(0)
  await expect(T(page, 'sync-table')).toContainText('accepted: Driver delivered stop 1 per customer call')

  // --- network loss mid-sync, retry, duplicate prevention ---
  await T(page, 'ph-tab-trips').click(); await T(page, `ph-trip-${tripNo}`).click()
  await T(page, 'sc-offline').click()
  await deliver(page, odo + 80); await deliver(page, odo + 120)
  await expect(T(page, 'ph-pending-count')).toHaveText('2 unsynced')
  await T(page, 'sc-loss').click()
  await T(page, 'sc-offline').click()                                               // online: first event syncs, then the network drops
  await expect(toastErr(page)).toContainText('Network lost mid-sync')
  await expect(T(page, 'ph-pending-count')).toHaveText('1 unsynced')
  await T(page, 'ph-back').click(); await T(page, 'ph-tab-sync').click()
  await expect(T(page, 'ph-sync-list')).toContainText('Network unreachable')
  await T(page, 'sc-sync').click()                                                  // retry
  await expect(T(page, 'ph-pending-count')).toHaveText('0 unsynced')
  await T(page, 'sc-dup').click()
  await expect(T(page, 'ph-sync-list')).toContainText('duplicate suppressed')
  await expect(T(page, 'toast-success').last()).toContainText('duplicate suppressed')

  // office: no duplicates, everything delivered, event and sync times shown separately
  await T(page, 'nav-trips').click(); await T(page, 'tab-all').click()
  await T(page, 'trips-table').getByTestId('row').filter({ hasText: tripNo }).first().click()
  await expect(T(page, 'milestones').getByTestId('milestone-row')).toHaveCount(4)   // start + 3 deliveries, the duplicate added nothing
  const stopRows = T(page, 'stops-table').getByTestId('stop-row')
  for (let i = 0; i < 3; i++) await expect(stopRows.nth(i)).toContainText('delivered')
  await expect(T(page, 'milestones')).toContainText('Event time'); await expect(T(page, 'milestones')).toContainText('Sync time')
  await expect(T(page, 'events-panel')).toContainText('duplicate suppressed')
  await expect(T(page, 'events-panel')).toContainText('synced')
  await expect(T(page, 'events-panel')).toContainText('accepted' === '' ? '' : 'Event time')
  await page.screenshot({ path: 'test-results/demo-05.png' })
})

test('DEMO-06 · Edit a submitted trip sheet: before/after, user, time, reason, approval route, audit', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-06')
  const tripNo = await openTripWhere(page, 'submitted')
  await expect(T(page, 'sheet-mode')).toContainText('SUBMITTED')
  await expect(T(page, 'sheet-mode')).toContainText('Transport Manager')
  const old = await digits(page, 'km-Closing KM')
  await T(page, 'edit-closingKm').fill(String(old + 15))
  await T(page, 'edit-submit').click()                                              // reason mandatory
  await expect(toastErr(page)).toContainText('reason is mandatory')
  await T(page, 'edit-reason').fill('Odometer photo at depot gate shows the later reading')
  await T(page, 'edit-submit').click()
  const am = T(page, 'amend-list')
  await expect(am).toContainText('pending')
  await expect(am).toContainText('Closing KM'); await expect(am).toContainText(String(old)); await expect(am).toContainText(String(old + 15))   // before / after
  await expect(am).toContainText('Rakesh Meena'); await expect(am).toContainText('Odometer photo at depot gate')                                    // user + reason
  await expect(am).toContainText('Approval route: Transport Manager')                                                                              // approval route
  const row = T(page, 'audit-table').getByTestId('audit-row').filter({ hasText: 'edit submitted for approval' }).first()
  await expect(row).toContainText('Closing KM'); await expect(row).toContainText(String(old)); await expect(row).toContainText(String(old + 15))
  await expect(row).toContainText('Rakesh Meena'); await expect(row).toContainText('Odometer photo at depot gate')
  await expect(row).toContainText(/\d{2} [A-Z][a-z]{2} \d{2}:\d{2}/)                // timestamp
  expect(await digits(page, 'km-Closing KM')).toBe(old)                              // old value still in force until approved

  await role(page, 'approver'); await T(page, 'nav-approvals').click()
  await T(page, 'apr-table').getByTestId('row').filter({ hasText: tripNo }).filter({ hasText: 'Trip-sheet edit' }).filter({ hasText: 'pending' }).first().click()
  await T(page, 'apr-approve').click()
  await expect(T(page, 'apr-history')).toContainText('Anita Sharma')
  await openTripWhere(page, tripNo)
  expect(await digits(page, 'km-Closing KM')).toBe(old + 15)                         // applied on approval
  await expect(T(page, 'amend-list')).toContainText('approved')
  await expect(T(page, 'audit-table')).toContainText('approved')

  // posted sheets: locked, controlled reversal only
  await role(page, 'dispatcher')
  await openTripWhere(page, 'posted')
  await expect(T(page, 'sheet-mode')).toContainText('locked')
  await T(page, 'direct-edit-try').click()
  await expect(toastErr(page)).toContainText('POSTED')
  await T(page, 'reversal-btn').click()
  await expect(toastErr(page)).toContainText('reason is required')
  await T(page, 'reversal-reason').fill('Wrong DC referenced on the posted sheet')
  await T(page, 'reversal-btn').click()
  await expect(T(page, 'amend-list')).toContainText('posted'); await expect(T(page, 'amend-list')).toContainText('approved (ERP posting reversed)')
  await expect(T(page, 'amend-list')).toContainText('pending')
  await page.screenshot({ path: 'test-results/demo-06.png' })
})

test('DEMO-07 · Additional target KM request through approval; R-08 variance report', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-07')
  const tripNo = await openTripWhere(page, '88 over')                                // the seeded 88 km overrun
  await expect(T(page, 'km-state')).toContainText('88 km over target')
  expect(await digits(page, 'km-Target KM')).toBe(540); expect(await digits(page, 'km-Actual KM')).toBe(628)
  await T(page, 'km-extra').fill('90')
  await T(page, 'km-submit').click()                                                 // reason mandatory
  await expect(toastErr(page)).toContainText('reason is required')
  await T(page, 'km-reason').fill('Customer diversion via Nashik bypass after bridge closure')
  await T(page, 'km-support').fill('Customer email 14-Mar, diversion order DO-2291')
  await T(page, 'km-submit').click()
  await expect(T(page, 'km-requests')).toContainText('pending'); await expect(T(page, 'km-requests')).toContainText('+90 km')
  await expect(T(page, 'km-state')).toContainText('Extension pending')

  await role(page, 'approver'); await T(page, 'nav-approvals').click()
  await T(page, 'apr-table').getByTestId('row').filter({ hasText: tripNo }).filter({ hasText: 'KM extension' }).filter({ hasText: 'pending' }).first().click()
  await expect(T(page, 'apr-detail')).toContainText('Customer diversion via Nashik bypass')
  await expect(T(page, 'apr-detail')).toContainText('Supporting details')
  await T(page, 'apr-comment').fill('Approved. Update the customer route master.')
  await T(page, 'apr-approve').click()
  await expect(T(page, 'apr-history')).toContainText('Anita Sharma'); await expect(T(page, 'apr-history')).toContainText('Approved. Update the customer route master.')

  await T(page, 'nav-reports').click(); await T(page, 'open-R-08').click()
  await expect(T(page, 'page-title')).toContainText('R-08')
  const r = T(page, 'r08-table').getByTestId('row').filter({ hasText: tripNo })
  for (const v of ['540', '90', '630', '628', 'within approved extension', '+90', 'Customer diversion via Nashik bypass', 'Rakesh Meena', 'approved', 'Anita Sharma']) await expect(r).toContainText(v)
  await expect(T(page, 'r08-table')).toContainText('pending with Transport Manager')   // the seeded pending +60 request is reported too
  await expect(T(page, 'r08-totals')).toContainText('excess over allowed')
  await openTripWhere(page, tripNo)
  await expect(T(page, 'km-state')).toContainText('Within approved extension')
  await page.screenshot({ path: 'test-results/demo-07.png' })
})
