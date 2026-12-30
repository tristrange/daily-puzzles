import { defineConfig, devices } from '@playwright/test'

/**
 * Galaxies daily e2e against a disposable production build served at the
 * real Pages project prefix. Run `bash scripts/build-galaxies-e2e.sh` first.
 * Galaxies is enabled in the committed manifest; the build uses the committed
 * published puzzles and solution assets.
 *
 * Desktop Chromium and iPhone Chromium run the daily suite. Lifecycle
 * cases also run in iPhone WebKit emulation. BFCache needs full Chromium.
 */
const BASE_PATH = '/daily-puzzles/'
const PORT = 4174
const baseURL = `http://127.0.0.1:${PORT}${BASE_PATH}`

export default defineConfig({
  testDir: './e2e',
  testMatch: ['**/galaxies.daily.spec.ts', '**/galaxies.storage.ts', '**/galaxies.lifecycle.ts', '**/galaxies.playtest.ts'],
  outputDir: './playwright-results/galaxies-daily',
  fullyParallel: true,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
    timezoneId: 'Europe/Copenhagen',
    trace: 'retain-on-failure',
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
    // The headless shell and Playwright's default launch flags disable BFCache.
    // Avoid a service worker claiming the first load while it is frozen.
    {
      name: 'bfcache',
      testMatch: '**/galaxies.bfcache.ts',
      use: { ...devices['Desktop Chrome'], channel: 'chromium', serviceWorkers: 'block',
        launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] } },
    },
    {
      name: 'phone-webkit',
      testMatch: ['**/galaxies.lifecycle.ts', '**/galaxies.playtest.ts'],
      use: { ...devices['iPhone 13'], browserName: 'webkit', baseURL },
    },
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
