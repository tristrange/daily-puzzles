import { expect, test, type Locator, type Page } from '@playwright/test'
import { cell } from './helpers'

/**
 * Horse Enclosure Learn course browser checks: responsive layout at phone,
 * tablet and desktop widths, guided aids (escape path, suggestion, sample
 * plans, one-example reveal), practice clues, wall budget and protected
 * cells, weighted breakdowns, portal protection, and local progress
 * persistence. Every expectation derives from the player's own board state
 * and the posed objective, never from a hidden answer key.
 */

/** Tap where the context supports touch, click otherwise. */
async function tap(page: Page, target: Locator) {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await target.tap()
  else await target.click()
}

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)
  expect(overflow).toBe(false)
}

const LESSON_KEY = 'daily-puzzles:enclosure-lessons:v1'

test.describe('Horse Enclosure Learn course layout', () => {
  for (const [width, height] of [[320, 740], [390, 844], [768, 1024], [1280, 900]] as const) {
    test(`course and lesson pages fit ${width}x${height} without overflow`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/#/learn/enclosure')
      await expect(page.locator('ol.lesson-cards > li')).toHaveCount(4)
      await expect(page.locator('.lesson-exercise-links a')).toHaveCount(12)
      await noHorizontalOverflow(page)
      // Action targets keep the 44px minimum.
      const linkBox = await page.locator('.lesson-exercise-links a').first().boundingBox()
      expect(linkBox!.height).toBeGreaterThanOrEqual(44)
      await page.goto('/#/learn/enclosure/escape-routes-1')
      await expect(page.locator('.enclosure-board')).toBeVisible()
      await expect(page.locator('[data-cell]').first()).toBeVisible()
      await noHorizontalOverflow(page)
      const checkBox = await page.getByRole('button', { name: 'Check enclosure' }).boundingBox()
      expect(checkBox!.height).toBeGreaterThanOrEqual(44)
      // The board itself fits the viewport width.
      const boardBox = await page.locator('.enclosure-board').boundingBox()
      expect(boardBox!.width).toBeLessThanOrEqual(width)
    })
  }

  test('the Learn page card links to the course', async ({ page }) => {
    await page.goto('/#/learn')
    const card = page.getByRole('link', { name: 'Learn Horse Enclosure →' })
    await expect(card).toBeVisible()
    await card.click()
    await expect(page).toHaveURL(/#\/learn\/enclosure$/)
    await expect(page.locator('ol.lesson-cards > li')).toHaveCount(4)
  })
})

test.describe('guided exercise aids', () => {
  test('escape path, suggestion and sample plans guide without an answer key', async ({ page }) => {
    await page.goto('/#/learn/enclosure/escape-routes-1')
    await expect(page.locator('.enclosure-board')).toBeVisible()
    // Guided default: one possible escape route is shown with a disclaimer.
    await expect(page.locator('[data-escape-step]').first()).toBeVisible()
    await expect(page.locator('[data-escape-exit="true"]')).toHaveCount(1)
    await expect(page.locator('.lesson-board-guide')).toContainText('not a solution')
    // Sample plans carry live-evaluated results.
    const plans = page.locator('.enclosure-alternatives li')
    await expect(plans).toHaveCount(3)
    await expect(plans.first()).toContainText('escapes')
    await expect(plans.last()).toContainText('score 6')
    // Suggestion highlights exactly one legal wall cell.
    await page.getByRole('button', { name: 'Suggest a wall' }).click()
    await expect(page.locator('[data-suggested="true"]')).toHaveCount(1)
    await expect(page.locator('.lesson-feedback')).toContainText('may still find another way')
    // The path toggle hides and reshows the route.
    await page.getByRole('button', { name: 'Hide escape path' }).click()
    await expect(page.locator('[data-escape-step]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Show escape path' }).click()
    await expect(page.locator('[data-escape-step]').first()).toBeVisible()
  })

  test('check explains the actual position and completion persists locally', async ({ page }) => {
    await page.goto('/#/learn/enclosure/escape-routes-1')
    await expect(page.locator('.enclosure-board')).toBeVisible()
    await page.getByRole('button', { name: 'Check enclosure' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('can still escape')
    // Place the guided example walls by hand: cells 1 and 14 enclose with score 6.
    await tap(page, cell(page, 1))
    await tap(page, cell(page, 14))
    await expect(page.locator('[data-wall="true"]')).toHaveCount(2)
    await page.getByRole('button', { name: 'Check enclosure' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Goal met')
    const stored = await page.evaluate(key => localStorage.getItem(key), LESSON_KEY)
    expect(stored).toContain('escape-routes-1')
    // No daily stats key was written by the lesson.
    const stats = await page.evaluate(() => localStorage.getItem('daily-puzzles:stats'))
    expect(stats).toBeNull()
    // Reload: the course page shows the completion.
    await page.goto('/#/learn/enclosure')
    await expect(page.locator('.lesson-completed')).toHaveCount(1)
    await expect(page.locator('p.status').filter({ hasText: '1 of 12 completed' })).toBeVisible()
  })

  test('show one example is read-only and does not mark complete', async ({ page }) => {
    await page.goto('/#/learn/enclosure/escape-routes-1')
    await expect(page.locator('.enclosure-board')).toBeVisible()
    await page.getByRole('button', { name: 'Show one example' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('One example solution')
    await expect(page.locator('.lesson-feedback')).toContainText('does not mark the exercise complete')
    await expect(page.locator('.enclosure-board')).toHaveAttribute('data-readonly', 'true')
    await expect(page.locator('[data-wall="true"]')).toHaveCount(2)
    // Editing is locked while the example shows; Try again restores play.
    await tap(page, cell(page, 0))
    await expect(cell(page, 0)).toHaveAttribute('data-wall', 'false')
    await expect(page.getByRole('button', { name: 'Check enclosure' })).toHaveCount(0)
    const stored = await page.evaluate(key => localStorage.getItem(key), LESSON_KEY)
    expect(stored).toBeNull()
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.locator('[data-wall="true"]')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Check enclosure' })).toBeVisible()
  })
})

test.describe('practice exercises', () => {
  test('clue gives evidence, budget is enforced, undo and redo work', async ({ page }) => {
    await page.goto('/#/learn/enclosure/escape-routes-2')
    await expect(page.locator('.enclosure-board')).toBeVisible()
    // Practice starts with the path hidden and no suggestion or example buttons.
    await expect(page.locator('[data-escape-step]')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Suggest a wall' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Show one example' })).toHaveCount(0)
    await page.getByRole('button', { name: 'Show a clue' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('can still escape')
    // Water and the horse are inert.
    await tap(page, cell(page, 1))
    await expect(cell(page, 1)).toHaveAttribute('data-wall', 'false')
    await tap(page, cell(page, 27))
    await expect(cell(page, 27)).toHaveAttribute('data-wall', 'false')
    // Budget of 3: a fourth wall is refused with a message.
    for (const index of [0, 2, 4]) await tap(page, cell(page, index))
    await expect(page.locator('[data-wall="true"]')).toHaveCount(3)
    await tap(page, cell(page, 6))
    await expect(page.locator('[data-wall="true"]')).toHaveCount(3)
    await expect(page.locator('.status').filter({ hasText: 'No walls remaining' })).toBeVisible()
    // Undo and redo restore wall states.
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect(page.locator('[data-wall="true"]')).toHaveCount(2)
    await page.getByRole('button', { name: 'Redo' }).click()
    await expect(page.locator('[data-wall="true"]')).toHaveCount(3)
    // An attaining layout from the posed goal (score at least 5) completes.
    await page.getByRole('button', { name: 'Reset walls' }).click()
    for (const index of [2, 15, 28]) await tap(page, cell(page, index))
    await page.getByRole('button', { name: 'Check enclosure' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Goal met')
  })

  test('below-target enclosure explains the gap instead of completing', async ({ page }) => {
    await page.goto('/#/learn/enclosure/escape-routes-2')
    await expect(page.locator('.enclosure-board')).toBeVisible()
    // Box the horse (cell 27) into a one-cell pen: enclosed, score 1 < 5.
    for (const index of [21, 26, 28]) await tap(page, cell(page, index))
    await page.getByRole('button', { name: 'Check enclosure' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('below the goal of 5')
    const stored = await page.evaluate(key => localStorage.getItem(key), LESSON_KEY)
    expect(stored).toBeNull()
  })
})

test.describe('weighted and portal boards', () => {
  test('weighted exercise shows the live area/bonus/penalty breakdown', async ({ page }) => {
    await page.goto('/#/learn/enclosure/weighted-tiles-1')
    await expect(page.locator('.enclosure-board')).toBeVisible()
    for (const index of [2, 14, 22]) await tap(page, cell(page, index))
    const breakdown = page.locator('.enclosure-breakdown')
    await expect(breakdown).toContainText('Area')
    await expect(breakdown).toContainText('Bonus')
    await expect(breakdown).toContainText('Penalty')
    await page.getByRole('button', { name: 'Check enclosure' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Goal met')
  })

  test('portal endpoints are protected and the escape route marks the crossing', async ({ page }) => {
    await page.goto('/#/learn/enclosure/portals-1')
    await expect(page.locator('.enclosure-board')).toBeVisible()
    await tap(page, cell(page, 6))
    await expect(cell(page, 6)).toHaveAttribute('data-wall', 'false')
    await expect(cell(page, 6)).toHaveAttribute('data-portal-source', 'true')
    await tap(page, cell(page, 17))
    await expect(cell(page, 17)).toHaveAttribute('data-wall', 'false')
    // The guided escape route crosses the portal: both endpoints are marked.
    await expect(page.locator('[data-escape-portal="true"]')).toHaveCount(2)
    for (const index of [8, 18]) await tap(page, cell(page, index))
    await page.getByRole('button', { name: 'Check enclosure' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Goal met')
  })
})

test.describe('persistence honesty and cross-tab behavior', () => {
  test('suggesting a wall shows the escape route the notice refers to', async ({ page }) => {
    await page.goto('/#/learn/enclosure/escape-routes-1')
    await expect(page.locator('.enclosure-board')).toBeVisible()
    await page.getByRole('button', { name: 'Hide escape path' }).click()
    await expect(page.locator('[data-escape-step]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Suggest a wall' }).click()
    // The notice says "shown escape route", so the route is shown again.
    await expect(page.locator('[data-escape-step]').first()).toBeVisible()
    const suggested = page.locator('[data-suggested="true"]')
    await expect(suggested).toHaveCount(1)
    // The suggested cell lies on the displayed witness.
    await expect(suggested).toHaveAttribute('data-escape-step', /./)
    await expect(page.locator('.lesson-feedback')).toContainText('shown escape route')
  })

  test('a failed save says so, keeps the badge until leaving, and never claims a save', async ({ page }) => {
    await page.addInitScript(() => {
      const original = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (String(key).includes('enclosure-lessons')) throw new Error('blocked')
        return original.call(this, key, value)
      }
    })
    await page.goto('/#/learn/enclosure/escape-routes-1')
    await expect(page.locator('.enclosure-board')).toBeVisible()
    await tap(page, cell(page, 1))
    await tap(page, cell(page, 14))
    await page.getByRole('button', { name: 'Check enclosure' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Goal met')
    await expect(page.locator('.lesson-feedback')).toContainText('could not save')
    await expect(page.locator('.lesson-feedback')).not.toContainText('Saved in this browser')
    // The completion is shown on this exercise until leaving, per the copy.
    await expect(page.locator('.eyebrow')).toContainText('Completed')
    const stored = await page.evaluate(key => localStorage.getItem(key), LESSON_KEY)
    expect(stored).toBeNull()
    // Leaving (reload) drops the unsaved marker.
    await page.reload()
    await expect(page.locator('.enclosure-board')).toBeVisible()
    await expect(page.locator('.eyebrow')).not.toContainText('Completed')
  })

  test('two tabs: a clear on one tab is not overwritten by a stale save on the other', async ({ page, context }) => {
    // Tab A completes the guided exercise.
    await page.goto('/#/learn/enclosure/escape-routes-1')
    await expect(page.locator('.enclosure-board')).toBeVisible()
    await tap(page, cell(page, 1))
    await tap(page, cell(page, 14))
    await page.getByRole('button', { name: 'Check enclosure' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Goal met')
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), LESSON_KEY)).toBe(JSON.stringify(['escape-routes-1']))
    // Tab B opens the course page and sees the completion.
    const tabB = await context.newPage()
    await tabB.goto('/#/learn/enclosure')
    await expect(tabB.locator('.lesson-completed')).toHaveCount(1)
    // Tab B clears lesson progress, as restoring an older backup would.
    await tabB.evaluate(key => localStorage.removeItem(key), LESSON_KEY)
    await expect.poll(() => tabB.evaluate(key => localStorage.getItem(key), LESSON_KEY)).toBeNull()
    // Tab A keeps its stale in-memory list, navigates client-side to the next
    // exercise and completes it. The save must read the latest stored ids.
    await page.bringToFront()
    await page.getByRole('link', { name: 'Exercise 2' }).click()
    await expect(page).toHaveURL(/#\/learn\/enclosure\/escape-routes-2$/)
    await expect(page.locator('.enclosure-board')).toBeVisible()
    for (const index of [2, 15, 28]) await tap(page, cell(page, index))
    await page.getByRole('button', { name: 'Check enclosure' }).click()
    await expect(page.locator('.lesson-feedback')).toContainText('Goal met')
    // Only the new completion is stored; the cleared one is not resurrected.
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), LESSON_KEY)).toBe(JSON.stringify(['escape-routes-2']))
    await tabB.close()
  })
})
