import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { SCENARIOS } from '../src/domain/scenarios'

// Phase (c) acceptance: the three Phase (b) gaps, then one test per scenario DEMO-08..DEMO-13. Each DEMO test first shows the
// workbook's scenario text and "Expected Evidence / Pass Criteria" verbatim in Demo Mode, then drives the real UI and asserts the
// evidence on screen. Built file opened over file:// with every network request aborted.
const APP = pathToFileURL(path.resolve('dist/index.html')).href
let external: string[] = [], consoleErrors: string[] = []

test.beforeEach(async ({ page }) => {
  external = []; consoleErrors = []
  await page.route('**/*', route => {
    const u = route.request().url()
    if (u.startsWith('file:') || u.startsWith('data:') || u.startsWith('blob:')) return route.continue()
    external.push(u); return route.abort()
  })
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()) })
  page.on('pageerror', e => consoleErrors.push(String(e)))
  await page.goto(APP)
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
const toastOk = (page: Page) => page.getByTestId('toast-success').last()

async function criteriaVisible(page: Page, id: string) {
  const s = SCENARIOS.find(x => x.id === id)!
  await T(page, 'nav-demo').click()
  await expect(T(page, `scn-${id}`)).toHaveText(s.scenario)
  await expect(T(page, `crit-${id}`)).toHaveText(s.criteria)
  await expect(T(page, `crit-${id}`).locator('xpath=ancestor::tr').getByText('Phase (c): built')).toBeVisible()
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
async function openTripWhere(page: Page, text: string | RegExp) {
  await T(page, 'nav-trips').click()
  await expect(T(page, 'trips-table')).toBeVisible()
  for (let i = 0; i < 12; i++) {
    const row = T(page, 'trips-table').getByTestId('row').filter({ hasText: text })
    if (await row.count()) { await row.first().click(); await expect(T(page, 'trip-title')).toBeVisible(); return }
    await T(page, 'trips-table').getByRole('button', { name: 'Next' }).click()
  }
  throw new Error(`no trip row matching ${text}`)
}
async function phoneLogin(page: Page, empNo: string) { await T(page, `ph-quick-${empNo}`).click(); await expect(T(page, 'ph-online-pill')).toBeVisible() }
async function deliver(page: Page, km: number) { await T(page, 'ph-del-km').fill(String(km)); await T(page, 'ph-photo').click(); await T(page, 'ph-deliver').click() }
async function approveInInbox(page: Page, typeLabel: string, hasText: string | RegExp, comment = 'Approved') {
  await T(page, 'nav-approvals').click()
  await T(page, 'apr-table').getByTestId('row').filter({ hasText: typeLabel }).filter({ hasText }).filter({ hasText: 'pending' }).first().click()
  await T(page, 'apr-comment').fill(comment)
  await T(page, 'apr-approve').click()
  await expect(T(page, 'apr-history')).toContainText('Anita Sharma')
}

// ---------------------------------------------------------------- Phase (b) gaps
test('GAP · TRP-011 loading and dispatch milestones in the driver flow', async ({ page }) => {
  const tripNo = await importAndAllocate(page, 'DC-4500123', 'VH-06', 'D-07')
  await phoneLogin(page, 'EMP-4107')
  await T(page, `ph-trip-${tripNo}`).click()
  const odo = Number(await T(page, 'ph-open-km').inputValue())
  await T(page, 'ph-start').click()
  await expect(T(page, 'ph-load-step')).toContainText('Step 1 of 3')
  await T(page, 'ph-arrive').click()
  await expect(T(page, 'ph-load-step')).toContainText('Step 2 of 3')
  await T(page, 'ph-load-km').fill(String(odo + 2))
  await T(page, 'ph-load-done').click()
  await expect(toastErr(page)).toContainText('loading photo')                        // photo is mandatory
  await T(page, 'ph-load-photo').click(); await T(page, 'ph-load-done').click()
  await expect(T(page, 'ph-load-step')).toContainText('Step 3 of 3')
  await T(page, 'ph-dispatch').click()
  await expect(toastErr(page)).toContainText('dispatch document')
  await T(page, 'ph-disp-photo').click(); await T(page, 'ph-dispatch').click()
  await expect(T(page, 'ph-load-step')).toContainText('Dispatched')
  for (const m of ['Arrived at loading', 'Loading done', 'Dispatched']) await expect(T(page, 'ph-milestones')).toContainText(m)
  // the office trip sheet shows each milestone with its own event time, sync time and the start-load KM
  const rows = await T(page, 'milestones').getByTestId('milestone-row').allInnerTexts()
  expect(rows).toHaveLength(4)
  expect(rows[1]).toContain('Arrived at loading'); expect(rows[2]).toContain('Loading done'); expect(rows[3]).toContain('Dispatched')
  expect(rows[2].replace(/,/g, '')).toContain(String(odo + 2))
  await expect(T(page, 'milestones')).toContainText('Event time'); await expect(T(page, 'milestones')).toContainText('Sync time')
})

test('GAP · TRP-001 authorised manual trip entry beside Import from ERP', async ({ page }) => {
  await T(page, 'nav-trips').click()
  await expect(T(page, 'import-erp-btn')).toBeVisible()
  await T(page, 'manual-trip-btn').click()
  await T(page, 'mf-submit').click()
  await expect(toastErr(page)).toContainText('reason is required')
  await T(page, 'mf-reason').fill('Approved by branch head; urgent sample order, no DC raised yet')
  await T(page, 'mf-submit').click()
  await expect(toastErr(page)).toContainText('at least one unloading point')
  await T(page, 'mf-c1').fill('ABC Traders'); await T(page, 'mf-t1').fill('Sikar')
  await T(page, 'mf-submit').click()
  await expect(toastOk(page)).toContainText('Manual trip created')
  await expect(T(page, 'trip-title')).toContainText('Manual entry (non-ERP)')
  await expect(T(page, 'stops-table').getByTestId('stop-row')).toHaveCount(1)
  await expect(T(page, 'stops-table')).toContainText('Sikar')
  await T(page, 'alloc-vehicle').selectOption('VH-04'); await T(page, 'alloc-driver').selectOption('D-04')
  await T(page, 'alloc-btn').click()
  await expect(T(page, 'alloc-current')).toHaveText('RJ14 GC 7781')
  await expect(T(page, 'audit-table')).toContainText('created manually'); await expect(T(page, 'audit-table')).toContainText('urgent sample order')
})

test('GAP · BR-07 on-screen approved exception to close with a missing photo, recording approver and reason', async ({ page }) => {
  const tripNo = await importAndAllocate(page, 'DC-4500123', 'VH-06', 'D-07')
  await phoneLogin(page, 'EMP-4107')
  await T(page, `ph-trip-${tripNo}`).click()
  const odo = Number(await T(page, 'ph-open-km').inputValue())
  await T(page, 'ph-start').click()
  await T(page, 'ph-del-km').fill(String(odo + 40))
  await T(page, 'ph-deliver').click()
  await expect(toastErr(page)).toContainText('photo')                                // no photo and no reason: refused
  await T(page, 'ph-nophoto-toggle').click(); await T(page, 'ph-nophoto-reason').fill('Phone camera cracked')
  await T(page, 'ph-deliver').click()
  await deliver(page, odo + 80); await deliver(page, odo + 120)
  await T(page, 'ph-close-km').fill(String(odo + 150))
  await expect(T(page, 'ph-close-issues')).toContainText('Delivery proof (photo) missing at Gurugram')
  await expect(T(page, 'ph-close')).toBeDisabled()
  await expect(T(page, 'proof-missing')).toContainText('Photo not captured: Phone camera cracked')   // office sees the gap

  await T(page, 'closure-exc-reason').fill('Camera fault confirmed with driver by phone; delivery acknowledged by customer')
  await T(page, 'closure-exc-btn').click()                                           // dispatcher can only request
  await expect(T(page, 'closure-exc-pending')).toContainText('pending with the Transport Manager')
  await role(page, 'approver')
  await approveInInbox(page, 'Closure exception', tripNo, 'Accepted: customer acknowledgement on file')
  await openTripWhere(page, tripNo)
  const exc = T(page, 'exceptions-list')
  await expect(exc).toContainText('approved by Anita Sharma'); await expect(exc).toContainText('requested by Rakesh Meena')
  await expect(exc).toContainText('Camera fault confirmed with driver by phone')
  await expect(T(page, 'ph-close-issues')).toContainText('approved exception recorded')
  await expect(T(page, 'ph-close')).toBeEnabled()
  await T(page, 'ph-close').click()
  await expect(T(page, 'ph-closed')).toContainText(`Final ${odo + 150} km`)
})

// ---------------------------------------------------------------- DEMO-08
test('DEMO-08 · FASTag and fuel capture, validation, approval, ERP posting and reconciliation', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-08')
  await role(page, 'accounts')
  await T(page, 'nav-expenses').click()

  // statement feed and reconciliation: unmatched items, import with linkage
  await T(page, 'tab-feed').click()
  await expect(T(page, 'recon-fastag')).toContainText('open')
  const feed = T(page, 'feed-table').getByTestId('row')
  await expect(feed.filter({ hasText: 'unmatched (unknown tag)' })).toHaveCount(1)
  await expect(feed.filter({ hasText: 'unmatched (no trip)' })).toHaveCount(1)
  await feed.filter({ hasText: 'unmatched (unknown tag)' }).getByRole('button').click()
  await expect(toastErr(page)).toContainText('not mapped to any vehicle')
  await feed.filter({ hasText: 'unmatched (no trip)' }).getByRole('button').click()
  await expect(toastErr(page)).toContainText('give a reason')
  await T(page, 'feed-reason').fill('Vehicle on a local run; no trip raised')
  await feed.filter({ hasText: 'unmatched (no trip)' }).getByRole('button').click()
  await expect(toastOk(page)).toContainText('vehicle only')
  await feed.filter({ hasText: 'matches TR-' }).first().getByRole('button').click()
  await expect(toastOk(page)).toContainText(/on TR-\d+/)                              // linked to vehicle and trip
  await expect(T(page, 'feed-table')).toContainText('imported')
  await expect(T(page, 'recon-fastag')).toContainText('open')                          // the unknown tag keeps the statement unreconciled

  // capture a fuel bill with validation and attachment
  await T(page, 'tab-capture').click()
  await T(page, 'cap-sample').click()
  await T(page, 'cap-submit').click()
  await expect(toastErr(page)).toContainText('attach the fuel bill')                   // mandatory document
  await T(page, 'cap-attach').click()
  await T(page, 'cap-amount').fill('9000')
  await T(page, 'cap-submit').click()
  await expect(toastErr(page)).toContainText('does not match litres')                  // amount validation
  await T(page, 'cap-amount').fill('9150')
  await T(page, 'cap-submit').click()
  await expect(T(page, 'exp-detail')).toBeVisible()
  await expect(T(page, 'exp-vehicle')).toHaveText('RJ14 GB 2288')                      // BR-10 linkage
  await expect(T(page, 'exp-trip')).toContainText(/TR-\d+/)
  await expect(T(page, 'exp-evidence')).toContainText('fuel_bill_1.jpg')
  const keys = T(page, 'exp-keys')                                                      // BR-08 keys on screen
  for (const k of ['RJ14 GB 2288', '₹9150', 'Fuel / Diesel', 'INV-90417']) await expect(keys).toContainText(k)
  await expect(T(page, 'exp-dup-result')).toContainText('No other live expense matches')

  // verify -> approve (different role) -> post; force the ERP failure, then retry
  await T(page, 'exp-verify').click()
  await role(page, 'accounts'); await expect(T(page, 'exp-approve')).toHaveCount(0)   // Accounts cannot approve
  await role(page, 'approver'); await T(page, 'exp-approve').click()
  await role(page, 'accounts')
  await T(page, 'erp-fail-btn').click()
  await expect(T(page, 'erp-fail-banner')).toBeVisible()
  await T(page, 'exp-post').click()
  await expect(toastErr(page)).toContainText('ERP-503')
  await expect(T(page, 'exp-erp')).toContainText('ERP-503: Oracle posting service unavailable (simulated)')   // error reason on screen
  await expect(T(page, 'exp-attempts')).toContainText('Attempts 1')
  await T(page, 'erp-fail-btn').click()                                                 // clear the forced failure
  await expect(T(page, 'exp-post')).toHaveText('Retry posting')
  await T(page, 'exp-post').click()
  await expect(T(page, 'exp-erp')).toContainText(/ERP document ERP-JV-\d+/)            // ERP document number on screen
  await expect(T(page, 'exp-attempts')).toContainText('Attempts 2')
  await expect(T(page, 'exp-attempts')).toContainText('ERP-expense_posting-EX-')       // same idempotency key on the retry
  await expect(T(page, 'exp-history')).toContainText('erp posting failed'); await expect(T(page, 'exp-history')).toContainText('erp posted')
  await expect(T(page, 'exp-post')).toHaveCount(0)                                      // posted: cannot post twice

  // Submit duplicate: flagged with the matching keys, cannot proceed, cancelled without deleting
  await T(page, 'dup-btn').click()
  await expect(page.getByTestId('toast-warn').last()).toContainText('Duplicate detected')
  await expect(T(page, 'exp-dup-result')).toContainText(/Duplicate of EX-\d+/)
  await expect(T(page, 'exp-keys')).toContainText('INV-90417')
  await T(page, 'exp-verify').click()
  await expect(toastErr(page)).toContainText('duplicate')
  await T(page, 'exp-delete').click()
  await expect(toastErr(page)).toContainText('BR-09')
  await T(page, 'exp-reason').fill('Same bill keyed twice')
  await T(page, 'exp-cancel').click()
  await expect(T(page, 'exp-history')).toContainText('cancelled'); await expect(T(page, 'exp-history')).toContainText('Same bill keyed twice')

  // the seeded failed ERP posting: error reason visible, retry works
  await T(page, 'only-exceptions').check()
  await T(page, 'exp-table').getByTestId('row').filter({ hasText: 'ERP-422' }).first().click()
  await expect(T(page, 'exp-erp')).toContainText('ERP-422')
  await expect(T(page, 'exp-post')).toHaveText('Retry posting')
  await T(page, 'exp-post').click()
  await expect(T(page, 'exp-erp')).toContainText(/ERP document ERP-JV-\d+/)
  await page.screenshot({ path: 'test-results/demo-08.png' })
})

// ---------------------------------------------------------------- DEMO-09
test('DEMO-09 · Statutory documents: versions, expiry, reminders, allocation block and warning', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-09')
  await role(page, 'admin')
  await T(page, 'nav-fleet').click(); await T(page, 'tab-docs').click()
  const alerts = T(page, 'doc-alerts')
  await expect(alerts).toContainText('EXPIRED 12 day(s) ago: allocation blocked')
  await expect(alerts).toContainText('expires in 20 day(s)')
  await expect(alerts).toContainText('30-day reminder crossed')
  await expect(alerts).toContainText('reminder queued (simulated)')

  // allocation control: expired insurance blocks, then a renewed version clears it
  await T(page, 'probe-vehicle').selectOption('VH-03'); await T(page, 'probe-driver').selectOption('D-03')
  await expect(T(page, 'probe-result')).toContainText('Insurance expired')
  await expect(T(page, 'probe-result')).toContainText('BR-01')
  await T(page, 'doc-owner-type').selectOption('vehicle'); await T(page, 'doc-owner').selectOption('VH-03'); await T(page, 'doc-kind').selectOption('Insurance')
  await T(page, 'doc-number').fill('POL/RJ14GC4412/2701')
  await T(page, 'doc-save').click()
  await expect(toastErr(page)).toContainText('Attach the document')
  await T(page, 'doc-attach').click()
  await T(page, 'doc-save').click()
  await expect(toastOk(page)).toContainText('saved as a new version')
  await expect(T(page, 'probe-result')).not.toContainText('Insurance expired')
  await page.getByLabel('Search table').fill('RJ14 GC 4412')
  await T(page, 'doc-table').getByTestId('row').filter({ hasText: 'Insurance' }).first().click()
  const vers = T(page, 'doc-versions').getByTestId('doc-version-row')
  await expect(vers).toHaveCount(3)                                                    // version history kept
  await expect(vers.first()).toContainText('v3'); await expect(vers.first()).toContainText('current'); await expect(vers.first()).toContainText('POL/RJ14GC4412/2701')
  await expect(vers.first()).toContainText('Insurance_RJ14GC4412_v3.pdf')
  await expect(vers.last()).toContainText('v1')

  // warning vs block for a document that is only expiring
  await T(page, 'probe-vehicle').selectOption('VH-05'); await T(page, 'probe-driver').selectOption('D-05')
  await expect(T(page, 'probe-result')).toContainText('⚠'); await expect(T(page, 'probe-result')).toContainText('PUC expires in 19 day(s)')
  await T(page, 'nav-settings').click()
  await T(page, 'expiring-policy').selectOption('block')
  await T(page, 'reminder-days').fill('60, 30, 7'); await T(page, 'reminder-save').click()
  await T(page, 'nav-fleet').click(); await T(page, 'tab-docs').click()
  await expect(T(page, 'doc-alerts').locator('xpath=ancestor::section')).toContainText('thresholds: 60, 30, 7')
  await T(page, 'probe-vehicle').selectOption('VH-05'); await T(page, 'probe-driver').selectOption('D-05')
  await expect(T(page, 'probe-result')).toContainText('⛔'); await expect(T(page, 'probe-result')).toContainText('PUC expires in 19 day(s)')

  // move the clock forward without re-seeding: the PUC genuinely expires and the alert escalates
  await T(page, 'nav-settings').click()
  await T(page, 'expiring-policy').selectOption('warn')
  await T(page, 'advance-30').click()
  await expect(T(page, 'today-label')).toContainText('DEMO DATE')
  await T(page, 'nav-fleet').click(); await T(page, 'tab-docs').click()
  await expect(T(page, 'doc-alerts')).toContainText('EXPIRED 10 day(s) ago')                  // PUC: 20 days left, 30 days later
  await page.getByLabel('Search table').fill('RJ14 GD 3095')
  await expect(T(page, 'doc-table').locator('tr', { hasText: 'PUC' })).toContainText('BLOCKED')
  await page.getByLabel('Search table').fill('RJ14 GC 4412')
  await expect(T(page, 'doc-table').locator('tr', { hasText: 'Insurance' }).first()).toContainText('v3 of 3')  // data kept
  await page.screenshot({ path: 'test-results/demo-09.png' })
})

// ---------------------------------------------------------------- DEMO-10
test('DEMO-10 · Maintenance and accident records with photos and invoices; costs and documents in vehicle history', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-10')
  await role(page, 'workshop')
  await T(page, 'nav-maintenance').click(); await T(page, 'tab-rec').click()
  await T(page, 'mnt-new').click()
  await T(page, 'mnt-vehicle').selectOption('VH-05')
  await T(page, 'mnt-desc').fill('Radiator hose replaced')
  await T(page, 'mnt-labour').fill('900'); await T(page, 'mnt-parts').fill('1850'); await T(page, 'mnt-downtime').fill('6')
  await T(page, 'mnt-submit').click()
  await expect(toastErr(page)).toContainText('Invoice number is required')
  await T(page, 'mnt-invoice').fill('SAW-5521')
  await T(page, 'mnt-attach').click(); await T(page, 'mnt-attach').click()
  await expect(T(page, 'mnt-files')).toContainText('invoice_1.pdf'); await expect(T(page, 'mnt-files')).toContainText('invoice_2.pdf')
  await T(page, 'mnt-submit').click()
  await expect(toastOk(page)).toContainText('RJ14 GD 3095 history')
  await page.getByLabel('Search table').fill('RJ14 GD 3095')                          // searchable by vehicle
  const rec = T(page, 'mnt-table').getByTestId('row')
  await expect(rec).toHaveCount(1)
  for (const v of ['Radiator hose replaced', '₹2,750', 'SAW-5521', 'invoice_1.pdf']) await expect(rec.first()).toContainText(v)

  await T(page, 'tab-acc').click()
  await T(page, 'acc-new').click()
  await T(page, 'acc-vehicle').selectOption('VH-05'); await T(page, 'acc-driver').selectOption('D-05')
  await T(page, 'acc-location').fill('NH48 near Shahpura'); await T(page, 'acc-severity').selectOption('major')
  await T(page, 'acc-estimate').fill('41500'); await T(page, 'acc-claim').fill('CLM-9921'); await T(page, 'acc-police').fill('FIR/SHP/118')
  await T(page, 'acc-desc').fill('Side swipe at a toll queue')
  await T(page, 'acc-photo').click(); await T(page, 'acc-photo').click(); await T(page, 'acc-invoice').click()
  await expect(T(page, 'acc-files')).toContainText('photo_2.jpg'); await expect(T(page, 'acc-files')).toContainText('estimate_1.pdf')
  await T(page, 'acc-submit').click()
  await expect(toastOk(page)).toContainText('Incident recorded against RJ14 GD 3095')
  await page.getByLabel('Search table').fill('Shahpura')
  await expect(T(page, 'acc-table').getByTestId('row')).toHaveCount(1)
  await expect(T(page, 'acc-table')).toContainText('2 / 1')                              // photos / invoices

  await T(page, 'tab-hist').click()
  await T(page, 'hist-vehicle').selectOption('VH-05')
  await expect(T(page, 'hist-mcost')).toHaveText('₹2,750'); await expect(T(page, 'hist-acost')).toHaveText('₹41,500'); await expect(T(page, 'hist-total')).toHaveText('₹44,250')
  const hm = T(page, 'hist-maint-row').first()
  for (const v of ['Radiator hose replaced', '₹2,750', 'SAW-5521', 'invoice_1.pdf', 'invoice_2.pdf']) await expect(hm).toContainText(v)
  const ha = T(page, 'hist-acc-row').first()
  for (const v of ['major', 'NH48 near Shahpura', '₹41,500', '2 photo(s)', 'estimate_1.pdf', 'CLM-9921']) await expect(ha).toContainText(v)
  await expect(T(page, 'hist-docs')).toContainText('PUC'); await expect(T(page, 'hist-docs')).toContainText('Insurance')
  await expect(T(page, 'hist-tyres')).toContainText('RL')                                  // fitted tyres of RJ14 GD 3095
  await page.screenshot({ path: 'test-results/demo-10.png' })
})

// ---------------------------------------------------------------- DEMO-11
test('DEMO-11 · Tyre register: unique number, fit, move between positions, history, KM and lifecycle', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-11')
  await role(page, 'workshop')
  await T(page, 'nav-maintenance').click(); await T(page, 'tab-tyre').click()
  await T(page, 'tyre-no').fill('MRF-27-009001'); await T(page, 'tyre-cost').fill('25500')
  await T(page, 'tyre-register').click()
  await expect(toastOk(page)).toContainText('registered in store')
  await T(page, 'tyre-no').fill('mrf-27-009001'); await T(page, 'tyre-cost').fill('25500')
  await T(page, 'tyre-register').click()
  await expect(toastErr(page)).toContainText('already exists. Tyre numbers are unique')   // uniqueness
  await page.getByLabel('Search table').fill('MRF-27-009001')
  await expect(T(page, 'tyre-table').getByTestId('row')).toHaveCount(1)
  await T(page, 'tyre-table').getByTestId('row').first().click()

  await T(page, 'tyre-fit-vehicle').selectOption('VH-07'); await T(page, 'tyre-fit-pos').selectOption('RLO')
  await T(page, 'tyre-fit').click()
  await expect(T(page, 'tyre-active')).toHaveText('RJ02 GA 9013 · RLO')
  await T(page, 'tyre-fit-vehicle').selectOption('VH-07'); await T(page, 'tyre-fit-pos').selectOption('RRO')
  await T(page, 'tyre-fit').click()                                                       // BR-11: already active in a position
  await expect(toastErr(page)).toContainText('already ACTIVE at RLO')
  await expect(T(page, 'tyre-active')).toHaveText('RJ02 GA 9013 · RLO')

  await T(page, 'tyre-move-vehicle').selectOption('VH-07'); await T(page, 'tyre-move-pos').selectOption('RRO')
  await T(page, 'tyre-move').click()
  await expect(toastErr(page)).toContainText('reason is required')
  await T(page, 'tyre-move-reason').fill('Rotation')
  await T(page, 'tyre-move').click()
  await expect(T(page, 'tyre-active')).toHaveText('RJ02 GA 9013 · RRO')
  await T(page, 'tyre-move-vehicle').selectOption('VH-06'); await T(page, 'tyre-move-pos').selectOption('FL')
  await T(page, 'tyre-move-reason').fill('Moved to the 10-wheeler')
  await T(page, 'tyre-move').click()
  await expect(T(page, 'tyre-active')).toHaveText('RJ02 GB 6140 · FL')
  const ev = T(page, 'tyre-history').getByTestId('tyre-event')
  await expect(ev).toHaveCount(4)
  const texts = await ev.allInnerTexts()
  expect(texts.map(t => t.split('\t')[1])).toEqual(['move', 'rotate', 'fit', 'purchase'])          // newest first
  expect(texts[0]).toContain('RJ02 GB 6140 · FL'); expect(texts[0]).toContain('Moved from RJ02 GA 9013 · RRO')
  expect(texts[2]).toContain('RJ02 GA 9013 · RLO'); expect(texts[1]).toContain('RJ02 GA 9013 · RRO')
  await expect(T(page, 'tyre-actions')).toContainText('In service'); await expect(T(page, 'tyre-actions')).toContainText('KM run')

  // KM and lifecycle on a seeded, already-running tyre; removal to retread blocks refitting
  await page.getByLabel('Search table').fill('RJ14 GB 1234')
  const seeded = T(page, 'tyre-table').getByTestId('row').first()
  await expect(seeded).toContainText('fitted'); await expect(seeded).toContainText(/\d{1,3},\d{3}/)       // KM run
  await expect(seeded).toContainText('In service')
  await page.getByLabel('Search table').fill('MRF-27-009001')
  await T(page, 'tyre-table').getByTestId('row').first().click()
  await T(page, 'tyre-remove-dest').selectOption('retreading'); await T(page, 'tyre-remove-note').fill('Worn to 3 mm')
  await T(page, 'tyre-remove').click()
  await expect(T(page, 'tyre-table').getByTestId('row').first()).toContainText('Out for retread')
  await T(page, 'tyre-fit-vehicle').selectOption('VH-07'); await T(page, 'tyre-fit-pos').selectOption('RLO')
  await T(page, 'tyre-fit').click()
  await expect(toastErr(page)).toContainText('out for retreading')
  await page.screenshot({ path: 'test-results/demo-11.png' })
})

// ---------------------------------------------------------------- DEMO-12
test('DEMO-12 · Workshop job card: estimate approval, labour, parts from stock, closure and reconciliation', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-12')
  await role(page, 'workshop')
  await T(page, 'nav-workshop').click()
  await T(page, 'jc-new').click()
  await T(page, 'jc-vehicle').selectOption('VH-07')
  await T(page, 'jc-complaint').fill('Engine overheating'); await T(page, 'jc-inspection').fill('Radiator hose cracked'); await T(page, 'jc-estimate-in').fill('25000')
  await T(page, 'jc-create').click()
  await expect(T(page, 'page-title')).toHaveText('JC-0413')
  await expect(T(page, 'jc-status')).toHaveText('open')
  await T(page, 'jc-submit-estimate').click()
  await expect(toastOk(page)).toContainText('over the ₹10000 limit')
  await expect(T(page, 'jc-status')).toHaveText('estimate pending')
  await expect(T(page, 'jc-approval')).toContainText('pending with the Transport Manager')
  await T(page, 'nav-approvals').click()
  await expect(T(page, 'no-decide-note')).toBeVisible()                                   // Workshop cannot approve its own estimate
  await role(page, 'approver')
  await approveInInbox(page, 'Job-card estimate', 'JC-0413', 'Overheating is a safety risk, approved')
  await role(page, 'workshop')
  await T(page, 'nav-workshop').click()
  await T(page, 'jc-table').getByTestId('row').filter({ hasText: 'Engine overheating' }).first().click()
  await expect(T(page, 'jc-status')).toHaveText('wip')
  await expect(T(page, 'jc-approval')).toContainText('approved')

  await T(page, 'lb-op').fill('Replace radiator hose'); await T(page, 'lb-hrs').fill('3'); await T(page, 'lb-add').click()
  await T(page, 'lb-op').fill('Coolant flush'); await T(page, 'lb-hrs').fill('1.5'); await T(page, 'lb-rate').fill('400'); await T(page, 'lb-add').click()
  await expect(T(page, 'jc-labour').getByTestId('labour-row')).toHaveCount(2)
  await T(page, 'pt-item').selectOption('IT-02'); await T(page, 'pt-qty').fill('999'); await T(page, 'pt-issue').click()
  await expect(toastErr(page)).toContainText('in stock')                                   // cannot issue more than on hand
  await T(page, 'pt-qty').fill('3'); await T(page, 'pt-issue').click()
  await T(page, 'pt-item').selectOption('IT-01'); await T(page, 'pt-qty').fill('20'); await T(page, 'pt-issue').click()
  await expect(T(page, 'jc-parts').getByTestId('part-row')).toHaveCount(2)
  await T(page, 'pt-return-qty').fill('1')
  await T(page, 'jc-parts').getByTestId('part-row').first().getByTestId('part-return').click()
  await expect(T(page, 'jc-parts').getByTestId('part-row').first()).toContainText('2')
  await expect(T(page, 'jc-moves').getByTestId('move-row')).toHaveCount(3)                 // issue, issue, return
  await expect(T(page, 'recon-labour')).toHaveText('₹1,950'); await expect(T(page, 'recon-parts')).toHaveText('₹8,960')
  await expect(T(page, 'recon-total')).toHaveText('₹10,910'); await expect(T(page, 'recon-stock')).toHaveText('₹8,960')

  await T(page, 'jc-close').count()
  await T(page, 'jc-qc').click()
  await expect(T(page, 'jc-status')).toHaveText('qc')
  await T(page, 'jc-close').click()
  await expect(T(page, 'jc-status')).toHaveText('closed')
  await expect(T(page, 'recon-history')).toHaveText('₹10,910')
  await expect(T(page, 'recon-ok')).toContainText('Reconciles')
  await expect(T(page, 'page-title')).toHaveText('JC-0413')

  // the same cost is in the vehicle history, and the stock balances moved by exactly what the job card used
  await T(page, 'nav-maintenance').click(); await T(page, 'tab-hist').click()
  await T(page, 'hist-vehicle').selectOption('VH-07')
  const h = T(page, 'hist-maint-row').first()
  await expect(h).toContainText('Engine overheating'); await expect(h).toContainText('₹10,910'); await expect(h).toContainText('JC-0413')
  await T(page, 'nav-inventory').click()
  await expect(T(page, 'onhand-FLT-OIL-TT')).toHaveText('15 Nos'); await expect(T(page, 'onhand-ENG-15W40-L')).toHaveText('112 L')
  await page.screenshot({ path: 'test-results/demo-12.png' })
})

// ---------------------------------------------------------------- DEMO-13
test('DEMO-13 · Stock adjustment and clearance with reason, approval, audit and updated balance/value', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-13')
  await role(page, 'workshop')
  await T(page, 'nav-inventory').click()
  await expect(T(page, 'onhand-WPR-BLD-24')).toHaveText('18 Nos')
  await T(page, 'tab-adjust').click()
  await T(page, 'adj-item').selectOption('IT-07'); await T(page, 'adj-qty').fill('5'); await T(page, 'adj-dir').selectOption('out')
  await T(page, 'adj-submit').click()
  await expect(toastErr(page)).toContainText('Reason details are required')
  await T(page, 'adj-notes').fill('Physical count short after the monthly stock take')
  await T(page, 'adj-submit').click()
  await expect(toastErr(page)).toContainText('supporting document')
  await T(page, 'adj-attach').click(); await expect(T(page, 'adj-files')).toContainText('stock_count_sheet_1.pdf')
  await expect(T(page, 'adj-value')).toHaveText('₹1,300')
  await T(page, 'adj-submit').click()
  await expect(toastOk(page)).toContainText('Posted. New balance 13')                      // under the limit: posts at once
  await T(page, 'tab-stock').click()
  await expect(T(page, 'onhand-WPR-BLD-24')).toHaveText('13 Nos'); await expect(T(page, 'value-WPR-BLD-24')).toHaveText('₹3,380')

  // above the limit: waits for approval, balance unchanged until the Transport Manager approves
  await expect(T(page, 'onhand-BAT-12V-150')).toHaveText('3 Nos'); await expect(T(page, 'value-BAT-12V-150')).toHaveText('₹29,400')
  await T(page, 'tab-adjust').click()
  await T(page, 'adj-item').selectOption('IT-06'); await T(page, 'adj-qty').fill('1'); await T(page, 'adj-code').selectOption('Damaged in store')
  await T(page, 'adj-notes').fill('Battery failed load test, terminals corroded'); await T(page, 'adj-attach').click()
  await T(page, 'adj-submit').click()
  await expect(toastOk(page)).toContainText('over the ₹5000 limit')
  await T(page, 'tab-stock').click()
  await expect(T(page, 'onhand-BAT-12V-150')).toHaveText('3 Nos')
  await expect(T(page, 'stock-table').locator('tr', { hasText: 'Battery 12V 150Ah' })).toContainText('1 pending approval')
  await T(page, 'nav-approvals').click()
  await expect(T(page, 'no-decide-note')).toBeVisible()                                     // Workshop can request, not approve
  await role(page, 'approver')
  await T(page, 'apr-table').getByTestId('row').filter({ hasText: 'Stock adjustment' }).filter({ hasText: 'pending' }).first().click()
  for (const v of ['Battery 12V 150Ah', '-1 Nos', 'Damaged in store', 'stock_count_sheet_1.pdf']) await expect(T(page, 'apr-detail')).toContainText(v)
  await T(page, 'apr-comment').fill('Verified the failed unit')
  await T(page, 'apr-approve').click()
  await role(page, 'workshop')
  await T(page, 'nav-inventory').click()
  await expect(T(page, 'onhand-BAT-12V-150')).toHaveText('2 Nos'); await expect(T(page, 'value-BAT-12V-150')).toHaveText('₹19,600')   // balance and value updated
  const total = await T(page, 'stock-total').innerText()

  // clearance (write-off)
  await T(page, 'tab-adjust').click()
  await T(page, 'clr-item').selectOption('IT-03'); await T(page, 'clr-qty').fill('9')
  await expect(T(page, 'clr-value')).toHaveText('₹10,350')
  await T(page, 'clr-notes').fill('Discontinued model, no matching vehicles'); await T(page, 'clr-attach').click()
  await T(page, 'clr-submit').click()
  await expect(toastOk(page)).toContainText('over the ₹10000 limit')
  await role(page, 'approver')
  await T(page, 'nav-approvals').click()
  await T(page, 'apr-table').getByTestId('row').filter({ hasText: 'Stock clearance' }).filter({ hasText: 'pending' }).first().click()
  await T(page, 'apr-comment').fill('Write-off approved'); await T(page, 'apr-approve').click()
  await role(page, 'workshop')
  await T(page, 'nav-inventory').click()
  await expect(T(page, 'onhand-FLT-AIR-TT')).toHaveText('0 Nos'); await expect(T(page, 'value-FLT-AIR-TT')).toHaveText('₹0')
  expect(await T(page, 'stock-total').innerText()).not.toBe(total)

  // posting references and the audit trail
  await T(page, 'tab-txn').click()
  const tx = T(page, 'stk-txn').getByTestId('row')
  await expect(tx.filter({ hasText: 'clearance' }).first()).toContainText(/ERP-WO-\d+/)
  await expect(tx.filter({ hasText: 'adjust out' }).filter({ hasText: 'Damaged in store' }).first()).toContainText(/ERP-SA-\d+/)
  await T(page, 'tab-audit').click()
  const audit = T(page, 'stock-audit')
  for (const v of ['adjustment posted', 'adjustment requested', 'stock adjustment approved', 'stock clearance approved', 'Anita Sharma', 'Suresh Patil', 'Verified the failed unit', 'Write-off approved', 'Physical count short']) await expect(audit).toContainText(v)
  await expect(audit).toContainText('18 → 13')
  await page.screenshot({ path: 'test-results/demo-13.png' })
})
