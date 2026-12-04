import { defineConfig } from '@playwright/test'

// Runs the hosted-app tests against a running deployment:  HOSTED_URL=https://<app>.vercel.app npm run e2e:hosted
const url = process.env.HOSTED_URL ?? 'http://localhost:5174'
process.env.E2E_HOSTED_URL = url   // makes e2e/open.ts sign in and run the scenario specs against the server
// The seeded accounts' real passwords (.seed/credentials.local.txt) belong to a deployment. Against the local API the dev defaults apply.
process.env.E2E_USE_SEED_CREDS = process.env.HOSTED_URL ? '1' : ''

export default defineConfig({
  // phase1.spec: sign-in, roles, lockout, audit. The e2e/phase-* specs are the DEMO scenarios, run here against the hosted app.
  testDir: '.', testMatch: ['e2e-hosted/*.spec.ts', 'e2e/phase-*.spec.ts'], timeout: 120_000, reporter: [['list']], workers: 1,
  use: { baseURL: url, viewport: { width: 1440, height: 900 }, headless: true },
})
