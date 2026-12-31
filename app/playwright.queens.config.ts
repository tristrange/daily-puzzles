import { defineConfig } from '@playwright/test'
import defaults from './playwright.config'

export default defineConfig({
  ...defaults,
  testMatch: '**/queens-challenges.spec.ts',
  workers: 2,
  projects: (['chromium', 'webkit'] as const).flatMap(browserName =>
    [{ width: 1280, height: 900 }, { width: 320, height: 568 }, { width: 390, height: 844 }].map(viewport => ({
      name: `${browserName}-${viewport.width}`,
      use: { browserName, viewport, isMobile: viewport.width < 500, hasTouch: viewport.width < 500 },
    }))),
})
