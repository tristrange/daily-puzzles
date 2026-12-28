import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cell, checkButton, hintButton, hintPanel, openPlayablePuzzle, undoButton } from './helpers'

/**
 * Named contradiction evidence for Trio and Tents (audit Issue 4 / Task D).
 *
 * When the player's marks violate a visible rule, Hint names the specific
 * violation — the row, column, line, tree or tent pair involved — and
 * highlights the evidence cells, instead of a generic "lead to a
 * contradiction" message. Contradictions are uncharged. Check stays a
 * separate, answer-based action. Evidence clears on edit or Undo.
 *
 * Runs on desktop Chromium and iPhone touch emulation via
 * `playwright.conflict.config.ts` (dedicated port 4175).
 *
 * Puzzle files are read only to choose cells; correctness is never asserted
 * against the solution.
 */

interface TrioFile { board: { givens: number[]; relations: { first: number; second: number; kind: string }[] } }
interface TentsFile { board: { size: number; trees: number[]; rowClues: number[]; colClues: number[] } }

function puzzleFile<T>(id: string): T {
  return JSON.parse(readFileSync(new URL(`../public/puzzles/${id}.json`, import.meta.url), 'utf8')) as T
}

/** Tap where the context supports touch, click otherwise. */
async function tap(page: Page, target: Locator) {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await target.tap()
  else await target.click()
}

/** The feedback line below the board. */
const feedback = (page: Page) => page.locator('.trio-feedback')

/** The hints counter in the toolbar, e.g. "Hints: 0". */
const hintsCounter = (page: Page) => page.locator('.game-toolbar small', { hasText: 'Hints' })

/** Cells currently marked as conflicting on the board. */
async function conflictCells(page: Page): Promise<number[]> {
  return page.locator('[data-cell][data-conflict="true"]').evaluateAll(
    (els) => els.map((el) => Number(el.getAttribute('data-cell'))).sort((a, b) => a - b),
  )
}

/** Opt-in docs screenshots, iPhone project only, like live-feedback.spec.ts. */
async function captureScreenshots(page: Page, info: { project: { name: string } }, name: string) {
  if (!process.env['CONFLICT_SCREENSHOTS'] || info.project.name !== 'iphone') return
  await page.screenshot({ path: `../docs/screenshots/${name}-iphone.png`, scale: 'css' })
}

const TRIO_ID = '2026-09-26-trio'
const TENTS_ID = '2026-09-26-tents'

test.describe('Trio conflict evidence', () => {
  /**
   * Place four of one symbol in row 1 (three player-placed plus a given, or
   * four player-placed). The exact cells come from the committed givens.
   */
  async function placeRowCountConflict(page: Page): Promise<{ symbol: string; cells: number[] }> {
    const { board } = puzzleFile<TrioFile>(TRIO_ID)
    const givens = board.givens
    // Row 0 is cells 0..8. Count givens per symbol, then pick the symbol and
    // open cells that push the row over three.
    const rowCells = Array.from({ length: 9 }, (_, i) => i)
    const open = rowCells.filter((c) => givens[c] === 0)
    for (const symbol of [1, 2, 3]) {
      const givenCount = rowCells.filter((c) => givens[c] === symbol).length
      const needed = 4 - givenCount
      if (needed > 0 && needed <= open.length) {
        const cells = open.slice(0, needed)
        const names = await page.locator('.trio-picker input').evaluateAll(
          (inputs) => inputs.map((i) => i.getAttribute('aria-label') ?? ''),
        )
        const symbolName = names[symbol - 1]!
        await page.locator(`.trio-picker input[aria-label="${symbolName}"]`).check({ force: true })
        for (const c of cells) await tap(page, cell(page, c))
        return { symbol: symbolName, cells: [...cells, ...rowCells.filter((c) => givens[c] === symbol)] }
      }
    }
    throw new Error('No row-0 count conflict available')
  }

  test('Hint names the row count violation, highlights evidence, charges no hint', async ({ page }, info) => {
    await openPlayablePuzzle(page, TRIO_ID)
    const { cells } = await placeRowCountConflict(page)

    // Before Hint: the always-on conflict summary is generic.
    await expect(feedback(page)).toContainText('cells conflict with the rules')

    await tap(page, hintButton(page))

    // After Hint: the specific violation is named.
    await expect(feedback(page)).toContainText('Row 1')
    await expect(feedback(page)).toContainText('exactly three')
    await expect(feedback(page)).not.toContainText('lead to a contradiction')

    // Every evidence cell is highlighted.
    const highlighted = await conflictCells(page)
    for (const c of cells) expect(highlighted).toContain(c)

    // The contradiction is uncharged.
    await expect(hintsCounter(page)).toContainText('0')
    await expect(hintPanel(page)).toBeHidden()

    await captureScreenshots(page, info, 'trio-conflict-evidence')
  })

  test('evidence clears on edit', async ({ page }) => {
    await openPlayablePuzzle(page, TRIO_ID)
    await placeRowCountConflict(page)
    await tap(page, hintButton(page))
    await expect(feedback(page)).toContainText('exactly three')

    // Edit any cell: begin() clears the review state including evidence.
    const { board } = puzzleFile<TrioFile>(TRIO_ID)
    const anyOpen = board.givens.findIndex((v) => v === 0)
    await tap(page, cell(page, anyOpen))
    await expect(feedback(page)).not.toContainText('exactly three')
  })

  test('evidence clears on Undo', async ({ page }) => {
    await openPlayablePuzzle(page, TRIO_ID)
    await placeRowCountConflict(page)
    await tap(page, hintButton(page))
    await expect(feedback(page)).toContainText('exactly three')

    await tap(page, undoButton(page))
    await expect(feedback(page)).not.toContainText('exactly three')
  })

  test('Check stays separate and answer-based', async ({ page }) => {
    await openPlayablePuzzle(page, TRIO_ID)
    await placeRowCountConflict(page)

    await tap(page, checkButton(page))

    // Check reports answer agreement, not the rule-violation evidence.
    await expect(page.locator('.game-check-result')).toContainText('incorrect')
    await expect(feedback(page)).not.toContainText('exactly three')
  })

  test('normal hint still applies on a clean board', async ({ page }) => {
    await openPlayablePuzzle(page, TRIO_ID)
    await tap(page, hintButton(page))
    await expect(hintPanel(page)).toBeVisible()
    await expect(hintsCounter(page)).toContainText('1')
  })
})

test.describe('Tents conflict evidence', () => {
  /** Place tents on two adjacent non-tree cells, creating a touching conflict. */
  async function placeTouchingTents(page: Page): Promise<number[]> {
    const { board } = puzzleFile<TentsFile>(TENTS_ID)
    const { size, trees, rowClues, colClues } = board
    const treeSet = new Set(trees)
    // Find two horizontally adjacent non-tree cells whose line counts stay
    // within quota, so the only conflict is the touching pair.
    for (let a = 0; a < size * size; a++) {
      if (treeSet.has(a)) continue
      const col = a % size
      if (col + 1 >= size) continue
      const b = a + 1
      if (treeSet.has(b)) continue
      const row = Math.floor(a / size)
      // Row and column clues must not be exceeded by the two tents.
      if (rowClues[row]! < 2) continue
      if (colClues[col]! < 1 || colClues[col + 1]! < 1) continue
      await page.locator('.tents-picker input[aria-label="Tent"]').check({ force: true })
      await tap(page, cell(page, a))
      await tap(page, cell(page, b))
      return [a, b]
    }
    throw new Error('No touching pair available')
  }

  test('Hint names the touching tents, highlights evidence, charges no hint', async ({ page }, info) => {
    await openPlayablePuzzle(page, TENTS_ID)
    const pair = await placeTouchingTents(page)

    await tap(page, hintButton(page))

    await expect(feedback(page)).toContainText('touch')
    await expect(feedback(page)).toContainText('The tent at')
    await expect(feedback(page)).not.toContainText('lead to a contradiction')

    const highlighted = await conflictCells(page)
    for (const c of pair) expect(highlighted).toContain(c)

    await expect(hintsCounter(page)).toContainText('0')
    await expect(hintPanel(page)).toBeHidden()

    await captureScreenshots(page, info, 'tents-conflict-evidence')
  })

  test('evidence clears on edit', async ({ page }) => {
    await openPlayablePuzzle(page, TENTS_ID)
    const pair = await placeTouchingTents(page)
    await tap(page, hintButton(page))
    await expect(feedback(page)).toContainText('The tent at')

    // Edit a different cell.
    const { board } = puzzleFile<TentsFile>(TENTS_ID)
    const target = Array.from({ length: board.size * board.size }, (_, i) => i)
      .find((i) => !board.trees.includes(i) && !pair.includes(i))!
    await tap(page, cell(page, target))
    await expect(feedback(page)).not.toContainText('The tent at')
  })

  test('evidence clears on Undo', async ({ page }) => {
    await openPlayablePuzzle(page, TENTS_ID)
    await placeTouchingTents(page)
    await tap(page, hintButton(page))
    await expect(feedback(page)).toContainText('The tent at')

    await tap(page, undoButton(page))
    await expect(feedback(page)).not.toContainText('The tent at')
  })

  test('Check stays separate and answer-based', async ({ page }) => {
    await openPlayablePuzzle(page, TENTS_ID)
    await placeTouchingTents(page)

    await tap(page, checkButton(page))

    await expect(page.locator('.game-check-result')).toContainText('incorrect')
    await expect(feedback(page)).not.toContainText('The tent at')
  })

  test('normal hint still applies on a clean board', async ({ page }) => {
    await openPlayablePuzzle(page, TENTS_ID)
    await tap(page, hintButton(page))
    await expect(hintPanel(page)).toBeVisible()
    await expect(hintsCounter(page)).toContainText('1')
  })

  test('line shortfall blames the touching tent, not absent grass (2026-09-26 regression)', async ({ page }) => {
    // Published board 2026-09-26-tents: a single tent at R3C6 (cell 25) leaves
    // column 7 short. No grass is marked; the blocker is the touching tent at
    // cell 25 (outside column 7). The evidence must name the tent, include it
    // in the highlights, and never mention grass.
    await openPlayablePuzzle(page, TENTS_ID)
    await page.locator('.tents-picker input[aria-label="Tent"]').check({ force: true })
    await tap(page, cell(page, 25))

    await tap(page, hintButton(page))

    await expect(feedback(page)).toContainText('Column 7')
    await expect(feedback(page)).toContainText('touching tent')
    await expect(feedback(page)).not.toContainText('grass')

    // The blocking tent at cell 25 (outside column 7) is highlighted.
    await expect(cell(page, 25)).toHaveAttribute('data-conflict', 'true')
    // The tent-blocked cells inside column 7 are also highlighted.
    await expect(cell(page, 16)).toHaveAttribute('data-conflict', 'true')
    await expect(cell(page, 26)).toHaveAttribute('data-conflict', 'true')
    await expect(cell(page, 36)).toHaveAttribute('data-conflict', 'true')

    // Uncharged, no hint panel.
    await expect(hintsCounter(page)).toContainText('0')
    await expect(hintPanel(page)).toBeHidden()
  })

  test('line shortfall evidence clears on edit and Check stays separate (2026-09-26)', async ({ page }) => {
    await openPlayablePuzzle(page, TENTS_ID)
    await page.locator('.tents-picker input[aria-label="Tent"]').check({ force: true })
    await tap(page, cell(page, 25))
    await tap(page, hintButton(page))
    await expect(feedback(page)).toContainText('touching tent')

    // Edit a different cell: the stale conflict evidence clears.
    await tap(page, cell(page, 0))
    await expect(feedback(page)).not.toContainText('touching tent')

    // Check remains a separate, answer-based action.
    await tap(page, checkButton(page))
    await expect(page.locator('.game-check-result')).toContainText('incorrect')
  })
})

test('stranded tree highlights the tent blocking both candidates', async ({ page }) => {
  await openPlayablePuzzle(page, '2026-09-27-tents')
  await page.locator('.tents-picker input[aria-label="Tent"]').check({ force: true })
  await tap(page, cell(page, 88))
  await tap(page, hintButton(page))
  await expect(feedback(page)).toContainText('Row 10, column 10')
  for (const c of [88, 89, 98, 99]) await expect(cell(page, c)).toHaveAttribute('data-conflict', 'true')
  await expect(hintsCounter(page)).toContainText('0')
  await expect(hintPanel(page)).toBeHidden()
})

test('line arrangement contradiction highlights the tent outside the line', async ({ page }) => {
  await openPlayablePuzzle(page, TENTS_ID)
  await page.locator('.tents-picker input[aria-label="Tent"]').check({ force: true })
  await tap(page, cell(page, 14))
  await tap(page, hintButton(page))
  await expect(feedback(page)).toContainText('Row 1')
  await expect(feedback(page)).toContainText('no arrangement')
  await expect(cell(page, 14)).toHaveAttribute('data-conflict', 'true')
  await expect(hintsCounter(page)).toContainText('0')
  await expect(hintPanel(page)).toBeHidden()
})
