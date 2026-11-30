import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: 'e2e', timeout: 60000, reporter: [['list']],
  use: { viewport: { width: 1440, height: 900 }, headless: true },
})
