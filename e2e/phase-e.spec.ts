import { expect, test, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { SCENARIOS } from '../src/domain/scenarios'
import { allowed, expectedRefusal, openApp } from './open'

// Phase (e) acceptance: Demo Mode panel, requirement coverage map, Vendor Evaluation Matrix export (read back with openpyxl),
// and polish (simulated-data marker, 1366x768 layout). Built file over file:// with the network blocked.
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
const n = async (page: Page, id: string) => Number((await T(page, id).innerText()).trim())

test('Demo Mode: 20 scenarios, tags, results, live summary, go-to-screen and reset', async ({ page }) => {
  await T(page, 'nav-demo').click()
  await expect(T(page, 'page-title')).toHaveText('Demo Mode')
  for (const s of SCENARIOS) {
    await expect(T(page, `scn-${s.id}`)).toHaveText(s.scenario)
    await expect(T(page, `crit-${s.id}`)).toHaveText(s.criteria)
    await expect(T(page, `tag-${s.id}`)).toContainText('Real logic')
    await expect(T(page, `tag-${s.id}`)).toContainText('Simulated')
  }
  expect([await n(page, 'sum-pass'), await n(page, 'sum-fail'), await n(page, 'sum-notrun')]).toEqual([0, 0, 20])
  await T(page, 'res-DEMO-01').selectOption('pass'); await T(page, 'res-DEMO-02').selectOption('pass'); await T(page, 'res-DEMO-03').selectOption('fail')
  expect([await n(page, 'sum-pass'), await n(page, 'sum-fail'), await n(page, 'sum-notrun')]).toEqual([2, 1, 17])
  // Go to screen switches role and screen
  await T(page, 'go-DEMO-17').click()
  await expect(T(page, 'page-title')).toHaveText(/AI|Anomal/i)
  const s17 = SCENARIOS.find(x => x.id === 'DEMO-17')!
  await expect(T(page, 'role-switch')).toHaveValue(s17.role)
  // results are kept in memory while navigating, and Reset clears them
  await role(page, 'admin'); await T(page, 'nav-demo').click()
  expect(await n(page, 'sum-pass')).toBe(2)
  await T(page, 'demo-reset').click()
  expect([await n(page, 'sum-pass'), await n(page, 'sum-fail'), await n(page, 'sum-notrun')]).toEqual([0, 0, 20])
})

test('Coverage map: all 127 requirements, filters and counts add up', async ({ page }) => {
  await T(page, 'nav-coverage').click()
  await expect(T(page, 'cov-total')).toHaveText('127')
  await expect(T(page, 'cov-showing')).toContainText('Showing 127 of 127')
  const counts = { demonstrated: await n(page, 'cov-count-demonstrated'), partial: await n(page, 'cov-count-partial'), mock: await n(page, 'cov-count-mock'), none: await n(page, 'cov-count-none') }
  expect(counts.demonstrated + counts.partial + counts.mock + counts.none).toBe(127)
  let seen = 0
  for (const [k, c] of Object.entries(counts)) {
    await T(page, 'cov-status').selectOption(k)
    await expect(T(page, 'cov-showing')).toContainText(`Showing ${c} of 127`)
    seen += c
  }
  expect(seen).toBe(127)
  await T(page, 'cov-status').selectOption('')
  await T(page, 'cov-module').selectOption('AI')
  await expect(T(page, 'cov-showing')).toContainText('Showing 6 of 127')
  await T(page, 'cov-module').selectOption('')
  await T(page, 'cov-status').selectOption('none')
  await T(page, 'cov-module').selectOption('Trips & allocation')
  await expect(T(page, 'cov-showing')).toContainText('Showing 0 of 127')
  await expect(page.getByText('No requirements match these filters.')).toBeVisible()
})

test('Matrix export reads back in openpyxl: 127 rows, no blank status, original columns intact', async ({ page }, info) => {
  await T(page, 'nav-demo').click()
  await T(page, 'res-DEMO-01').selectOption('pass'); await T(page, 'res-DEMO-02').selectOption('fail')
  await T(page, 'nav-coverage').click()
  const [dl] = await Promise.all([page.waitForEvent('download'), T(page, 'matrix-export').click()])
  expect(dl.suggestedFilename()).toBe('SFPL_TMS_Vendor_Evaluation_Matrix_prefilled.xlsx')
  const xp = info.outputPath('matrix.xlsx'); await dl.saveAs(xp)
  const py = spawnSync('python', ['-I', path.resolve('e2e/verify_matrix.py'), xp, path.resolve('src/domain/workbook.json')], { encoding: 'utf8' })
  expect(py.status, py.stderr).toBe(0)
  const o = JSON.parse(py.stdout)
  expect(o.sheets).toEqual(['Vendor Evaluation Matrix', 'Instructions', 'Demo & UAT Checklist', 'Evaluation Summary'])
  expect(o.n_rows).toBe(127); expect(o.headers).toHaveLength(18); expect(o.headers_ok).toBe(true); expect(o.a_to_e_ok).toBe(true)
  expect(o.blank_status).toEqual([]); expect(o.bad_status).toEqual([])
  expect(o.blank_violations, 'cost/effort/dependency/delivery stay blank').toEqual([])
  expect(o.approach_blank).toEqual([]); expect(o.evidence_blank).toEqual([]); expect(o.remarks_blank).toEqual([])
  expect(o.n_needs).toBeGreaterThan(0); expect(o.needs_missing).toEqual([]); expect(o.false_needs).toEqual([])
  expect(o.statuses).not.toContain('Not Supported')
  expect(o.freeze).toBe('D2'); expect(o.filter).toBe('A1:R128'); expect(o.ck_text_ok).toBe(true)
  expect(o.formulas_ok).toBe(true); expect(o.n_formulas).toBeGreaterThan(0); expect(o.instructions_ok).toBe(true)
  const ck = o.checklist as string[][]
  expect(ck).toHaveLength(20)
  expect(ck[0][1]).toBe('Pass'); expect(ck[1][1]).toBe('Fail'); expect(ck[2][1]).toBe('Pending')
  ck.forEach(r => { expect(r[2]).toContain(r[0]); expect(r[3]).toContain('Simulated') })
})

test('Polish: no disclaimer bar or ribbons on any screen; no horizontal overflow at 1366x768', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await role(page, 'admin')
  let visited = 0
  for (const id of ['dashboard', 'trips', 'attendance', 'expenses', 'fleet', 'maintenance', 'workshop', 'inventory', 'approvals', 'reports', 'ai', 'audit', 'integrations', 'settings', 'demo', 'coverage']) {
    if (!(await T(page, `nav-${id}`).count())) continue
    visited += 1
    await T(page, `nav-${id}`).click()
    await expect(T(page, 'page-title')).toBeVisible()
    await expect(T(page, 'sim-marker')).toHaveCount(0)
    await expect(T(page, 'ribbon')).toHaveCount(0)
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(over, `${id} overflows horizontally`).toBeLessThanOrEqual(0)
  }
  expect(visited, 'most screens were checked').toBeGreaterThanOrEqual(12)
})
