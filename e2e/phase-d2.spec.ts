import { expect, test, type Page } from '@playwright/test'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { SCENARIOS } from '../src/domain/scenarios'

// Phase (d2) acceptance: DEMO-17 anomaly flags, DEMO-18 OCR, AI-006 governance switch, DEMO-19 expense entry/offline sync,
// DEMO-20 advance/settlement/MIS/reversal. Each test shows the workbook's scenario text and pass criteria in Demo Mode first.
// Built file over file:// with the network blocked.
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
const role = (page: Page, r: string) => T(page, 'role-switch').selectOption(r)
const num = (s: string) => Number(s.replace(/[^\d.-]/g, ''))
const lastError = (page: Page) => T(page, 'toast-error').last()

async function criteriaVisible(page: Page, id: string) {
  const s = SCENARIOS.find(x => x.id === id)!
  await T(page, 'nav-demo').click()
  await expect(T(page, `scn-${id}`)).toHaveText(s.scenario)
  await expect(T(page, `crit-${id}`)).toHaveText(s.criteria)
  await expect(T(page, `crit-${id}`).locator('xpath=ancestor::tr').getByText('Phase (d): built')).toBeVisible()
}
async function phoneLogin(page: Page, empNo: string) { await T(page, `ph-quick-${empNo}`).click(); await expect(T(page, 'ph-online-pill')).toBeVisible() }
/** Switch to the Transport Manager and approve the newest pending request whose row contains `text`. */
async function approve(page: Page, text: string | RegExp) {
  await role(page, 'approver'); await T(page, 'nav-approvals').click()
  await T(page, 'apr-table').getByTestId('row').filter({ hasText: text }).filter({ hasText: /pending/i }).first().click()
  await T(page, 'apr-approve').click()
}

test('DEMO-17: anomaly flags are explained, overridable with a note, and never auto-approve or post', async ({ page }) => {
  await role(page, 'accounts')
  await criteriaVisible(page, 'DEMO-17')
  await T(page, 'nav-ai').click()
  await expect(T(page, 'ai-label')).toContainText('Rule-based, simulated')
  await expect(T(page, 'ai-label')).toContainText('No trained model')
  await T(page, 'ai-scan').click()                                              // seed data only: a short, clear list first
  const seedRows = await T(page, 'ai-flags').getByTestId('row').count()
  expect(seedRows).toBeGreaterThanOrEqual(5); expect(seedRows).toBeLessThanOrEqual(8)
  await expect(T(page, 'ai-flags')).toContainText('Possible duplicate')
  await T(page, 'ai-show-all').check()
  expect(await T(page, 'ai-flags').getByTestId('row').count()).toBeGreaterThan(seedRows)
  await T(page, 'ai-show-all').uncheck()
  await T(page, 'ai-samples').click(); await expect(T(page, 'toast-success').first()).toBeVisible()
  await T(page, 'ai-scan').click()
  const rows = T(page, 'ai-flags').getByTestId('row')
  expect(await rows.count()).toBeGreaterThanOrEqual(3)
  await T(page, 'ai-flags').getByTestId('row').filter({ hasText: '38,430' }).first().click()           // the loaded sample: 420 L fill
  await expect(T(page, 'ai-reasons')).toContainText(/420 L in one fill exceeds the assumed/)
  await expect(T(page, 'ai-expense-state')).toContainText('submitted')
  await expect(T(page, 'ai-source-data')).toContainText('Assumed tank')
  await expect(T(page, 'ai-sources')).not.toBeEmpty()
  const stateBefore = await T(page, 'ai-expense-state').innerText()
  await T(page, 'ai-override').click()                                          // no note
  await expect(lastError(page)).toContainText('note is mandatory')
  await T(page, 'ai-note').fill('Checked with the pump slip: bowser refill, genuine')
  await T(page, 'ai-override').click()
  await expect(T(page, 'ai-reviewed')).toContainText('Overridden')
  await expect(T(page, 'ai-reviewed')).toContainText('bowser refill')
  expect(await T(page, 'ai-expense-state').innerText()).toBe(stateBefore)       // override never moves the expense
  await expect(T(page, 'ai-expense-state')).not.toContainText(/approved|ERP posted/i)
  await expect(T(page, 'ai-flags')).toContainText('Driver Bata')                // amount-vs-history sample is flagged too
})

test('DEMO-18: OCR fields need validation, a low-confidence field must be corrected, original stays viewable', async ({ page }) => {
  await role(page, 'accounts')
  await criteriaVisible(page, 'DEMO-18')
  await T(page, 'nav-ai').click(); await T(page, 'tab-ocr').click()
  await T(page, 'ocr-upload').click()
  await expect(T(page, 'ocr-original-text')).toContainText('9,150')
  await expect(T(page, 'ocr-conf-amount')).toHaveText('52%')
  await expect(T(page, 'ocr-low-amount')).toBeVisible()
  await expect(T(page, 'ocr-gate')).toContainText('blocked')
  await T(page, 'ocr-confirm').click()                                          // posting blocked until validated
  await expect(lastError(page)).toContainText('blocked')
  await T(page, 'ocr-validate').click()                                         // low-confidence value left as read
  await expect(lastError(page)).toBeVisible()
  await expect(T(page, 'ocr-status')).toContainText('extracted')
  await T(page, 'ocr-f-amount').fill('9150'); await T(page, 'ocr-chk-amount').check()
  await T(page, 'ocr-validate').click()
  await expect(T(page, 'ocr-status')).toContainText('validated')
  await expect(T(page, 'ocr-gate')).toContainText('Validated by')
  await T(page, 'ocr-confirm').click()
  await expect(T(page, 'ocr-posted')).toContainText('created by')
  await expect(T(page, 'ocr-original-text')).toContainText('9,150')              // original still viewable
  await role(page, 'dispatcher')                                                 // role gate: dispatcher has no AI access
  await expect(T(page, 'nav-ai')).toHaveCount(0)
})

test('AI-006: governance screen shows placeholders and the global switch really disables anomaly and OCR', async ({ page }) => {
  await role(page, 'admin')
  await T(page, 'nav-ai').click()
  await expect(T(page, 'tab-flags')).toBeVisible(); await expect(T(page, 'tab-ocr')).toBeVisible()
  await T(page, 'tab-gov').click()
  for (const k of ['provider', 'data', 'hosting', 'retention', 'sharing', 'cost', 'audit', 'override']) await expect(T(page, `gov-${k}`)).toBeVisible()
  await expect(T(page, 'gov-provider')).toContainText('PLACEHOLDER')
  await expect(T(page, 'gov-provider')).toContainText('to be confirmed')
  await expect(T(page, 'gov-note')).toContainText('not a claim')
  await expect(T(page, 'ai-state')).toHaveText('AI features ON')
  await T(page, 'ai-toggle').click()
  await expect(T(page, 'ai-state')).toHaveText('AI features OFF')
  await expect(T(page, 'ai-disabled-banner')).toBeVisible()
  await expect(T(page, 'tab-flags')).toHaveCount(0); await expect(T(page, 'tab-ocr')).toHaveCount(0)
  await expect(T(page, 'ai-scan')).toHaveCount(0); await expect(T(page, 'ocr-upload')).toHaveCount(0); await expect(T(page, 'ai-samples')).toHaveCount(0)
  await role(page, 'accounts')                                                   // still off for other roles; only admin can flip it
  await expect(T(page, 'ai-disabled-banner')).toBeVisible()
  await expect(T(page, 'ai-scan')).toHaveCount(0); await expect(T(page, 'ocr-upload')).toHaveCount(0)
  await expect(T(page, 'ai-toggle')).toHaveCount(0); await expect(T(page, 'ai-toggle-denied')).toBeVisible()
  await role(page, 'admin')                                                      // switching back on restores both features
  await T(page, 'ai-toggle').click()
  await expect(T(page, 'tab-flags')).toBeVisible(); await expect(T(page, 'tab-ocr')).toBeVisible()
  await T(page, 'tab-flags').click(); await expect(T(page, 'ai-scan')).toBeVisible()
})

test('DEMO-19: driver expense offline then synced once; office edit audited with before/after; over-limit needs reason and approval', async ({ page }) => {
  await role(page, 'dispatcher')
  await criteriaVisible(page, 'DEMO-19')
  await phoneLogin(page, 'EMP-4102')
  await page.locator('[data-testid^="ph-trip-"]').first().click()
  await expect(T(page, 'ph-expense')).toBeVisible()
  await expect(T(page, 'ph-exp-head')).toContainText('Food')
  await expect(T(page, 'ph-exp-head')).not.toContainText('FASTag')              // only configured, driver-enterable heads
  await T(page, 'sc-offline').click()
  await T(page, 'ph-exp-head').selectOption('Food'); await T(page, 'ph-exp-amount').fill('150')
  await T(page, 'ph-exp-save').click(); await expect(lastError(page)).toContainText(/photo/i)   // bill photo is mandatory
  await T(page, 'ph-exp-photo').click()
  await T(page, 'ph-exp-save').click()
  await expect(T(page, 'ph-exp-item')).toHaveCount(1); await expect(T(page, 'ph-exp-item').first()).toContainText('pending sync')
  await T(page, 'ph-exp-head').selectOption('Food'); await T(page, 'ph-exp-amount').fill('900'); await T(page, 'ph-exp-photo').click()   // over the configured Food limit
  await expect(T(page, 'ph-exp-limit')).toBeVisible()
  await T(page, 'ph-exp-save').click(); await expect(lastError(page)).toContainText(/reason/i)
  await T(page, 'ph-exp-desc').fill('Crew meals during 6 h breakdown wait')
  await T(page, 'ph-exp-save').click()
  await expect(T(page, 'ph-exp-item')).toHaveCount(2)
  await T(page, 'sc-offline').click()                                            // back online: auto-sync
  await expect(T(page, 'ph-exp-item').filter({ hasText: 'synced' })).toHaveCount(2)
  await expect(T(page, 'ph-exp-item').filter({ hasText: 'awaiting approval' })).toHaveCount(1)
  await T(page, 'sc-dup').click()                                                // retry duplicate sync: nothing new
  await expect(T(page, 'ph-exp-item')).toHaveCount(2)
  // office view: linked to trip and vehicle, sourced from the driver app
  await T(page, 'nav-expenses').click()
  await T(page, 'exp-table').getByTestId('row').filter({ hasText: 'Food' }).filter({ hasText: '150' }).first().click()
  await expect(T(page, 'exp-vehicle')).not.toHaveText('none')
  await expect(T(page, 'exp-trip')).toBeVisible()
  await expect(T(page, 'exp-detail')).toContainText(/driver.?app/i)
  await T(page, 'exp-edit-amount').fill('140')
  await T(page, 'exp-edit-save').click(); await expect(lastError(page)).toContainText(/reason/i)   // edit reason is mandatory
  await T(page, 'exp-reason').fill('Bill shows 140, not 150')
  await T(page, 'exp-edit-save').click()
  await expect(T(page, 'exp-history')).toContainText('Amount')
  await expect(T(page, 'exp-history')).toContainText('150'); await expect(T(page, 'exp-history')).toContainText('140')
  await expect(T(page, 'exp-history')).toContainText('Bill shows 140, not 150')
  await role(page, 'approver'); await T(page, 'nav-approvals').click()           // over-limit expense is waiting for approval
  await expect(T(page, 'apr-table').getByTestId('row').filter({ hasText: /Over-limit expense/ }).filter({ hasText: /pending/i }).first()).toBeVisible()
})

test('DEMO-20: advance reconciles, partial settlement approved with ERP number, forced ERP failure and reversal, MIS reconciles', async ({ page }) => {
  await role(page, 'accounts')
  await criteriaVisible(page, 'DEMO-20')
  await T(page, 'nav-expenses').click(); await T(page, 'tab-adv').click()
  const options = await T(page, 'adv-new-trip').locator('option').allInnerTexts()
  const tripNo = options.find(o => o.trim() && o !== 'Select trip')!
  await T(page, 'adv-new-trip').selectOption({ label: tripNo }); await T(page, 'adv-new-amount').fill('20000')
  await T(page, 'adv-issue').click()
  const row = () => T(page, 'adv-table').getByTestId('row').filter({ hasText: tripNo }).first()
  await row().click()
  const read = async () => ({ adv: num(await T(page, 'adv-r-advance').innerText()), exp: num(await T(page, 'adv-r-expenses').innerText()), ret: num(await T(page, 'adv-r-returned').innerText()), paid: num(await T(page, 'adv-r-paid').innerText()), bal: num(await T(page, 'adv-r-balance').innerText()) })
  const r0 = await read()
  expect(r0.adv).toBe(20000)
  expect(r0.adv - r0.exp - r0.ret + r0.paid).toBe(r0.bal)                         // advance - expenses - returned + paid = balance
  await expect(T(page, 'adv-r-check')).toContainText('=')
  await expect(T(page, 'adv-detail')).toContainText('recoverable')
  await T(page, 'adv-returned').fill('1000'); await T(page, 'adv-note').fill('Part cash return')
  await T(page, 'adv-settle').click()
  await expect(T(page, 'adv-settlement').first()).toContainText('pending')
  expect((await read()).bal).toBe(r0.bal)                                          // unchanged until approved
  await T(page, 'erp-fail-btn').click()                                            // ERP forced down before approval posts it
  await approve(page, tripNo)
  await role(page, 'accounts'); await T(page, 'nav-expenses').click(); await T(page, 'tab-adv').click(); await row().click()
  await expect(T(page, 'adv-s-erp')).toContainText('ERP posting failed')
  expect((await read()).bal).toBe(r0.bal - 1000)                                   // approved, so the balance moved
  await T(page, 'erp-fail-btn').click()                                            // clear the failure, then retry
  await T(page, 'adv-s-retry').click()
  await expect(T(page, 'adv-s-doc')).toHaveText(/^ERP-AS-\d+$/)
  await expect(row()).toContainText(/partially/i)
  await T(page, 'adv-returned').fill(String(r0.bal - 1000)); await T(page, 'adv-settle').click()   // second partial settles the rest
  await approve(page, tripNo)
  await role(page, 'accounts'); await T(page, 'nav-expenses').click(); await T(page, 'tab-adv').click(); await row().click()
  await expect(T(page, 'adv-settlement')).toHaveCount(2)
  await expect(T(page, 'adv-s-doc')).toHaveCount(2)
  expect((await read()).bal).toBe(0)
  await expect(row()).toContainText(/settled/i)

  await T(page, 'tab-mis').click()                                                 // TEX-008: every grouping reconciles
  for (const by of ['head', 'vehicle', 'driver', 'route', 'branch', 'trip']) {
    await T(page, `mis-by-${by}`).click()
    expect(num(await T(page, 'mis-diff').innerText())).toBe(0)
    await expect(T(page, 'mis-recon')).toContainText('sum of')
  }
  await expect(T(page, 'mis-table')).toContainText('Planned'); await expect(T(page, 'mis-table')).toContainText('Cost / KM')
  await expect(T(page, 'mis-table')).toContainText('Variance')

  // TEX-009: a posted expense cannot be edited; reverse it with a reason, ERP down first, then retry; corrected entry created
  await T(page, 'tab-all').click()
  const find = async (q: string) => { await T(page, 'exp-table').getByLabel('Search table').fill(q); await T(page, 'exp-table').getByTestId('row').first().click() }
  await T(page, 'exp-table').getByLabel('Search table').fill('ERP-JV')
  const expNo = (await T(page, 'exp-table').getByTestId('row').first().locator('td').first().innerText()).trim()
  await find(expNo)
  await expect(T(page, 'exp-reversal')).toBeVisible()
  await expect(T(page, 'exp-edit')).toHaveCount(0)
  await T(page, 'exp-corr-amount').fill('100')
  await T(page, 'exp-reverse').click(); await expect(lastError(page)).toContainText(/reason/i)
  await T(page, 'exp-reason').fill('Wrong amount booked')
  await T(page, 'exp-reverse').click()
  await T(page, 'erp-fail-btn').click()
  await approve(page, /Expense reversal/)
  await role(page, 'accounts'); await T(page, 'nav-expenses').click()
  await T(page, 'tab-all').click(); await find(expNo)
  await expect(T(page, 'exp-retry-reversal')).toBeVisible()
  await T(page, 'erp-fail-btn').click()
  await T(page, 'exp-retry-reversal').click()
  await expect(T(page, 'exp-reversal-doc')).toContainText(/ERP-RV-\d+/)
  await expect(T(page, 'exp-reversal-doc')).toContainText('corrected entry')
})
