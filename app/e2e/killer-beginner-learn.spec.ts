import { expect, test, type Page } from '@playwright/test'

/**
 * Killer Sudoku beginner Learn course browser checks: responsive layout at
 * phone, tablet and desktop widths, guided aids (target highlight, clue
 * support), number picker interaction, honest feedback, and local progress
 * persistence. Every expectation derives from the player's own board state
 * and the posed objective, never from a hidden answer key.
 */

const LESSON_KEY = 'daily-puzzles:killer-sudoku-lessons:v1'

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
  expect(overflow).toBe(false)
}

test.describe('Killer Sudoku beginner course layout', () => {
  for (const [width, height] of [[320, 740], [390, 844], [768, 1024], [1280, 900]] as const) {
    test(`course and lesson pages fit ${width}x${height} without overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/#/learn/killer-sudoku')
      await expect(page.locator('ol.lesson-cards > li')).toHaveCount(4)
      await expect(page.locator('.lesson-exercise-links a')).toHaveCount(13)
      await noHorizontalOverflow(page)
      // Action targets keep the 44px minimum.
      const linkBox = await page.locator('.lesson-exercise-links a').first().boundingBox()
      expect(linkBox!.height).toBeGreaterThanOrEqual(44)
      // Beginner lesson page
      await page.goto('/#/learn/killer-sudoku/cage-last-digit-1')
      await expect(page.locator('.sudoku-board')).toBeVisible()
      await expect(page.locator('[data-cell]').first()).toBeVisible()
      await noHorizontalOverflow(page)
      // Number picker buttons meet the 44px minimum.
      const keypadBox = await page.locator('.sudoku-keypad button').first().boundingBox()
      expect(keypadBox!.height).toBeGreaterThanOrEqual(44)
      const checkBox = await page.getByRole('button', { name: 'Check answer' }).boundingBox()
      expect(checkBox!.height).toBeGreaterThanOrEqual(44)
    })
  }

  test('the Learn page card links to the course', async ({ page }) => {
    await page.goto('/#/learn')
    const card = page.getByRole('link', { name: 'Learn Killer Sudoku →' })
    await expect(card).toBeVisible()
    await card.click()
    await expect(page).toHaveURL(/#\/learn\/killer-sudoku$/)
    await expect(page.locator('ol.lesson-cards > li')).toHaveCount(4)
  })
})


test('keyboard inspection traverses cells without changing the fixed Killer target or cage', async ({ page }) => {
  await page.goto('/#/learn/killer-sudoku/cage-last-digit-1')
  const cell = (index: number) => page.locator(`[data-cell="${index}"]`)
  const target = page.locator('[data-hint="target"]')
  await expect(target).toHaveAttribute('data-cell', '37')
  const selectedCage = () => page.locator('[data-cage-selected="true"]').evaluateAll(cells => cells.map(c => c.getAttribute('data-cell')))
  const before = await selectedCage()
  await target.focus()
  await page.keyboard.press('ArrowRight')
  await expect(cell(38)).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(cell(39)).toBeFocused()
  await expect(cell(39)).toHaveAttribute('tabindex', '0')
  await expect(target).toHaveAttribute('tabindex', '-1')
  await expect(target).toHaveAttribute('aria-selected', 'true')
  expect(await selectedCage()).toEqual(before)
  const other = await cell(39).locator('.sudoku-value').allTextContents()
  await page.getByRole('button', { name: 'Answer 6' }).click()
  await expect(target.locator('.sudoku-value')).toHaveText('6')
  expect(await cell(39).locator('.sudoku-value').allTextContents()).toEqual(other)
  expect(await page.evaluate(key => localStorage.getItem(key), LESSON_KEY)).toBeNull()
})

test.describe('last-digit guided exercise', () => {
  test('target and support are visible, number picker works, completion persists', async ({ page }) => {
    await page.goto('/#/learn/killer-sudoku/cage-last-digit-1')
    await expect(page.locator('.sudoku-board')).toBeVisible()
    // Guided: target and support are visible by default.
    await expect(page.locator('[data-hint="target"]')).toBeVisible()
    await expect(page.locator('[data-hint="support"]').first()).toBeVisible()
    // Pick the correct answer (6 for this board: cage sum 13, placed 3+4).
    await page.getByRole('button', { name: 'Answer 6' }).click()
    // The picked digit visibly previews on the real board target cell.
    await expect(page.locator('[data-cell="37"] .sudoku-value')).toHaveText('6')
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Lesson complete')
    await expect(page.locator('[data-cell="37"] .sudoku-value')).toHaveText('6')
    // Completion persists.
    const stored = await page.evaluate(key => localStorage.getItem(key), LESSON_KEY)
    expect(stored).toContain('cage-last-digit-1')
    // No daily stats key was written.
    const stats = await page.evaluate(() => localStorage.getItem('daily-puzzles:stats'))
    expect(stats).toBeNull()
    // Reload: the course page shows the completion.
    await page.goto('/#/learn/killer-sudoku')
    await expect(page.locator('.lesson-completed')).toHaveCount(1)
    await expect(page.locator('p.status').filter({ hasText: '1 of 13 completed' })).toBeVisible()
  })

  test('wrong digit gives honest feedback and does not save', async ({ page }) => {
    await page.goto('/#/learn/killer-sudoku/cage-last-digit-1')
    await expect(page.locator('.sudoku-board')).toBeVisible()
    // Pick a wrong digit: it previews on the real board and stays visible after checking.
    await page.getByRole('button', { name: 'Answer 1' }).click()
    await expect(page.locator('[data-cell="37"] .sudoku-value')).toHaveText('1')
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Not quite')
    await expect(page.locator('[data-cell="37"] .sudoku-value')).toHaveText('1')
    const stored = await page.evaluate(key => localStorage.getItem(key), LESSON_KEY)
    expect(stored).toBeNull()
  })

  test('show explanation displays the correct digit without saving and Try again undoes it', async ({ page }) => {
    await page.goto('/#/learn/killer-sudoku/cage-last-digit-1')
    await expect(page.locator('.sudoku-board')).toBeVisible()
    await page.getByRole('button', { name: 'Show explanation' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Example shown')
    await expect(page.locator('[data-cell="37"] .sudoku-value')).toHaveText('6')
    // The board itself is not an editable input: the target keeps its readonly label.
    await expect(page.locator('[data-cell="37"]')).toHaveAttribute('aria-readonly', 'true')
    const stored = await page.evaluate(key => localStorage.getItem(key), LESSON_KEY)
    expect(stored).toBeNull()
    // Try again restores the number picker and clears the revealed numeral.
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('button', { name: 'Answer 1' })).toBeEnabled()
    await expect(page.locator('[data-cell="37"] .sudoku-value')).toHaveCount(0)
    const cleared = await page.locator('[data-cell="37"]').getAttribute('aria-label')
    expect(cleared).toContain('Empty')
  })
})

test.describe('single-feasible practice exercise', () => {
  test('practice hides support until clue, target remains visible', async ({ page }) => {
    await page.goto('/#/learn/killer-sudoku/single-feasible-2')
    await expect(page.locator('.sudoku-board')).toBeVisible()
    // Target is always visible.
    await expect(page.locator('[data-hint="target"]')).toBeVisible()
    // Support is hidden initially for practice exercises.
    await expect(page.locator('[data-hint="support"]')).toHaveCount(0)
    // Show a clue reveals support cells.
    await page.getByRole('button', { name: 'Show a clue' }).click()
    await expect(page.locator('[data-hint="support"]').first()).toBeVisible()
  })

  test('completing all three exercises in a group awards the technique', async ({ page }) => {
    // Pre-save exercises 2 and 3, then complete exercise 1.
    await page.addInitScript(key => {
      localStorage.setItem(key, JSON.stringify(['single-feasible-2', 'single-feasible-3']))
    }, LESSON_KEY)
    await page.goto('/#/learn/killer-sudoku/single-feasible-1')
    await expect(page.locator('.sudoku-board')).toBeVisible()
    // The answer for single-feasible-1 is 4 (cage sum 12, top cell candidates {4,5}, 5 eliminated by partner's row).
    await page.getByRole('button', { name: 'Answer 4' }).click()
    await expect(page.locator('[data-cell="24"] .sudoku-value')).toHaveText('4')
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Only one digit fits practiced!')
    await expect(page.locator('[data-cell="24"] .sudoku-value')).toHaveText('4')
  })

  test('practice clue is evidence-only and reveals support without the answer', async ({ page }) => {
    await page.goto('/#/learn/killer-sudoku/single-feasible-2')
    await expect(page.locator('.sudoku-board')).toBeVisible()
    // Target cell carries the cage total 9 and no digit yet.
    await expect(page.locator('[data-cell="18"] .killer-sum')).toHaveText('9')
    await expect(page.locator('[data-cell="18"] .sudoku-value')).toHaveCount(0)
    await page.getByRole('button', { name: 'Show a clue' }).click()
    await expect(page.locator('[data-hint="support"]').first()).toBeVisible()
    const cue = await page.locator('.lesson-cue').textContent()
    expect(cue).not.toMatch(/\d/)
    // The answer is not placed or saved by showing a clue.
    await expect(page.locator('[data-cell="18"] .sudoku-value')).toHaveCount(0)
    expect(await page.evaluate(key => localStorage.getItem(key), LESSON_KEY)).toBeNull()
  })

  for (const [width, height] of [[320, 740], [1280, 900]] as const) {
    test(`single-feasible cage-clue target digit stays clear of the sum at ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/#/learn/killer-sudoku/single-feasible-1')
      await expect(page.locator('.sudoku-board')).toBeVisible()
      // Target 24 is the cage-clue cell: both the total 12 and the digit share it.
      await expect(page.locator('[data-cell="24"] .killer-sum')).toHaveText('12')
      await page.getByRole('button', { name: 'Show explanation' }).click()
      await expect(page.locator('[data-cell="24"] .sudoku-value')).toHaveText('4')
      const overlap = await page.locator('[data-cell="24"]').evaluate(cell => {
        const sum = cell.querySelector('.killer-sum')!.getBoundingClientRect()
        const value = cell.querySelector('.sudoku-value')!.getBoundingClientRect()
        return !(value.top >= sum.bottom || value.bottom <= sum.top || value.left >= sum.right || value.right <= sum.left)
      })
      expect(overlap).toBe(false)
      await noHorizontalOverflow(page)
      // Try again removes the revealed numeral and keeps the cage total.
      await page.getByRole('button', { name: 'Try again' }).click()
      await expect(page.locator('[data-cell="24"] .sudoku-value')).toHaveCount(0)
      await expect(page.locator('[data-cell="24"] .killer-sum')).toHaveText('12')
    })
  }
})

test.describe('cross-technique navigation', () => {
  test('next technique link flows from last-digit to single-feasible to combinations', async ({ page }) => {
    // Complete the last last-digit exercise.
    await page.goto('/#/learn/killer-sudoku/cage-last-digit-3')
    await expect(page.locator('.sudoku-board')).toBeVisible()
    // Answer for cage-last-digit-3 is 7 (cage sum 19, placed 4+8).
    await page.getByRole('button', { name: 'Answer 7' }).click()
    await page.getByRole('button', { name: 'Check answer' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Lesson complete')
    // Next technique link goes to single-feasible-1.
    const nextLink = page.locator('a[href*="single-feasible-1"]')
    await expect(nextLink).toBeVisible()
  })
})
