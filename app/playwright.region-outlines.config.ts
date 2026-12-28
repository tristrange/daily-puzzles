import { defineConfig, devices } from '@playwright/test'

/**
 * Focused runner for the region-outlines suite: a production build on its own
 * preview port (4201, away from the default 4173 so concurrent feature work
 * never collides) and exactly one worker, so the docs screenshots come from a
 * single settled browser. The same spec also runs in the default matrix.
 */
const PORT = 4201
const baseURL = `http://127.0.0.1:${PORT}`

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/region-outlines.spec.ts',
  outputDir: './playwright-results/region-outlines',
  workers: 1,
  use: { baseURL },
  webServer: {
    command: `npm run build && npm run preview -- --port ${PORT} --strictPort --host 127.0.0.1`,
    url: `${baseURL}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'mobile-390', use: { ...devices['iPhone 13'], browserName: 'chromium', viewport: { width: 390, height: 844 } } },
    { name: 'narrow-320', use: { ...devices['Desktop Chrome'], viewport: { width: 320, height: 568 } } },
  ],
})
