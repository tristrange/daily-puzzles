import { defineConfig, devices } from '@playwright/test'

/**
 * Browser regression suite for the deployed site shape: a production build
 * served statically, reached through the same hash routing players use
 * (`/#/archive/<id>`), with puzzles served from `public/puzzles/` exactly as
 * the publish pipeline commits them.
 *
 * Projects:
 * - chromium: desktop Chromium (primary matrix entry; also runs @offline tests)
 * - webkit: desktop WebKit
 * - iphone: narrow iPhone-style viewport with mobile emulation on Chromium
 *
 * The iphone project is an emulation, not a physical iOS Safari or installed-PWA
 * test; those need real devices and stay out of CI.
 *
 * Tests tagged `@smoke` form the small PR-CI suite (`npm run test:e2e:smoke`).
 * Tests tagged `@offline` need service-worker support and run on Chromium only.
 * Everything runs with `npm run test:e2e`.
 */

// Override with PLAYWRIGHT_PORT when another worktree's server holds 4173;
// --strictPort then fails loudly instead of colliding with that server.
const PORT = Number(process.env.PLAYWRIGHT_PORT ?? 4173)
const baseURL = `http://127.0.0.1:${PORT}`

// The required app job already runs tsc -b on every PR and main push.
const build = ['pull_request', 'push'].includes(process.env.GITHUB_EVENT_NAME ?? '')
  ? 'vite build'
  : 'npm run build'

export default defineConfig({
  testDir: './e2e',
  // The base-path spec only makes sense against the BASE_PATH=/daily-puzzles/
  // build served by playwright.basepath.config.ts; this default suite builds
  // with base '/', where its prefixed-asset assertions would fail.
  // Galaxies daily uses a separate production build under the Pages prefix.
  testIgnore: [/basepath\.spec\.ts/, /galaxies\.daily\.spec\.ts/],
  outputDir: './playwright-results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // One retry in CI only: a retry hides a real flake locally, but in CI a
  // single infrastructure hiccup should not fail an otherwise green PR.
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI
    ? [['list'], ['junit', { outputFile: 'playwright-results/junit.xml' }]]
    : [['list']],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  webServer: {
    // Test the production build: the service worker and hashed assets only
    // exist after `vite build`, and `vite preview` serves them like Pages does.
    command: `${build} && npm run preview -- --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `${baseURL}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
      // Service workers are not reliably supported under Playwright WebKit.
      grepInvert: /@offline/,
    },
    {
      name: 'iphone',
      use: { ...devices['iPhone 13'], browserName: 'chromium' },
      grepInvert: /@offline/,
    },
  ],
})
