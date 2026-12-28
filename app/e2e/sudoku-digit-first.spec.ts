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

/**
 * Tool labels must stay on one line and inside their button at every width:
 * the row wraps by container width, never by font metrics. Below the
 * container-query breakpoints (24rem Sudoku, 29rem Killer) explicit
 * percentage flex bases produce balanced rows (2+2, 3+2) that cannot orphan
 * a lone button; above them the content-based auto basis fits every label
 * across on one row because the breakpoints carry headroom over the widest
 * common fallback-font label sets. Checks the computed label scrollWidth
 * against the available content width, the nowrap style, single line boxes,
 * balanced row structure (no orphaned button), the 44px target minimum and
 * page overflow, on phone (320/390), iPad (768), short desktop (1024x600)
 * and wide desktop (1280x800), both families, both themes.
 */
test('tool labels stay single-line and unclipped at 320/390/iPad/short desktop, both families, both themes', async ({ page }) => {
  for (const id of [PUZZLES.sudoku, PUZZLES.killer]) {
    for (const [width, height] of [[320, 568], [390, 664], [768, 1024], [1024, 600], [1280, 800]] as const) {
      await page.setViewportSize({ width, height })
      await openPlayablePuzzle(page, id)
      for (const theme of ['Light', 'Dark'] as const) {
        await page.getByRole('button', { name: theme, exact: true }).click()
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
        const report = await page.evaluate(() => {
          const buttons = [...document.querySelectorAll<HTMLElement>('.game-tools .tool-button')]
          const rows = new Map<number, number>()
          for (const button of buttons) {
            const top = Math.round(button.getBoundingClientRect().top)
            rows.set(top, (rows.get(top) ?? 0) + 1)
          }
          return {
            pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            rowSizes: [...rows.values()],
            buttons: buttons.map(button => {
              const rect = button.getBoundingClientRect()
              const style = getComputedStyle(button)
              // One client rect per line box: wrapped labels produce two.
              const range = document.createRange()
              range.selectNodeContents(button)
              return {
                label: button.textContent?.trim() ?? '',
                width: rect.width,
                height: rect.height,
                // Label overflow: the text's scroll width must fit the content box.
                labelOverflow: button.scrollWidth - button.clientWidth,
                whiteSpace: style.whiteSpace,
                lineBoxes: range.getClientRects().length,
              }
            }),
          }
        })
        const where = `${id} ${width}x${height} ${theme}`
        const killer = id === PUZZLES.killer
        expect(report.pageOverflow, `${where} page overflow`).toBeLessThanOrEqual(0)
        expect(report.buttons.length, `${where} tool count`).toBe(killer ? 5 : 4)
        // No orphaned button: a multi-row layout never leaves a row of one.
        if (report.rowSizes.length > 1) {
          for (const size of report.rowSizes) expect(size, `${where} orphan row`).toBeGreaterThanOrEqual(2)
        }
        // Balanced rows below the breakpoints: 2+2 Sudoku and 3+2 Killer at
        // 320/390/768 (toolbar narrower than 24rem). Above them the single-row
        // layout applies: Sudoku 4-across at 1024x600 (toolbar 384px = 24rem)
        // and both families one row at 1280x800 (toolbar 512px >= 29rem).
        if (width === 320) expect(report.rowSizes, `${where} balanced rows`).toHaveLength(2)
        if (width === 390) expect(report.rowSizes, `${where} rows`).toHaveLength(2)
        if (width === 768) expect(report.rowSizes, `${where} rows`).toHaveLength(2)
        if (width === 1024) expect(report.rowSizes, `${where} rows`).toHaveLength(killer ? 2 : 1)
        if (width === 1280) expect(report.rowSizes, `${where} rows`).toHaveLength(1)
        for (const button of report.buttons) {
          expect(button.whiteSpace, `${where} ${button.label} white-space`).toBe('nowrap')
          expect(button.labelOverflow, `${where} ${button.label} label overflow`).toBeLessThanOrEqual(1)
          expect(button.lineBoxes, `${where} ${button.label} line count`).toBe(1)
          expect(button.width, `${where} ${button.label} width`).toBeGreaterThanOrEqual(44)
          expect(button.height, `${where} ${button.label} height`).toBeGreaterThanOrEqual(44)
        }
      }
    }
  }
})

/**
 * Font-metric independence: the row structure must be identical regardless
 * of which fallback font the platform resolves. Overriding --sans with wide
 * metric fonts (Verdana, DejaVu Sans, Courier New) simulates Linux CI
 * runners whose fallback fonts are wider than macOS system-ui. At every
 * width the layout must still produce balanced rows with no orphan, no
 * clipping, no overflow and 44px minimum targets — the breakpoints carry
 * headroom over these wider metrics so the single-row layout only applies
 * when every label genuinely fits across. One test per font keeps each
 * within the default timeout on WebKit.
 */
for (const [fontName, fontStack] of [
  ['Verdana', 'Verdana, Geneva, sans-serif'],
  ['DejaVu Sans', '"DejaVu Sans", sans-serif'],
  ['Courier New', '"Courier New", monospace'],
] as const) {
  test(`tool rows stay balanced and unclipped with ${fontName} fallback metrics`, async ({ page }) => {
    // Sweep widths and heights across both container-query breakpoints
    // (24rem = 384px Sudoku, 29rem = 464px Killer). Toolbar width on desktop
    // is min(100%, 36rem, max(24rem, 100svh - 18rem)), so height changes move
    // the container width too.
    const viewports = [
      [320, 568], [390, 664], [414, 896], [430, 932],
      [768, 1024], [1024, 600], [1280, 720], [1280, 800],
    ] as const
    for (const id of [PUZZLES.sudoku, PUZZLES.killer]) {
      for (const [width, height] of viewports) {
        await page.setViewportSize({ width, height })
        await openPlayablePuzzle(page, id)
        await page.addStyleTag({ content: `:root { --sans: ${fontStack} !important; }` })
        const report = await page.evaluate(() => {
          const buttons = [...document.querySelectorAll<HTMLElement>('.sudoku-toolbar .game-tools .tool-button')]
          const rows = new Map<number, number>()
          for (const button of buttons) {
            const top = Math.round(button.getBoundingClientRect().top)
            rows.set(top, (rows.get(top) ?? 0) + 1)
          }
          return {
            pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            rowSizes: [...rows.values()],
            buttons: buttons.map(button => {
              const rect = button.getBoundingClientRect()
              const range = document.createRange()
              range.selectNodeContents(button)
              return {
                label: button.textContent?.trim() ?? '',
                width: rect.width,
                height: rect.height,
                labelOverflow: button.scrollWidth - button.clientWidth,
                lineBoxes: range.getClientRects().length,
              }
            }),
          }
        })
        const where = `${fontName} ${id} ${width}x${height}`
        const killer = id === PUZZLES.killer
        expect(report.pageOverflow, `${where} page overflow`).toBeLessThanOrEqual(0)
        expect(report.buttons.length, `${where} tool count`).toBe(killer ? 5 : 4)
        // No orphaned button at any width under any font metrics.
        if (report.rowSizes.length > 1) {
          for (const size of report.rowSizes) expect(size, `${where} orphan row`).toBeGreaterThanOrEqual(2)
        }
        for (const button of report.buttons) {
          expect(button.labelOverflow, `${where} ${button.label} label overflow`).toBeLessThanOrEqual(1)
          expect(button.lineBoxes, `${where} ${button.label} line count`).toBe(1)
          expect(button.width, `${where} ${button.label} width`).toBeGreaterThanOrEqual(44)
          expect(button.height, `${where} ${button.label} height`).toBeGreaterThanOrEqual(44)
        }
      }
    }
  })
}

test('native keyboard activation toggles the mode and runs the fill', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.sudoku)
  const { board } = puzzleFile(PUZZLES.sudoku)
  const empty = emptyCells(board.givens)[0]!
  // Enter on the focused toggle opts in; Space opts back out (native button
  // activation, no click handler involved).
  await digitFirstToggle(page).focus()
  await page.keyboard.press('Enter')
  await expect(digitFirstToggle(page)).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Space')
  await expect(digitFirstToggle(page)).toHaveAttribute('aria-pressed', 'false')
  await page.keyboard.press('Enter')
  await expect(digitFirstToggle(page)).toHaveAttribute('aria-pressed', 'true')
  // Enter on the focused fill button runs the action.
  await fillButton(page).focus()
  await page.keyboard.press('Enter')
  await expect(cell(page, empty)).toHaveAttribute('aria-label', /, notes \d/)
  await expect(page.locator('.sudoku-feedback')).toContainText('existing notes were kept')
})

test('rapid real touch taps place and erase exactly once each', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone', 'real touch input needs the touch-enabled iPhone project')
  await openPlayablePuzzle(page, PUZZLES.killer)
  const { board } = puzzleFile(PUZZLES.killer)
  const [first, second] = emptyCells(board.givens)
  await digitFirstToggle(page).tap()
  await selectDigit(page, 5).tap()
  // Center the tapped row in the viewport once — clear of the sticky header —
  // so the taps below land without intermediate scrolling and stay rapid.
  await cell(page, first!).evaluate(el => el.scrollIntoView({ block: 'center' }))
  const tapCell = async (index: number) => {
    const box = await cell(page, index).boundingBox()
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2)
  }
  // No delays between taps: place, place, then erase the first cell again.
  await tapCell(first!)
  await tapCell(second!)
  await tapCell(first!)
  await expect(cell(page, first!)).toHaveAttribute('aria-label', valuePattern(0))
  await expect(cell(page, second!)).toHaveAttribute('aria-label', valuePattern(5))
  // Exactly three moves were recorded: three undos return to the fresh board.
  for (let move = 0; move < 3; move++) await undoButton(page).click()
  await expect(cell(page, second!)).toHaveAttribute('aria-label', valuePattern(0))
  await expect(undoButton(page)).toBeDisabled()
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
    // Taller than the iPhone 13 viewport so each image shows the tools row,
    // the whole board and the keypad together.
    await page.setViewportSize({ width: 390, height: 844 })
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
