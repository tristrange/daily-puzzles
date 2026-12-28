import { expect, test, type Page } from '@playwright/test'
import {
  cell,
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
 * Conflict and stall explanations are rendered VISIBLY (`.conflict-notice`)
 * for sighted players, with the evidence cells highlighted on the board. The
 * sr-only announcement carries the same text for screen readers.
 *
 * The Check action is the only path that consults the verified solution.
 * "Show the mistake" (from the Check flow) is the only way answer information
 * is revealed.
 *
 * These run against a production build served statically, exactly as deployed.
 */

/**
 * The visible conflict/stall notice rendered for sighted players. This is the
 * primary assertion target — the detailed named explanation must be visible,
 * not hidden in an sr-only element.
 */
function conflictNotice(page: Page) {
  return page.locator('.marks-game .conflict-notice')
}

/**
 * The sr-only announcement line for screen readers. Three elements share
 * `[role="status"][aria-live="polite"]`: GameplayToolbar's message line, the
 * `.puzzle-link-share` copy-link feedback, and the main `sr-only` announcement
 * at the bottom of `.marks-game`.
 */
function srAnnouncement(page: Page) {
  return page.locator('.marks-game p.sr-only[role="status"][aria-live="polite"]')
}

/** Cells currently highlighted as conflict/evidence on the board. */
function highlightedCells(page: Page) {
  return page.locator('[data-cell].conflict')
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

  test('touching stars produce a VISIBLE uncharged conflict, no Apply, no hint panel', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.star)
    // Place two adjacent stars — a publicly-visible touch conflict.
    // Cells 0 and 1 are horizontally adjacent on any board.
    await placePiece(page, 0)
    await placePiece(page, 1)
    await hintButton(page).click()
    // No hint panel with an Apply button — the conflict is evidence-only.
    await expect(hintPanel(page)).toBeHidden()
    // The detailed explanation is VISIBLE to sighted players.
    await expect(conflictNotice(page)).toBeVisible()
    const text = await conflictNotice(page).textContent()
    expect(text).toContain('adjacent')
    expect(text).toContain('No hint was charged')
    expect(text).not.toContain('solution')
    expect(text).not.toContain('unique')
    // The same text is announced to screen readers.
    const srText = await srAnnouncement(page).textContent()
    expect(srText).toContain('adjacent')
    // The conflicting cells are highlighted on the board as evidence.
    await expect(highlightedCells(page).first()).toBeVisible()
    // No hint was charged — the counter still reads 0.
    await expect(page.locator('.marks-game small').filter({ hasText: 'Hints' })).toContainText(': 0')
  })

  test('contradictory marks produce a VISIBLE uncharged conflict with group evidence', async ({ page }) => {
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
    // The detailed explanation is VISIBLE.
    await expect(conflictNotice(page)).toBeVisible()
    const text = await conflictNotice(page).textContent()
    expect(text).toContain('crosses have ruled out too many cells')
    expect(text).toContain('No hint was charged')
    // The group cells are highlighted as evidence — not an arbitrary single cell.
    const highlightCount = await highlightedCells(page).count()
    expect(highlightCount).toBeGreaterThan(1)
  })

  test('conflict notice clears on edit (stale invalidation)', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.star)
    // Create a touch conflict and request a hint.
    await placePiece(page, 0)
    await placePiece(page, 1)
    await hintButton(page).click()
    await expect(conflictNotice(page)).toBeVisible()
    // Make an edit — the notice must clear because the evidence is stale.
    await placeMark(page, 40)
    await expect(conflictNotice(page)).toBeHidden()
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

  test('same-row queens produce a VISIBLE uncharged row-capacity conflict', async ({ page }) => {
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
    // The detailed explanation is VISIBLE.
    await expect(conflictNotice(page)).toBeVisible()
    const text = await conflictNotice(page).textContent()
    expect(text).toContain('row 1')
    expect(text).toContain('quota is 1')
    expect(text).toContain('No hint was charged')
    expect(text).not.toContain('solution')
    expect(text).not.toContain('unique')
    // The group cells are highlighted as evidence.
    await expect(highlightedCells(page).first()).toBeVisible()
  })
})

test.describe('mobile viewport', () => {
  test('Hint and conflict flows work on a narrow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await openPlayablePuzzle(page, PUZZLES.star)
    // Hint button is reachable and functional.
    await expect(hintButton(page)).toBeVisible()
    await hintButton(page).click()
    // Either a hint panel or a visible conflict/stall notice appears.
    const panelVisible = await hintPanel(page).isVisible()
    const noticeVisible = await conflictNotice(page).isVisible()
    expect(panelVisible || noticeVisible).toBe(true)
  })

  test('conflict notice is visible and clears on edit on mobile', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 })
    await openPlayablePuzzle(page, PUZZLES.star)
    await placePiece(page, 0)
    await placePiece(page, 1)
    await hintButton(page).click()
    // The conflict explanation is visible on the narrow viewport.
    await expect(conflictNotice(page)).toBeVisible()
    // Edit clears the stale notice.
    await placeMark(page, 40)
    await expect(conflictNotice(page)).toBeHidden()
  })
})

test.describe('stale panel dismissal', () => {
  test('making a move after a hint is shown dismisses the stale panel', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.star)
    await hintButton(page).click()
    await expect(hintPanel(page)).toBeVisible()
    // Make a manual move on an exposed top-row cell. The mobile hint sheet
    // overlays the bottom rows, so a lower-row target may not be tappable
    // until the player scrolls it above the sheet.
    await placeMark(page, 1)
    await expect(cell(page, 1)).toHaveAttribute('aria-label', /marked/)
    // The panel should be dismissed (the hint no longer applies).
    await expect(hintPanel(page)).toBeHidden()
  })
})
