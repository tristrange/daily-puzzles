import { expect, test, type Page } from '@playwright/test'
import { cell, checkButton, hintButton, hintPanel, openPlayablePuzzle } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Nurikabe hint panel UX: the explained hint shows a concise main reason and,
 * for what-if proofs, a collapsible "Supporting deductions" section listing
 * each named step of the contradiction chain. Hint count increments only when
 * a hint is actually shown. Check and Hint stay separate flows.
 */

async function boardSignature(page: Page): Promise<string> {
  return page.locator('[data-cell]').evaluateAll(
    (cells) => cells.map((c) => c.getAttribute('aria-label') ?? '').join('|'),
  )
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
  const toolbar = page.locator('.gameplay-toolbar, [class*="toolbar"]').first()
  // Read the hint count from the toolbar before any hint.
  const countBefore = await toolbar.textContent()
  await hintButton(page).click()
  await expect(hintPanel(page)).toBeVisible()
  // Dismiss without applying — the hint was still shown, so it counts.
  await hintPanel(page).getByRole('button', { name: 'Dismiss hint' }).click()
  await expect(hintPanel(page)).toBeHidden()
  const countAfter = await toolbar.textContent()
  expect(countAfter).not.toBe(countBefore)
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
