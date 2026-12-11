import { expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'

// Shared start-up for the scenario specs. Offline (default): open dist/index.html from disk. Hosted (playwright.hosted.config.ts sets
// E2E_HOSTED_URL): sign in as the administrator account, reset the server's data to the seed, and open the hosted app. The administrator
// can view as every role, so the same scenario steps run unchanged against the server.
const HOSTED_URL = process.env.E2E_HOSTED_URL
export const isHosted = !!HOSTED_URL

function secrets(): { adminPassword: string; pin: string } {
  if (process.env.E2E_USE_SEED_CREDS) try {
    const t = readFileSync('.seed/credentials.local.txt', 'utf8')
    const pw = /^\s+admin\s+neha\.kulkarni\s+(\S+)/m.exec(t)?.[1], pin = /PIN (\d+)/.exec(t)?.[1]
    if (pw && pin) return { adminPassword: pw, pin }
  } catch { /* fall back to the dev defaults */ }
  return { adminPassword: 'dev-password', pin: '1234' }
}
const S = secrets()
const H = { 'X-Requested-With': 'sfpl' }

/** True for requests the app may make: files in the offline build, the app's own origin in the hosted build. */
export const allowed = (u: string) => u.startsWith('file:') || u.startsWith('data:') || u.startsWith('blob:') || (!!HOSTED_URL && u.startsWith(HOSTED_URL))

/** The driver preview starts closed; the scenarios drive it, so open it first. */
async function openPhone(page: Page) {
  await page.getByTestId('driver-toggle').click()
  await expect(page.getByTestId('phone-dock')).toBeVisible()
}

export async function openApp(page: Page, fileUrl: string) {
  if (!HOSTED_URL) { await page.goto(fileUrl); await openPhone(page); return }
  // sign in over the API first so the app opens signed in (no 401 on the first load), then start every test from the seed
  const login = await page.request.post(`${HOSTED_URL}/api/auth/login`, { headers: H, data: { username: 'neha.kulkarni', password: S.adminPassword } })
  expect(login.status(), 'administrator sign-in').toBe(200)
  const reset = await page.request.post(`${HOSTED_URL}/api/demo/reset`, { headers: H, data: { confirm: true } })
  expect(reset.status(), 'demo reset').toBe(200)
  await page.goto(HOSTED_URL)
  // the offline app opens as the dispatcher; the administrator account opens as admin, so switch to match the scenario steps
  await expect(page.getByTestId('role-switch')).toBeVisible()
  await Promise.all([
    page.waitForResponse(r => r.url().includes('/api/state') && r.url().includes('acting=dispatcher')),
    page.getByTestId('role-switch').selectOption('dispatcher'),
  ])
  await openPhone(page)
}

/** Sign a driver in on the phone. Offline the quick button signs in; hosted it fills the ID and the PIN is typed. */
export async function phoneSignIn(page: Page, empNo: string) {
  await page.getByTestId(`ph-quick-${empNo}`).click()
  if (isHosted) { await page.getByTestId('ph-pin').fill(S.pin); await page.getByTestId('ph-login').click() }
  await expect(page.getByTestId('ph-online-pill')).toBeVisible()
}

/** Hosted: the browser logs a rule refusal (HTTP 422) as a console error. That is the server doing its job, not a defect. */
export const expectedRefusal = (text: string) => isHosted && /status of 422/.test(text)
