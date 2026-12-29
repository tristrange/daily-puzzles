import { expect, test } from '@playwright/test'

/**
 * Browser verification for the beginner grid Learn exercises (Nurikabe,
 * Tents, Train Tracks) at mobile and desktop widths.
 *
 * The cell numbers below are deterministic ground truth, verified against the
 * domain engines by "e2e spec cells match ground truth" in
 * src/pages/GridLessonPages.test.tsx — if a fixture changes, that unit test
 * fails and this table must be updated with it:
 * - answer: an accepted answer cell
 * - alternate: a cell forced to the REQUESTED mark but not accepted
 * - opposite: a cell forced to the OPPOSITE mark — a wrong action
 * - unforced: a markable cell no public rule forces (null when the fixture
 *   has none — the sparse Train Tracks fixtures force every markable cell)
 */
const cases = [
  { kind: 'nurikabe', lesson: 'nurikabe-sea-square-2', answer: 22, alternate: 9, opposite: 25, unforced: 18 },
  { kind: 'tents', lesson: 'tents-forced-tent-2', answer: 6, alternate: 3, opposite: 7, unforced: 24 },
  { kind: 'train-tracks', lesson: 'tracks-piece-connection-2', answer: 1, alternate: 2, opposite: 5, unforced: null },
] as const

const stored = (page: import('@playwright/test').Page, kind: string) =>
  page.evaluate(key => localStorage.getItem(key), `daily-puzzles:${kind}-lessons:v1`)

for (const [width, height, label] of [[390, 844, 'mobile'], [1280, 900, 'desktop']] as const) {
  for (const c of cases) {
    test(`${c.kind} beginner lesson at ${label} ${width}px: clue hides answers, alternate acknowledged, opposite and unforced rejected, reveal does not save, correct persists`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto(`/#/learn/${c.kind}/${c.lesson}`)
      // Practice exercise: no highlights initially
      await expect(page.locator('[data-hint]')).toHaveCount(0)
      // The clue shows supporting evidence but never the target highlight and
      // never any accepted answer cell, even as dashed support
      await page.getByRole('button', { name: 'Show a clue' }).click()
      await expect(page.locator('[data-hint="target"]')).toHaveCount(0)
      await expect(page.locator(`[data-cell="${c.answer}"]`)).not.toHaveAttribute('data-hint')
      await expect(page.locator('[data-hint="support"]').first()).toBeVisible()
      // An alternate forced cell is acknowledged as valid but outside the
      // requested deduction — and never saved as completion
      await page.locator(`[data-cell="${c.alternate}"]`).click()
      await page.getByRole('button', { name: 'Check answer' }).click()
      await expect(page.locator('.lesson-feedback')).toContainText('valid forced cell')
      await expect(page.locator('.lesson-feedback')).toContainText('outside the deduction')
      expect(await stored(page, c.kind)).toBeNull()
      // A cell forced to the OPPOSITE mark is a wrong action for this exercise
      // and must be rejected as not quite — never acknowledged as a valid
      // alternate (a grass lesson never accepts a cell forced to hold a tent)
      await page.locator(`[data-cell="${c.opposite}"]`).click()
      await page.getByRole('button', { name: 'Check answer' }).click()
      await expect(page.locator('.lesson-feedback')).toContainText('Not quite')
      await expect(page.locator('.lesson-feedback')).not.toContainText('valid forced cell')
      expect(await stored(page, c.kind)).toBeNull()
      // A genuinely unforced cell is rejected as not quite (where the fixture
      // has one)
      if (c.unforced !== null) {
        await page.locator(`[data-cell="${c.unforced}"]`).click()
        await page.getByRole('button', { name: 'Check answer' }).click()
        await expect(page.locator('.lesson-feedback')).toContainText('Not quite')
        expect(await stored(page, c.kind)).toBeNull()
      }
      // Revealing the explanation does not save completion either
      await page.getByRole('button', { name: 'Show explanation' }).click()
      await expect(page.locator('.lesson-explanation')).toBeVisible()
      expect(await stored(page, c.kind)).toBeNull()
      // The accepted answer completes the lesson and persists across reload
      await page.getByRole('button', { name: 'Try again' }).click()
      await page.locator(`[data-cell="${c.answer}"]`).click()
      await page.getByRole('button', { name: 'Check answer' }).click()
      await expect(page.locator('.lesson-feedback')).toContainText('Lesson complete')
      expect(JSON.parse((await stored(page, c.kind))!)).toContain(c.lesson)
      await page.reload()
      await expect(page.locator('.lesson-heading')).toContainText('Completed')
    })
  }
}
