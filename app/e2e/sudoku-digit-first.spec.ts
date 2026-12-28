import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cell, dismissOnboarding, openPlayablePuzzle, redoButton, undoButton } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Digit-first entry and explicit candidate filling for the shared Sudoku stage.
 *
 * Both families (Sudoku and Killer Sudoku) run the same stage, so every flow
 * below is exercised on both. Digit-first mode is an explicit opt-in stored as
 * a preference: the keypad arms a digit, taps place it one undoable move each,
 * and matching placed digits stay highlighted. Fill candidates is a separate
 * explicit action that writes public row/column/box (and Killer cage) candidates
 * into empty unnoted cells as one undoable move, never replacing manual notes,
 * and a no-op records no history and writes nothing. Every count derives from
 * the committed puzzle files and the player's own entries, never a solution.
 *
 * The suite includes 320px layout passes and light/dark theme checks, and can
 * capture the docs screenshots (opt-in via SUDOKU_DIGIT_FIRST_SCREENSHOTS=1,
 * iPhone project only).
 */

interface SudokuFile { board: { givens: number[]; cages?: Array<{ sum: number; cells: number[] }> } }

function puzzleFile(id: string): SudokuFile {
  return JSON.parse(readFileSync(new URL(`../public/puzzles/${id}.json`, import.meta.url), 'utf8')) as SudokuFile
}

const digitFirstToggle = (page: Page) => page.getByRole('button', { name: 'Digit first', exact: true })
const fillButton = (page: Page) => page.getByRole('button', { name: 'Fill candidates', exact: true })
const selectDigit = (page: Page, digit: number) => page.locator(`button[aria-label="Select digit ${digit}"]`)

/** Empty (non-given) cell indices, in board order. */
function emptyCells(givens: number[]): number[] {
  return givens.map((value, index) => value === 0 ? index : -1).filter(index => index >= 0)
}

/** The cell label carries the value as ", <value>" or ", Empty", before any notes/conflict suffix. */
function valuePattern(value: number | 0): RegExp {
  return value === 0 ? /, Empty(,|$)/ : new RegExp(`, ${value}(,|$)`)
}

async function armDigit(page: Page, digit: number) {
  await selectDigit(page, digit).click()
  await expect(selectDigit(page, digit)).toHaveAttribute('aria-pressed', 'true')
}

for (const [family, id] of [['Sudoku', PUZZLES.sudoku], ['Killer Sudoku', PUZZLES.killer]] as const) {
  test.describe(family, () => {
    test('digit-first arms a digit, places it in tapped cells one undoable move each, and highlights matches', async ({ page }) => {
      await openPlayablePuzzle(page, id)
      const { board } = puzzleFile(id)
      const [first, second] = emptyCells(board.givens)
      await expect(page.locator('button[aria-label="Enter 1"]')).toBeVisible()
      await digitFirstToggle(page).click()
      await expect(digitFirstToggle(page)).toHaveAttribute('aria-pressed', 'true')
      await expect(page.locator('button[aria-label="Enter 1"]')).toHaveCount(0)
      await armDigit(page, 5)
      await expect(page.locator('.sudoku-mode')).toContainText('Digit 5 armed')
      await cell(page, first!).click()
      await expect(cell(page, first!)).toHaveAttribute('aria-label', valuePattern(5))
      await expect(cell(page, first!)).toHaveAttribute('data-match', 'true')
      await expect(cell(page, second!)).toHaveAttribute('data-match', 'false')
      await cell(page, second!).click()
      await expect(cell(page, second!)).toHaveAttribute('aria-label', valuePattern(5))
      // Each tap is its own history entry.
      await undoButton(page).click()
      await expect(cell(page, second!)).toHaveAttribute('aria-label', valuePattern(0))
      await expect(cell(page, first!)).toHaveAttribute('aria-label', valuePattern(5))
      await undoButton(page).click()
      await expect(cell(page, first!)).toHaveAttribute('aria-label', valuePattern(0))
      await redoButton(page).click()
      await redoButton(page).click()
      await expect(cell(page, second!)).toHaveAttribute('aria-label', valuePattern(5))
      // Tapping the armed digit again disarms it and clears the match highlight.
      await selectDigit(page, 5).click()
      await expect(selectDigit(page, 5)).toHaveAttribute('aria-pressed', 'false')
      await expect(page.locator('[data-match="true"]')).toHaveCount(0)
      // The mode and the placements survive a reload.
      await page.reload()
      await dismissOnboarding(page)
      await expect(digitFirstToggle(page)).toHaveAttribute('aria-pressed', 'true')
      await expect(cell(page, first!)).toHaveAttribute('aria-label', valuePattern(5))
      await expect(cell(page, second!)).toHaveAttribute('aria-label', valuePattern(5))
    })

    test('digit-first never overwrites a different entry, erases on a repeat tap, and leaves givens fixed', async ({ page }) => {
      await openPlayablePuzzle(page, id)
      const { board } = puzzleFile(id)
      const [first, second] = emptyCells(board.givens)
      const given = board.givens.findIndex(value => value !== 0)
      await digitFirstToggle(page).click()
      await armDigit(page, 5)
      await cell(page, first!).click()
      await expect(cell(page, first!)).toHaveAttribute('aria-label', valuePattern(5))
      // A repeat tap on a cell holding the armed digit erases it.
      await cell(page, first!).click()
      await expect(cell(page, first!)).toHaveAttribute('aria-label', valuePattern(0))
      // A cell holding a different digit is left untouched, with an explanation.
      await cell(page, second!).click()
      await expect(cell(page, second!)).toHaveAttribute('aria-label', valuePattern(5))
      await armDigit(page, 7)
      await cell(page, second!).click()
      await expect(cell(page, second!)).toHaveAttribute('aria-label', valuePattern(5))
      await expect(page.locator('.sudoku-feedback')).toContainText('already holds 5')
      // Givens stay fixed while a digit is armed.
      await cell(page, given).click()
      await expect(cell(page, given)).toHaveAttribute('aria-label', new RegExp(`, ${board.givens[given]}, given`))
    })

    test('fill candidates fills empty unnoted cells as one undoable move, preserves manual notes, and no-ops cleanly', async ({ page }) => {
      await openPlayablePuzzle(page, id)
      const { board } = puzzleFile(id)
      const empties = emptyCells(board.givens)
      const [noted, filled] = [empties[0]!, empties[1]!]
      // A manually curated note, placed cell-first before any fill.
      await cell(page, noted).click()
      await page.getByRole('button', { name: 'Notes', exact: true }).click()
      await page.locator('button[aria-label="Enter 1"]').click()
      await page.getByRole('button', { name: 'Notes', exact: true }).click()
      await expect(cell(page, noted)).toHaveAttribute('aria-label', /, notes 1(,|$)/)
      await fillButton(page).click()
      // The manual note is preserved verbatim; other empty cells gained notes.
      await expect(cell(page, noted)).toHaveAttribute('aria-label', /, notes 1(,|$)/)
      await expect(cell(page, filled)).toHaveAttribute('aria-label', /, notes \d/)
      await expect(page.locator('.sudoku-feedback')).toContainText('existing notes were kept')
      // One undo reverts the whole fill and keeps the earlier manual note.
      await undoButton(page).click()
      await expect(cell(page, filled)).toHaveAttribute('aria-label', valuePattern(0))
      await expect(cell(page, noted)).toHaveAttribute('aria-label', /, notes 1(,|$)/)
      await redoButton(page).click()
      await expect(cell(page, filled)).toHaveAttribute('aria-label', /, notes \d/)
      // A repeated fill is a no-op: no new history, so one undo still reverts the original fill.
      await fillButton(page).click()
      await expect(page.locator('.sudoku-feedback')).toContainText('Nothing to fill')
      await undoButton(page).click()
      await expect(cell(page, filled)).toHaveAttribute('aria-label', valuePattern(0))
      await redoButton(page).click()
      await expect(cell(page, filled)).toHaveAttribute('aria-label', /, notes \d/)
      // The fill survives a reload.
      await page.reload()
      await dismissOnboarding(page)
      await expect(cell(page, filled)).toHaveAttribute('aria-label', /, notes \d/)
      await expect(cell(page, noted)).toHaveAttribute('aria-label', /, notes 1(,|$)/)
    })
  })
}

test('keyboard: digits arm, Enter places in the focused cell, Escape disarms, Ctrl+Z undoes', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.sudoku)
  const { board } = puzzleFile(PUZZLES.sudoku)
  const empty = emptyCells(board.givens)[0]!
  await digitFirstToggle(page).click()
  await cell(page, empty).focus()
  await page.keyboard.press('6')
  await expect(selectDigit(page, 6)).toHaveAttribute('aria-pressed', 'true')
  await expect(cell(page, empty)).toHaveAttribute('aria-label', valuePattern(0))
  await page.keyboard.press('Enter')
  await expect(cell(page, empty)).toHaveAttribute('aria-label', valuePattern(6))
  await page.keyboard.press('Escape')
  await expect(selectDigit(page, 6)).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Control+z')
  await expect(cell(page, empty)).toHaveAttribute('aria-label', valuePattern(0))
  await page.keyboard.press('Control+Shift+z')
  await expect(cell(page, empty)).toHaveAttribute('aria-label', valuePattern(6))
})

test('320px layout keeps the new controls at 44px targets without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  for (const id of [PUZZLES.sudoku, PUZZLES.killer]) {
    await openPlayablePuzzle(page, id)
    const { board } = puzzleFile(id)
    const empty = emptyCells(board.givens)[0]!
    await digitFirstToggle(page).click()
    await armDigit(page, 5)
    await cell(page, empty).click()
    await expect(cell(page, empty)).toHaveAttribute('aria-label', valuePattern(5))
    for (const control of [digitFirstToggle(page), fillButton(page), selectDigit(page, 5)]) {
      const box = await control.boundingBox()
      expect(box, `${id} control`).not.toBeNull()
      expect(box!.width).toBeGreaterThanOrEqual(44)
      expect(box!.height).toBeGreaterThanOrEqual(44)
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, `${id} horizontal overflow at 320px`).toBeLessThanOrEqual(0)
    // Back to cell-first for the next family in the same context.
    await digitFirstToggle(page).click()
  }
})

test('light and dark themes both render the armed digit and match highlight distinctly', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.sudoku)
  const { board } = puzzleFile(PUZZLES.sudoku)
  const [first, second] = emptyCells(board.givens)
  await digitFirstToggle(page).click()
  await armDigit(page, 5)
  await cell(page, first!).click()
  await cell(page, second!).click()
  for (const theme of ['Light', 'Dark'] as const) {
    await page.getByRole('button', { name: theme, exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
    const armed = await selectDigit(page, 5).evaluate(el => getComputedStyle(el).backgroundColor)
    const idle = await selectDigit(page, 6).evaluate(el => getComputedStyle(el).backgroundColor)
    expect(armed, `${theme} armed digit`).not.toBe(idle)
    // The first cell holds the armed digit but is no longer selected, so its
    // match highlight (not the selection wash) is what paints it.
    await expect(cell(page, first!)).toHaveAttribute('data-match', 'true')
    await expect(cell(page, first!)).toHaveAttribute('data-selected', 'false')
    const match = await cell(page, first!).evaluate(el => getComputedStyle(el).backgroundColor)
    const surface = await page.locator('.sudoku-board').evaluate(el => getComputedStyle(el).backgroundColor)
    expect(match, `${theme} match highlight`).not.toBe(surface)
  }
})

/**
 * Docs screenshot capture, opt-in via SUDOKU_DIGIT_FIRST_SCREENSHOTS=1 and
 * limited to the iPhone project so the images show the narrow-phone layout.
 * Themes are switched through the app's own theme buttons, like a player would.
 */
test.describe('docs screenshots', () => {
  test('capture digit-first scanning and filled candidates', async ({ page }, info) => {
    if (!process.env['SUDOKU_DIGIT_FIRST_SCREENSHOTS'] || info.project.name !== 'iphone') return
    // The stage saves progress on pagehide, so an init script clears storage
    // before the app's own scripts run on every navigation (see clue-actions).
    await page.addInitScript(() => {
      try { localStorage.clear() } catch { /* opaque origin */ }
    })
    const freshOpen = async (id: string) => {
      await openPlayablePuzzle(page, id)
      await page.reload()
      await expect(page.locator('[data-cell]').first()).toBeVisible()
      await dismissOnboarding(page)
    }
    // Cells where `digit` creates no conflict with the givens, mutually
    // non-peer, so the docs images show the feature rather than an error state.
    const scanCells = (givens: number[], digit: number, count: number) => {
      const peers = (a: number, b: number) => Math.floor(a / 9) === Math.floor(b / 9) || a % 9 === b % 9 ||
        (Math.floor(a / 27) === Math.floor(b / 27) && Math.floor((a % 9) / 3) === Math.floor((b % 9) / 3))
      const blocked = (cellIndex: number) => givens.some((value, i) => value === digit && peers(cellIndex, i))
      const picked: number[] = []
      for (const candidate of emptyCells(givens)) {
        if (blocked(candidate) || picked.some(other => peers(candidate, other))) continue
        picked.push(candidate)
        if (picked.length === count) break
      }
      return picked
    }
    for (const theme of ['Light', 'Dark'] as const) {
      const { board } = puzzleFile(PUZZLES.sudoku)
      const [first, second] = scanCells(board.givens, 5, 2)
      const given = board.givens.findIndex(value => value !== 0)
      await freshOpen(PUZZLES.sudoku)
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
      await digitFirstToggle(page).click()
      await armDigit(page, 5)
      await cell(page, first!).click()
      await cell(page, second!).click()
      // Park the selection on a given (taps never edit givens) so every
      // matching digit — placed and given — shows the scan highlight.
      await cell(page, given).click()
      await expect(cell(page, first!)).toHaveAttribute('data-match', 'true')
      await expect(cell(page, second!)).toHaveAttribute('data-match', 'true')
      await expect(page.locator('[data-conflict="true"]')).toHaveCount(0)
      expect(await page.locator('[data-match="true"]').count()).toBeGreaterThanOrEqual(3)
      await page.waitForTimeout(400) // let the theme transition settle
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: `../docs/screenshots/sudoku/digit-first-390-${theme.toLowerCase()}.png`, scale: 'css' })

      await freshOpen(PUZZLES.killer)
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
      await fillButton(page).click()
      await expect(page.locator('.sudoku-feedback')).toContainText('existing notes were kept')
      await page.waitForTimeout(400)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: `../docs/screenshots/sudoku/fill-candidates-killer-390-${theme.toLowerCase()}.png`, scale: 'css' })
    }
  })
})
