// Capture settled screenshots of the enclosure gameplay-polish aids.
// Run from app/: node scripts/capture-enclosure-aids.mjs <baseUrl> <outputDir>
// Uses the DEV server so the experimental (weighted) page is available.
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : 'playwright')
const base = process.argv[2] ?? 'http://127.0.0.1:5173'
const output = resolve(process.argv[3] ?? '/tmp/enclosure-aids-screenshots')
await mkdir(output, { recursive: true })

const browser = await chromium.launch({ headless: true })

async function capture(page, name) {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    window.scrollTo(0, 0)
  })
  await page.waitForTimeout(120)
  await page.screenshot({ path: `${output}/${name}.png`, fullPage: false })
  console.log(`captured ${name}.png`)
}

for (const theme of ['light', 'dark']) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
    colorScheme: theme,
    hasTouch: true,
  })
  const page = await context.newPage()
  await page.addInitScript((t) => {
    localStorage.setItem('daily-puzzles:theme', t)
  }, theme)

  // 1. Escape path on a classic daily board.
  await page.goto(`${base}/#/archive/2026-10-12-enclosure`)
  await page.locator('article.puzzle').waitFor()
  const onboarding = page.locator('.onboarding-panel')
  if (await onboarding.isVisible()) {
    await onboarding.getByRole('button', { name: 'Start playing' }).click()
  }
  await page.getByRole('button', { name: 'Show escape path' }).click()
  await page.locator('.enclosure-escape-mark').first().waitFor()
  await capture(page, `escape-path-${theme}`)

  // 2. Weighted board: portal highlight + tile reachable cues.
  //    The experimental page is DEV-only; select a board with portal + tiles.
  await page.goto(`${base}/#/preview/enclosure-experimental`)
  await page.locator('article.puzzle').waitFor()
  const selector = page.locator('.enclosure-preview-toolbar select')
  await selector.waitFor()
  // Board #13 (index 13) is 12x12 with a penalty tile and a portal.
  await selector.selectOption('13')
  await page.locator('[data-portal]').first().waitFor()

  // Capture the board with tile cues visible (reachable vs unreachable).
  await capture(page, `weighted-tiles-${theme}`)

  // Activate a portal endpoint to highlight its partner.
  const portalA = page.locator('[data-portal="a"]').first()
  await portalA.click()
  await page.locator('[data-portal-linked="true"]').waitFor()
  await capture(page, `portal-highlight-${theme}`)

  await context.close()
}

await browser.close()
console.log(`done: ${output}`)
