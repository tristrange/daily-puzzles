import { defineConfig, devices } from '@playwright/test'

/**
 * Conflict-evidence browser suite: production build on a dedicated port so it
 * can run alongside the default (4173) and basepath (4174) suites without
 * port contention. Covers the named Trio/Tents contradiction evidence on
 * desktop Chromium and iPhone touch emulation.
 *
 * Run with `npm run test:e2e:conflict`.
 */

const PORT = 4175
const baseURL = `http://127.0.0.1:${PORT}`

const build = ['pull_request', 'push'].includes(process.env.GITHUB_EVENT_NAME ?? '')
  ? 'vite build'
  : 'npm run build'

export default defineConfig({
  testDir: './e2e',
  testMatch: /conflict-evidence\.spec\.ts/,
  outputDir: './playwright-results-conflict',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `${build} && npm run preview -- --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `${baseURL}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'iphone', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
  ],
})
