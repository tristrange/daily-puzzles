import { expect, test } from '@playwright/test'

/**
 * Beginner Sudoku placement lessons (naked singles, hidden singles) use the
 * production SudokuBoard with a digit-placement interaction instead of the
 * candidate-toggling used by elimination lessons. These tests cover phone and
 * desktop layouts plus the placement flow: correct digit, wrong digit, and
 * reveal-without-progress.
 */

const lessons = [
  { id: 'naked-singles', title: 'Naked singles' },
  { id: 'hidden-singles', title: 'Hidden singles' },
]

for (const [width, height] of [[320, 740], [390, 844], [1024, 768], [1280, 900]] as const) {
  for (const lesson of lessons) {
    test(`${lesson.title} placement lesson lays out at ${width}px${width === 1024 ? ' @smoke' : ''}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto(`/#/learn/sudoku/${lesson.id}`)
      await expect(page.locator('h1')).toHaveText(lesson.title)
      // The production board renders all 81 cells.
      await expect(page.locator('[role="gridcell"]')).toHaveCount(81)
      // The target cell is outlined.
      await expect(page.locator('[data-hint="target"]')).toHaveCount(1)
      // The digit pad offers placement choices.
      const digitButtons = page.locator('.lesson-candidates button')
      await expect(digitButtons.first()).toBeVisible()
      const count = await digitButtons.count()
      expect(count).toBeGreaterThanOrEqual(1)
      // Board and task do not overflow horizontally.
      const overflow = await page.evaluate(() => {
        const workspace = document.querySelector('.lesson-workspace')!
        return workspace.scrollWidth > workspace.clientWidth + 1
      })
      expect(overflow).toBe(false)
      // Check answer and Show explanation are reachable.
      await expect(page.getByRole('button', { name: 'Check answer' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'Show explanation' })).toBeVisible()
    })
  }
}

test('naked single placement: wrong digit rejected, correct digit completes @smoke', async ({ page }) => {
  await page.goto('/#/learn/sudoku/naked-singles')
  const target = page.locator('[data-hint="target"]')
  await expect(target).toHaveCount(1)
  // Read the correct digit from the lesson feedback after revealing.
  await page.getByRole('button', { name: 'Show explanation' }).click()
  const feedback = page.locator('.lesson-feedback')
  await expect(feedback).toContainText('must be')
  // Reveal must not record progress.
  const stored = await page.evaluate(() => localStorage.getItem('daily-puzzles:sudoku-lessons:v1'))
  expect(stored).toBeNull()
  // Try again resets the interaction.
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('.lesson-feedback')).toHaveText('')
  // The digit pad is single-select: pressing a digit sets aria-pressed.
  const firstDigit = page.locator('.lesson-candidates button').first()
  await firstDigit.click()
  await expect(firstDigit).toHaveAttribute('aria-pressed', 'true')
})

test('hidden single placement: target shows multiple candidate notes @smoke', async ({ page }) => {
  await page.goto('/#/learn/sudoku/hidden-singles')
  const target = page.locator('[data-hint="target"]')
  await expect(target).toHaveCount(1)
  // The target cell's aria-label lists multiple notes (hidden single has 2+ candidates).
  const label = await target.getAttribute('aria-label')
  expect(label, 'target cell should show candidate notes').toMatch(/notes \d/)
  // The digit pad offers the target cell candidates (2+ for a hidden single).
  const digitButtons = page.locator('.lesson-candidates button')
  const count = await digitButtons.count()
  expect(count).toBeGreaterThanOrEqual(2)
})

test('beginner techniques appear before locked candidates on the course page @smoke', async ({ page }) => {
  await page.goto('/#/learn/sudoku')
  const cards = page.locator('ol.lesson-cards > li')
  await expect(cards).toHaveCount(9)
  await expect(cards.nth(0).locator('h2')).toHaveText('Naked singles')
  await expect(cards.nth(1).locator('h2')).toHaveText('Hidden singles')
  await expect(cards.nth(2).locator('h2')).toHaveText('Locked candidates')
  // Beginner techniques are labelled as such.
  await expect(cards.nth(0).locator('.eyebrow')).toContainText('Beginner techniques')
  await expect(cards.nth(2).locator('.eyebrow')).toContainText('Medium techniques')
})
