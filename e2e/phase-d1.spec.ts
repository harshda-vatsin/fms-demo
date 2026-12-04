import { expect, test, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { SCENARIOS } from '../src/domain/scenarios'
import { allowed, expectedRefusal, openApp } from './open'

// Phase (d1) acceptance: DEMO-14 (reports), DEMO-15 and DEMO-16 (simulated API gateway). Each test first shows the workbook's
// scenario text and pass criteria verbatim in Demo Mode, then drives the UI. Built file over file:// with the network blocked.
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
const role = (page: Page, r: string) => T(page, 'role-switch').selectOption(r)
const num = (s: string) => Number(s.replace(/[^\d.-]/g, ''))

async function criteriaVisible(page: Page, id: string) {
  const s = SCENARIOS.find(x => x.id === id)!
  await T(page, 'nav-demo').click()
  await expect(T(page, `scn-${id}`)).toHaveText(s.scenario)
  await expect(T(page, `crit-${id}`)).toHaveText(s.criteria)
  await expect(T(page, `crit-${id}`).locator('xpath=ancestor::tr').getByText('Phase (d): built')).toBeVisible()
}
async function openReport(page: Page, id: string) { await T(page, 'nav-reports').click(); await T(page, `open-${id}`).click(); await expect(T(page, 'page-title')).toContainText(id) }

test('DEMO-14 · reports with filters, drill-down, reconciliation, role restriction and real Excel/PDF export', async ({ page }, info) => {
  await criteriaVisible(page, 'DEMO-14')
  await role(page, 'approver')

  // report list: 6 working reports, the other 17 labelled mock-only
  await T(page, 'nav-reports').click()
  await expect(T(page, 'reports-table').getByText('Defined, mock-only')).toHaveCount(17)
  await expect(T(page, 'reports-table').getByText('Access restricted')).toHaveCount(0)

  // every live report shows its reconciliation line with difference 0
  for (const id of ['R-02', 'R-10', 'R-20', 'R-21']) {
    await openReport(page, id)
    await expect(T(page, 'recon-line')).toHaveText(/^Report total .* = sum of \d+ source transactions \(.*\), difference 0$/)
    await T(page, 'back-reports').click()
  }

  // R-20: filters change the figures and the reconciliation still holds; drill-down reaches the transactions
  await openReport(page, 'R-20')
  const allTotal = num(await T(page, 'tot-total').innerText())
  await T(page, 'f-own').selectOption('hired')
  const hiredTotal = num(await T(page, 'tot-total').innerText())
  expect(hiredTotal).toBeLessThan(allTotal)
  await expect(T(page, 'recon-line')).toContainText('difference 0')
  await T(page, 'f-own').selectOption('')
  await T(page, 'f-from').fill('2099-01-01')
  await expect(T(page, 'report-table')).toContainText('No records for these filters')
  await expect(T(page, 'recon-line')).toContainText('sum of 0 source transactions')
  await T(page, 'f-from').fill('')
  expect(num(await T(page, 'tot-total').innerText())).toBe(allTotal)
  await T(page, 'report-table').getByRole('columnheader', { name: /Trip cost/ }).click(); await T(page, 'report-table').getByRole('columnheader', { name: /Trip cost/ }).click()   // descending: first row has expenses
  const first = T(page, 'report-table').getByTestId('row').first()
  const rowCost = num((await first.innerText()).split('\t').at(-2)!)
  await first.click()
  await expect(T(page, 'drill')).toBeVisible()
  expect(num((await T(page, 'drill-sum').innerText()).split('transactions,')[1])).toBe(rowCost)   // drill-down reconciles to the row

  // export both files and verify them with independent readers (openpyxl, pypdf)
  const [dx] = await Promise.all([page.waitForEvent('download'), T(page, 'export-xlsx').click()])
  const [dp] = await Promise.all([page.waitForEvent('download'), T(page, 'export-pdf').click()])
  expect(dx.suggestedFilename()).toMatch(/^R-20_.*\.xlsx$/); expect(dp.suggestedFilename()).toMatch(/^R-20_.*\.pdf$/)
  const xp = info.outputPath('r20.xlsx'), pp = info.outputPath('r20.pdf')
  await dx.saveAs(xp); await dp.saveAs(pp)
  const py = spawnSync('python', ['-I', path.resolve('e2e/verify_export.py'), xp, pp], { encoding: 'utf8' })
  expect(py.status, py.stderr).toBe(0)
  const out = JSON.parse(py.stdout)
  expect(out.sheets).toEqual(['R-20']); expect(out.title).toBe('R-20 Trip cost / fleet cost MIS')
  const uiTotal = num(await T(page, 'tot-total').innerText()), uiKm = num(await T(page, 'tot-km').innerText())
  const ci = (h: string) => out.header.indexOf(h)
  expect(out.totals[ci('Trip cost (Rs.)')]).toBe(uiTotal); expect(out.totals[ci('KM')]).toBe(uiKm)
  const sumCol = (h: string) => out.data.reduce((s: number, r: number[]) => s + r[ci(h)], 0)
  expect(sumCol('Trip cost (Rs.)')).toBe(uiTotal)                                            // rows in the file add up to its own totals row
  expect(sumCol('Fuel') + sumCol('FASTag/Toll') + sumCol('Other heads')).toBe(uiTotal)
  expect(out.totals[0]).toBe(`${out.data.length} trips`)
  expect(out.pdf_pages).toBeGreaterThanOrEqual(1)
  expect(out.pdf_text).toContain('R-20 Trip cost / fleet cost MIS'); expect(out.pdf_text).toContain(String(uiTotal)); expect(out.pdf_text).toContain('difference 0')

  // access restriction: a dispatcher is refused R-20 and R-21 but can use R-02
  await role(page, 'dispatcher')
  await T(page, 'nav-reports').click()
  await expect(T(page, 'reports-table').getByText('Access restricted')).toHaveCount(2)
  for (const id of ['R-20', 'R-21']) { await page.evaluate(h => { location.hash = h }, `/reports/${id}`); await expect(T(page, 'access-restricted')).toContainText('Access restricted') }
  await page.evaluate(() => { location.hash = '/reports/R-02' })
  await expect(T(page, 'recon-line')).toContainText('difference 0')
  await expect(T(page, 'access-restricted')).toHaveCount(0)
})

test('DEMO-15 · API documentation, token + scope permissions, sandbox call and request log with reference ID', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-15')
  await role(page, 'admin')
  await T(page, 'nav-integrations').click()
  await expect(T(page, 'page-title')).toContainText('Integrations')

  // API-001 / API-005: endpoint catalogue with version, scope, schemas and samples
  await T(page, 'tab-docs').click()
  await expect(T(page, 'api-docs')).toContainText('version v1')
  const ep = T(page, 'ep-expenses.create')
  await expect(ep).toContainText('Request schema'); await expect(ep).toContainText('Idempotency-Key'); await expect(ep).toContainText('Sample response'); await expect(ep).toContainText('"expNo"')
  await expect(page.getByText('POST /api/v1/trips/{tripNo}/expenses')).toBeVisible(); await expect(page.getByText('expenses:write').first()).toBeVisible()

  // API-002: authorised call succeeds
  await T(page, 'tab-sandbox').click()
  await T(page, 'api-key').fill('ERP-9001')
  await T(page, 'api-send').click()
  await expect(T(page, 'api-status')).toHaveText('201')
  const okRef = await T(page, 'api-ref').innerText()
  expect(okRef).toMatch(/^REQ-API-\d+/); await expect(T(page, 'api-resp-body')).toContainText('"expNo"'); await expect(T(page, 'api-resp-body')).toContainText(okRef)

  // out-of-scope token: 403; wrong token: 401; both rejected, nothing created, both traceable by reference
  await T(page, 'tok-cli_vnd_2c08').click(); await T(page, 'api-key').fill('ERP-9100'); await T(page, 'api-send').click()
  await expect(T(page, 'api-status')).toHaveText('403'); await expect(T(page, 'api-resp-body')).toContainText('expenses:write')
  const forbiddenRef = await T(page, 'api-ref').innerText()
  await T(page, 'tok-cli_unknown_0000').click(); await T(page, 'api-key').fill('ERP-9101'); await T(page, 'api-send').click()
  await expect(T(page, 'api-status')).toHaveText('401')
  const unauthRef = await T(page, 'api-ref').innerText()

  // logs / reference ID visible
  await T(page, 'tab-log').click()
  const log = T(page, 'api-log')
  for (const r of [okRef, forbiddenRef, unauthRef]) await expect(log).toContainText(r)
  await expect(log.getByTestId('row').filter({ hasText: okRef })).toContainText('201')
  await expect(log.getByTestId('row').filter({ hasText: forbiddenRef })).toContainText('403')
  await expect(log.getByTestId('row').filter({ hasText: unauthRef })).toContainText('401')
  await log.getByTestId('row').filter({ hasText: okRef }).click()
  await expect(T(page, 'log-detail')).toContainText('idempotencyKey')
  // the authorised call really created an expense, visible in the expense register
  await T(page, 'nav-expenses').click()
  await T(page, 'exp-table').getByRole('textbox').fill('Loading')
  await expect(T(page, 'exp-table')).toContainText('Loading / Unloading')
})

test('DEMO-16 · failure traced, retry/replay without duplicates, idempotency, webhook and reconciliation', async ({ page }) => {
  await criteriaVisible(page, 'DEMO-16')
  await role(page, 'admin')
  await T(page, 'nav-integrations').click()
  await T(page, 'api-fail-btn').click()
  await expect(T(page, 'api-fail-banner')).toBeVisible()

  await T(page, 'tab-sandbox').click()
  await T(page, 'api-key').fill('ERP-9002')
  await T(page, 'api-send').click()
  await expect(T(page, 'api-status')).toHaveText('503')
  const failedRef = await T(page, 'api-ref').innerText()

  // failed request is traceable in the log, with a Replay button
  await T(page, 'tab-log').click()
  const row = T(page, 'api-log').getByTestId('row').filter({ hasText: failedRef })
  await expect(row).toContainText('failed'); await expect(row).toContainText('ERP-9002')
  await expect(T(page, `replay-${failedRef}`)).toBeVisible()

  // clear the failure, replay: exactly one expense is created
  await T(page, 'api-fail-btn').click()
  await expect(T(page, 'api-fail-banner')).toHaveCount(0)
  await T(page, `replay-${failedRef}`).click()
  const created = T(page, 'api-log').getByTestId('row').filter({ hasText: `replay of ${failedRef}` })
  await expect(created.first()).toContainText('created'); await expect(created.first()).toContainText('201')
  // replaying again, and sending the same key by hand, must not create a duplicate
  await T(page, `replay-${failedRef}`).click()
  await expect(T(page, 'api-log').getByTestId('row').filter({ hasText: `replay of ${failedRef}` }).first()).toContainText('replayed')
  await T(page, 'tab-sandbox').click(); await T(page, 'api-send').click()
  await expect(T(page, 'api-status')).toHaveText('200'); await expect(T(page, 'api-resp-body')).toContainText('"replayed": true')

  // webhook + reconciliation
  await T(page, 'tab-hooks').click()
  await expect(T(page, 'hooks-table').getByTestId('row').filter({ hasText: 'expense.created' })).not.toContainText('never')
  await expect(T(page, 'hooks-table').getByTestId('row').filter({ hasText: 'sync.failed' })).not.toContainText('never')   // the failure raised its alert event
  await expect(T(page, 'rc-created')).toHaveText('1'); await expect(T(page, 'rc-failed')).toHaveText('1'); await expect(T(page, 'rc-replayed')).toHaveText('2')
  await expect(T(page, 'rc-ledger')).toHaveText('1'); await expect(T(page, 'rc-hooks')).toHaveText('1')
  await expect(T(page, 'rc-verdict')).toContainText('Reconciled: 1 created = 1 in ledger = 1 webhook events')
  await T(page, 'test-WH-4').click()
  await expect(page.getByTestId('toast-success').last()).toContainText('Test event')
})
