import { expect, test, type Page } from '@playwright/test'

// Read restrictions, seen from the screen. Each role signs in with its own named account and opens every page its menu offers. A page that
// needed a module the role no longer receives would crash or show a wrong figure, so this fails on any page error and checks the dashboard.
// Hosted only (the offline build has no accounts). Dev defaults apply against the local API; against a deployment set E2E_OFFICE_PASSWORD.
const ACCOUNTS: [string, string][] = [['dispatcher', 'rakesh.meena'], ['approver', 'anita.sharma'], ['accounts', 'vikram.joshi'], ['workshop', 'suresh.patil'], ['admin', 'neha.kulkarni'], ['vendor', 'dinesh.rathore']]
const PASSWORD = process.env.E2E_OFFICE_PASSWORD ?? 'dev-password'
const T = (page: Page, id: string) => page.getByTestId(id)

async function signIn(page: Page, username: string) {
  await page.goto('/')
  await T(page, 'login-user').fill(username); await T(page, 'login-pass').fill(PASSWORD); await T(page, 'login-submit').click()
  await expect(T(page, 'signed-in-as')).toBeVisible()
}

for (const [role, username] of ACCOUNTS) {
  test(`${role}: every page in the menu opens without an error`, async ({ page }) => {
    const problems: string[] = []
    await signIn(page, username)   // errors are collected after sign-in: before it, the app's own session check legitimately gets a 401
    page.on('pageerror', e => problems.push(`pageerror: ${e.message}`))
    page.on('console', m => { if (m.type() === 'error' && !/status of 422/.test(m.text())) problems.push(`console: ${m.text()}`) })
    const links = await page.locator('nav a[data-testid^="nav-"]').evaluateAll(els => els.map(e => e.getAttribute('data-testid') as string))
    expect(links.length, 'the menu offers pages').toBeGreaterThan(1)
    for (const id of links) {
      await T(page, id).click()
      await expect(T(page, 'page-title'), `${role} → ${id}`).toBeVisible()
    }
    expect(problems, `${role} saw errors`).toEqual([])
  })
}

test('workshop: the dashboard says trip figures are not available, instead of showing zeros', async ({ page }) => {
  await signIn(page, 'suresh.patil')
  await T(page, 'nav-dashboard').click()
  await expect(T(page, 'no-trip-access')).toBeVisible()
  await expect(T(page, 'kpis')).toHaveCount(0)
  await expect(T(page, 'ex-dup')).toContainText('not in your role')            // expenses are not readable by the workshop
  await expect(T(page, 'ex-expired')).not.toContainText('not in your role')    // documents are
})

test('dispatcher: the dashboard still shows real figures', async ({ page }) => {
  await signIn(page, 'rakesh.meena')
  await T(page, 'nav-dashboard').click()
  await expect(T(page, 'kpis')).toBeVisible()
  await expect(T(page, 'no-trip-access')).toHaveCount(0)
})
