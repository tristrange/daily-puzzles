import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cell, dismissOnboarding, hintButton, hintPanel, openPuzzle, undoButton } from './helpers'

/**
 * Product E2E for the Rule-of-45 teaching hint on a deterministic certified
 * hard sample — the real Hint button on the real puzzle page, not the static
 * Learn exercise and not a mocked hint.
 *
 * The sample (benchmark recipe seed 236, 4 givens, level hard) is certified by
 * the engine's bounded exhaustive search to have exactly one solution, and at
 * its initial state every direct placement (cage single, hidden single) is
 * exhausted while a Rule-of-45 placement exists — so the real Hint button must
 * invoke the 45-rule path. Published boards never reach such a state (0
 * firings across 104,110 correct-play states; see
 * docs/killer45-prototype-results.md), so the board is served through a
 * test-only route interception at the usual puzzle URL. It still loads through
 * the app's own fetch and parsePuzzle/schema validation — the board only
 * renders when validation succeeds — and no published asset changes.
 * Solution assets are blocked outright: the Hint path must not fetch one.
 *
 * Runs on desktop (chromium, webkit) and mobile (iphone) projects. Service
 * workers are blocked so the interception sees the puzzle fetch; validation is
 * unaffected.
 */

const SAMPLE_ID = '2027-01-15-killer-sudoku-hard'
const PUZZLE_PATH = `/puzzles/${SAMPLE_ID}.json`
const fixture = JSON.parse(
  readFileSync(new URL('./fixtures/killer45-hard-sample.json', import.meta.url), 'utf8'),
) as unknown

// Engine-certified expectations for seed 236: unique solution verified by
// bounded exhaustive search (13,874 nodes), solution[18] = 2. At the initial
// state the engine's direct logic places zero digits and the first Rule-of-45
// place move is this one.
const TARGET_CELL = 18 // Row 3, column 1
const TARGET_DIGIT = 2
const GIVENS: ReadonlyArray<readonly [number, number]> = [[15, 1], [41, 4], [57, 6], [64, 9]]
const ARITHMETIC =
  'Box 1 totals 45. The cages entirely inside it total 43, so the cells of the 6 cage inside box 1 must total 45 − 43 = 2.'
const CONCLUSION =
  'Every remaining arrangement of the 6 cage consistent with that subtotal puts 2 at row 3, column 1, so row 3, column 1 must be 2.'

test.use({ serviceWorkers: 'block' })

test.describe('Killer Rule-of-45 hint on a certified less-given sample', () => {
  test.beforeEach(async ({ page }) => {
    // Test-only fixture through the usual puzzle URL and validation.
    await page.route(`**${PUZZLE_PATH}`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fixture) }),
    )
    // No solution asset may be fetched for a hint.
    await page.route('**/solutions/**', (route) => route.abort())
  })

  test('the real Hint button invokes the Rule-of-45 deduction with explicit arithmetic and named evidence', async ({ page }) => {
    const solutionRequests: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('/solutions/')) solutionRequests.push(request.url())
    })

    await openPuzzle(page, SAMPLE_ID)
    await dismissOnboarding(page)

    // The certified sample renders its four givens through normal validation.
    for (const [index, digit] of GIVENS) {
      await expect(cell(page, index)).toHaveAttribute('data-given', 'true')
      await expect(cell(page, index)).toHaveAttribute('aria-label', new RegExp(`, ${digit}, given`))
    }

    await hintButton(page).click()
    const panel = hintPanel(page)
    await expect(panel).toBeVisible()
    await expect(panel.locator('h2')).toHaveText(`Place ${TARGET_DIGIT}`)
    await expect(panel.locator('.hint-location')).toHaveText('Row 3, column 1')

    // Explicit arithmetic, conveyed as distinct list items — this is the
    // 45-rule deduction, not a cage single or hidden single.
    const reasons = panel.locator('ol > li')
    await expect(reasons).toHaveCount(2)
    await expect(reasons.nth(0)).toHaveText(ARITHMETIC)
    await expect(reasons.nth(1)).toHaveText(CONCLUSION)

    // Named evidence groups on the board: the target cell plus its support
    // (box 1's cells and the 6 cage's other cell).
    await expect(cell(page, TARGET_CELL)).toHaveAttribute('data-hint', 'target')
    await expect(page.locator('[data-hint="support"]')).toHaveCount(9)
    await expect(cell(page, 0)).toHaveAttribute('data-hint', 'support')
    await expect(cell(page, 27)).toHaveAttribute('data-hint', 'support')

    // The hint never fetched a solution asset.
    expect(solutionRequests).toEqual([])
  })

  test('apply, undo and reload keep the single deduction legal', async ({ page }) => {
    await openPuzzle(page, SAMPLE_ID)
    await dismissOnboarding(page)
    await hintButton(page).click()
    await expect(hintPanel(page)).toBeVisible()

    // Apply the legal single deduction.
    await hintPanel(page).locator('button.apply-hint').click()
    await expect(hintPanel(page)).toBeHidden()
    await expect(cell(page, TARGET_CELL)).toHaveAttribute(
      'aria-label',
      new RegExp(`^Row 3, column 1, ${TARGET_DIGIT}[, ]`),
    )

    // Undo restores the empty cell.
    await undoButton(page).click()
    await expect(cell(page, TARGET_CELL)).toHaveAttribute('aria-label', /^Row 3, column 1, Empty/)

    // Reload restores the saved (undone) state: givens intact, target empty.
    await page.reload()
    await expect(page.locator('article.puzzle')).toBeVisible()
    await dismissOnboarding(page)
    await expect(cell(page, TARGET_CELL)).toHaveAttribute('aria-label', /^Row 3, column 1, Empty/)
    for (const [index, digit] of GIVENS) {
      await expect(cell(page, index)).toHaveAttribute('aria-label', new RegExp(`, ${digit}, given`))
    }
  })
})
