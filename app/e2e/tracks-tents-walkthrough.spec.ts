import { expect, test, type Page } from '@playwright/test'
import { appStorageKeys } from './helpers'

/**
 * Train Tracks and Tents first-run walkthrough e2e.
 *
 * Mirrors the Galaxies walkthrough suite: first-run entry, step navigation,
 * tap and drag rehearsals, keyboard and focus behaviour, rules-page replay,
 * responsive overflow, themes, selector isolation from the live boards, and
 * proof that the tutorial writes no game state, hints or scores and fetches
 * nothing external.
 *
 * Each test gets a fresh browser context, so storage starts empty and the
 * first entry into each family is exactly what a new player sees.
 */

const TRACKS_PUZZLE = '2026-09-26-tracks' // live board: 7×7, two given ends
const TENTS_PUZZLE = '2026-09-26-tents' // live board: 10×10, 18 trees
const ONBOARDING_KEY = 'daily-puzzles:onboarding'

function dialog(page: Page) {
  return page.locator('.onboarding-panel')
}

function tracksWalkthrough(page: Page) {
  return page.locator('.tracks-walkthrough')
}

function tentsWalkthrough(page: Page) {
  return page.locator('.tents-walkthrough')
}

/** The live tracks board, excluding the practice board (which reuses .tracks). */
function liveTracksBoard(page: Page) {
  return page.locator('.tracks:not(.tracks-walkthrough-board)')
}

/** The live tents board, excluding the practice board. */
function liveTentsBoard(page: Page) {
  return page.locator('.tents-board-shell:not(.tents-walkthrough-board)')
}

async function openTracksPuzzle(page: Page): Promise<void> {
  await page.goto(`/#/archive/${TRACKS_PUZZLE}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(liveTracksBoard(page).locator('[data-cell]').first()).toBeVisible()
}

async function openTentsPuzzle(page: Page): Promise<void> {
  await page.goto(`/#/archive/${TENTS_PUZZLE}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(liveTentsBoard(page).locator('[data-cell]').first()).toBeVisible()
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

test.describe('train tracks first-run walkthrough', () => {
  test('first entry shows the walkthrough with the live board inert behind it', async ({ page }) => {
    await openTracksPuzzle(page)
    const panel = dialog(page)
    await expect(panel).toBeVisible()
    await expect(tracksWalkthrough(page)).toBeVisible()

    // Step 1: only the two given ends on the practice board.
    await expect(page.locator('.walkthrough-progress')).toContainText('Step 1 of 6')
    await expect(page.locator('.tracks-walkthrough .walkthrough-title')).toContainText('Meet the board')
    await expect(page.locator('.tracks-walkthrough-board .track-piece')).toHaveCount(2)

    // Skip and the guided lesson link stay available.
    await expect(panel.getByRole('button', { name: 'Skip walkthrough' })).toBeVisible()
    await expect(panel.getByRole('link', { name: /guided Train Tracks lesson/i })).toHaveAttribute('href', '#/learn/train-tracks')

    // The live board behind the overlay is inert.
    const liveInert = await page.evaluate(() => {
      const cell = document.querySelector('.tracks:not(.tracks-walkthrough-board) [data-cell]')
      return cell?.closest('[inert]') !== null
    })
    expect(liveInert).toBe(true)

    // Selector isolation: practice cells never carry the live data-cell attribute.
    await expect(page.locator('.tracks-walkthrough [data-cell]')).toHaveCount(0)
    await expect(page.locator('.tracks-walkthrough [data-wt-cell]')).toHaveCount(25)
    await expect(liveTracksBoard(page).locator('[data-cell]')).toHaveCount(49)
  })

  test('navigates forward through all steps to the solved board', async ({ page }) => {
    await openTracksPuzzle(page)
    const titles = [
      'Meet the board',
      'Lines that are already decided',
      'A line that needs every remaining cell',
      'Counts cascade and connections force track',
      'Draw the route',
      'Solved!',
    ]
    for (let i = 0; i < titles.length; i++) {
      await expect(page.locator('.tracks-walkthrough .walkthrough-title')).toContainText(titles[i]!)
      await expect(page.locator('.tracks-walkthrough .walkthrough-progress')).toContainText(`Step ${i + 1} of 6`)
      if (i < titles.length - 1) await page.getByRole('button', { name: 'Next step' }).click()
    }
    // Final step: the whole route drawn, solved emphasis, tools reference.
    await expect(page.locator('.tracks-walkthrough-board .track-piece')).toHaveCount(8)
    await expect(page.locator('.tracks-walkthrough-board .walkthrough-board')).toHaveClass(/walkthrough-solved/)
    await expect(page.locator('.tracks-walkthrough .walkthrough-tools')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start playing' })).toBeVisible()
  })

  test('navigates backward and forward', async ({ page }) => {
    await openTracksPuzzle(page)
    await expect(page.getByRole('button', { name: 'Previous step' })).toBeDisabled()
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.tracks-walkthrough .walkthrough-progress')).toContainText('Step 3 of 6')
    await page.getByRole('button', { name: 'Previous step' }).click()
    await expect(page.locator('.tracks-walkthrough .walkthrough-progress')).toContainText('Step 2 of 6')
  })

  test('rehearses the pencil tap on step 3 with a click', async ({ page }) => {
    await openTracksPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.tracks-walkthrough .walkthrough-title')).toContainText('A line that needs every remaining cell')

    const target = page.locator('.tracks-walkthrough-board [data-wt-cell="12"]')
    await expect(target).toHaveClass(/walkthrough-rehearse/)
    // Hidden until tapped: no ? mark yet.
    await expect(target.locator('.marker.maybe')).toHaveCount(0)
    await expect(page.locator('.tracks-walkthrough .walkthrough-rehearse-prompt')).toBeVisible()

    await target.click()
    await expect(page.locator('.tracks-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target.locator('.marker.maybe')).toHaveCount(1)
  })

  test('rehearses the pencil tap on step 3 from the keyboard, keeping focus in the dialog', async ({ page }) => {
    await openTracksPuzzle(page)
    const panel = dialog(page)
    await panel.getByRole('button', { name: 'Next step' }).click()
    await panel.getByRole('button', { name: 'Next step' }).click()
    const target = panel.locator('.tracks-walkthrough-board [data-wt-cell="12"]')
    await target.focus()
    await page.keyboard.press('Enter')
    await expect(panel.locator('.tracks-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    // Focus moved to the step heading before the button unmounted.
    await expect(panel.locator('.tracks-walkthrough .walkthrough-title')).toBeFocused()
    // Escape still dismisses from the heading.
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  })

  test('rehearses the route drag on step 5 with a real pointer drag', async ({ page }) => {
    await openTracksPuzzle(page)
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.tracks-walkthrough .walkthrough-title')).toContainText('Draw the route')

    const path = [6, 11, 12, 13, 18, 23, 24]
    const centers: { x: number; y: number }[] = []
    for (const cell of path) {
      const box = await page.locator(`.tracks-walkthrough-board [data-wt-cell="${cell}"]`).boundingBox()
      expect(box).not.toBeNull()
      centers.push({ x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 })
    }
    await page.mouse.move(centers[0]!.x, centers[0]!.y)
    await page.mouse.down()
    for (const center of centers.slice(1)) {
      await page.mouse.move(center.x, center.y, { steps: 5 })
    }
    await page.mouse.up()

    await expect(page.locator('.tracks-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    // The drag laid the six forced pieces (plus the two givens = 8 pieces).
    await expect(page.locator('.tracks-walkthrough-board .track-piece')).toHaveCount(8)
    await expect(page.locator('.tracks-walkthrough-board .marker.maybe')).toHaveCount(0)
  })

  test('rehearses the route with actual emulated touch input', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'iphone', 'CDP touch input on the mobile Chromium project')
    await page.setViewportSize({ width: 320, height: 568 })
    await openTracksPuzzle(page)
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next step' }).click()
    const points = []
    for (const cell of [6, 11, 12, 13, 18, 23, 24]) {
      const box = await page.locator(`.tracks-walkthrough-board [data-wt-cell="${cell}"]`).boundingBox()
      if (!box) throw new Error(`Missing route cell ${cell}`)
      points.push({ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 })
    }
    const session = await page.context().newCDPSession(page)
    try {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [points[0]!] })
      for (const point of points.slice(1)) {
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(null))))
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] })
      }
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(null))))
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally {
      await session.detach()
    }
    await expect(page.locator('.tracks-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(page.locator('.tracks-walkthrough-board .track-piece')).toHaveCount(8)
  })

  test('skip dismisses, marks the family introduced, and leaves the live board untouched', async ({ page }) => {
    await openTracksPuzzle(page)
    await dialog(page).getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(dialog(page)).toBeHidden()

    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['train-tracks']).toBe('number')

    // The live board starts exactly as published: only its two givens marked.
    await expect(liveTracksBoard(page).locator('.marker')).toHaveCount(2)
    await expect(liveTracksBoard(page).locator('.cell.given')).toHaveCount(2)
    // No progress, stats or hint records were written by the tutorial.
    await expectNoGameStateWrites(page, `daily-puzzles.track-progress.${TRACKS_PUZZLE}`)
    await expect(page.locator('[role="timer"]')).toContainText('0:00')
  })

  test('completing the walkthrough and clicking Start playing dismisses the overlay', async ({ page }) => {
    await openTracksPuzzle(page)
    for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.tracks-walkthrough .walkthrough-title')).toContainText('Solved!')
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(dialog(page)).toBeHidden()
    await expectNoGameStateWrites(page, `daily-puzzles.track-progress.${TRACKS_PUZZLE}`)
  })

  test('the guided lesson link opens the course and acknowledges the family', async ({ page }) => {
    await openTracksPuzzle(page)
    const panel = dialog(page)
    await panel.getByRole('link', { name: /guided Train Tracks lesson/i }).click()
    await expect(page).toHaveURL(/#\/learn\/train-tracks/)
    await expect(page.locator('h1.page-title')).toContainText('Train Tracks techniques')
    // Taking the lesson dismisses the overlay and marks the family introduced.
    await expect(dialog(page)).toBeHidden()
    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['train-tracks']).toBe('number')
  })

  test('Escape dismisses the walkthrough overlay', async ({ page }) => {
    await openTracksPuzzle(page)
    await expect(dialog(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog(page)).toBeHidden()
  })

  test('focus trap keeps Tab inside the dialog, including from the step heading', async ({ page }) => {
    await openTracksPuzzle(page)
    const panel = dialog(page)
    const next = panel.getByRole('button', { name: 'Next step' })
    const rules = panel.getByRole('link', { name: /Read the full Train Tracks rules/ })
    await next.focus()
    await page.keyboard.press('Shift+Tab')
    await expect(rules).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(next).toBeFocused()

    // Next programmatically focuses the step heading (tabIndex=-1); a
    // backward Tab from there must wrap rather than leave the dialog.
    await next.press('Enter')
    const heading = panel.locator('.tracks-walkthrough .walkthrough-title')
    await expect(heading).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(rules).toBeFocused()
  })

  test('writes no game state and fetches nothing external while being used', async ({ page }) => {
    const external = blockExternalRequests(page)
    await openTracksPuzzle(page)
    // Walk every step and perform both rehearsals.
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await page.locator('.tracks-walkthrough-board [data-wt-cell="12"]').click()
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next step' }).click()
    const path = [6, 11, 12, 13, 18, 23, 24]
    const centers: { x: number; y: number }[] = []
    for (const cell of path) {
      const box = await page.locator(`.tracks-walkthrough-board [data-wt-cell="${cell}"]`).boundingBox()
      centers.push({ x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 })
    }
    await page.mouse.move(centers[0]!.x, centers[0]!.y)
    await page.mouse.down()
    for (const center of centers.slice(1)) await page.mouse.move(center.x, center.y, { steps: 5 })
    await page.mouse.up()
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(dialog(page)).toBeHidden()

    expect(external).toEqual([])
    // Only the onboarding acknowledgement was persisted — no progress, stats,
    // hints or solution data.
    await expectNoGameStateWrites(page, `daily-puzzles.track-progress.${TRACKS_PUZZLE}`)
    await expect(liveTracksBoard(page).locator('.marker')).toHaveCount(2)
  })

  test('is replayable from the How to play page without touching onboarding', async ({ page }) => {
    await page.goto('/#/how-to-play#train-tracks')
    await expect(page.locator('#train-tracks')).toBeVisible()
    const details = page.locator('#train-tracks-walkthrough')
    await details.locator('summary').click()
    await expect(tracksWalkthrough(page)).toBeVisible()
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.tracks-walkthrough .walkthrough-progress')).toContainText('Step 2 of 6')
    for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.tracks-walkthrough-board .track-piece')).toHaveCount(8)
    // Restart returns to the empty board.
    await page.getByRole('button', { name: 'Restart walkthrough' }).click()
    await expect(page.locator('.tracks-walkthrough .walkthrough-progress')).toContainText('Step 1 of 6')
    await expect(page.locator('.tracks-walkthrough-board .track-piece')).toHaveCount(2)
    // Viewing the rules page walkthrough writes no onboarding record.
    expect(await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)).toBeNull()
  })

  for (const width of [320, 390, 768, 1440]) {
    test(`no horizontal overflow at ${width}px across all steps`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await openTracksPuzzle(page)
      await expect(tracksWalkthrough(page)).toBeVisible()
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
      await openTracksPuzzle(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(tracksWalkthrough(page)).toBeVisible()
      await expect(page.locator('.tracks-walkthrough-board')).toBeVisible()
    })
  }
})

test.describe('tents first-run walkthrough', () => {
  test('first entry shows the walkthrough with the live board inert behind it', async ({ page }) => {
    await openTentsPuzzle(page)
    const panel = dialog(page)
    await expect(panel).toBeVisible()
    await expect(tentsWalkthrough(page)).toBeVisible()

    await expect(page.locator('.tents-walkthrough .walkthrough-progress')).toContainText('Step 1 of 6')
    await expect(page.locator('.tents-walkthrough .walkthrough-title')).toContainText('Meet the trees')
    await expect(page.locator('.tents-walkthrough-board .tents-tree')).toHaveCount(6)
    await expect(page.locator('.tents-walkthrough-board .tents-tent')).toHaveCount(0)

    await expect(panel.getByRole('button', { name: 'Skip walkthrough' })).toBeVisible()
    await expect(panel.getByRole('link', { name: /guided Tents lesson/i })).toHaveAttribute('href', '#/learn/tents')

    const liveInert = await page.evaluate(() => {
      const cell = document.querySelector('.tents-board-shell:not(.tents-walkthrough-board) [data-cell]')
      return cell?.closest('[inert]') !== null
    })
    expect(liveInert).toBe(true)

    // Selector isolation from the live .tents-board.
    await expect(page.locator('.tents-walkthrough [data-cell]')).toHaveCount(0)
    await expect(page.locator('.tents-walkthrough [data-wt-cell]')).toHaveCount(25)
    await expect(liveTentsBoard(page).locator('[data-cell]')).toHaveCount(100)
  })

  test('navigates forward through all steps to the solved board', async ({ page }) => {
    await openTentsPuzzle(page)
    const titles = [
      'Meet the trees',
      'No tree nearby, no tent',
      'A row that needs its last cell',
      'Counts cascade',
      'One tree, one possible cell',
      'Solved!',
    ]
    for (let i = 0; i < titles.length; i++) {
      await expect(page.locator('.tents-walkthrough .walkthrough-title')).toContainText(titles[i]!)
      await expect(page.locator('.tents-walkthrough .walkthrough-progress')).toContainText(`Step ${i + 1} of 6`)
      if (i < titles.length - 1) await page.getByRole('button', { name: 'Next step' }).click()
    }
    await expect(page.locator('.tents-walkthrough-board .tents-tent')).toHaveCount(6)
    await expect(page.locator('.tents-walkthrough-board .walkthrough-board')).toHaveClass(/walkthrough-solved/)
    await expect(page.locator('.tents-walkthrough .walkthrough-tools')).toBeVisible()
  })

  test('rehearses the tent tap on step 3, revealing the no-touch grass ring', async ({ page }) => {
    await openTentsPuzzle(page)
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.tents-walkthrough .walkthrough-title')).toContainText('A row that needs its last cell')

    const target = page.locator('.tents-walkthrough-board [data-wt-cell="3"]')
    await expect(target).toHaveClass(/walkthrough-rehearse/)
    // Hidden until tapped: no tent, no grass ring yet.
    await expect(page.locator('.tents-walkthrough-board .tents-tent')).toHaveCount(0)
    await target.click()
    await expect(page.locator('.tents-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(page.locator('.tents-walkthrough-board .tents-tent')).toHaveCount(1)
    // The three touching cells became grass.
    await expect(page.locator('.tents-walkthrough-board [data-wt-cell="7"] .tents-grass')).toHaveCount(1)
    await expect(page.locator('.tents-walkthrough-board [data-wt-cell="8"] .tents-grass')).toHaveCount(1)
    await expect(page.locator('.tents-walkthrough-board [data-wt-cell="9"] .tents-grass')).toHaveCount(1)
  })

  test('rehearses the proven pairing tap on step 5 from the keyboard', async ({ page }) => {
    await openTentsPuzzle(page)
    const panel = dialog(page)
    for (let i = 0; i < 4; i++) await panel.getByRole('button', { name: 'Next step' }).click()
    await expect(panel.locator('.tents-walkthrough .walkthrough-title')).toContainText('One tree, one possible cell')
    const target = panel.locator('.tents-walkthrough-board [data-wt-cell="19"]')
    await target.focus()
    await page.keyboard.press('Enter')
    await expect(panel.locator('.tents-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(panel.locator('.tents-walkthrough-board [data-wt-cell="19"] .tents-tent')).toHaveCount(1)
    await expect(panel.locator('.tents-walkthrough .walkthrough-title')).toBeFocused()
  })

  test('skip dismisses and leaves the live board untouched', async ({ page }) => {
    await openTentsPuzzle(page)
    await dialog(page).getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(dialog(page)).toBeHidden()

    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['tents']).toBe('number')

    // The live board starts exactly as published: trees fixed, no marks.
    await expect(liveTentsBoard(page).locator('.tents-cell[data-tree="true"]')).toHaveCount(18)
    const marked = await page.evaluate(() =>
      [...document.querySelectorAll('.tents-board-shell:not(.tents-walkthrough-board) .tents-cell')]
        .filter((el) => el.getAttribute('data-mark') !== '0').length,
    )
    expect(marked).toBe(0)
    await expectNoGameStateWrites(page, `daily-puzzles.tents.v1.${TENTS_PUZZLE}`)
    await expect(page.locator('[role="timer"]')).toContainText('0:00')
  })

  test('the guided lesson link opens the course and acknowledges the family', async ({ page }) => {
    await openTentsPuzzle(page)
    const panel = dialog(page)
    await panel.getByRole('link', { name: /guided Tents lesson/i }).click()
    await expect(page).toHaveURL(/#\/learn\/tents/)
    await expect(page.locator('h1.page-title')).toContainText('Tents techniques')
    await expect(dialog(page)).toBeHidden()
    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['tents']).toBe('number')
  })

  test('Escape dismisses and the focus trap holds', async ({ page }) => {
    await openTentsPuzzle(page)
    const panel = dialog(page)
    const next = panel.getByRole('button', { name: 'Next step' })
    const rules = panel.getByRole('link', { name: /Read the full Tents rules/ })
    await next.focus()
    await page.keyboard.press('Shift+Tab')
    await expect(rules).toBeFocused()
    await next.press('Enter')
    const heading = panel.locator('.tents-walkthrough .walkthrough-title')
    await expect(heading).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(rules).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  })

  test('writes no game state and fetches nothing external while being used', async ({ page }) => {
    const external = blockExternalRequests(page)
    await openTentsPuzzle(page)
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await page.locator('.tents-walkthrough-board [data-wt-cell="3"]').click()
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await page.locator('.tents-walkthrough-board [data-wt-cell="19"]').click()
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(dialog(page)).toBeHidden()

    expect(external).toEqual([])
    await expectNoGameStateWrites(page, `daily-puzzles.tents.v1.${TENTS_PUZZLE}`)
    const marked = await page.evaluate(() =>
      [...document.querySelectorAll('.tents-board-shell:not(.tents-walkthrough-board) .tents-cell')]
        .filter((el) => el.getAttribute('data-mark') !== '0').length,
    )
    expect(marked).toBe(0)
  })

  test('is replayable from the How to play page without touching onboarding', async ({ page }) => {
    await page.goto('/#/how-to-play#tents')
    await expect(page.locator('#tents')).toBeVisible()
    const details = page.locator('#tents-walkthrough')
    await details.locator('summary').click()
    await expect(tentsWalkthrough(page)).toBeVisible()
    for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.tents-walkthrough-board .tents-tent')).toHaveCount(6)
    await page.getByRole('button', { name: 'Restart walkthrough' }).click()
    await expect(page.locator('.tents-walkthrough .walkthrough-progress')).toContainText('Step 1 of 6')
    await expect(page.locator('.tents-walkthrough-board .tents-tent')).toHaveCount(0)
    expect(await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)).toBeNull()
  })

  for (const width of [320, 390, 768, 1440]) {
    test(`no horizontal overflow at ${width}px across all steps`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await openTentsPuzzle(page)
      await expect(tentsWalkthrough(page)).toBeVisible()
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
      await openTentsPuzzle(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
      await expect(tentsWalkthrough(page)).toBeVisible()
      await expect(page.locator('.tents-walkthrough-board')).toBeVisible()
    })
  }
})

for (const family of ['train-tracks', 'tents'] as const) {
  for (const replay of [false, true]) {
    test(`${family}: 44px rehearsal targets at 320×568 (${replay ? 'rules replay' : 'first run'})`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 })
      if (replay) {
        await page.goto(`/#/how-to-play#${family}`)
        await page.locator(`#${family}-walkthrough summary`).click()
      } else if (family === 'train-tracks') {
        await openTracksPuzzle(page)
      } else {
        await openTentsPuzzle(page)
      }
      const walkthrough = family === 'train-tracks' ? tracksWalkthrough(page) : tentsWalkthrough(page)
      const next = walkthrough.getByRole('button', { name: 'Next step' })
      for (let step = 1; step <= 5; step++) {
        const targets = walkthrough.locator('.walkthrough-rehearse, .walkthrough-drag-cell')
        const count = step === 3 ? 1 : step === 5 ? (family === 'train-tracks' ? 7 : 1) : 0
        await expect(targets).toHaveCount(count)
        for (const target of await targets.all()) {
          const box = await target.boundingBox()
          expect(box).not.toBeNull()
          expect(box!.width).toBeGreaterThanOrEqual(44)
          expect(box!.height).toBeGreaterThanOrEqual(44)
        }
        expect(await walkthrough.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
        if (step < 5) await next.click()
      }
      const panel = replay ? walkthrough : dialog(page)
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
    })
  }
}
