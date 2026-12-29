import { expect, test, type Page } from '@playwright/test'
import { appStorageKeys } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Sudoku and Killer Sudoku first-run walkthrough e2e.
 *
 * Mirrors the Queens/Star Battle walkthrough suite: first-run entry, step
 * navigation, cell+keypad rehearsals using the real entry flow, keyboard and
 * focus behaviour, rules-page replay, responsive overflow, selector isolation
 * from the live boards, and proof that the tutorial writes no game state,
 * hints or scores and fetches nothing external.
 *
 * Rehearsals mirror the live entry flow: the learner selects the target cell,
 * then taps a digit on the practice keypad. A notes rehearsal also toggles
 * Notes on first. Both boards render at a fixed cell size inside a scrollable
 * frame (a 9×9 board cannot keep 44px cells inside a 320px panel).
 *
 * Each test gets a fresh browser context, so storage starts empty and the
 * first entry into each family is exactly what a new player sees.
 */

const SUDOKU_PUZZLE = PUZZLES.sudoku
const KILLER_PUZZLE = PUZZLES.killer
const ONBOARDING_KEY = 'daily-puzzles:onboarding'

function dialog(page: Page) {
  return page.locator('.onboarding-panel')
}

function sudokuWalkthrough(page: Page) {
  return page.locator('.sudoku-walkthrough')
}

function killerWalkthrough(page: Page) {
  return page.locator('.killer-sudoku-walkthrough')
}

/** The live sudoku board, excluding the practice board (which reuses .sudoku-board). */
function liveSudokuBoard(page: Page) {
  return page.locator('.sudoku-board:not(.walkthrough-board)')
}

async function openSudokuPuzzle(page: Page): Promise<void> {
  await page.goto(`/#/archive/${SUDOKU_PUZZLE}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(liveSudokuBoard(page).locator('[data-cell]').first()).toBeVisible()
}

async function openKillerPuzzle(page: Page): Promise<void> {
  await page.goto(`/#/archive/${KILLER_PUZZLE}`)
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(liveSudokuBoard(page).locator('[data-cell]').first()).toBeVisible()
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

test.describe('sudoku first-run walkthrough', () => {
  test('first entry shows the walkthrough with the live board inert behind it', async ({ page }) => {
    await openSudokuPuzzle(page)
    const panel = dialog(page)
    await expect(panel).toBeVisible()
    await expect(sudokuWalkthrough(page)).toBeVisible()

    await expect(page.locator('.sudoku-walkthrough .walkthrough-progress')).toContainText('Step 1 of 8')
    await expect(page.locator('.sudoku-walkthrough .walkthrough-title')).toContainText('Meet the board')
    // 36 givens are shown.
    await expect(page.locator('.sudoku-walkthrough .sudoku-value')).toHaveCount(36)

    await expect(panel.getByRole('button', { name: 'Skip walkthrough' })).toBeVisible()
    await expect(panel.getByRole('link', { name: /guided Sudoku lesson/i })).toHaveAttribute('href', '#/learn/sudoku')

    const liveInert = await page.evaluate(() => {
      const cell = document.querySelector('.sudoku-board:not(.walkthrough-board) [data-cell]')
      return cell?.closest('[inert]') !== null
    })
    expect(liveInert).toBe(true)

    // Selector isolation: practice cells never carry the live data-cell attribute.
    await expect(page.locator('.sudoku-walkthrough [data-cell]')).toHaveCount(0)
    await expect(page.locator('.sudoku-walkthrough [data-wt-cell]')).toHaveCount(81)
  })

  test('navigates forward through all steps to the solved board', async ({ page }) => {
    await openSudokuPuzzle(page)
    const titles = [
      'Meet the board',
      'One digit fits: naked single',
      'A row fills by elimination',
      'A column cascades',
      'Row and column complete',
      'One position for a digit: hidden single',
      'Notes: pencil marks track candidates',
      'Cascade to solved',
    ]
    for (let i = 0; i < titles.length; i++) {
      await expect(page.locator('.sudoku-walkthrough .walkthrough-title')).toContainText(titles[i]!)
      await expect(page.locator('.sudoku-walkthrough .walkthrough-progress')).toContainText(`Step ${i + 1} of 8`)
      if (i < titles.length - 1) await page.getByRole('button', { name: 'Next step' }).click()
    }
    await expect(page.locator('.sudoku-walkthrough .sudoku-value')).toHaveCount(81)
    await expect(page.locator('.sudoku-walkthrough .walkthrough-board')).toHaveClass(/walkthrough-solved/)
    await expect(page.locator('.sudoku-walkthrough .walkthrough-tools')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Start playing' })).toBeVisible()
  })

  test('rehearses the naked-single placement via cell select + keypad', async ({ page }) => {
    await openSudokuPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.sudoku-walkthrough .walkthrough-title')).toContainText('One digit fits: naked single')

    // R2C8 = cell 16, digit 6.
    const target = page.locator('.sudoku-walkthrough [data-wt-cell="16"]')
    await expect(target).toHaveClass(/walkthrough-rehearse/)
    await expect(target.locator('.sudoku-value')).toHaveCount(0)
    await expect(page.locator('.sudoku-walkthrough .walkthrough-rehearse-prompt')).toBeVisible()

    // The keypad is shown; digits are disabled until the cell is selected.
    const keypad = page.locator('.sudoku-walkthrough-keypad')
    await expect(keypad).toBeVisible()
    const digit6 = keypad.getByRole('button', { name: 'Enter 6' })
    await expect(digit6).toBeDisabled()

    // Step 1: select the cell.
    await target.click()
    await expect(target).toHaveClass(/walkthrough-selected/)
    await expect(digit6).toBeEnabled()

    // Step 2: tap the digit.
    await digit6.click()
    await expect(page.locator('.sudoku-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target.locator('.sudoku-value')).toHaveText('6')
    await expect(page.locator('.sudoku-walkthrough .walkthrough-title')).toBeFocused()
  })

  test('rehearses the notes pencil mark with Notes on', async ({ page }) => {
    await openSudokuPuzzle(page)
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.sudoku-walkthrough .walkthrough-title')).toContainText('Notes: pencil marks')

    // R1C1 = cell 0, digit 1, kind 'note'.
    const target = page.locator('.sudoku-walkthrough [data-wt-cell="0"]')
    const keypad = page.locator('.sudoku-walkthrough-keypad')
    const notesToggle = keypad.getByRole('button', { name: 'Notes' })
    await expect(notesToggle).toBeVisible()

    await target.click()
    // Keypad digit is disabled until Notes is on.
    const digit1 = keypad.getByRole('button', { name: 'Enter 1' })
    await expect(digit1).toBeDisabled()
    await notesToggle.click()
    await expect(digit1).toBeEnabled()
    await digit1.click()

    await expect(page.locator('.sudoku-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target.locator('.sudoku-notes')).toBeVisible()
  })

  test('skip dismisses, marks the family introduced, and leaves the live board untouched', async ({ page }) => {
    await openSudokuPuzzle(page)
    await dialog(page).getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(dialog(page)).toBeHidden()

    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['sudoku']).toBe('number')

    await expectNoGameStateWrites(page, `daily-puzzles.sudoku.v1.${SUDOKU_PUZZLE}`)
    await expect(page.locator('[role="timer"]')).toContainText('0:00')
  })

  test('writes no game state and fetches nothing external while being used', async ({ page }) => {
    const external = blockExternalRequests(page)
    await openSudokuPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await page.locator('.sudoku-walkthrough [data-wt-cell="16"]').click()
    await page.locator('.sudoku-walkthrough-keypad').getByRole('button', { name: 'Enter 6' }).click()
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await page.getByRole('button', { name: 'Start playing' }).click()
    await expect(dialog(page)).toBeHidden()
    expect(external).toEqual([])
    await expectNoGameStateWrites(page, `daily-puzzles.sudoku.v1.${SUDOKU_PUZZLE}`)
  })

  test('has no horizontal overflow at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await openSudokuPuzzle(page)
    await expect(dialog(page)).toBeVisible()
    expect(await noHorizontalOverflow(page)).toBe(true)
  })

  test('has no horizontal overflow at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await openSudokuPuzzle(page)
    await expect(dialog(page)).toBeVisible()
    expect(await noHorizontalOverflow(page)).toBe(true)
  })

  test('rules page replays the walkthrough', async ({ page }) => {
    await page.goto('/#/how-to-play#sudoku-walkthrough')
    await page.locator('#sudoku-walkthrough summary').click()
    await expect(page.locator('#sudoku-walkthrough .sudoku-walkthrough')).toBeVisible()
    await expect(page.locator('#sudoku-walkthrough .walkthrough-progress')).toContainText('Step 1 of 8')
  })
})

test.describe('killer sudoku first-run walkthrough', () => {
  test('first entry shows the walkthrough with cages and the live board inert', async ({ page }) => {
    await openKillerPuzzle(page)
    const panel = dialog(page)
    await expect(panel).toBeVisible()
    await expect(killerWalkthrough(page)).toBeVisible()

    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-progress')).toContainText('Step 1 of 7')
    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-title')).toContainText('Meet the board')
    // 3 givens, 81 cage outlines, 31 cage sums.
    await expect(page.locator('.killer-sudoku-walkthrough .sudoku-value')).toHaveCount(3)
    await expect(page.locator('.killer-sudoku-walkthrough .killer-cage')).toHaveCount(81)
    await expect(page.locator('.killer-sudoku-walkthrough .killer-sum')).toHaveCount(31)

    await expect(panel.getByRole('button', { name: 'Skip walkthrough' })).toBeVisible()
    await expect(panel.getByRole('link', { name: /guided Killer Sudoku lesson/i })).toHaveAttribute('href', '#/learn/killer-sudoku')

    const liveInert = await page.evaluate(() => {
      const cell = document.querySelector('.sudoku-board:not(.walkthrough-board) [data-cell]')
      return cell?.closest('[inert]') !== null
    })
    expect(liveInert).toBe(true)

    await expect(page.locator('.killer-sudoku-walkthrough [data-cell]')).toHaveCount(0)
    await expect(page.locator('.killer-sudoku-walkthrough [data-wt-cell]')).toHaveCount(81)
  })

  test('navigates forward through all steps to the solved board', async ({ page }) => {
    await openKillerPuzzle(page)
    const titles = [
      'Meet the board',
      'A cage with one cell',
      'Two cells, one combination',
      'The remaining sum',
      'No repeats in a cage',
      'Cages cascade',
      'Cascade to solved',
    ]
    for (let i = 0; i < titles.length; i++) {
      await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-title')).toContainText(titles[i]!)
      if (i < titles.length - 1) await page.getByRole('button', { name: 'Next step' }).click()
    }
    await expect(page.locator('.killer-sudoku-walkthrough .sudoku-value')).toHaveCount(81)
    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-board')).toHaveClass(/walkthrough-solved/)
  })

  test('rehearses the one-cell cage placement via cell select + keypad', async ({ page }) => {
    await openKillerPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-title')).toContainText('A cage with one cell')

    // R1C5 = cell 4, digit 7.
    const target = page.locator('.killer-sudoku-walkthrough [data-wt-cell="4"]')
    await expect(target).toHaveClass(/walkthrough-rehearse/)
    await expect(target.locator('.sudoku-value')).toHaveCount(0)

    const keypad = page.locator('.sudoku-walkthrough-keypad')
    const digit7 = keypad.getByRole('button', { name: 'Enter 7' })
    await expect(digit7).toBeDisabled()
    await target.click()
    await expect(digit7).toBeEnabled()
    await digit7.click()

    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    // All three one-cell cages are revealed.
    await expect(page.locator('.killer-sudoku-walkthrough [data-wt-cell="4"] .sudoku-value')).toHaveText('7')
    await expect(page.locator('.killer-sudoku-walkthrough [data-wt-cell="8"] .sudoku-value')).toHaveText('5')
    await expect(page.locator('.killer-sudoku-walkthrough [data-wt-cell="13"] .sudoku-value')).toHaveText('9')
  })

  test('rehearses the remaining-sum placement', async ({ page }) => {
    await openKillerPuzzle(page)
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-title')).toContainText('The remaining sum')

    // R1C7 = cell 6, digit 9.
    const target = page.locator('.killer-sudoku-walkthrough [data-wt-cell="6"]')
    await target.click()
    await page.locator('.sudoku-walkthrough-keypad').getByRole('button', { name: 'Enter 9' }).click()
    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-rehearse-success')).toBeVisible()
    await expect(target.locator('.sudoku-value')).toHaveText('9')
  })

  test('skip dismisses and writes no game state', async ({ page }) => {
    await openKillerPuzzle(page)
    await dialog(page).getByRole('button', { name: 'Skip walkthrough' }).click()
    await expect(dialog(page)).toBeHidden()
    const raw = await page.evaluate((key) => localStorage.getItem(key), ONBOARDING_KEY)
    expect(typeof (JSON.parse(raw!) as { introduced: Record<string, number> }).introduced['killer-sudoku']).toBe('number')
    await expectNoGameStateWrites(page, `daily-puzzles.sudoku.v1.${KILLER_PUZZLE}`)
  })

  test('has no horizontal overflow at 320px', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await openKillerPuzzle(page)
    await expect(dialog(page)).toBeVisible()
    expect(await noHorizontalOverflow(page)).toBe(true)
  })

  test('has no horizontal overflow at 390px', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 })
    await openKillerPuzzle(page)
    await expect(dialog(page)).toBeVisible()
    expect(await noHorizontalOverflow(page)).toBe(true)
  })

  test('rules page replays the walkthrough', async ({ page }) => {
    await page.goto('/#/how-to-play#killer-sudoku-walkthrough')
    await page.locator('#killer-sudoku-walkthrough summary').click()
    await expect(page.locator('#killer-sudoku-walkthrough .killer-sudoku-walkthrough')).toBeVisible()
    await expect(page.locator('#killer-sudoku-walkthrough .walkthrough-progress')).toContainText('Step 1 of 7')
  })
})

/**
 * Touch-action regression (P2 from #311): the production .sudoku-board sets
 * touch-action: pinch-zoom, which blocks one-finger panning of the clipped
 * practice board inside the walkthrough's scrollable frame. The walkthrough
 * CSS scopes a pan-x/pan-y override to the practice board only; the live
 * board must keep pinch-zoom.
 */
test.describe('practice board touch-action', () => {
  test('practice board allows one-finger panning; live board keeps pinch-zoom', async ({ page }) => {
    await openSudokuPuzzle(page)
    await expect(dialog(page)).toBeVisible()

    const result = await page.evaluate(() => {
      const practice = document.querySelector<HTMLElement>('.sudoku-walkthrough-scroll .sudoku-board')
      const live = document.querySelector<HTMLElement>('.sudoku-board:not(.walkthrough-board)')
      return {
        practice: practice ? getComputedStyle(practice).touchAction : null,
        live: live ? getComputedStyle(live).touchAction : null,
      }
    })
    // The practice board override allows one-finger panning. Chromium
    // normalizes `pan-x pan-y pinch-zoom` to `manipulation` in computed style.
    expect(['manipulation', 'pan-x pan-y pinch-zoom']).toContain(result.practice)
    // The live board is unchanged.
    expect(result.live).toBe('pinch-zoom')
  })

  test('killer practice board allows one-finger panning; live board keeps pinch-zoom', async ({ page }) => {
    await openKillerPuzzle(page)
    await expect(dialog(page)).toBeVisible()

    const result = await page.evaluate(() => {
      const practice = document.querySelector<HTMLElement>('.sudoku-walkthrough-scroll .sudoku-board')
      const live = document.querySelector<HTMLElement>('.sudoku-board:not(.walkthrough-board)')
      return {
        practice: practice ? getComputedStyle(practice).touchAction : null,
        live: live ? getComputedStyle(live).touchAction : null,
      }
    })
    expect(['manipulation', 'pan-x pan-y pinch-zoom']).toContain(result.practice)
    expect(result.live).toBe('pinch-zoom')
  })

  test('320px: scroll frame scrolls to reveal clipped practice cells', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await openSudokuPuzzle(page)
    await expect(dialog(page)).toBeVisible()

    const scrollInfo = await page.evaluate(() => {
      const frame = document.querySelector<HTMLElement>('.sudoku-walkthrough-scroll')!
      return {
        scrollWidth: frame.scrollWidth,
        clientWidth: frame.clientWidth,
        scrollHeight: frame.scrollHeight,
        clientHeight: frame.clientHeight,
      }
    })
    // The 9×9 board at fixed 3rem cells overflows the 320px frame.
    expect(scrollInfo.scrollWidth).toBeGreaterThan(scrollInfo.clientWidth)

    // Scrolling the frame reveals the rightmost column (cell 8 = R1C9).
    const revealed = await page.evaluate(() => {
      const frame = document.querySelector<HTMLElement>('.sudoku-walkthrough-scroll')!
      frame.scrollLeft = frame.scrollWidth
      const cell = document.querySelector<HTMLElement>('.sudoku-walkthrough [data-wt-cell="8"]')!
      const frameRect = frame.getBoundingClientRect()
      const cellRect = cell.getBoundingClientRect()
      return cellRect.right <= frameRect.right + 1 && cellRect.left >= frameRect.left - 1
    })
    expect(revealed).toBe(true)
  })

  test('320px: one-finger touch drag scrolls the practice frame (Chromium)', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'CDP touch events require Chromium')
    await page.setViewportSize({ width: 320, height: 800 })
    await openSudokuPuzzle(page)
    await expect(dialog(page)).toBeVisible()

    const frame = page.locator('.sudoku-walkthrough-scroll')
    const box = await frame.boundingBox()
    if (!box) throw new Error('scroll frame not visible')

    const before = await frame.evaluate((el) => el.scrollLeft)

    // Dispatch a one-finger touch drag from right to left across the frame.
    const client = await page.context().newCDPSession(page)
    const startX = box.x + box.width - 20
    const endX = box.x + 20
    const y = box.y + box.height / 2
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: startX, y, id: 1 }],
    })
    for (let i = 1; i <= 5; i++) {
      const x = startX + ((endX - startX) * i) / 5
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x, y, id: 1 }],
      })
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })

    const after = await frame.evaluate((el) => el.scrollLeft)
    // A right-to-left drag scrolls right (scrollLeft increases).
    expect(after).toBeGreaterThan(before)
  })
})

/**
 * Codex P2 regression (#313): noninteractive span cells in the walkthrough
 * board must center their contents and carry data-cage-clue so the
 * production @container rule repositions the digit below the absolute cage
 * total. Without the fix, the digit overlaps the cage sum (e.g. R1C5 after
 * the first Killer rehearsal shows both "7" as cage total and "7" as digit
 * on top of each other).
 *
 * These tests measure real bounding boxes and fail before the fix.
 */
test.describe('cage-clue cell digit positioning', () => {
  /**
   * Measure whether the digit and cage total overlap inside a cage-clue cell.
   * Returns the bounding boxes and whether they intersect.
   */
  async function measureCageClueCell(page: Page, cellIndex: number) {
    return page.evaluate((idx) => {
      const cell = document.querySelector<HTMLElement>(`[data-wt-cell="${idx}"]`)!
      const sum = cell.querySelector<HTMLElement>('.killer-sum')
      const value = cell.querySelector<HTMLElement>('.sudoku-value')
      if (!sum || !value) return { hasSum: !!sum, hasValue: !!value, overlap: false }
      const sumRect = sum.getBoundingClientRect()
      const valueRect = value.getBoundingClientRect()
      const overlap = !(
        valueRect.top >= sumRect.bottom ||
        valueRect.bottom <= sumRect.top ||
        valueRect.left >= sumRect.right ||
        valueRect.right <= sumRect.left
      )
      return {
        hasSum: true,
        hasValue: true,
        overlap,
        sumRect: { top: sumRect.top, bottom: sumRect.bottom, left: sumRect.left, right: sumRect.right },
        valueRect: { top: valueRect.top, bottom: valueRect.bottom, left: valueRect.left, right: valueRect.right },
        cellDisplay: getComputedStyle(cell).display,
        hasCageClue: cell.getAttribute('data-cage-clue'),
      }
    }, cellIndex)
  }

  test('mobile 320px: R1C5 digit does not overlap cage total after rehearsal', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await openKillerPuzzle(page)
    // Step 2 (index 1): one-cell cages. R1C5 = cell 4, cage sum 7, digit 7.
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-title')).toContainText('A cage with one cell')

    // Complete the rehearsal on R1C5 (cell 4, digit 7).
    const target = page.locator('.killer-sudoku-walkthrough [data-wt-cell="4"]')
    await target.click()
    await page.locator('.sudoku-walkthrough-keypad').getByRole('button', { name: 'Enter 7' }).click()
    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-rehearse-success')).toBeVisible()

    const result = await measureCageClueCell(page, 4)
    expect(result.hasSum).toBe(true)
    expect(result.hasValue).toBe(true)
    // The cell must carry data-cage-clue for the production CSS to apply.
    expect(result.hasCageClue).toBe('true')
    // The digit must not overlap the cage total.
    expect(result.overlap).toBe(false)
  })

  test('desktop 1280px: R1C5 digit does not overlap cage total after rehearsal', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await openKillerPuzzle(page)
    await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-title')).toContainText('A cage with one cell')

    const target = page.locator('.killer-sudoku-walkthrough [data-wt-cell="4"]')
    await target.click()
    await page.locator('.sudoku-walkthrough-keypad').getByRole('button', { name: 'Enter 7' }).click()
    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-rehearse-success')).toBeVisible()

    const result = await measureCageClueCell(page, 4)
    expect(result.hasSum).toBe(true)
    expect(result.hasValue).toBe(true)
    expect(result.hasCageClue).toBe('true')
    expect(result.overlap).toBe(false)
  })

  test('mobile 320px: solved board cage-clue cells have no digit/total overlap', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 })
    await openKillerPuzzle(page)
    // Navigate to the final solved step.
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-title')).toContainText('Cascade to solved')
    await expect(page.locator('.killer-sudoku-walkthrough .sudoku-value')).toHaveCount(81)

    // Check every cage-clue cell on the solved board.
    const overlaps = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('.killer-sudoku-walkthrough [data-cage-clue="true"]')]
      const results: { cell: number; overlap: boolean }[] = []
      for (const cell of cells) {
        const sum = cell.querySelector<HTMLElement>('.killer-sum')
        const value = cell.querySelector<HTMLElement>('.sudoku-value')
        if (!sum || !value) continue
        const sumRect = sum.getBoundingClientRect()
        const valueRect = value.getBoundingClientRect()
        const overlap = !(
          valueRect.top >= sumRect.bottom ||
          valueRect.bottom <= sumRect.top ||
          valueRect.left >= sumRect.right ||
          valueRect.right <= sumRect.left
        )
        if (overlap) results.push({ cell: Number(cell.getAttribute('data-wt-cell')), overlap })
      }
      return results
    })
    expect(overlaps).toEqual([])
  })

  test('desktop 1280px: solved board cage-clue cells have no digit/total overlap', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 })
    await openKillerPuzzle(page)
    for (let i = 0; i < 6; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(page.locator('.killer-sudoku-walkthrough .walkthrough-title')).toContainText('Cascade to solved')
    await expect(page.locator('.killer-sudoku-walkthrough .sudoku-value')).toHaveCount(81)

    const overlaps = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('.killer-sudoku-walkthrough [data-cage-clue="true"]')]
      const results: { cell: number; overlap: boolean }[] = []
      for (const cell of cells) {
        const sum = cell.querySelector<HTMLElement>('.killer-sum')
        const value = cell.querySelector<HTMLElement>('.sudoku-value')
        if (!sum || !value) continue
        const sumRect = sum.getBoundingClientRect()
        const valueRect = value.getBoundingClientRect()
        const overlap = !(
          valueRect.top >= sumRect.bottom ||
          valueRect.bottom <= sumRect.top ||
          valueRect.left >= sumRect.right ||
          valueRect.right <= sumRect.left
        )
        if (overlap) results.push({ cell: Number(cell.getAttribute('data-wt-cell')), overlap })
      }
      return results
    })
    expect(overlaps).toEqual([])
  })

  test('noninteractive span cells center their contents', async ({ page }) => {
    await openKillerPuzzle(page)
    // Check a given cell (span, noninteractive) has centered content.
    const result = await page.evaluate(() => {
      // R3C8 = cell 25 is a given (value 7) in a cage.
      const cell = document.querySelector<HTMLElement>('.killer-sudoku-walkthrough [data-wt-cell="25"]')!
      const value = cell.querySelector<HTMLElement>('.sudoku-value')!
      const cellRect = cell.getBoundingClientRect()
      const valueRect = value.getBoundingClientRect()
      const cellCenterX = cellRect.left + cellRect.width / 2
      const valueCenterX = valueRect.left + valueRect.width / 2
      return {
        tagName: cell.tagName,
        display: getComputedStyle(cell).display,
        centerDelta: Math.abs(cellCenterX - valueCenterX),
        cellWidth: cellRect.width,
      }
    })
    expect(result.tagName).toBe('SPAN')
    expect(result.display).toBe('grid')
    // The value should be horizontally centered within the cell (within 2px).
    expect(result.centerDelta).toBeLessThan(2)
  })
})
