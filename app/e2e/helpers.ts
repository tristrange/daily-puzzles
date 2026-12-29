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
    // Walkthrough families (Galaxies, Tracks, Tents, Queens, Star Battle,
    // Sudoku, Killer Sudoku, Trio, Nurikabe, Word Paths, Horse Enclosure)
    // show "Skip walkthrough" on every step; other families show
    // "Start playing" directly.
    const start = panel.getByRole('button', { name: 'Start playing' })
    const skip = panel.getByRole('button', { name: 'Skip walkthrough' })
    const button = (await start.isVisible()) ? start : skip
    // Match the context's input modality. A mouse click here would park a
    // real mouse on touch projects; a later scroll or layout shift can slide
    // a board circle under the resting pointer, leaving a stuck hover preview
    // that outranks the click pin (hover wins while the mouse rests).
    if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await button.tap()
    else await button.click()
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

export type GalaxyModePickerLayout = {
  pickerWidth: number
  toolbarWidth: number
  boardWidth: number
  matchesToolbar: boolean
  matchesBoard: boolean
  optionWidths: number[]
  optionHeights: number[]
  equalWidths: boolean
  allMeet44px: boolean
  singleLine: boolean
  columns: number
  rows: number
  documentOverflow: number
}

/**
 * Measure the Galaxies board mode picker's responsive layout: outer width
 * against the toolbar and board, equal-width options, 44px touch targets,
 * single-line labels, column/row count and document overflow. Works on both
 * the daily stage and the practice preview.
 */
export async function measureGalaxyModePicker(page: Page): Promise<GalaxyModePickerLayout> {
  return page.evaluate(() => {
    const rect = (el: Element) => {
      const r = el.getBoundingClientRect()
      return { width: r.width, height: r.height, top: r.top, left: r.left, right: r.right }
    }
    const picker = document.querySelector('.galaxy-mode-picker')!
    const toolbar = document.querySelector('.game-toolbar')!
    const board = document.querySelector('.galaxy-board')!
    const options = [...document.querySelectorAll('.galaxy-mode-picker .tool-option')]
    const faces = [...document.querySelectorAll('.galaxy-mode-picker .tool-face')]

    const pickerRect = rect(picker)
    const toolbarRect = rect(toolbar)
    const boardRect = rect(board)
    const optionRects = options.map(rect)

    // Single-line: each face's span must not wrap. Compare the span height
    // against the face's line-height — a wrapped label doubles the height.
    const singleLine = faces.every(face => {
      const span = face.querySelector('span')!
      const cs = getComputedStyle(face)
      const lineHeight = parseFloat(cs.lineHeight)
      const spanHeight = span.getBoundingClientRect().height
      // Also check the span stays within the face's content box horizontally.
      const faceContentLeft = face.getBoundingClientRect().left + parseFloat(cs.paddingLeft) + 1
      const faceContentRight = face.getBoundingClientRect().right - parseFloat(cs.paddingRight) - 1
      const spanRect = span.getBoundingClientRect()
      const withinContent = spanRect.left >= faceContentLeft - 0.5 && spanRect.right <= faceContentRight + 0.5
      return spanHeight <= lineHeight + 1 && withinContent
    })

    const tops = [...new Set(optionRects.map(r => Math.round(r.top)))]
    const firstTop = Math.round(optionRects[0]!.top)
    const columns = optionRects.filter(r => Math.round(r.top) === firstTop).length

    const widths = optionRects.map(r => r.width)
    return {
      pickerWidth: pickerRect.width,
      toolbarWidth: toolbarRect.width,
      boardWidth: boardRect.width,
      matchesToolbar: Math.abs(pickerRect.width - toolbarRect.width) < 1,
      matchesBoard: Math.abs(pickerRect.width - boardRect.width) < 1,
      optionWidths: widths,
      optionHeights: optionRects.map(r => r.height),
      equalWidths: widths.every(w => Math.abs(w - widths[0]!) < 1),
      allMeet44px: optionRects.every(r => r.width >= 44 && r.height >= 44),
      singleLine,
      columns,
      rows: tops.length,
      documentOverflow: document.documentElement.scrollWidth - window.innerWidth,
    }
  })
}
