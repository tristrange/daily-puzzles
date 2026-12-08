import { expect, test, type Page } from '@playwright/test'
import { hintButton, hintPanel, openPlayablePuzzle } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Representative end-to-end verification for the Hint Quality Lab
 * (scripts/hint-quality-lab.mjs): the hint button on a real deployed page
 * opens an explained hint, and applying it mutates the board through the same
 * state transition the lab measures. Large-sample numbers come from the lab
 * script, not from here — this suite stays small and runs in PR CI.
 */

async function boardSignature(page: Page): Promise<string> {
  return page.locator('[data-cell]').evaluateAll(
    (cells) => cells.map((c) => c.getAttribute('aria-label') ?? '').join('|'),
  )
}

async function applyOneHint(page: Page, before: string): Promise<void> {
  await hintButton(page).click()
  await expect(hintPanel(page)).toBeVisible()
  // The panel explains the deduction before it is applied.
  await expect(hintPanel(page).locator('p').first()).not.toBeEmpty()
  await hintPanel(page).locator('button.apply-hint').click()
  await expect(hintPanel(page)).toBeHidden()
  await expect.poll(() => boardSignature(page), { timeout: 5000 }).not.toBe(before)
}

test('applying explained hints walks a Star Battle board forward @smoke', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.star)
  for (let i = 0; i < 4; i++) {
    await applyOneHint(page, await boardSignature(page))
  }
})

test('applying explained hints walks a Nurikabe board forward @smoke', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.nurikabe)
  // Nurikabe direct deductions stall before the end on some boards (measured
  // by the lab); here we only verify the first hints apply cleanly.
  for (let i = 0; i < 3; i++) {
    await applyOneHint(page, await boardSignature(page))
  }
})

test('applying explained hints walks a Killer Sudoku board forward @smoke', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.killer)
  for (let i = 0; i < 3; i++) {
    await applyOneHint(page, await boardSignature(page))
  }
})
