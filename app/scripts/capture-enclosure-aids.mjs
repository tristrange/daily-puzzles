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

async function dismissOnboarding(page) {
  const panel = page.locator('.onboarding-panel')
  if (await panel.isVisible()) {
    await panel.getByRole('button', { name: 'Start playing' }).click()
  }
}

const viewports = [
  { name: '320', width: 320, height: 568 },
  { name: '390', width: 390, height: 844 },
  { name: 'desktop', width: 1280, height: 800 },
]

for (const theme of ['light', 'dark']) {
  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      reducedMotion: 'reduce',
      colorScheme: theme,
      hasTouch: vp.width < 768,
    })
    const page = await context.newPage()
    await page.addInitScript((t) => {
      localStorage.setItem('daily-puzzles:theme', t)
    }, theme)

    // Escape path on a classic daily board.
    await page.goto(`${base}/#/archive/2026-10-12-enclosure`)
    await page.locator('article.puzzle').waitFor()
    await dismissOnboarding(page)
    await page.getByRole('button', { name: 'Show escape path' }).click()
    await page.locator('.enclosure-escape-mark').first().waitFor()
    await capture(page, `escape-path-${vp.name}-${theme}`)

    await context.close()
  }

  // Weighted board screenshots at 390 (portal highlight + tile cues).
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

  await page.goto(`${base}/#/preview/enclosure-experimental`)
  await page.locator('article.puzzle').waitFor()
  const selector = page.locator('.enclosure-preview-toolbar select')
  await selector.waitFor()
  await selector.selectOption('13')
  await page.locator('[data-portal]').first().waitFor()

  await capture(page, `weighted-tiles-${theme}`)

  const portalA = page.locator('[data-portal="a"]').first()
  await portalA.click()
  await page.locator('[data-portal-linked="true"]').waitFor()
  await capture(page, `portal-highlight-${theme}`)

  await context.close()
}

await browser.close()
console.log(`done: ${output}`)
