import { defineConfig, devices } from '@playwright/test'

/**
 * Galaxies daily e2e against a disposable production build served at the
 * real Pages project prefix. Run `bash scripts/build-galaxies-e2e.sh` first.
 * Galaxies is enabled in the committed manifest; the build uses the committed
 * published puzzles and solution assets.
 *
 * Chromium and iPhone 13 emulation run the build. The phone project is
 * Chromium mobile emulation, not a physical iPhone or WebKit test.
 */
const BASE_PATH = '/daily-puzzles/'
const PORT = 4174
const baseURL = `http://127.0.0.1:${PORT}${BASE_PATH}`

export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/galaxies.daily.spec.ts', '**/galaxies.storage.ts'],
  outputDir: './playwright-results/galaxies-daily',
  fullyParallel: true,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
    timezoneId: 'Europe/Copenhagen',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: `node e2e/serve-basepath.mjs --port ${PORT} --base ${BASE_PATH} --root dist-galaxies-e2e`,
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], baseURL },
    },
    {
      name: 'iphone',
      use: { ...devices['iPhone 13'], browserName: 'chromium', baseURL },
    },
  ],
})
