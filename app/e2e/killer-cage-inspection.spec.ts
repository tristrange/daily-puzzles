import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cell, openPlayablePuzzle, redoButton, undoButton } from './helpers'
import { PUZZLES, cellSolutionOf } from './fixtures/puzzles'

/**
 * Killer Sudoku cage inspection: selecting a cell inside a cage shows a
 * compact, board-width readout of the cage's remaining sum, empty-cell count
 * and actually feasible digit combinations — derived only from visible placed
 * digits and the shared Sudoku/cage rules. Notes never constrain the result
 * and the hidden solution is never consulted. Inspection is purely derived
 * state: it records no history, spends no hint and writes no progress.
 *
 * Runs on desktop (chromium/webkit) and mobile (iphone) projects, with
 * dedicated 320/390 layout passes and keyboard coverage.
 */

interface KillerFile { board: { givens: number[]; cages: Array<{ sum: number; cells: number[] }> } }

function puzzleFile(id: string): KillerFile {
  return JSON.parse(readFileSync(new URL(`../public/puzzles/${id}.json`, import.meta.url), 'utf8')) as KillerFile
}

const inspector = (page: Page) => page.locator('.killer-cage-inspector')
const inspectorSummary = (page: Page) => page.locator('.killer-cage-inspector-summary')
const inspectorDetails = (page: Page) => page.locator('.killer-cage-inspector-details')

/** Find a cage with at least `minEmpty` empty (non-given) cells. */
function findCage(board: KillerFile['board'], minEmpty: number) {
  for (const cage of board.cages) {
    const empty = cage.cells.filter(c => board.givens[c] === 0)
    if (empty.length >= minEmpty) return { cage, empty }
  }
  throw new Error('no suitable cage found')
}

test.describe('Killer cage inspection', () => {
  test('selecting a cage cell shows a compact summary and highlights the cage', async ({ page }) => {
    const id = PUZZLES.killer
    await openPlayablePuzzle(page, id)
    const { board } = puzzleFile(id)
    const { cage, empty } = findCage(board, 1)

    await cell(page, empty[0]!).click()

    // The inspector appears with the cage sum.
    await expect(inspector(page)).toBeVisible()
    await expect(inspectorSummary(page)).toContainText(`${cage.sum} cage`)

    // The summary shows remaining sum and empty count.
    const filledSum = cage.cells
      .filter(c => board.givens[c] !== 0)
      .reduce((sum, c) => sum + board.givens[c]!, 0)
    const remaining = cage.sum - filledSum
    await expect(inspectorSummary(page)).toContainText(`${remaining} left`)
    await expect(inspectorSummary(page)).toContainText(`${empty.length} empty`)

    // Every cell of the selected cage is highlighted; cells outside are not.
    for (const cageCell of cage.cells) {
      await expect(cell(page, cageCell)).toHaveAttribute('data-cage-selected', 'true')
    }
    const otherCage = board.cages.find(c => c !== cage)!
    await expect(cell(page, otherCage.cells[0]!)).toHaveAttribute('data-cage-selected', 'false')
  })

  test('expanding the inspector reveals feasible combinations and per-cell candidates', async ({ page }) => {
    const id = PUZZLES.killer
    await openPlayablePuzzle(page, id)
    const { board } = puzzleFile(id)
    const { empty } = findCage(board, 2)

    await cell(page, empty[0]!).click()
    await expect(inspector(page)).toBeVisible()

    // Collapsed by default: combination chips are in the DOM but hidden.
    await expect(page.locator('.killer-cage-inspector-combination').first()).toBeHidden()

    expect((await inspectorSummary(page).boundingBox())?.height).toBeGreaterThanOrEqual(44)

    // Expand via the summary (native details disclosure).
    await inspectorSummary(page).click()
    await expect(inspectorDetails(page)).toHaveAttribute('open', '')

    // Combination chips are shown.
    const combos = page.locator('.killer-cage-inspector-combination')
    await expect(combos.first()).toBeVisible()
    const count = await combos.count()
    expect(count).toBeGreaterThan(0)

    // Per-cell candidates are listed for each empty cell.
    const cellRows = page.locator('.killer-cage-inspector-cells li')
    await expect(cellRows).toHaveCount(empty.length)

    // The note clarifies the data source.
    await expect(page.locator('.killer-cage-inspector-note')).toContainText('Notes are not counted')
  })

  test('inspection updates when a digit is placed in the cage', async ({ page }) => {
    const id = PUZZLES.killer
    await openPlayablePuzzle(page, id)
    const { board } = puzzleFile(id)
    const { empty } = findCage(board, 2)

    await cell(page, empty[0]!).click()
    const beforeSummary = await inspectorSummary(page).textContent()

    // Place the solution digit — tests may use the certified solution for
    // setup; the inspection feature itself never consults it.
    const solution = cellSolutionOf(id)
    const target = empty[0]!
    const digit = solution[target]!

    await page.getByRole('button', { name: `Enter ${digit}` }).click()

    // The summary changed: one fewer empty cell.
    const afterSummary = await inspectorSummary(page).textContent()
    expect(afterSummary).not.toBe(beforeSummary)
    await expect(inspectorSummary(page)).toContainText(`${empty.length - 1} empty`)
  })

  test('inspection records no history and spends no hint', async ({ page }) => {
    const id = PUZZLES.killer
    await openPlayablePuzzle(page, id)
    const { board } = puzzleFile(id)
    const { empty } = findCage(board, 2)

    // Select cells across the cage — inspection only, no edits.
    await cell(page, empty[0]!).click()
    await expect(inspector(page)).toBeVisible()
    await cell(page, empty[1]!).click()
    await expect(inspector(page)).toBeVisible()

    // Undo is still disabled: selection created no history entries.
    await expect(undoButton(page)).toBeDisabled()

    // The hint counter is untouched.
    await expect(page.locator('.game-status small')).toContainText('Hints used: 0')

    // Expand and collapse the inspector — still no history.
    await inspectorSummary(page).click()
    await inspectorSummary(page).click()
    await expect(undoButton(page)).toBeDisabled()
  })

  test('inspection survives undo and redo of cage entries', async ({ page }) => {
    const id = PUZZLES.killer
    await openPlayablePuzzle(page, id)
    const { board } = puzzleFile(id)
    const { empty } = findCage(board, 2)
    const target = empty[0]!

    await cell(page, target).click()
    // Place the solution digit — tests may use the certified solution for
    // setup; the inspection feature itself never consults it.
    const digit = cellSolutionOf(id)[target]!
    await page.getByRole('button', { name: `Enter ${digit}` }).click()
    const afterEnter = await inspectorSummary(page).textContent()

    // Undo: the inspection reverts.
    await undoButton(page).click()
    await cell(page, target).click()
    const afterUndo = await inspectorSummary(page).textContent()
    expect(afterUndo).not.toBe(afterEnter)

    // Redo: the inspection matches the post-entry state again.
    await redoButton(page).click()
    await cell(page, target).click()
    await expect(inspectorSummary(page)).toHaveText(afterEnter!)
  })

  test('keyboard navigation moves the inspection between cages', async ({ page }) => {
    const id = PUZZLES.killer
    await openPlayablePuzzle(page, id)
    const { board } = puzzleFile(id)

    // Focus the first empty cell, then arrow to an adjacent cell.
    const firstEmpty = board.givens.indexOf(0)
    await cell(page, firstEmpty).click()
    const firstSummary = await inspectorSummary(page).textContent()

    // Arrow right moves to the next cell (different cage or same cage).
    await cell(page, firstEmpty).focus()
    await page.keyboard.press('ArrowRight')
    const secondSummary = await inspectorSummary(page).textContent()

    // The inspection follows the selection. If the adjacent cell is in the
    // same cage the summary is identical; otherwise it names a different cage.
    const rightCell = firstEmpty + 1
    const firstCage = board.cages.find(c => c.cells.includes(firstEmpty))!
    const rightCage = board.cages.find(c => c.cells.includes(rightCell))!
    if (firstCage === rightCage) {
      expect(secondSummary).toBe(firstSummary)
    } else {
      expect(secondSummary).toContain(`${rightCage.sum} cage`)
      expect(secondSummary).not.toBe(firstSummary)
    }
  })

  test('contradictory entries are named honestly in the inspector', async ({ page }) => {
    const id = PUZZLES.killer
    await openPlayablePuzzle(page, id)
    const { board } = puzzleFile(id)

    // Find a cage and a digit that, placed in an empty cage cell, exceeds the
    // cage's remaining sum without conflicting with any given.
    let setup: { cage: { sum: number; cells: number[] }; target: number; digit: number } | null = null
    for (const cage of board.cages) {
      const empty = cage.cells.filter(c => board.givens[c] === 0)
      if (!empty.length) continue
      const filledSum = cage.cells.reduce((sum, c) => sum + board.givens[c]!, 0)
      const remaining = cage.sum - filledSum
      for (const target of empty) {
        const row = Math.floor(target / 9), col = target % 9
        const boxRow = Math.floor(row / 3) * 3, boxCol = Math.floor(col / 3) * 3
        for (let digit = 9; digit > remaining; digit--) {
          if (cage.cells.some(c => board.givens[c] === digit)) continue
          let blocked = false
          for (let i = 0; i < 81; i++) {
            if (board.givens[i] !== digit) continue
            const r = Math.floor(i / 9), c = i % 9
            if (r === row || c === col || (Math.floor(r / 3) * 3 === boxRow && Math.floor(c / 3) * 3 === boxCol)) { blocked = true; break }
          }
          if (!blocked) { setup = { cage, target, digit }; break }
        }
        if (setup) break
      }
      if (setup) break
    }
    if (!setup) throw new Error('no contradiction setup found')

    await cell(page, setup.target).click()
    await page.getByRole('button', { name: `Enter ${setup.digit}` }).click()

    // The inspector names the contradiction inline, without expansion.
    await expect(inspector(page)).toHaveAttribute('data-contradiction', 'true')
    await expect(inspectorSummary(page)).toContainText('exceeding')
    await expect(page.locator('.killer-cage-inspector-details')).toHaveCount(0)
  })

  test('multi-cage selection hides the single-cage inspector', async ({ page }) => {
    const id = PUZZLES.killer
    await openPlayablePuzzle(page, id)
    const { board } = puzzleFile(id)
    const cageA = board.cages[0]!
    const cageB = board.cages.find(c => c !== cageA)!

    await cell(page, cageA.cells[0]!).click()
    await expect(inspector(page)).toBeVisible()

    // Shift-click a cell in a different cage.
    await cell(page, cageB.cells[0]!).click({ modifiers: ['Shift'] })
    await expect(inspector(page)).toHaveCount(0)
  })

  test('plain Sudoku never shows the cage inspector', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.sudoku)
    const firstEmpty = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      return cells.findIndex(c => c.getAttribute('data-given') !== 'true')
    })
    await cell(page, firstEmpty).click()
    await expect(inspector(page)).toHaveCount(0)
  })
})

/**
 * Layout: the inspector stays board-width with no page overflow at 320/390,
 * in both themes, collapsed and expanded.
 */
test('inspector layout stays board-width without overflow at 320/390, both themes', async ({ page }) => {
  const id = PUZZLES.killer
  for (const [width, height] of [[320, 568], [390, 664]] as const) {
    await page.setViewportSize({ width, height })
    await openPlayablePuzzle(page, id)
    const { board } = puzzleFile(id)
    const { empty } = findCage(board, 1)
    await cell(page, empty[0]!).click()
    await expect(inspector(page)).toBeVisible()

    for (const theme of ['Light', 'Dark'] as const) {
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())

      for (const expanded of [false, true]) {
        if (expanded) {
          const details = inspectorDetails(page)
          if (!(await details.getAttribute('open'))) await inspectorSummary(page).click()
        }
        const report = await page.evaluate(() => {
          const insp = document.querySelector<HTMLElement>('.killer-cage-inspector')!
          const keypad = document.querySelector<HTMLElement>('.sudoku-keypad')!
          const workspace = document.querySelector<HTMLElement>('.sudoku-workspace')!
          const inspRect = insp.getBoundingClientRect()
          const keypadRect = keypad.getBoundingClientRect()
          const workspaceRect = workspace.getBoundingClientRect()
          return {
            pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
            inspectorWidth: inspRect.width,
            keypadWidth: keypadRect.width,
            workspaceWidth: workspaceRect.width,
            // The inspector uses the same width formula as the keypad
            // (min(100%, 36rem)); both fill the workspace column.
            withinWorkspace: inspRect.width <= workspaceRect.width + 1,
            matchesKeypad: Math.abs(inspRect.width - keypadRect.width) <= 1,
          }
        })
        const where = `${width}x${height} ${theme} ${expanded ? 'expanded' : 'collapsed'}`
        expect(report.pageOverflow, `${where} page overflow`).toBeLessThanOrEqual(0)
        expect(report.withinWorkspace, `${where} inspector exceeds workspace`).toBe(true)
        expect(report.matchesKeypad, `${where} inspector width differs from keypad`).toBe(true)
      }
    }
  }
})

/**
 * Docs screenshot capture, opt-in via KILLER_INSPECTION_SCREENSHOTS=1 and
 * limited to the iPhone project so images show the narrow-phone layout.
 */
test.describe('docs screenshots', () => {
  test('capture cage inspection collapsed and expanded', async ({ page }, info) => {
    if (!process.env['KILLER_INSPECTION_SCREENSHOTS'] || info.project.name !== 'iphone') return
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => {
      try { localStorage.clear() } catch { /* opaque origin */ }
    })
    const id = PUZZLES.killer
    const { board } = puzzleFile(id)
    const { empty } = findCage(board, 2)

    for (const theme of ['Light', 'Dark'] as const) {
      await openPlayablePuzzle(page, id)
      await page.reload()
      await expect(page.locator('[data-cell]').first()).toBeVisible()
      const panel = page.locator('.onboarding-panel')
      if (await panel.isVisible()) await panel.getByRole('button', { name: 'Start playing' }).click()
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())

      await cell(page, empty[0]!).click()
      await expect(inspector(page)).toBeVisible()
      await page.waitForTimeout(400)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: `../docs/screenshots/sudoku/cage-inspection-390-${theme.toLowerCase()}.png`, scale: 'css' })

      // Expanded view.
      await inspectorSummary(page).click()
      await expect(inspectorDetails(page)).toHaveAttribute('open', '')
      await page.waitForTimeout(400)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: `../docs/screenshots/sudoku/cage-inspection-expanded-390-${theme.toLowerCase()}.png`, scale: 'css' })
    }
  })
})
