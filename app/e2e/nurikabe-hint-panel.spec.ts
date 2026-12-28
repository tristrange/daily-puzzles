import { expect, test, type Page } from '@playwright/test'
import { cell, checkButton, hintButton, hintPanel, openPlayablePuzzle } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Nurikabe hint panel UX: the explained hint shows a concise main reason and,
 * for what-if proofs, a collapsible "Supporting deductions" section listing
 * each named step of the contradiction chain. Hint count increments only when
 * a hint is actually shown. Check and Hint stay separate flows. The Hint path
 * is public-only — it never reveals answer-directed mistakes.
 */

async function boardSignature(page: Page): Promise<string> {
  return page.locator('[data-cell]').evaluateAll(
    (cells) => cells.map((c) => c.getAttribute('aria-label') ?? '').join('|'),
  )
}

/** Robust hint count read — targets the dedicated <small> element, not timer text. */
async function hintCount(page: Page): Promise<number> {
  const el = page.locator('small', { hasText: 'Hints' }).first()
  const text = await el.textContent() ?? ''
  const match = text.match(/(\d+)/)
  return match?.[1] ? parseInt(match[1], 10) : 0
}

test('Nurikabe hint panel shows main reason and apply works @smoke', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.nurikabe)
  await hintButton(page).click()
  await expect(hintPanel(page)).toBeVisible()
  // Main reason is present and non-empty.
  await expect(hintPanel(page).locator('ol').first().locator('li').first()).not.toBeEmpty()
  // The panel names a target cell location.
  await expect(hintPanel(page).locator('.hint-location')).not.toBeEmpty()
  // Apply mutates the board.
  const before = await boardSignature(page)
  await hintPanel(page).locator('button.apply-hint').click()
  await expect(hintPanel(page)).toBeHidden()
  await expect.poll(() => boardSignature(page)).not.toBe(before)
})

test('Nurikabe hint count increments only when a hint is shown', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.nurikabe)
  const before = await hintCount(page)
  await hintButton(page).click()
  await expect(hintPanel(page)).toBeVisible()
  // Dismiss without applying — the hint was still shown, so it counts.
  await hintPanel(page).getByRole('button', { name: 'Dismiss hint' }).click()
  await expect(hintPanel(page)).toBeHidden()
  expect(await hintCount(page)).toBe(before + 1)
})

test('Nurikabe Check and Hint are separate flows', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.nurikabe)
  // Check with no marks shows the empty-progress message, not a hint panel.
  await checkButton(page).click()
  await expect(hintPanel(page)).toBeHidden()
  await expect(page.locator('.game-check-result:not(.sr-only)')).toBeVisible()
  // Hint opens the hint panel.
  await hintButton(page).click()
  await expect(hintPanel(page)).toBeVisible()
})

test('Nurikabe Hint never shows answer-directed mistake reveal', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.nurikabe)
  // Click Hint on a fresh board — the public-only path must never offer
  // the answer-directed 'Show the mistake' button.
  await hintButton(page).click()
  await expect(page.getByRole('button', { name: 'Show the mistake' })).toBeHidden()
  // Dismiss any panel, make a mark, and try Hint again.
  const dismiss = page.getByRole('button', { name: 'Dismiss hint' })
  if (await dismiss.isVisible()) await dismiss.click()
  await cell(page, 1).click()
  await hintButton(page).click()
  await expect(page.getByRole('button', { name: 'Show the mistake' })).toBeHidden()
})

test('Nurikabe stale hint is refused after board changes', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.nurikabe)
  await hintButton(page).click()
  await expect(hintPanel(page)).toBeVisible()
  // Make a manual move while the hint panel is open — this clears the panel.
  const target = cell(page, 1)
  await target.click()
  // The panel should be dismissed when the board changes.
  await expect(hintPanel(page)).toBeHidden()
})

test('Nurikabe hint panel is usable on mobile viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await openPlayablePuzzle(page, PUZZLES.nurikabe)
  await hintButton(page).click()
  await expect(hintPanel(page)).toBeVisible()
  // The apply button is reachable.
  await expect(hintPanel(page).locator('button.apply-hint')).toBeVisible()
  // The dismiss button is reachable.
  await expect(hintPanel(page).getByRole('button', { name: 'Dismiss hint' })).toBeVisible()
})
