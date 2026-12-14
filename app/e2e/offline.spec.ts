import { expect, test } from '@playwright/test'
import {
  appStorageKeys,
  cell,
  clearAllStorage,
  openPlayablePuzzle,
  placeMark,
} from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Persistence and offline behavior (A4). Tagged `@offline`: they need service
 * workers, which Playwright WebKit does not support, so the webkit and iphone
 * projects exclude them (see playwright.config.ts `grepInvert`).
 *
 * Not covered here: physical iOS Safari and installed-PWA behavior — the
 * iphone project is Chromium mobile emulation, not a real device.
 */

test.describe('@offline', () => {
  test('the service worker installs and controls the app after reload', async ({ page }) => {
    await page.goto('/#/')
    await page.evaluate(() => navigator.serviceWorker.ready)
    await page.reload()
    await expect(page.locator('article, main, section').first()).toBeVisible()
    const controlled = await page.evaluate(async () => {
      const registrations = await navigator.serviceWorker.getRegistrations()
      const cacheNames = await caches.keys()
      return {
        controlled: navigator.serviceWorker.controller !== null,
        registrations: registrations.length,
        appShellCache: cacheNames.some((name) => name.startsWith('daily-puzzles.app:')),
      }
    })
    expect(controlled.controlled).toBe(true)
    expect(controlled.registrations).toBeGreaterThan(0)
    expect(controlled.appShellCache).toBe(true)
  })

  test('a visited puzzle stays playable with no network', async ({ page, context }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    // The download cache write happens right after the fetch resolves.
    await expect
      .poll(async () => {
        const names = await page.evaluate(() => caches.keys())
        const cache = names.find((n) => n.includes('puzzles'))
        if (!cache) return 0
        const keys = await page.evaluate(async (name) => (await caches.open(name)).keys().then((r) => r.length), cache)
        return keys
      }, { timeout: 8000 })
      .toBeGreaterThan(0)

    await context.setOffline(true)
    await page.reload()
    await expect(page.locator('article.puzzle')).toBeVisible()
    await expect(page.locator('[data-cell]')).toHaveCount(49)
    await context.setOffline(false)
  })

  test('an unvisited puzzle reports it is not saved when offline, and the app still works', async ({ page, context }) => {
    await page.goto('/#/')
    await page.evaluate(() => navigator.serviceWorker.ready)
    await context.setOffline(true)
    await page.goto(`/#/archive/${PUZZLES.tents}`)
    await expect(page.locator('.status.error, .status')).toContainText(/not saved|unavailable|connect/i)
    // The shell is still alive: navigation back home renders.
    await page.goto('/#/')
    await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
    await context.setOffline(false)
  })

  test('two tabs sharing storage see each other’s progress', async ({ context }) => {
    const tabA = await context.newPage()
    await openPlayablePuzzle(tabA, PUZZLES.queens)
    await placeMark(tabA, 0)

    // Wait until tab A's progress write lands in shared localStorage.
    await expect
      .poll(async () => {
        const keys = await tabA.evaluate(
          (id) => Object.keys(localStorage).filter((k) => k.includes(id)),
          PUZZLES.queens,
        )
        return keys.length > 0
      }, { timeout: 8000 })
      .toBe(true)

    const tabB = await context.newPage()
    await openPlayablePuzzle(tabB, PUZZLES.queens)
    await expect(cell(tabB, 0)).toHaveAttribute('aria-label', /marked/)

    // A second mark from tab B lands in shared storage and is visible to tab A.
    await placeMark(tabB, 1)
    await expect
      .poll(async () => {
        const raw = await tabA.evaluate(
          (id) => localStorage.getItem(`daily-puzzles.marks-progress.${id}`),
          PUZZLES.queens,
        )
        return raw !== null && raw.includes('"marks":[0,1]')
      }, { timeout: 8000 })
      .toBe(true)
    // Flush the old tab while its rendered board still has only the first mark.
    const marksAfterBlur = await tabA.evaluate((id) => {
      window.dispatchEvent(new Event('blur'))
      return JSON.parse(localStorage.getItem(`daily-puzzles.marks-progress.${id}`)!).marks
    }, PUZZLES.queens)
    expect(marksAfterBlur).toEqual([0, 1])
    await tabA.reload()
    await expect(tabA.locator('article.puzzle')).toBeVisible()
    await expect(cell(tabA, 1)).toHaveAttribute('aria-label', /marked/)
    await expect(cell(tabA, 0)).toHaveAttribute('aria-label', /marked/)
  })

  test('full-state backup export and import round-trips through the Stats page', async ({ page }) => {
    // Seed once via evaluate (not addInitScript, which would re-seed after
    // every reload and make the post-import assertion vacuous).
    await page.goto('/#/stats')
    await page.evaluate(() => {
      localStorage.setItem(
        'daily-puzzles:stats',
        JSON.stringify([
          { id: '2026-10-05', puzzleType: 'queens', size: 7, elapsedMs: 42_000, hints: 1, solvedAt: 1_800_000_000_000 },
        ]),
      )
    })
    await page.reload()
    await expect(page.getByRole('heading', { name: /progress|stats/i }).first()).toBeVisible()

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Export backup' }).click()
    const download = await downloadPromise
    const path = await download.path()
    expect(download.suggestedFilename()).toBe('daily-puzzles-backup.json')

    await clearAllStorage(page)
    await page.reload()
    await page.goto('/#/stats')
    // The record must be gone before the import, or the assertion below
    // proves nothing about the import.
    await expect
      .poll(async () => page.evaluate(() => localStorage.getItem('daily-puzzles:stats')), { timeout: 5000 })
      .toBeNull()

    await page.locator('input[type="file"]').setInputFiles(path)
    await expect
      .poll(async () => {
        const stats = await page.evaluate(() => localStorage.getItem('daily-puzzles:stats'))
        return stats !== null && stats.includes('2026-10-05')
      }, { timeout: 8000 })
      .toBe(true)
    const keys = await appStorageKeys(page)
    expect(keys).toContain('daily-puzzles:stats')
  })
})
