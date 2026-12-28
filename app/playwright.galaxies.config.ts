import { defineConfig, devices } from '@playwright/test'

// This preview is deliberately absent from the production-build matrix.
const baseURL = 'http://127.0.0.1:35187'
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/galaxies.preview.ts',
  outputDir: './playwright-results/galaxies',
  workers: 1,
  use: { baseURL },
  webServer: { command: 'npm run dev -- --host 127.0.0.1 --port 35187 --strictPort', url: baseURL },
  projects: [
    { name: 'phone', use: { ...devices['iPhone 13'], browserName: 'chromium', viewport: { width: 375, height: 812 } } },
    { name: 'tablet', use: { ...devices['iPad (gen 7)'], browserName: 'webkit' } },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
      grep: /show hint target/,
    },
    {
      name: 'desktop-webkit',
      use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } },
      grep: /show hint target/,
    },
  ],
})
