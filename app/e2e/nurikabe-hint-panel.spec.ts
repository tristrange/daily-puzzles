import { expect, test, type Page } from '@playwright/test'
import { cell, checkButton, hintButton, hintPanel, openPlayablePuzzle } from './helpers'
import { PUZZLES } from './fixtures/puzzles'
import { solveNurikabe } from '../src/domain/nurikabeSolve'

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

test('Nurikabe conflict panel shows exact named contradiction and highlights evidence cells', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.nurikabe)
  // Create a visible 2×2 sea pool by shading four adjacent non-clue cells.
  // Find a 2×2 block where all four cells are non-clue.
  const size = 7
  let poolCells: number[] | null = null
  for (let row = 0; row < size - 1 && !poolCells; row++) {
    for (let col = 0; col < size - 1 && !poolCells; col++) {
      const cells = [row * size + col, row * size + col + 1, (row + 1) * size + col, (row + 1) * size + col + 1]
      const labels = await Promise.all(cells.map(c => cell(page, c).getAttribute('aria-label')))
      if (labels.every(l => l && !l.includes('fixed') && !l.includes('Island'))) {
        poolCells = cells
      }
    }
  }
  if (!poolCells) return // No valid 2×2 block found — skip
  // Shade all four cells as sea.
  for (const c of poolCells) {
    await cell(page, c).click()
  }
  // Click Hint — the public-only path should detect the visible 2×2 pool.
  await hintButton(page).click()
  // The conflict panel should name the exact contradiction type.
  await expect(page.locator('.hint-panel')).toBeVisible()
  await expect(page.locator('.hint-panel')).toContainText('2×2 sea pool')
  // The evidence cells should be highlighted on the board.
  for (const c of poolCells) {
    await expect(cell(page, c)).toHaveAttribute('data-conflict', 'true')
  }
  // No answer-directed reveal is offered.
  await expect(page.getByRole('button', { name: 'Show the mistake' })).toBeHidden()
  // The conflict does not increment the hint count.
  expect(await hintCount(page)).toBe(0)
})

test('Nurikabe walk reaches what-if proof with expandable supporting chain', async ({ page }) => {
  // Open an archive board known to require what-if reasoning.
  await page.goto('/#/archive/2026-10-26-nurikabe')
  await expect(page.locator('[data-cell]').first()).toBeVisible()
  // Dismiss onboarding if present.
  const onboarding = page.locator('.onboarding-panel')
  if (await onboarding.isVisible()) {
    await page.getByRole('button', { name: 'Start playing' }).click()
  }
  // Walk the board applying hints until a what-if (trial) hint appears.
  // A what-if hint has a 'Supporting deductions' collapsible section.
  let foundWhatIf = false
  for (let i = 0; i < 50; i++) {
    const solved = await page.locator('.nurikabe-feedback').textContent()
    if (solved?.includes('Solved')) break
    await hintButton(page).click()
    const panel = hintPanel(page)
    if (!(await panel.isVisible())) break // honest stall
    // Check if this is a what-if proof (has supporting deductions).
    const supporting = panel.locator('.hint-supporting')
    if (await supporting.isVisible()) {
      foundWhatIf = true
      // Expand the supporting deductions section.
      await supporting.locator('summary').click()
      // The chain should list named deduction steps.
      const steps = supporting.locator('li')
      await expect(steps.first()).toBeVisible()
      const stepCount = await steps.count()
      expect(stepCount).toBeGreaterThan(0)
      // Apply the what-if hint.
      const before = await boardSignature(page)
      await panel.locator('button.apply-hint').click()
      await expect(panel).toBeHidden()
      await expect.poll(() => boardSignature(page)).not.toBe(before)
      break
    }
    // Not a what-if — apply the direct deduction and continue.
    const applyBtn = panel.locator('button.apply-hint')
    if (await applyBtn.isVisible()) {
      await applyBtn.click()
      await expect(panel).toBeHidden()
    } else {
      // Conflict panel — dismiss and stop.
      const dismiss = panel.getByRole('button', { name: 'Dismiss hint' })
      if (await dismiss.isVisible()) await dismiss.click()
      break
    }
  }
  // This board is known to reach what-if reasoning; assert we found it.
  expect(foundWhatIf).toBe(true)
})

test('Nurikabe disconnected-sea conflict gates before deductions — no false bridge', async ({ page }) => {
  // Regression for Codex PR #294 P2: on 2026-10-07-nurikabe, a near-solution
  // state with cells 21,22 blank and cell 5 wrongly land leaves sea cells 6
  // and 12 cut off from the main sea even through all blanks. The old
  // sea-connection rule recommended sea at cell 21 (actually land) — a false
  // bridge. The public-only conflict check must fire first.
  const game = [1,1,1,1,1,2,1,2,1,2,1,2,1,2,2,2,1,1,2,2,1,0,0,1,2,1,1,1,1,1,2,1,2,1,2,1,2,2,1,2,1,2,1,1,1,1,1,1,1]
  const fingerprint = [7,[0,0,0,0,0,0,0,0,0,1,0,0,0,1,0,4,0,0,0,3,0,0,0,0,1,0,0,0,0,0,3,0,2,0,2,0,0,0,0,0,0,0,0,0,0,0,0,0,0]]
  await page.addInitScript(({ game, fingerprint }) => {
    const saved = JSON.stringify({
      version: 1,
      board: JSON.stringify(fingerprint),
      game,
      elapsedMs: 0,
      hints: 0,
    })
    // Archive boards may use either the daily or preview storage key.
    localStorage.setItem('daily-puzzles.nurikabe-preview.v1.2026-10-07-nurikabe', saved)
    localStorage.setItem('daily-puzzles.nurikabe.v1.2026-10-07-nurikabe', saved)
  }, { game, fingerprint })
  await page.goto('/#/archive/2026-10-07-nurikabe')
  await expect(page.locator('[data-cell]').first()).toBeVisible()
  // Dismiss onboarding if present.
  const onboarding = page.locator('.onboarding-panel')
  if (await onboarding.isVisible()) {
    await page.getByRole('button', { name: 'Start playing' }).click()
  }
  // Click Hint — the public-only path must detect the disconnected sea.
  await hintButton(page).click()
  // The conflict panel must name the exact contradiction.
  await expect(page.locator('.hint-panel')).toBeVisible()
  await expect(page.locator('.hint-panel')).toContainText('sea disconnected')
  // Evidence cells (isolated sea 6 and 12) must be highlighted.
  await expect(cell(page, 6)).toHaveAttribute('data-conflict', 'true')
  await expect(cell(page, 12)).toHaveAttribute('data-conflict', 'true')
  // No answer-directed reveal is offered.
  await expect(page.getByRole('button', { name: 'Show the mistake' })).toBeHidden()
  // No Apply button — conflicts are uncharged and not applicable.
  await expect(page.locator('.hint-panel button.apply-hint')).toBeHidden()
  // The conflict does not increment the hint count.
  expect(await hintCount(page)).toBe(0)
})

test('Nurikabe sealed clue-less land highlights the complete boundary without charging a hint', async ({ page }) => {
  await openPlayablePuzzle(page, '2026-09-29-nurikabe')
  // An unnumbered corner cell is explicitly land; both orthogonal
  // neighbours are sea, so no numbered clue can ever join it.
  await cell(page, 35).click()
  await cell(page, 43).click()
  await page.locator('.nurikabe-picker label[title=Land]').click()
  await cell(page, 42).click()
  await expect(cell(page, 42)).toHaveAttribute('aria-label', /land/i)
  await hintButton(page).click()
  await expect(page.locator('.hint-panel')).toContainText('land sealed without a clue')
  for (const c of [35, 42, 43]) {
    await expect(cell(page, c)).toHaveAttribute('data-conflict', 'true')
  }
  await expect(page.locator('.hint-panel button.apply-hint')).toBeHidden()
  expect(await hintCount(page)).toBe(0)
})

test('Nurikabe clue-less land beyond every clue area budget gates before a false hint', async ({ page }) => {
  const size = 7
  const clues = [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 4, 0, 0, 0, 0, 1, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 0]
  const solution = solveNurikabe({ id: '2026-09-26-nurikabe', size, clues })
  if (solution.kind !== 'unique') throw Error('Expected unique')
  const game = solution.cells.map((v, c) => c === 1 || c === 8 ? 0 : c === 0 ? 2 : v)
  await page.addInitScript(({ game, size, clues }) => {
    const saved = JSON.stringify({ version: 1, board: JSON.stringify([size, clues]), game, elapsedMs: 0, hints: 0 })
    localStorage.setItem('daily-puzzles.nurikabe-preview.v1.2026-09-26-nurikabe', saved)
    localStorage.setItem('daily-puzzles.nurikabe.v1.2026-09-26-nurikabe', saved)
  }, { game, size, clues })
  await openPlayablePuzzle(page, '2026-09-26-nurikabe')
  await expect(cell(page, 0)).toHaveAttribute('aria-label', /land/i)
  await hintButton(page).click()
  await expect(hintPanel(page)).toContainText('land cannot reach any clue')
  await expect(cell(page, 0)).toHaveAttribute('data-conflict', 'true')
  await expect(cell(page, 15)).toHaveAttribute('data-conflict', 'true')
  await expect(hintPanel(page).locator('button.apply-hint')).toBeHidden()
  expect(await hintCount(page)).toBe(0)
})
