import { defineConfig, devices } from '@playwright/test'

/**
 * Galaxies daily e2e against two disposable production builds served at the
 * real Pages project prefix. Run `bash scripts/build-galaxies-e2e.sh` first.
 * The enabled build injects enabled=true in memory; the disabled build uses
 * the normal Vite config and the unchanged galaxies.enabled=false manifest.
 *
 * Chromium and iPhone 13 emulation run both builds. The phone project is
 * Chromium mobile emulation, not a physical iPhone or WebKit test.
 */
const BASE_PATH = '/daily-puzzles/'
const ENABLED_PORT = 4174
const DISABLED_PORT = 4175
const enabledBaseURL = `http://127.0.0.1:${ENABLED_PORT}${BASE_PATH}`
const disabledBaseURL = `http://127.0.0.1:${DISABLED_PORT}${BASE_PATH}`

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/galaxies.daily.spec.ts',
  outputDir: './playwright-results/galaxies-daily',
  fullyParallel: true,
  workers: 2,
  reporter: 'list',
  use: {
    baseURL: enabledBaseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: `node e2e/serve-basepath.mjs --port ${ENABLED_PORT} --base ${BASE_PATH} --root dist-galaxies-e2e`,
      url: enabledBaseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
    {
      command: `node e2e/serve-basepath.mjs --port ${DISABLED_PORT} --base ${BASE_PATH} --root dist-galaxies-disabled-e2e`,
      url: disabledBaseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
    },
  ],
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], baseURL: enabledBaseURL },
      grepInvert: /@disabled/,
    },
    {
      name: 'iphone',
      use: { ...devices['iPhone 13'], browserName: 'chromium', baseURL: enabledBaseURL },
      grepInvert: /@disabled/,
    },
    {
      name: 'chromium-disabled',
      use: { ...devices['Desktop Chrome'], baseURL: disabledBaseURL },
      grep: /@disabled/,
    },
    {
      name: 'iphone-disabled',
      use: { ...devices['iPhone 13'], browserName: 'chromium', baseURL: disabledBaseURL },
      grep: /@disabled/,
    },
  ],
})
