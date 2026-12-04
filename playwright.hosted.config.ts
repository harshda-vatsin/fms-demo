import { defineConfig } from '@playwright/test'

// Runs the hosted-app tests against a running deployment:  HOSTED_URL=https://<app>.vercel.app npm run e2e:hosted
export default defineConfig({
  testDir: 'e2e-hosted', timeout: 90_000, reporter: [['list']], workers: 1,
  use: { baseURL: process.env.HOSTED_URL ?? 'http://localhost:5174', viewport: { width: 1440, height: 900 }, headless: true },
})
