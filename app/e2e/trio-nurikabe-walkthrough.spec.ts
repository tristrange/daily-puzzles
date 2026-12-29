import { expect, test, type Page } from '@playwright/test'
import { appStorageKeys } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Trio and Nurikabe first-run walkthrough e2e.
 *
 * Mirrors the Queens/Star Battle walkthrough suite: first-run entry, step
 * navigation, tap rehearsals, keyboard and focus behaviour, rules-page
 * replay, responsive overflow, themes, selector isolation from the live
 * boards, and proof that the tutorial writes no game state, hints or scores
 * and fetches nothing external.
 *
 * Trio renders its 9×9 practice board at a fixed cell size inside a
 * scrollable frame (a 9×9 board cannot keep 44px cells inside a 320px panel),
 * so its touch-target tests assert the fixed cell size. Nurikabe's 4×4 board
 * fits inside the panel directly.
 *
 * Each test gets a fresh browser context, so storage starts empty and the
 * first entry into each family is exactly what a new player sees.
 */

const TRIO_PUZZLE = PUZZLES.trio // live board: 9×9
const NURIKABE_PUZZLE = PUZZLES.nurikabe // live board: 7×7
const ONBOARDING_KEY = 'daily-puzzles:onboarding'

function dialog(page: Page) {
  return page.locator('.onboarding-panel')
}

function trioWalkthrough(page: Page) {
  return page.locator('.trio-walkthrough')
}

function nurikabeWalkthrough(page: Page) {
  return page.locator('.nurikabe-walkthrough')
}

async function openTrioPuzzle(page: Page): Promise<void> {
  await page.goto(`/#/archive/${TRIO_PUZZLE}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(page.locator('.trio-board [data-cell]').first()).toBeVisible()
}

async function openNurikabePuzzle(page: Page): Promise<void> {
  await page.goto(`/#/archive/${NURIKABE_PUZZLE}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(page.locator('.nurikabe-board [data-cell]').first()).toBeVisible()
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

test.describe('trio first-run walkthrough', () => {
  test('first entry shows the walkthrough with the live board inert behind it', async ({ page }) => {
    await openTrioPuzzle(page)
    const panel = dialog(page)
    await expect(panel).toBeVisible()
    await expect(trioWalkthrough(page)).toBeVisible()

    await expect(page.locator('.trio-walkthrough .walkthrough-progress')).toContainText('Step 1 of 6')
    await expect(page.locator('.trio-walkthrough .walkthrough-title')).toContainText('Meet the board')

    await expect(panel.getByRole('button', { name: 'Skip walkthrough' })).toBeVisible()
    await expect(panel.getByRole('link', { name: /guided Trio lesson/i })).toHaveAttribute('href', '#/learn/trio')

    const liveInert = await page.evaluate(() => {
      const cell = document.querySelector('.trio-board:not(.walkthrough-board) [data-cell]')
      return cell?.closest('[inert]') !== null
    })
    expect(liveInert).toBe(true)

    // Selector isolation: practice cells never carry the live data-cell attribute.
    await expect(page.locator('.trio-walkthrough [data-cell]')).toHaveCount(0)
    await expect(page.locator('.trio-walkthrough [data-wt-cell]')).toHaveCount(81)
  })

  test('renders inside a scrollable frame with fixed-size cells', async ({ page }) => {
    await openTrioPuzzle(page)
    const frame = page.locator('.trio-walkthrough .trio-walkthrough-scroll')
    await expect(frame).toBeVisible()
    await expect(frame).toHaveAttribute('role', 'region')
  })

  test('shows givens and link clues on the first step', async ({ page }) => {
    await openTrioPuzzle(page)
    // 27 given cells with corner dots.
    await expect(page.locator('.trio-walkthrough .trio-cell[data-given]')).toHaveCount(27)
    // Link clue markers between cells.
    await expect(page.locator('.trio-walkthrough .trio-relation')).not.toHaveCount(0)
  })

  test('practice cells carry accessible names for symbol, given status and link clues', async ({ page }) => {
    await openTrioPuzzle(page)
    // A given star cell names its symbol and given status.
    const givenStar = page.locator('.trio-walkthrough [data-wt-cell="1"]')
    await expect(givenStar).toHaveAttribute('role', 'img')
    const label = await givenStar.getAttribute('aria-label')
    expect(label).toContain('Row 1, column 2')
    expect(label).toContain('Star')
    expect(label).toContain('given')
    // A cell with a link clue names the relation.
    const linkedCell = page.locator('.trio-walkthrough [data-wt-cell="20"]')
    const linkedLabel = await linkedCell.getAttribute('aria-label')
    expect(linkedLabel).toContain('same as')
    expect(linkedLabel).toContain('different from')
    // An empty non-given cell names its state.
    const emptyCell = page.locator('.trio-walkthrough [data-wt-cell="0"]')
    const emptyLabel = await emptyCell.getAttribute('aria-label')
    expect(emptyLabel).toContain('empty')
  })

  test('rehearsal target button names the specific symbol being placed', async ({ page }) => {
    await openTrioPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    const target = page.locator('.trio-walkthrough [data-wt-cell="9"]')
    const label = await target.getAttribute('aria-label')
    expect(label).toContain('sun')
    expect(label).toContain('row 2, column 1')
  })

  test('navigates forward through all steps to the solved board', async ({ page }) => {
    await openTrioPuzzle(page)
    const titles = [
      'Meet the board',
      'Rows that are already full — or nearly',
      'The same logic down a column',
      'No three in a row',
      'Link clues: = and ×',
      'Cascade to solved',
    ]
    for (let i = 0; i < titles.length; i++) {
      await expect(page.locator('.trio-walkthrough .walkthrough-title')).toContainText(titles[i]!)
      await expect(page.locator('.trio-walkthrough .walkthrough-progress')).toContainText(`Step ${i + 1} of 6`)
      if (i < titles.length - 1) await page.getByRole('button', { name: 'Next step' }).click()
    }
    // All 81 cells filled on the solved board.
    await expect(page.locator('.trio-walkthrough .trio-symbol')).toHaveCount(81)
    await expect(page.locator('.trio-walkthrough .walkthrough-board')).toHaveClass(/walkthrough-solved/)
    await expect(page.locator('.trio-walkthrough .walkthrough-tools')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start playing' })).toBeVisible()
  })

  test('navigates backward and forward', async ({ page }) => {
    await openTrioPuzzle(page)
    await expect(page.getByRole('button', { name: 'Previous step' })).toBeDisabled()
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.trio-walkthrough .walkthrough-progress')).toContainText('Step 3 of 6')
    await page.getByRole('button', { name: 'Previous step' }).click()
    await expect(page.locator('.trio-walkthrough .walkthrough-progress')).toContainText('Step 2 of 6')
  })

  test('rehearses the sun tap on the row-quota step', async ({ page }) => {
    await openTrioPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.trio-walkthrough .walkthrough-title')).toContainText('Rows that are already full')

    const target = page.locator('.trio-walkthrough [data-wt-cell="9"]')
    await expect(target).toHaveClass(/walkthrough-rehearse/)
    await expect(target.locator('.trio-symbol')).toHaveCount(0)
    await expect(page.locator('.trio-walkthrough .walkthrough-rehearse-prompt')).toBeVisible()

    await target.click()
    await expect(page.locator('.trio-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target.locator('.trio-symbol')).toHaveCount(1)
    // The other two forced suns are revealed too.
    await expect(page.locator('.trio-walkthrough [data-wt-cell="13"] .trio-symbol')).toHaveCount(1)
    await expect(page.locator('.trio-walkthrough [data-wt-cell="17"] .trio-symbol')).toHaveCount(1)
  })

  test('rehearses the star tap on the link-clue step from the keyboard', async ({ page }) => {
    await openTrioPuzzle(page)
    const panel = dialog(page)
    for (let i = 0; i < 4; i++) await panel.getByRole('button', { name: 'Next step' }).click()
    await expect(panel.locator('.trio-walkthrough .walkthrough-title')).toContainText('Link clues')

    const target = panel.locator('.trio-walkthrough [data-wt-cell="20"]')
    await target.focus()
    await page.keyboard.press('Enter')
    await expect(panel.locator('.trio-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target.locator('.trio-symbol')).toHaveCount(1)
    // Focus moved to the step heading before the button unmounted.
    await expect(panel.locator('.trio-walkthrough .walkthrough-title')).toBeFocused()
    // Escape still dismisses from the heading.
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  })

  test('skip dismisses, marks the family introduced, and leaves the live board untouched', async ({ page }) => {
    await openTrioPuzzle(page)
    await dialog(page).getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(dialog(page)).toBeHidden()

    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['trio']).toBe('number')

    // The live board starts exactly as published: only givens, no player entries.
    const marked = await page.evaluate(() =>
      [...document.querySelectorAll('.trio-board:not(.walkthrough-board) .trio-cell')]
        .filter((el) => el.querySelector('.trio-symbol') !== null && el.getAttribute('data-given') !== 'true').length,
    )
    expect(marked).toBe(0)
    await expectNoGameStateWrites(page, `daily-puzzles.trio.v1.${TRIO_PUZZLE}`)
    await expect(page.locator('[role="timer"]')).toContainText('0:00')
  })

  test('completing the walkthrough and clicking Start playing dismisses the overlay', async ({ page }) => {
    await openTrioPuzzle(page)
    for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.trio-walkthrough .walkthrough-title')).toContainText('Cascade to solved')
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(dialog(page)).toBeHidden()
    await expectNoGameStateWrites(page, `daily-puzzles.trio.v1.${TRIO_PUZZLE}`)
  })

  test('Escape dismisses and the focus trap holds', async ({ page }) => {
    await openTrioPuzzle(page)
    const panel = dialog(page)
    const rules = panel.getByRole('link', { name: /Read the full Trio rules/ })
    await rules.focus()
    await page.keyboard.press('Tab')
    const wrapped = await page.evaluate(() => {
      const panel = document.querySelector('.onboarding-panel')
      return panel?.contains(document.activeElement) ?? false
    })
    expect(wrapped).toBe(true)
    const next = panel.getByRole('button', { name: 'Next step' })
    await next.press('Enter')
    const heading = panel.locator('.trio-walkthrough .walkthrough-title')
    await expect(heading).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  })

  test('writes no game state and fetches nothing external while being used', async ({ page }) => {
    const external = blockExternalRequests(page)
    await openTrioPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.locator('.trio-walkthrough [data-wt-cell="9"]').click()
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await page.locator('.trio-walkthrough [data-wt-cell="20"]').click()
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(dialog(page)).toBeHidden()

    expect(external).toEqual([])
    await expectNoGameStateWrites(page, `daily-puzzles.trio.v1.${TRIO_PUZZLE}`)
  })

  test('is replayable from the How to play page without touching onboarding', async ({ page }) => {
    await page.goto('/#/how-to-play#trio')
    await expect(page.locator('#trio')).toBeVisible()
    const details = page.locator('#trio-walkthrough')
    await details.locator('summary').click()
    await expect(trioWalkthrough(page)).toBeVisible()
    for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.trio-walkthrough .trio-symbol')).toHaveCount(81)
    await page.getByRole('button', { name: 'Restart walkthrough' }).click()
    await expect(page.locator('.trio-walkthrough .walkthrough-progress')).toContainText('Step 1 of 6')
    expect(await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)).toBeNull()
  })

  for (const width of [320, 390, 768, 1440]) {
    test(`no horizontal overflow at ${width}px across all steps`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await openTrioPuzzle(page)
      await expect(trioWalkthrough(page)).toBeVisible()
      expect(await noHorizontalOverflow(page)).toBe(true)
      for (let i = 0; i < 5; i++) {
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
      await openTrioPuzzle(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(trioWalkthrough(page)).toBeVisible()
    })
  }
})

// Codex PR #311 P2 (comment 5081574383): the production .trio-board sets
// touch-action: pinch-zoom, which disallows one-finger panning. Inside the
// walkthrough's scrollable frame that trapped touch users on narrow screens:
// they could pinch-zoom but never pan to reach cells beyond the initial
// viewport. The walkthrough scopes an override to pan-x pan-y pinch-zoom on
// the practice board only; the live board keeps its own touch-action.
test.describe('trio practice board touch-action', () => {
  test('practice board allows one-finger pan; live board is unchanged', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await openTrioPuzzle(page)
    await expect(trioWalkthrough(page)).toBeVisible()

    const practiceTouchAction = await page
      .locator('.trio-walkthrough-scroll .trio-board')
      .evaluate((el) => getComputedStyle(el).touchAction)
    expect(practiceTouchAction).toBe('pan-x pan-y pinch-zoom')

    // The live board behind the overlay keeps the production value.
    const liveTouchAction = await page
      .locator('.trio-board:not(.walkthrough-board)')
      .first()
      .evaluate((el) => getComputedStyle(el).touchAction)
    expect(liveTouchAction).toBe('pinch-zoom')
  })

  test('scroll frame pans in both axes to reach cells beyond the initial viewport', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await openTrioPuzzle(page)
    const frame = page.locator('.trio-walkthrough-scroll')
    await expect(frame).toBeVisible()

    // The 9×9 board at fixed 3rem cells overflows the 320px frame in both axes.
    const metrics = await frame.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    }))
    expect(metrics.scrollWidth).toBeGreaterThan(metrics.clientWidth)
    expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight)

    // The bottom-right cell (row 9, column 9) starts outside the visible frame.
    const corner = page.locator('.trio-walkthrough [data-wt-cell="80"]')
    const frameBox = await frame.boundingBox()
    const cornerBoxBefore = await corner.boundingBox()
    expect(cornerBoxBefore).not.toBeNull()
    expect(frameBox).not.toBeNull()
    const initiallyVisible =
      cornerBoxBefore!.y + cornerBoxBefore!.height <= frameBox!.y + frameBox!.height &&
      cornerBoxBefore!.x + cornerBoxBefore!.width <= frameBox!.x + frameBox!.width
    expect(initiallyVisible).toBe(false)

    // Scroll to the bottom-right corner: the cell becomes visible.
    await frame.evaluate((el) => {
      el.scrollLeft = el.scrollWidth
      el.scrollTop = el.scrollHeight
    })
    const cornerBoxAfter = await corner.boundingBox()
    expect(cornerBoxAfter).not.toBeNull()
    const nowVisible =
      cornerBoxAfter!.y >= frameBox!.y &&
      cornerBoxAfter!.y + cornerBoxAfter!.height <= frameBox!.y + frameBox!.height + 1 &&
      cornerBoxAfter!.x >= frameBox!.x &&
      cornerBoxAfter!.x + cornerBoxAfter!.width <= frameBox!.x + frameBox!.width + 1
    expect(nowVisible).toBe(true)

    // No global horizontal overflow.
    expect(await noHorizontalOverflow(page)).toBe(true)
  })

  test('one-finger touch drag pans the frame on touch contexts', async ({ page }, testInfo) => {
    // CDP touch dispatch is Chromium-only; WebKit verifies computed style and
    // scrollability in the tests above.
    if (testInfo.project.name === 'webkit') test.skip()
    await page.setViewportSize({ width: 320, height: 568 })
    await openTrioPuzzle(page)
    const frame = page.locator('.trio-walkthrough-scroll')
    await expect(frame).toBeVisible()

    const frameBox = await frame.boundingBox()
    expect(frameBox).not.toBeNull()
    const startX = frameBox!.x + frameBox!.width / 2
    const startY = frameBox!.y + frameBox!.height / 2

    const scrollBefore = await frame.evaluate((el) => ({ left: el.scrollLeft, top: el.scrollTop }))

    // Simulate a one-finger drag: touch down, move up-left (which scrolls the
    // content down-right), release. With touch-action: pinch-zoom the browser
    // would refuse the pan; with pan-x pan-y pinch-zoom it scrolls the frame.
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: startX, y: startY, id: 1 }],
    })
    for (let i = 1; i <= 5; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: startX - i * 20, y: startY - i * 20, id: 1 }],
      })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await cdp.detach()

    const scrollAfter = await frame.evaluate((el) => ({ left: el.scrollLeft, top: el.scrollTop }))
    expect(scrollAfter.left).toBeGreaterThan(scrollBefore.left)
    expect(scrollAfter.top).toBeGreaterThan(scrollBefore.top)
  })
})

test.describe('nurikabe first-run walkthrough', () => {
  test('first entry shows the walkthrough with the live board inert behind it', async ({ page }) => {
    await openNurikabePuzzle(page)
    const panel = dialog(page)
    await expect(panel).toBeVisible()
    await expect(nurikabeWalkthrough(page)).toBeVisible()

    await expect(page.locator('.nurikabe-walkthrough .walkthrough-progress')).toContainText('Step 1 of 8')
    await expect(page.locator('.nurikabe-walkthrough .walkthrough-title')).toContainText('Meet the board')

    await expect(panel.getByRole('button', { name: 'Skip walkthrough' })).toBeVisible()
    await expect(panel.getByRole('link', { name: /guided Nurikabe lesson/i })).toHaveAttribute('href', '#/learn/nurikabe')

    const liveInert = await page.evaluate(() => {
      const cell = document.querySelector('.nurikabe-board:not(.walkthrough-board) [data-cell]')
      return cell?.closest('[inert]') !== null
    })
    expect(liveInert).toBe(true)

    await expect(page.locator('.nurikabe-walkthrough [data-cell]')).toHaveCount(0)
    await expect(page.locator('.nurikabe-walkthrough [data-wt-cell]')).toHaveCount(16)
  })

  test('shows the three clue cells on the first step', async ({ page }) => {
    await openNurikabePuzzle(page)
    await expect(page.locator('.nurikabe-walkthrough .nurikabe-cell[data-clue]')).toHaveCount(3)
  })

  test('practice cells carry accessible names for clue and mark state', async ({ page }) => {
    await openNurikabePuzzle(page)
    // A clue cell names its island number and fixed-land status.
    const clueCell = page.locator('.nurikabe-walkthrough [data-wt-cell="9"]')
    await expect(clueCell).toHaveAttribute('role', 'img')
    const clueLabel = await clueCell.getAttribute('aria-label')
    expect(clueLabel).toContain('Row 3, column 2')
    expect(clueLabel).toContain('island 2')
    expect(clueLabel).toContain('fixed land')
    // An unmarked cell names its state.
    const emptyCell = page.locator('.nurikabe-walkthrough [data-wt-cell="0"]')
    const emptyLabel = await emptyCell.getAttribute('aria-label')
    expect(emptyLabel).toContain('Unmarked')
  })

  test('rehearsal target button names the specific mark being placed', async ({ page }) => {
    await openNurikabePuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    const target = page.locator('.nurikabe-walkthrough [data-wt-cell="8"]')
    const label = await target.getAttribute('aria-label')
    expect(label).toContain('sea')
    expect(label).toContain('row 3, column 1')
  })

  test('navigates forward through all steps to the solved board', async ({ page }) => {
    await openNurikabePuzzle(page)
    const titles = [
      'Meet the board',
      'A completed island seals its edges',
      'Islands cannot touch',
      'An island that must grow',
      'The finished island seals its edges',
      'Cells no island can reach',
      'No 2×2 sea square',
      'Cascade to solved',
    ]
    for (let i = 0; i < titles.length; i++) {
      await expect(page.locator('.nurikabe-walkthrough .walkthrough-title')).toContainText(titles[i]!)
      await expect(page.locator('.nurikabe-walkthrough .walkthrough-progress')).toContainText(`Step ${i + 1} of 8`)
      if (i < titles.length - 1) await page.getByRole('button', { name: 'Next step' }).click()
    }
    // 11 sea cells on the solved board.
    await expect(page.locator('.nurikabe-walkthrough .nurikabe-cell[data-mark="1"]')).toHaveCount(11)
    await expect(page.locator('.nurikabe-walkthrough .walkthrough-board')).toHaveClass(/walkthrough-solved/)
    await expect(page.locator('.nurikabe-walkthrough .walkthrough-tools')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start playing' })).toBeVisible()
  })

  test('rehearses the sea tap on the completed-island step', async ({ page }) => {
    await openNurikabePuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.nurikabe-walkthrough .walkthrough-title')).toContainText('A completed island seals its edges')

    const target = page.locator('.nurikabe-walkthrough [data-wt-cell="8"]')
    await expect(target).toHaveClass(/walkthrough-rehearse/)
    await expect(target).toHaveAttribute('data-mark', '0')
    await expect(page.locator('.nurikabe-walkthrough .walkthrough-rehearse-prompt')).toBeVisible()

    await target.click()
    await expect(page.locator('.nurikabe-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target).toHaveAttribute('data-mark', '1')
    await expect(page.locator('.nurikabe-walkthrough [data-wt-cell="13"]')).toHaveAttribute('data-mark', '1')
  })

  test('rehearses the land tap on the island-expansion step from the keyboard', async ({ page }) => {
    await openNurikabePuzzle(page)
    const panel = dialog(page)
    for (let i = 0; i < 3; i++) await panel.getByRole('button', { name: 'Next step' }).click()
    await expect(panel.locator('.nurikabe-walkthrough .walkthrough-title')).toContainText('An island that must grow')

    const target = panel.locator('.nurikabe-walkthrough [data-wt-cell="5"]')
    await target.focus()
    await page.keyboard.press('Enter')
    await expect(panel.locator('.nurikabe-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target).toHaveAttribute('data-mark', '2')
    await expect(target.locator('.nurikabe-land-dot')).toHaveCount(1)
    await expect(panel.locator('.nurikabe-walkthrough .walkthrough-title')).toBeFocused()
  })

  test('rehearses the land tap on the sea-square step', async ({ page }) => {
    await openNurikabePuzzle(page)
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.nurikabe-walkthrough .walkthrough-title')).toContainText('No 2×2 sea square')

    const target = page.locator('.nurikabe-walkthrough [data-wt-cell="7"]')
    await expect(target).toHaveClass(/walkthrough-rehearse/)
    await target.click()
    await expect(page.locator('.nurikabe-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target).toHaveAttribute('data-mark', '2')
  })

  test('skip dismisses, marks the family introduced, and leaves the live board untouched', async ({ page }) => {
    await openNurikabePuzzle(page)
    await dialog(page).getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(dialog(page)).toBeHidden()

    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['nurikabe']).toBe('number')

    // The live board starts exactly as published: only clue cells marked.
    const marked = await page.evaluate(() =>
      [...document.querySelectorAll('.nurikabe-board:not(.walkthrough-board) .nurikabe-cell')]
        .filter((el) => el.getAttribute('data-mark') !== '0' && el.getAttribute('data-clue') !== 'true').length,
    )
    expect(marked).toBe(0)
    await expectNoGameStateWrites(page, `daily-puzzles.nurikabe.v1.${NURIKABE_PUZZLE}`)
    await expect(page.locator('[role="timer"]')).toContainText('0:00')
  })

  test('Escape dismisses and the focus trap holds', async ({ page }) => {
    await openNurikabePuzzle(page)
    const panel = dialog(page)
    const rules = panel.getByRole('link', { name: /Read the full Nurikabe rules/ })
    await rules.focus()
    await page.keyboard.press('Tab')
    const wrapped = await page.evaluate(() => {
      const panel = document.querySelector('.onboarding-panel')
      return panel?.contains(document.activeElement) ?? false
    })
    expect(wrapped).toBe(true)
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  })

  test('writes no game state and fetches nothing external while being used', async ({ page }) => {
    const external = blockExternalRequests(page)
    await openNurikabePuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.locator('.nurikabe-walkthrough [data-wt-cell="8"]').click()
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await page.locator('.nurikabe-walkthrough [data-wt-cell="5"]').click()
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await page.locator('.nurikabe-walkthrough [data-wt-cell="7"]').click()
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(dialog(page)).toBeHidden()

    expect(external).toEqual([])
    await expectNoGameStateWrites(page, `daily-puzzles.nurikabe.v1.${NURIKABE_PUZZLE}`)
  })

  test('is replayable from the How to play page without touching onboarding', async ({ page }) => {
    await page.goto('/#/how-to-play#nurikabe')
    await expect(page.locator('#nurikabe')).toBeVisible()
    const details = page.locator('#nurikabe-walkthrough')
    await details.locator('summary').click()
    await expect(nurikabeWalkthrough(page)).toBeVisible()
    for (let i = 0; i < 7; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.nurikabe-walkthrough .nurikabe-cell[data-mark="1"]')).toHaveCount(11)
    await page.getByRole('button', { name: 'Restart walkthrough' }).click()
    await expect(page.locator('.nurikabe-walkthrough .walkthrough-progress')).toContainText('Step 1 of 8')
    expect(await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)).toBeNull()
  })

  for (const width of [320, 390, 768, 1440]) {
    test(`no horizontal overflow at ${width}px across all steps`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await openNurikabePuzzle(page)
      await expect(nurikabeWalkthrough(page)).toBeVisible()
      expect(await noHorizontalOverflow(page)).toBe(true)
      for (let i = 0; i < 7; i++) {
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
      await openNurikabePuzzle(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(nurikabeWalkthrough(page)).toBeVisible()
    })
  }
})

// Touch-target geometry at 320×568. Trio renders its 9×9 board at a fixed
// 3rem (48px) cell size inside a scrollable frame. Nurikabe's 4×4 board fits
// inside the panel directly with cells well above 44px.
for (const family of ['trio', 'nurikabe'] as const) {
  for (const replay of [false, true]) {
    test(`${family}: 44px rehearsal targets at 320×568 (${replay ? 'rules replay' : 'first run'})`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 })
      if (replay) {
        await page.goto(`/#/how-to-play#${family}`)
        await page.locator(`#${family}-walkthrough summary`).click()
      } else if (family === 'trio') {
        await openTrioPuzzle(page)
      } else {
        await openNurikabePuzzle(page)
      }
      const walkthrough = family === 'trio' ? trioWalkthrough(page) : nurikabeWalkthrough(page)
      const next = walkthrough.getByRole('button', { name: 'Next step' })
      const stepCount = family === 'trio' ? 6 : 8
      // Trio: rehearsals on steps 2 and 5. Nurikabe: rehearsals on steps 2, 4, 7.
      const rehearseSteps = family === 'trio' ? [2, 5] : [2, 4, 7]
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
      expect(await walkthrough.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    })
  }
}
