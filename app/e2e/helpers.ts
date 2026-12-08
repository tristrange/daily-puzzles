import { expect, type Page } from '@playwright/test'

/**
 * Shared helpers for the browser regression suite.
 *
 * Every spec navigates through the hash router (`/#/archive/<id>`), exactly
 * like a deployed GitHub Pages URL, and every spec runs in a fresh browser
 * context, so localStorage/CacheStorage start empty and first-entry behavior
 * (onboarding) is what a brand-new player sees.
 */

/**
 * Pin the browser clock to a day the committed archive definitely covers
 * (the archive currently ends 2026-12-10). Today-relative pages then render
 * the same content on any run date, so smoke tests never depend on the
 * publication calendar. Only use in tests that do not exercise real timers.
 */
export async function pinClockToPublishedDay(page: Page): Promise<void> {
  await page.clock.install({ time: new Date(2026, 11, 10, 12, 0, 0) })
}

/** Open a committed puzzle directly. Waits until its board has rendered. */
export async function openPuzzle(page: Page, id: string): Promise<void> {
  await page.goto(`/#/archive/${id}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(page.locator('[data-cell]').first()).toBeVisible()
}

/** Dismiss the first-entry onboarding dialog when it is showing. */
export async function dismissOnboarding(page: Page): Promise<void> {
  const panel = page.locator('.onboarding-panel')
  if (await panel.isVisible()) {
    await panel.getByRole('button', { name: 'Start playing' }).click()
    await expect(panel).toBeHidden()
  }
}

/** Open a puzzle the way a regression test wants it: board ready, no overlay. */
export async function openPlayablePuzzle(page: Page, id: string): Promise<void> {
  await openPuzzle(page, id)
  await dismissOnboarding(page)
}

/** One board cell, by its stable index attribute. */
export function cell(page: Page, index: number) {
  return page.locator(`[data-cell="${index}"]`)
}

export const undoButton = (page: Page) => page.locator('button[aria-label="Undo last move"]')
export const redoButton = (page: Page) => page.locator('button[aria-label="Redo last move"]')
export const hintButton = (page: Page) =>
  page.locator('button[aria-label="Get an explained hint"], button[aria-label="Get a word hint"]')
export const checkButton = (page: Page) => page.locator('button[aria-label="Check progress"]')
export const resetButton = (page: Page) => page.getByRole('button', { name: 'Reset', exact: true })
export const solvedBanner = (page: Page) => page.locator('.solved-banner')
export const playTimer = (page: Page) =>
  page.locator('[role="timer"][aria-label="Elapsed active time"]')
export const hintPanel = (page: Page) => page.locator('.hint-panel')

/**
 * Reset accepts a `window.confirm` dialog; Playwright auto-dismisses dialogs,
 * which would silently skip the reset, so accept explicitly.
 */
export async function resetBoard(page: Page): Promise<void> {
  page.once('dialog', (dialog) => void dialog.accept())
  await resetButton(page).click()
}

/** localStorage keys the app owns (see `lib/backup.ts`). */
export async function appStorageKeys(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith('daily-puzzles')).sort(),
  )
}

/** Wipe everything the app persists, including CacheStorage and the worker. */
export async function clearAllStorage(page: Page): Promise<void> {
  await page.evaluate(async () => {
    localStorage.clear()
    if ('caches' in window) {
      for (const key of await caches.keys()) await caches.delete(key)
    }
    if ('serviceWorker' in navigator) {
      for (const registration of await navigator.serviceWorker.getRegistrations()) {
        await registration.unregister()
      }
    }
  })
}

/** The marks-game click cycle is empty → mark → piece, so a piece is two clicks. */
export async function placePiece(page: Page, index: number): Promise<void> {
  await cell(page, index).click()
  await cell(page, index).click()
}

export async function placeMark(page: Page, index: number): Promise<void> {
  await cell(page, index).click()
}
