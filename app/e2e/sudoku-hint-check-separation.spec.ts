import { expect, test } from '@playwright/test'
import { cell, checkButton, dismissOnboarding, hintButton, hintPanel, openPlayablePuzzle } from './helpers'
import { PUZZLES, cellSolutionOf } from './fixtures/puzzles'

/**
 * Hint/Check separation for Sudoku and Killer Sudoku (audit Issue 2 + Task B/D).
 *
 * Hint never consults the solution: a visible conflict produces a named
 * contradiction with evidence highlighting, uncharged, and no "Show the
 * mistake" reveal. Check owns solution verification: it flags wrong entries
 * and the explicit reveal is labelled as verification, not logical proof.
 *
 * Runs on desktop (chromium/webkit) and mobile (iphone) projects.
 */

test.describe('Sudoku Hint/Check separation', () => {
  test('Hint reports a visible row conflict with named evidence, uncharged, no solution reveal', async ({ page }) => {
    const id = PUZZLES.sudoku
    await openPlayablePuzzle(page, id)

    // Find an empty cell and a given in the same row to duplicate.
    const { emptyCell, givenCell, givenValue } = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      const givens = cells.map(c => c.getAttribute('data-given') === 'true')
      const labels = cells.map(c => c.getAttribute('aria-label') ?? '')
      for (let i = 0; i < 81; i++) {
        if (givens[i]) continue
        const row = Math.floor(i / 9)
        for (let j = 0; j < 81; j++) {
          if (!givens[j] || Math.floor(j / 9) !== row || j === i) continue
          const match = (labels[j] ?? '').match(/, (\d), given/)
          if (match?.[1]) return { emptyCell: i, givenCell: j, givenValue: Number(match[1]) }
        }
      }
      throw new Error('no conflict pair found')
    })

    // Enter the duplicate digit, then request a hint.
    await cell(page, emptyCell).click()
    await page.getByRole('button', { name: `Enter ${givenValue}` }).click()
    await hintButton(page).click()

    // The contradiction panel names the row and digit.
    await expect(hintPanel(page)).toBeVisible()
    await expect(hintPanel(page)).toContainText('Check your entries')
    const row = Math.floor(emptyCell / 9) + 1
    await expect(hintPanel(page)).toContainText(`Row ${row}`)
    await expect(hintPanel(page)).toContainText(String(givenValue))

    // No "Show the mistake" solution reveal and no charge.
    await expect(hintPanel(page).getByRole('button', { name: 'Show the mistake' })).toHaveCount(0)
    await expect(page.locator('.hint-panel .apply-hint')).toHaveCount(0)

    // Both conflicting cells are highlighted as evidence.
    await expect(cell(page, emptyCell)).toHaveAttribute('data-hint', 'support')
    await expect(cell(page, givenCell)).toHaveAttribute('data-hint', 'support')

    // Dismiss returns focus to Hint.
    await page.getByRole('button', { name: 'Dismiss hint' }).click()
    await expect(hintPanel(page)).toBeHidden()
    await expect(hintButton(page)).toBeFocused()
  })

  test('Check flags a wrong entry and Show the mistake is labelled as verification', async ({ page }) => {
    const id = PUZZLES.sudoku
    const solution = cellSolutionOf(id)
    await openPlayablePuzzle(page, id)

    // Find the first editable cell and enter a wrong digit.
    const editable = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      return cells.findIndex(c => c.getAttribute('data-given') !== 'true')
    })
    const wrong = solution[editable]! % 9 + 1
    await cell(page, editable).click()
    await page.getByRole('button', { name: `Enter ${wrong}` }).click()

    // Hint does not reveal the mistake (no solution lookup).
    await hintButton(page).click()
    const panel = hintPanel(page)
    if (await panel.isVisible()) {
      await expect(panel.getByRole('button', { name: 'Show the mistake' })).toHaveCount(0)
      await page.getByRole('button', { name: 'Dismiss hint' }).click()
    }

    // Check owns solution verification.
    await checkButton(page).click()
    await expect(page.locator('.game-check-result')).toContainText('At least one entered number is incorrect')

    // The explicit reveal is labelled as verification, not logical proof.
    await page.getByRole('button', { name: 'Show the mistake' }).click()
    await expect(hintPanel(page)).toBeVisible()
    await expect(hintPanel(page)).toContainText('Clear this entry')
    await expect(hintPanel(page)).toContainText('verification')
    await expect(cell(page, editable)).toHaveAttribute('data-hint', 'target')

    // The correction is undoable.
    await hintPanel(page).getByRole('button', { name: 'Apply move' }).click()
    await expect(cell(page, editable)).toHaveAttribute('aria-label', /Empty/)
  })

  test('Killer Hint reports a visible conflict with named evidence, uncharged', async ({ page }) => {
    const id = PUZZLES.killer
    await openPlayablePuzzle(page, id)

    // Find an empty cell and a given in the same row to duplicate.
    const { emptyCell, givenCell, givenValue } = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      const givens = cells.map(c => c.getAttribute('data-given') === 'true')
      const labels = cells.map(c => c.getAttribute('aria-label') ?? '')
      for (let i = 0; i < 81; i++) {
        if (givens[i]) continue
        const row = Math.floor(i / 9)
        for (let j = 0; j < 81; j++) {
          if (!givens[j] || Math.floor(j / 9) !== row || j === i) continue
          const match = (labels[j] ?? '').match(/, (\d), given/)
          if (match?.[1]) return { emptyCell: i, givenCell: j, givenValue: Number(match[1]) }
        }
      }
      throw new Error('no conflict pair found')
    })

    await cell(page, emptyCell).click()
    await page.getByRole('button', { name: `Enter ${givenValue}` }).click()
    await hintButton(page).click()

    // The contradiction panel names the unit and digit, with no solution reveal.
    await expect(hintPanel(page)).toBeVisible()
    await expect(hintPanel(page)).toContainText('Check your entries')
    const row = Math.floor(emptyCell / 9) + 1
    await expect(hintPanel(page)).toContainText(`Row ${row}`)
    await expect(hintPanel(page)).toContainText(String(givenValue))
    await expect(hintPanel(page).getByRole('button', { name: 'Show the mistake' })).toHaveCount(0)

    // Both conflicting cells are highlighted as evidence.
    await expect(cell(page, emptyCell)).toHaveAttribute('data-hint', 'support')
    await expect(cell(page, givenCell)).toHaveAttribute('data-hint', 'support')
  })

  test('derived contradiction names failing cell and player entry with deduction chain, survives reload (PR #295)', async ({ page }) => {
    const id = PUZZLES.sudoku
    const solution = cellSolutionOf(id)
    await openPlayablePuzzle(page, id)

    // Find the first editable cell and enter a wrong digit that is locally
    // compatible (no visible duplicate) but derives a contradiction.
    const editable = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      return cells.findIndex(c => c.getAttribute('data-given') !== 'true')
    })
    // Pick a wrong value that does not duplicate any given in the same unit.
    const wrong = await page.evaluate(({ editable, solution }) => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      const labels = cells.map(c => c.getAttribute('aria-label') ?? '')
      const row = Math.floor(editable / 9), col = editable % 9
      for (let v = 1; v <= 9; v++) {
        if (v === solution[editable]) continue
        let conflict = false
        for (let i = 0; i < 81; i++) {
          const match = (labels[i] ?? '').match(/, (\d)(, given)?$/)
          if (!match || Number(match[1]) !== v) continue
          const r = Math.floor(i / 9), c = i % 9
          if (r === row || c === col || (Math.floor(r / 3) === Math.floor(row / 3) && Math.floor(c / 3) === Math.floor(col / 3))) { conflict = true; break }
        }
        if (!conflict) return v
      }
      return solution[editable]! % 9 + 1
    }, { editable, solution })

    await cell(page, editable).click()
    await page.getByRole('button', { name: `Enter ${wrong}` }).click()
    await hintButton(page).click()

    // The panel shows named evidence, not a generic message.
    const panel = hintPanel(page)
    await expect(panel).toBeVisible()
    await expect(panel).toContainText('Check your entries')
    // Must name a specific cell (R..C.. pattern) and say "review", not "Undo".
    const panelText = await panel.textContent()
    expect(panelText).toMatch(/R\d+C\d+/)
    expect(panelText).toContain('review')
    expect(panelText).not.toContain('Undo')
    expect(panelText).not.toContain('Show the mistake')

    // Supporting deductions, when present, are in a collapsible details
    // element, closed by default. Bounded display states omissions honestly.
    const details = panel.locator('details.hint-supporting')
    if (await details.count() > 0) {
      await expect(details).not.toHaveAttribute('open', '')
      await details.locator('summary').click()
      await expect(details).toHaveAttribute('open', '')
    }

    // At least one cell is highlighted as evidence.
    const supportCount = await page.locator('[data-hint="support"]').count()
    expect(supportCount).toBeGreaterThan(0)

    // Reload: the evidence must still be actionable without Undo history.
    await page.reload()
    await dismissOnboarding(page)
    await hintButton(page).click()
    const panelAfterReload = hintPanel(page)
    await expect(panelAfterReload).toBeVisible()
    const reloadText = await panelAfterReload.textContent()
    expect(reloadText).toMatch(/R\d+C\d+/)
    expect(reloadText).toContain('review')
    expect(reloadText).not.toContain('Undo')
  })
})
