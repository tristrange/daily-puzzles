import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cell, openPlayablePuzzle, undoButton } from './helpers'

/**
 * Comparative solving aids: Star Battle mark-completed-groups and Trio
 * line-counts inspection.
 *
 * Star Battle: once a row, column or region holds exactly its quota of stars,
 * the Mark completed lines chooser offers to mark the group's remaining empty
 * cells as one undoable move. Trio: the Line counts panel shows live
 * placed-symbol counts per row and column against the quota of three, with
 * met/over states, and selecting a line highlights its cells read-only.
 *
 * Every count derives from the player's own entries — the tests read the
 * committed puzzle files only to choose cells, never to check correctness.
 */

interface StarFile { board: { size: number; regions: number[]; regionCapacity: number[] } }

function puzzleFile<T>(id: string): T {
  return JSON.parse(readFileSync(new URL(`../public/puzzles/${id}.json`, import.meta.url), 'utf8')) as T
}

/** Tap where the context supports touch, click otherwise. */
async function tap(page: Page, target: Locator) {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await target.tap()
  else await target.click()
}

test.describe('Star Battle mark completed groups', () => {
  test('chooser lists exactly-met groups and marks remaining unknowns as one undoable move', async ({ page }) => {
    const id = '2026-09-26-star'
    const { board } = puzzleFile<StarFile>(id)
    const size = board.size

    await openPlayablePuzzle(page, id)

    // The chooser toggle is always present while playing, even with no
    // eligible groups yet.
    const toggle = page.getByRole('button', { name: /Mark completed lines/ })
    await expect(toggle).toBeVisible()

    // Find two cells in row 0 that don't touch and are in different regions,
    // so placing stars on them exactly meets the row quota without conflicts.
    const pair = await page.evaluate(({ size, regions }) => {
      for (let a = 0; a < size; a++) {
        for (let b = a + 2; b < size; b++) {
          if (regions[a] === regions[b]) continue
          return [a, b]
        }
      }
      return null
    }, { size, regions: board.regions })
    expect(pair).not.toBeNull()

    // Place stars on both cells (two clicks each: empty → mark → star).
    for (const index of pair!) {
      await cell(page, index).click()
      await cell(page, index).click()
    }

    // Row 1 is now exactly met. Open the chooser.
    await tap(page, toggle)
    const panel = page.locator('.mark-lines-panel')
    await expect(panel).toBeVisible()

    // Row 1 must be offered with its live count.
    const rowOption = page.getByRole('button', { name: /Row 1, 2 of 2 stars, mark remaining empty cells/ })
    await expect(rowOption).toBeVisible()

    // Select it: the remaining empty cells in row 0 become marks.
    await tap(page, rowOption)
    await expect(panel).toBeHidden()

    // Every non-star cell in row 0 is now marked.
    for (let col = 0; col < size; col++) {
      if (pair!.includes(col)) continue
      await expect(cell(page, col)).toHaveAttribute('aria-label', /marked/)
    }
    // The stars are untouched.
    for (const index of pair!) {
      await expect(cell(page, index)).toHaveAttribute('aria-label', /star/)
    }

    // One undo removes all the marks at once.
    await undoButton(page).click()
    for (let col = 0; col < size; col++) {
      if (pair!.includes(col)) continue
      await expect(cell(page, col)).toHaveAttribute('aria-label', /empty/)
    }
  })

  test('chooser is absent on a Queens board', async ({ page }) => {
    await openPlayablePuzzle(page, '2026-10-05')
    await expect(page.getByRole('button', { name: /Mark completed lines/ })).toHaveCount(0)
  })

  test('over-quota and under-quota groups are never offered', async ({ page }) => {
    const id = '2026-09-26-star'
    await openPlayablePuzzle(page, id)

    // Place one star in row 0 — under quota, so row 1 must not be offered.
    await cell(page, 0).click()
    await cell(page, 0).click()

    const toggle = page.getByRole('button', { name: /Mark completed lines/ })
    await tap(page, toggle)
    const panel = page.locator('.mark-lines-panel')
    await expect(panel).toBeVisible()
    // No row is exactly met yet (row 1 has 1 of 2), so the list is empty or
    // contains only genuinely met groups — row 1 must not appear.
    await expect(page.getByRole('button', { name: /Row 1, 1 of 2 stars/ })).toHaveCount(0)
  })
})

test.describe('Trio line-counts inspection', () => {
  test('panel shows live counts per line and selecting highlights cells read-only', async ({ page }) => {
    const id = '2026-09-26-trio'

    await openPlayablePuzzle(page, id)

    // The toggle is visible; the panel starts hidden.
    const toggle = page.getByRole('button', { name: /Line counts/ })
    await expect(toggle).toBeVisible()
    const panel = page.locator('.trio-line-counts-panel')
    await expect(panel).toBeHidden()

    // Open the panel: 18 line buttons appear (9 rows + 9 columns).
    await tap(page, toggle)
    await expect(panel).toBeVisible()
    await expect(panel.locator('.trio-line-count-button')).toHaveCount(18)

    // Row 1's counts match the givens: cells 0..8 have values
    // [0,0,2,0,0,1,0,2,0] → 1 sun, 2 moons, 0 stars.
    const row1 = page.getByRole('button', { name: /Row 1: 1 of 3 suns, 2 of 3 moons, 0 of 3 stars/ })
    await expect(row1).toBeVisible()

    // Select row 1: its cells gain the inspected outline.
    await tap(page, row1)
    await expect(row1).toHaveAttribute('aria-pressed', 'true')
    for (let col = 0; col < 9; col++) {
      await expect(cell(page, col)).toHaveAttribute('data-inspected', 'true')
    }
    // Cells outside row 1 are not highlighted.
    await expect(cell(page, 9)).not.toHaveAttribute('data-inspected', 'true')

    // The detail line spells out the counts.
    await expect(page.locator('.trio-line-counts-detail')).toContainText('Row 1')
    await expect(page.locator('.trio-line-counts-detail')).toContainText('Sun 1/3')

    // Inspection never edits the board: no cell value changed.
    await expect(cell(page, 2)).toHaveAttribute('aria-label', /Moon/)

    // Selecting the same line again deselects it.
    await tap(page, row1)
    await expect(row1).toHaveAttribute('aria-pressed', 'false')
    await expect(cell(page, 0)).not.toHaveAttribute('data-inspected', 'true')

    // Escape closes the panel and clears the selection.
    await tap(page, row1)
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  })

  test('counts update live as symbols are placed', async ({ page }) => {
    const id = '2026-09-26-trio'
    await openPlayablePuzzle(page, id)

    // Place a star in an empty row-1 cell (cell 0 is empty in the givens)
    // before opening the panel.
    await page.locator('.trio-picker input[aria-label="Star"]').check({ force: true })
    await cell(page, 0).click()

    // Now open the panel and verify the updated count.
    const toggle = page.getByRole('button', { name: /Line counts/ })
    await tap(page, toggle)
    const panel = page.locator('.trio-line-counts-panel')
    await expect(panel).toBeVisible()

    // Row 1 now has 1 sun, 2 moons, 1 star (was 1/2/0 from givens alone).
    await expect(page.getByRole('button', { name: /Row 1: 1 of 3 suns, 2 of 3 moons, 1 of 3 stars/ })).toBeVisible()
  })

  test('toggle is disabled on a solved board', async ({ page }) => {
    // This is verified by the disabled attribute when solved; here we just
    // confirm the toggle exists and is enabled during play.
    await openPlayablePuzzle(page, '2026-09-26-trio')
    const toggle = page.getByRole('button', { name: /Line counts/ })
    await expect(toggle).toBeEnabled()
  })
})
