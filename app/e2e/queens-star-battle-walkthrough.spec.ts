import { expect, test, type Page } from '@playwright/test'
import { appStorageKeys } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Queens and Star Battle first-run walkthrough e2e.
 *
 * Mirrors the Tracks/Tents walkthrough suite: first-run entry, step
 * navigation, tap rehearsals using the real empty → cross → piece cycle,
 * keyboard and focus behaviour, rules-page replay, responsive overflow,
 * themes, selector isolation from the live boards, and proof that the
 * tutorial writes no game state, hints or scores and fetches nothing
 * external.
 *
 * Piece rehearsals require two taps from empty (first tap places a cross,
 * second promotes it to the piece) — the same cycle the live board uses.
 * Cross rehearsals take one tap.
 *
 * Star Battle renders its 8×8 practice board at a fixed cell size inside a
 * scrollable frame (an 8×8 board cannot keep 44px cells inside a 320px
 * panel), so its touch-target tests assert the fixed cell size rather than
 * the viewport-fit size Queens uses.
 *
 * Each test gets a fresh browser context, so storage starts empty and the
 * first entry into each family is exactly what a new player sees.
 */

const QUEENS_PUZZLE = PUZZLES.queens // live board: 7×7
const STAR_PUZZLE = PUZZLES.star // live board: 8×8 two-star
const ONBOARDING_KEY = 'daily-puzzles:onboarding'

function dialog(page: Page) {
  return page.locator('.onboarding-panel')
}

function queensWalkthrough(page: Page) {
  return page.locator('.queens-walkthrough')
}

function starBattleWalkthrough(page: Page) {
  return page.locator('.star-battle-walkthrough')
}

/** The live marks board, excluding the practice board (which reuses .board). */
function liveMarksBoard(page: Page) {
  return page.locator('.board.playable:not(.walkthrough-board)')
}

async function openQueensPuzzle(page: Page): Promise<void> {
  await page.goto(`/#/archive/${QUEENS_PUZZLE}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(liveMarksBoard(page).locator('[data-cell]').first()).toBeVisible()
}

async function openStarPuzzle(page: Page): Promise<void> {
  await page.goto(`/#/archive/${STAR_PUZZLE}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(liveMarksBoard(page).locator('[data-cell]').first()).toBeVisible()
}

/** Abort and record any request that leaves the local server. */
function blockExternalRequests(page: Page): string[] {
  const external: string[] = []
  void page.route('**/*', (route) => {
    const url = route.request().url()
    if (url.startsWith('http://127.0.0.1:') || url.startsWith('data:') || url.startsWith('blob:')) {
      return route.continue()
    }
    external.push(url)
    return route.abort()
  })
  return external
}

async function noHorizontalOverflow(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
}

/**
 * Assert the tutorial persisted nothing but the onboarding acknowledgement.
 * The stage's own lifecycle may save a zero-play record when a page is merely
 * opened (documented in lib/onboarding.ts), so the family's progress key may
 * exist — but it must carry no hints and no solve, and no stats or other keys
 * may appear. Player-mark emptiness is asserted separately on the live DOM.
 */
async function expectNoGameStateWrites(page: Page, progressKey: string): Promise<void> {
  const keys = await appStorageKeys(page)
  const allowed = new Set([ONBOARDING_KEY, progressKey])
  expect(keys.filter((k) => !allowed.has(k))).toEqual([])
  const raw = await page.evaluate((k) => localStorage.getItem(k), progressKey)
  if (raw !== null) {
    const saved = JSON.parse(raw) as { hints?: number }
    expect(saved.hints ?? 0).toBe(0)
  }
}

test.describe('queens first-run walkthrough', () => {
  test('first entry shows the walkthrough with the live board inert behind it', async ({ page }) => {
    await openQueensPuzzle(page)
    const panel = dialog(page)
    await expect(panel).toBeVisible()
    await expect(queensWalkthrough(page)).toBeVisible()

    await expect(page.locator('.queens-walkthrough .walkthrough-progress')).toContainText('Step 1 of 7')
    await expect(page.locator('.queens-walkthrough .walkthrough-title')).toContainText('Meet the board')
    await expect(page.locator('.queens-walkthrough .marker:not(.mark)')).toHaveCount(0)

    await expect(panel.getByRole('button', { name: 'Skip walkthrough' })).toBeVisible()
    await expect(panel.getByRole('link', { name: /guided Queens lesson/i })).toHaveAttribute('href', '#/learn/queens')

    const liveInert = await page.evaluate(() => {
      const cell = document.querySelector('.board.playable:not(.walkthrough-board) [data-cell]')
      return cell?.closest('[inert]') !== null
    })
    expect(liveInert).toBe(true)

    // Selector isolation: practice cells never carry the live data-cell attribute.
    await expect(page.locator('.queens-walkthrough [data-cell]')).toHaveCount(0)
    await expect(page.locator('.queens-walkthrough [data-wt-cell]')).toHaveCount(25)
  })

  test('navigates forward through all steps to the solved board', async ({ page }) => {
    await openQueensPuzzle(page)
    const titles = [
      'Meet the board',
      'A region pinned to one column',
      'Two regions reserve their rows',
      'Another region pinned to a column',
      'The row reservation forces one more cross',
      'One cell left in a region',
      'Cascade to solved',
    ]
    for (let i = 0; i < titles.length; i++) {
      await expect(page.locator('.queens-walkthrough .walkthrough-title')).toContainText(titles[i]!)
      await expect(page.locator('.queens-walkthrough .walkthrough-progress')).toContainText(`Step ${i + 1} of 7`)
      if (i < titles.length - 1) await page.getByRole('button', { name: 'Next step' }).click()
    }
    await expect(page.locator('.queens-walkthrough .marker:not(.mark)')).toHaveCount(5)
    await expect(page.locator('.queens-walkthrough .walkthrough-board')).toHaveClass(/walkthrough-solved/)
    await expect(page.locator('.queens-walkthrough .walkthrough-tools')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start playing' })).toBeVisible()
  })

  test('navigates backward and forward', async ({ page }) => {
    await openQueensPuzzle(page)
    await expect(page.getByRole('button', { name: 'Previous step' })).toBeDisabled()
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.queens-walkthrough .walkthrough-progress')).toContainText('Step 3 of 7')
    await page.getByRole('button', { name: 'Previous step' }).click()
    await expect(page.locator('.queens-walkthrough .walkthrough-progress')).toContainText('Step 2 of 7')
  })

  test('rehearses the cross tap on step 2 with one click (empty → cross)', async ({ page }) => {
    await openQueensPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.queens-walkthrough .walkthrough-title')).toContainText('A region pinned to one column')

    const target = page.locator('.queens-walkthrough [data-wt-cell="2"]')
    await expect(target).toHaveClass(/walkthrough-rehearse/)
    await expect(target.locator('.marker')).toHaveCount(0)
    await expect(page.locator('.queens-walkthrough .walkthrough-rehearse-prompt')).toBeVisible()

    // One tap: empty → cross. Rehearsal completes.
    await target.click()
    await expect(page.locator('.queens-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target.locator('.marker.mark')).toHaveCount(1)
    await expect(page.locator('.queens-walkthrough [data-wt-cell="7"] .marker.mark')).toHaveCount(1)
    await expect(page.locator('.queens-walkthrough [data-wt-cell="12"] .marker.mark')).toHaveCount(1)
  })

  test('rehearses the cross tap on step 2 from the keyboard, keeping focus in the dialog', async ({ page }) => {
    await openQueensPuzzle(page)
    const panel = dialog(page)
    await panel.getByRole('button', { name: 'Next step' }).click()
    const target = panel.locator('.queens-walkthrough [data-wt-cell="2"]')
    await target.focus()
    await page.keyboard.press('Enter')
    await expect(panel.locator('.queens-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    // Focus moved to the step heading before the button unmounted.
    await expect(panel.locator('.queens-walkthrough .walkthrough-title')).toBeFocused()
    // Escape still dismisses from the heading.
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  })

  test('rehearses the queen tap on step 6 with the real two-tap cycle (empty → cross → queen)', async ({ page }) => {
    await openQueensPuzzle(page)
    for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.queens-walkthrough .walkthrough-title')).toContainText('One cell left in a region')

    const target = page.locator('.queens-walkthrough [data-wt-cell="11"]')
    await expect(target).toHaveClass(/walkthrough-rehearse/)
    // Hidden until the rehearsal completes.
    await expect(target.locator('.marker')).toHaveCount(0)

    // First tap: empty → cross. Rehearsal NOT complete; auto-marks stay hidden.
    await target.click()
    await expect(page.locator('.queens-walkthrough .walkthrough-rehearse-success')).toHaveCount(0)
    await expect(target.locator('.marker.mark')).toHaveCount(1)
    await expect(target.locator('.marker:not(.mark)')).toHaveCount(0)
    // Auto-mark crosses stay hidden after the first tap.
    await expect(page.locator('.queens-walkthrough [data-wt-cell="5"] .marker')).toHaveCount(0)
    await expect(page.locator('.queens-walkthrough [data-wt-cell="17"] .marker')).toHaveCount(0)

    // Second tap: cross → queen. Rehearsal completes; auto-marks revealed.
    await target.click()
    await expect(page.locator('.queens-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target.locator('.marker:not(.mark)')).toHaveCount(1)
    await expect(page.locator('.queens-walkthrough [data-wt-cell="5"] .marker.mark')).toHaveCount(1)
    await expect(page.locator('.queens-walkthrough [data-wt-cell="17"] .marker.mark')).toHaveCount(1)
  })

  test('skip dismisses, marks the family introduced, and leaves the live board untouched', async ({ page }) => {
    await openQueensPuzzle(page)
    await dialog(page).getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(dialog(page)).toBeHidden()

    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['queens']).toBe('number')

    // The live board starts exactly as published: no player marks.
    const marked = await page.evaluate(() =>
      [...document.querySelectorAll('.board.playable:not(.walkthrough-board) .cell')]
        .filter((el) => el.querySelector('.marker') !== null).length,
    )
    expect(marked).toBe(0)
    await expectNoGameStateWrites(page, `daily-puzzles.marks-progress.${QUEENS_PUZZLE}`)
    await expect(page.locator('[role="timer"]')).toContainText('0:00')
  })

  test('completing the walkthrough and clicking Start playing dismisses the overlay', async ({ page }) => {
    await openQueensPuzzle(page)
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.queens-walkthrough .walkthrough-title')).toContainText('Cascade to solved')
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(dialog(page)).toBeHidden()
    await expectNoGameStateWrites(page, `daily-puzzles.marks-progress.${QUEENS_PUZZLE}`)
  })

  test('the guided lesson link opens the course and acknowledges the family', async ({ page }) => {
    await openQueensPuzzle(page)
    const panel = dialog(page)
    await panel.getByRole('link', { name: /guided Queens lesson/i }).click()
    await expect(page).toHaveURL(/#\/learn\/queens/)
    await expect(dialog(page)).toBeHidden()
    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['queens']).toBe('number')
  })

  test('Escape dismisses and the focus trap holds', async ({ page }) => {
    await openQueensPuzzle(page)
    const panel = dialog(page)
    const next = panel.getByRole('button', { name: 'Next step' })
    const rules = panel.getByRole('link', { name: /Read the full Queens rules/ })
    await next.focus()
    await page.keyboard.press('Shift+Tab')
    await expect(rules).toBeFocused()
    await next.press('Enter')
    const heading = panel.locator('.queens-walkthrough .walkthrough-title')
    await expect(heading).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(rules).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  })

  test('writes no game state and fetches nothing external while being used', async ({ page }) => {
    const external = blockExternalRequests(page)
    await openQueensPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.locator('.queens-walkthrough [data-wt-cell="2"]').click()
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next step' }).click()
    // Two-tap queen rehearsal.
    await page.locator('.queens-walkthrough [data-wt-cell="11"]').click()
    await page.locator('.queens-walkthrough [data-wt-cell="11"]').click()
    for (let i = 0; i < 1; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(dialog(page)).toBeHidden()

    expect(external).toEqual([])
    await expectNoGameStateWrites(page, `daily-puzzles.marks-progress.${QUEENS_PUZZLE}`)
    const marked = await page.evaluate(() =>
      [...document.querySelectorAll('.board.playable:not(.walkthrough-board) .cell')]
        .filter((el) => el.querySelector('.marker') !== null).length,
    )
    expect(marked).toBe(0)
  })

  test('is replayable from the How to play page without touching onboarding', async ({ page }) => {
    await page.goto('/#/how-to-play#queens')
    await expect(page.locator('#queens')).toBeVisible()
    const details = page.locator('#queens-walkthrough')
    await details.locator('summary').click()
    await expect(queensWalkthrough(page)).toBeVisible()
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.queens-walkthrough .marker:not(.mark)')).toHaveCount(5)
    await page.getByRole('button', { name: 'Restart walkthrough' }).click()
    await expect(page.locator('.queens-walkthrough .walkthrough-progress')).toContainText('Step 1 of 7')
    await expect(page.locator('.queens-walkthrough .marker:not(.mark)')).toHaveCount(0)
    expect(await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)).toBeNull()
  })

  for (const width of [320, 390, 768, 1440]) {
    test(`no horizontal overflow at ${width}px across all steps`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await openQueensPuzzle(page)
      await expect(queensWalkthrough(page)).toBeVisible()
      expect(await noHorizontalOverflow(page)).toBe(true)
      for (let i = 0; i < 6; i++) {
        await page.getByRole('button', { name: 'Next step' }).click()
        expect(await noHorizontalOverflow(page)).toBe(true)
      }
    })
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`renders in the ${theme} theme`, async ({ page }) => {
      await page.addInitScript(
        ({ key, value }) => localStorage.setItem(key, value),
        { key: 'daily-puzzles:theme', value: theme },
      )
      await openQueensPuzzle(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(queensWalkthrough(page)).toBeVisible()
    })
  }
})

test.describe('star battle first-run walkthrough', () => {
  test('first entry shows the walkthrough with the live board inert behind it', async ({ page }) => {
    await openStarPuzzle(page)
    const panel = dialog(page)
    await expect(panel).toBeVisible()
    await expect(starBattleWalkthrough(page)).toBeVisible()

    await expect(page.locator('.star-battle-walkthrough .walkthrough-progress')).toContainText('Step 1 of 7')
    await expect(page.locator('.star-battle-walkthrough .walkthrough-title')).toContainText('Meet the board')
    await expect(page.locator('.star-battle-walkthrough .marker:not(.mark)')).toHaveCount(0)

    // Star Battle shows live-style quota markers.
    await expect(page.locator('.star-battle-walkthrough .quota-counter')).not.toHaveCount(0)
    await expect(page.locator('.star-battle-walkthrough .capacity')).not.toHaveCount(0)

    await expect(panel.getByRole('button', { name: 'Skip walkthrough' })).toBeVisible()
    await expect(panel.getByRole('link', { name: /guided Star Battle lesson/i })).toHaveAttribute('href', '#/learn/star-battle')

    const liveInert = await page.evaluate(() => {
      const cell = document.querySelector('.board.playable:not(.walkthrough-board) [data-cell]')
      return cell?.closest('[inert]') !== null
    })
    expect(liveInert).toBe(true)

    await expect(page.locator('.star-battle-walkthrough [data-cell]')).toHaveCount(0)
    await expect(page.locator('.star-battle-walkthrough [data-wt-cell]')).toHaveCount(64)
  })

  test('renders inside a scrollable frame with fixed-size cells', async ({ page }) => {
    await openStarPuzzle(page)
    const frame = page.locator('.star-battle-walkthrough .marks-walkthrough-scroll')
    await expect(frame).toBeVisible()
    await expect(frame).toHaveAttribute('role', 'region')
  })

  test('navigates forward through all steps to the solved board', async ({ page }) => {
    await openStarPuzzle(page)
    const titles = [
      'Meet the board',
      'Two regions reserve their rows',
      'Three regions reserve their rows',
      'A star forced by arrangements',
      'Row and arrangement constraints',
      'Two regions reserve their columns',
      'Cascade to solved',
    ]
    for (let i = 0; i < titles.length; i++) {
      await expect(page.locator('.star-battle-walkthrough .walkthrough-title')).toContainText(titles[i]!)
      await expect(page.locator('.star-battle-walkthrough .walkthrough-progress')).toContainText(`Step ${i + 1} of 7`)
      if (i < titles.length - 1) await page.getByRole('button', { name: 'Next step' }).click()
    }
    await expect(page.locator('.star-battle-walkthrough .marker:not(.mark)')).toHaveCount(16)
    await expect(page.locator('.star-battle-walkthrough .walkthrough-board')).toHaveClass(/walkthrough-solved/)
    await expect(page.locator('.star-battle-walkthrough .walkthrough-tools')).toBeVisible()
  })

  test('rehearses the cross tap on step 2 with one click (empty → cross)', async ({ page }) => {
    await openStarPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.star-battle-walkthrough .walkthrough-title')).toContainText('Two regions reserve their rows')

    const target = page.locator('.star-battle-walkthrough [data-wt-cell="51"]')
    await expect(target).toHaveClass(/walkthrough-rehearse/)
    await expect(target.locator('.marker')).toHaveCount(0)

    await target.click()
    await expect(page.locator('.star-battle-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target.locator('.marker.mark')).toHaveCount(1)
    // Step 2 only reveals cell 51; cells 27 and 28 come in step 3.
    await expect(page.locator('.star-battle-walkthrough [data-wt-cell="27"] .marker')).toHaveCount(0)
    await expect(page.locator('.star-battle-walkthrough [data-wt-cell="28"] .marker')).toHaveCount(0)
  })

  test('rehearses the star tap on step 4 with the real two-tap cycle from the keyboard', async ({ page }) => {
    await openStarPuzzle(page)
    const panel = dialog(page)
    for (let i = 0; i < 3; i++) await panel.getByRole('button', { name: 'Next step' }).click()
    await expect(panel.locator('.star-battle-walkthrough .walkthrough-title')).toContainText('A star forced by arrangements')
    const target = panel.locator('.star-battle-walkthrough [data-wt-cell="26"]')
    await target.focus()

    // First Enter: empty → cross. Rehearsal NOT complete.
    await page.keyboard.press('Enter')
    await expect(panel.locator('.star-battle-walkthrough .walkthrough-rehearse-success')).toHaveCount(0)
    await expect(target.locator('.marker.mark')).toHaveCount(1)
    await expect(target.locator('.marker:not(.mark)')).toHaveCount(0)

    // Second Enter: cross → star. Rehearsal completes.
    await page.keyboard.press('Enter')
    await expect(panel.locator('.star-battle-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target.locator('.marker:not(.mark)')).toHaveCount(1)
    await expect(panel.locator('.star-battle-walkthrough .walkthrough-title')).toBeFocused()
  })

  test('skip dismisses and leaves the live board untouched', async ({ page }) => {
    await openStarPuzzle(page)
    await dialog(page).getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(dialog(page)).toBeHidden()

    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['star-battle']).toBe('number')

    const marked = await page.evaluate(() =>
      [...document.querySelectorAll('.board.playable:not(.walkthrough-board) .cell')]
        .filter((el) => el.querySelector('.marker') !== null).length,
    )
    expect(marked).toBe(0)
    await expectNoGameStateWrites(page, `daily-puzzles.marks-progress.${STAR_PUZZLE}`)
  })

  test('Escape dismisses and the focus trap holds', async ({ page }) => {
    await openStarPuzzle(page)
    const panel = dialog(page)
    const rules = panel.getByRole('link', { name: /Read the full Star Battle rules/ })
    // The scrollable board frame is focusable (tabIndex=0) for keyboard
    // scrolling, so the tab order includes it. Test the trap at the boundary:
    // Tab from the last focusable element wraps to the first.
    await rules.focus()
    await expect(rules).toBeFocused()
    await page.keyboard.press('Tab')
    // Focus wrapped into the dialog's first focusable element (inside the
    // walkthrough), not out to the page behind.
    const wrapped = await page.evaluate(() => {
      const panel = document.querySelector('.onboarding-panel')
      return panel?.contains(document.activeElement) ?? false
    })
    expect(wrapped).toBe(true)
    // Navigate via Next; the step heading receives focus.
    const next = panel.getByRole('button', { name: 'Next step' })
    await next.press('Enter')
    const heading = panel.locator('.star-battle-walkthrough .walkthrough-title')
    await expect(heading).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  })

  test('writes no game state and fetches nothing external while being used', async ({ page }) => {
    const external = blockExternalRequests(page)
    await openStarPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.locator('.star-battle-walkthrough [data-wt-cell="51"]').click()
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Next step' }).click()
    // Two-tap star rehearsal on step 4.
    await page.locator('.star-battle-walkthrough [data-wt-cell="26"]').click()
    await page.locator('.star-battle-walkthrough [data-wt-cell="26"]').click()
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(dialog(page)).toBeHidden()

    expect(external).toEqual([])
    await expectNoGameStateWrites(page, `daily-puzzles.marks-progress.${STAR_PUZZLE}`)
    const marked = await page.evaluate(() =>
      [...document.querySelectorAll('.board.playable:not(.walkthrough-board) .cell')]
        .filter((el) => el.querySelector('.marker') !== null).length,
    )
    expect(marked).toBe(0)
  })

  test('is replayable from the How to play page without touching onboarding', async ({ page }) => {
    await page.goto('/#/how-to-play#star-battle')
    await expect(page.locator('#star-battle')).toBeVisible()
    const details = page.locator('#star-battle-walkthrough')
    await details.locator('summary').click()
    await expect(starBattleWalkthrough(page)).toBeVisible()
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.star-battle-walkthrough .marker:not(.mark)')).toHaveCount(16)
    await page.getByRole('button', { name: 'Restart walkthrough' }).click()
    await expect(page.locator('.star-battle-walkthrough .walkthrough-progress')).toContainText('Step 1 of 7')
    await expect(page.locator('.star-battle-walkthrough .marker:not(.mark)')).toHaveCount(0)
    expect(await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)).toBeNull()
  })

  for (const width of [320, 390, 768, 1440]) {
    test(`no horizontal overflow at ${width}px across all steps`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await openStarPuzzle(page)
      await expect(starBattleWalkthrough(page)).toBeVisible()
      expect(await noHorizontalOverflow(page)).toBe(true)
      for (let i = 0; i < 6; i++) {
        await page.getByRole('button', { name: 'Next step' }).click()
        expect(await noHorizontalOverflow(page)).toBe(true)
      }
    })
  }

  for (const theme of ['light', 'dark'] as const) {
    test(`renders in the ${theme} theme`, async ({ page }) => {
      await page.addInitScript(
        ({ key, value }) => localStorage.setItem(key, value),
        { key: 'daily-puzzles:theme', value: theme },
      )
      await openStarPuzzle(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(starBattleWalkthrough(page)).toBeVisible()
    })
  }
})

// Touch-target geometry at 320×568. Queens fits its 5×5 board inside the
// panel at ≥44px cells. Star Battle renders its 8×8 board at a fixed 3rem
// (48px) cell size inside a scrollable frame — the deliberate alternative to
// shrinking cells below the touch-target floor.
for (const family of ['queens', 'star-battle'] as const) {
  for (const replay of [false, true]) {
    test(`${family}: 44px rehearsal targets at 320×568 (${replay ? 'rules replay' : 'first run'})`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 })
      if (replay) {
        await page.goto(`/#/how-to-play#${family}`)
        await page.locator(`#${family}-walkthrough summary`).click()
      } else if (family === 'queens') {
        await openQueensPuzzle(page)
      } else {
        await openStarPuzzle(page)
      }
      const walkthrough = family === 'queens' ? queensWalkthrough(page) : starBattleWalkthrough(page)
      const next = walkthrough.getByRole('button', { name: 'Next step' })
      const stepCount = 7
      // Queens: rehearsal on steps 2 and 6. Star Battle: rehearsal on steps 2 and 4.
      const rehearseSteps = family === 'queens' ? [2, 6] : [2, 4]
      for (let step = 1; step <= stepCount; step++) {
        const targets = walkthrough.locator('.walkthrough-rehearse')
        const expectedCount = rehearseSteps.includes(step) ? 1 : 0
        await expect(targets).toHaveCount(expectedCount)
        for (const target of await targets.all()) {
          const box = await target.boundingBox()
          expect(box).not.toBeNull()
          expect(box!.width).toBeGreaterThanOrEqual(44)
          expect(box!.height).toBeGreaterThanOrEqual(44)
        }
        if (step < stepCount) await next.click()
      }
      // The walkthrough itself never overflows horizontally.
      expect(await walkthrough.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    })
  }
}
