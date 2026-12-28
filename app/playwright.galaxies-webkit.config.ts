import { defineConfig, devices } from '@playwright/test'

/**
 * Focused Galaxies public proofs, pointer/keyboard inspection and Check
 * separation in WebKit, against the disposable production build under the
 * real Pages prefix. Run
 * `bash scripts/build-galaxies-e2e.sh` first. The phone project is iPhone
 * emulation, not a physical Safari device.
 */
const BASE_PATH = '/daily-puzzles/'
const PORT = 4175
const baseURL = `http://127.0.0.1:${PORT}${BASE_PATH}`

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/galaxies.daily.spec.ts',
  grep: /hint teaches from public clues|circle hover preserves|show hint target|Dec 26|Oct 7|deep proof|check progress reports status/,
  outputDir: './playwright-results/galaxies-webkit',
  workers: 1,
  reporter: 'list',
  use: {
    baseURL,
    timezoneId: 'Europe/Copenhagen',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `node e2e/serve-basepath.mjs --port ${PORT} --base ${BASE_PATH} --root dist-galaxies-e2e`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
  projects: [
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'], browserName: 'webkit', baseURL },
    },
    {
      name: 'iphone-webkit',
      use: { ...devices['iPhone 13'], browserName: 'webkit', baseURL },
    },
  ],
})
