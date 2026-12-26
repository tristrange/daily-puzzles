import { defineConfig, devices } from '@playwright/test'

/**
 * Base-path smoke config: the same production build the GitHub Pages deploy
 * produces, but with BASE_PATH set to the project-site prefix Pages serves
 * from (`/<repo-name>/`, matching `.github/workflows/ci.yml`), so routing,
 * asset URLs and puzzle fetches are exercised under that prefix.
 *
 * Run with `npm run test:e2e:basepath` (chromium only, @basepath-tagged spec).
 * The default `playwright.config.ts` covers the `/` base used by local
 * `vite preview`; this config exists because the two bases are different
 * deployments and only this one matches pages.github.io project sites.
 */

// Must match github.event.repository.name for this repo.
const BASE_PATH = '/daily-puzzles/'
const PORT = 4174
const baseURL = `http://127.0.0.1:${PORT}${BASE_PATH}`

// The required app job already runs tsc -b on every PR and main push.
const build = ['pull_request', 'push'].includes(process.env.GITHUB_EVENT_NAME ?? '')
  ? 'vite build'
  : 'npm run build'

export default defineConfig({
  testDir: './e2e',
  testMatch: /basepath\.spec\.ts/,
  outputDir: './playwright-results-basepath',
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
    // vite preview serves dist at `/`, which cannot emulate a Pages project
    // site; e2e/serve-basepath.mjs mounts dist under the prefix instead, the
    // way Pages serves the artifact.
    command: `BASE_PATH=${BASE_PATH} ${build} && node e2e/serve-basepath.mjs --port ${PORT} --base ${BASE_PATH} --root dist`,
    url: `${baseURL}#/`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
})
