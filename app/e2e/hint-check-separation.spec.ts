import { expect, test, type Page } from '@playwright/test'
import {
  checkButton,
  hintButton,
  hintPanel,
  openPlayablePuzzle,
  placeMark,
  placePiece,
} from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Production browser tests for the Hint/Check/conflict separation.
 *
 * The Hint action is solution-free: direct named rules, then answer-independent
 * proof by contradiction with an explicit evidence chain. Publicly-visible rule
 * conflicts (touching stars, overfilled groups, contradictory marks) are
 * returned as uncharged, evidence-only results — no arbitrary cell is singled
 * out, no hint is charged, no Apply action is offered.
 *
 * The Check action is the only path that consults the verified solution.
 * "Show the mistake" (from the Check flow) is the only way answer information
 * is revealed.
 *
 * These run against a production build served statically, exactly as deployed.
 */

/**
 * The game announcement line. Three elements share `[role="status"][aria-live="polite"]`:
 * GameplayToolbar's message line, the `.puzzle-link-share` copy-link feedback,
 * and the main `sr-only` announcement at the bottom of `.marks-game`. Only the
 * last one carries Hint/Check/conflict messages.
 */
function announcement(page: Page) {
  return page.locator('.marks-game p.sr-only[role="status"][aria-live="polite"]')
}

test.describe('Star Battle: Hint is solution-free', () => {
  test('Hint button gives a direct named-rule deduction @smoke', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.star)
    await hintButton(page).click()
    await expect(hintPanel(page)).toBeVisible()
    // The panel explains the deduction with a human-readable reason.
    const reason = hintPanel(page).locator('p').first()
    await expect(reason).not.toBeEmpty()
    // The effect text states no solution check was used.
    await expect(hintPanel(page)).toContainText('public rules alone')
    // Apply button is present for genuine deductions.
    await expect(hintPanel(page).locator('button.apply-hint')).toBeVisible()
  })

  test('touching stars produce an uncharged conflict, no Apply, no hint panel', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.star)
    // Place two adjacent stars — a publicly-visible touch conflict.
    // Cells 0 and 1 are horizontally adjacent on any board.
    await placePiece(page, 0)
    await placePiece(page, 1)
    await hintButton(page).click()
    // No hint panel with an Apply button — the conflict is evidence-only.
    await expect(hintPanel(page)).toBeHidden()
    // The announcement explains the conflict using public rules only.
    const text = await announcement(page).textContent()
    expect(text).toContain('adjacent')
    expect(text).toContain('No hint was charged')
    expect(text).not.toContain('solution')
    expect(text).not.toContain('unique')
  })

  test('contradictory marks produce an uncharged conflict, no false hint', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.star)
    // Mark every cell in row 0 as dead. Row 0 still needs stars but has no
    // candidates left — a public-rules contradiction.
    const size = await page.locator('[data-cell]').evaluateAll(
      (cells) => Math.sqrt(cells.length),
    )
    for (let c = 0; c < size; c += 1) {
      await placeMark(page, c)
    }
    await hintButton(page).click()
    // No hint panel — the contradiction is evidence-only.
    await expect(hintPanel(page)).toBeHidden()
    const text = await announcement(page).textContent()
    expect(text).toContain('crosses have ruled out too many cells')
    expect(text).toContain('No hint was charged')
  })

  test('Check detects solution-based mistakes; Show the mistake reveals the answer', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.star)
    // Place a star on a cell that is NOT in the solution. Cell 0 is chosen
    // because the fixture solution for 2026-09-26-star does not include it.
    await placePiece(page, 0)
    // The Hint action does NOT detect this (it is solution-free).
    await hintButton(page).click()
    // Either a direct hint is shown (the rules found something) or a stall is
    // announced — but no 'wrong-piece' correction from the Hint action.
    const hintVisible = await hintPanel(page).isVisible()
    if (hintVisible) {
      const title = await hintPanel(page).locator('h2, h3, [class*="title"]').first().textContent()
      expect(title).not.toContain('Remove this')
    }
    // The Check action DOES detect the mistake (solution-based). The result
    // is rendered in the CheckResult element, not the main announcement.
    await checkButton(page).click()
    const checkResult = page.locator('.game-check-result:not(.sr-only) p[role="status"]')
    await expect(checkResult).toContainText('disagrees with the verified unique solution')
    // "Show the mistake" is the only path that reveals answer information.
    const showButton = page.getByRole('button', { name: 'Show the mistake' })
    await expect(showButton).toBeVisible()
    await showButton.click()
    await expect(hintPanel(page)).toBeVisible()
    await expect(hintPanel(page)).toContainText('unique solution')
  })
})

test.describe('Star Battle: trial hint presents explicit evidence chain', () => {
  test('a named refutation shows the full replayable proof chain', async ({ page }) => {
    // Use the puzzle and state known to require a trial refutation.
    // 2026-10-30-star with one star and nine crosses stalls all direct rules.
    await openPlayablePuzzle(page, '2026-10-30-star')
    // Rebuild the known stall state: queen at cell 6, marks at specific cells.
    await placePiece(page, 6)
    for (const mark of [4, 5, 13, 14, 15, 16, 64, 69, 78]) {
      await placeMark(page, mark)
    }
    await hintButton(page).click()
    // A trial hint is shown with an explicit evidence chain.
    await expect(hintPanel(page)).toBeVisible()
    const panelText = await hintPanel(page).textContent()
    // The reason presents the contradiction and the evidence chain.
    expect(panelText).toContain('contradiction')
    // No pseudo-proof language.
    expect(panelText).not.toContain('For example')
    expect(panelText).not.toContain('every continuation')
    // The effect text states the proof is from public rules alone.
    expect(panelText).toContain('public rules alone')
  })
})

test.describe('Queens: Hint is solution-free', () => {
  test('Hint button gives a direct named-rule deduction @smoke', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    await hintButton(page).click()
    await expect(hintPanel(page)).toBeVisible()
    await expect(hintPanel(page)).toContainText('public rules alone')
  })

  test('touching queens produce an uncharged conflict', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    // Place two queens in the same row — on a Queens board (capacity 1 per
    // row) this is a publicly-visible row-capacity conflict. The conflict
    // message names the overfull group and its quota, not "adjacent" (that
    // wording is for touch conflicts on k>1 boards where sharing a row is
    // allowed up to the quota).
    await placePiece(page, 0)
    await placePiece(page, 1)
    await hintButton(page).click()
    await expect(hintPanel(page)).toBeHidden()
    const text = await announcement(page).textContent()
    expect(text).toContain('row 1')
    expect(text).toContain('quota is 1')
    expect(text).toContain('No hint was charged')
    expect(text).not.toContain('solution')
    expect(text).not.toContain('unique')
  })
})

test.describe('mobile viewport', () => {
  test('Hint and conflict flows work on a narrow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await openPlayablePuzzle(page, PUZZLES.star)
    // Hint button is reachable and functional.
    await expect(hintButton(page)).toBeVisible()
    await hintButton(page).click()
    // Either a hint panel or a conflict/stall announcement appears.
    const panelVisible = await hintPanel(page).isVisible()
    const announceText = await announcement(page).textContent()
    expect(panelVisible || (announceText && announceText.length > 0)).toBe(true)
  })
})

test.describe('stale panel dismissal', () => {
  test('making a move after a hint is shown dismisses the stale panel', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.star)
    await hintButton(page).click()
    await expect(hintPanel(page)).toBeVisible()
    // Make a manual move — the shown hint is now stale.
    await placeMark(page, 40)
    // The panel should be dismissed (the hint no longer applies).
    await expect(hintPanel(page)).toBeHidden()
  })
})
