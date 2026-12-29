import { defineConfig, devices } from '@playwright/test'

/**
 * Focused runner for the enclosure-tutorial suite: a production build on its
 * own preview port (35637, away from the default 4173 and the 35635+ range
 * used by concurrent worktrees) so local verification never collides. The
 * same spec also runs in the default matrix via `npm run test:e2e`.
 */
const PORT = 35637
const baseURL = `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/enclosure-tutorial.spec.ts',
  outputDir: './playwright-results/enclosure-tutorial',
  workers: 1,
  use: { baseURL },
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `${baseURL}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    { name: 'iphone', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
  ],
})
