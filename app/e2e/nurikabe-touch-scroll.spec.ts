import { expect, test, type Page } from '@playwright/test'
import { cell, openPlayablePuzzle, undoButton, redoButton } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

const preview = '/#/preview/nurikabe?board=nurikabe-preview-v1-50014'

async function openBoard(page: Page, daily: boolean) {
  if (daily) await openPlayablePuzzle(page, PUZZLES.nurikabe)
  else await page.goto(preview)
  await expect(page.locator('.nurikabe-board')).toBeVisible()
}

for (const daily of [false, true]) {
  const name = daily ? 'daily' : 'preview'
  test(`Nurikabe ${name} board reserves touch gestures without trapping the page`, async ({ page }) => {
    await openBoard(page, daily)
    const board = page.locator('.nurikabe-board')
    // CSS disables browser panning even if the pointer starts on a fixed clue.
    await expect(board).toHaveCSS('touch-action', 'none')
    // Safari can still deliver a cancelable touchmove; use the browser's real
    // event dispatch (not a React synthetic event) to check the fallback.
    const canceled = await board.evaluate(el => {
      const touchMove = new Event('touchmove', { bubbles: true, cancelable: true })
      const inner = el.querySelector('[data-cell]')!
      inner.dispatchEvent(touchMove)
      const outside = new Event('touchmove', { bubbles: true, cancelable: true })
      document.querySelector('.nurikabe-controls')!.dispatchEvent(outside)
      return [touchMove.defaultPrevented, outside.defaultPrevented]
    })
    expect(canceled).toEqual([true, false])
  })
}

test('native touch painting keeps scroll position, undo and outside scrolling on a short phone', async ({ page, context, browserName, hasTouch }) => {
  test.skip(browserName !== 'chromium' || !hasTouch, 'Native touch drag injection uses Chromium CDP')
  await page.setViewportSize({ width: 390, height: 600 })
  await openBoard(page, false)
  // Establish scroll room in both directions regardless of surrounding copy.
  await page.evaluate(() => {
    const spacer = document.createElement('div')
    spacer.style.height = '600px'
    document.body.append(spacer)
  })
  const positionBoard = async () => {
    await page.evaluate(() => {
      const board = document.querySelector('.nurikabe-board')!
      const header = document.querySelector('.site-header')!
      const top = header.getBoundingClientRect().bottom + 8
      window.scrollBy({ top: board.getBoundingClientRect().top - top, behavior: 'instant' })
    })
  }
  await positionBoard()
  const rect = (await page.locator('.nurikabe-board').boundingBox())!
  expect(rect.y).toBeGreaterThan(0)
  expect(rect.y + rect.height).toBeLessThan(600)
  const before = await page.evaluate(() => window.scrollY)
  expect(before).toBeGreaterThan(0)
  // Column 2, rows 1–3 are blank on this fixed preview. A native vertical drag
  // would otherwise start a page pan and cancel the painting stroke.
  const path = await Promise.all([1, 8, 15].map(async id => {
    const locator = cell(page, id)
    await expect(locator).toHaveAttribute('data-mark', '0')
    const box = (await locator.boundingBox())!
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    // The sticky header height depends on platform fonts. Bounding boxes alone
    // do not prove a native touch will actually hit the cell.
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-cell]')?.getAttribute('data-cell'), point)).toBe(String(id))
    return point
  }))
  const cdp = await context.newCDPSession(page)
  const drag = async (points: { x: number; y: number }[]) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [points[0]!] })
    for (const point of points.slice(1)) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await drag(path)
  for (const id of [1, 8, 15]) await expect(cell(page, id)).toHaveAttribute('data-mark', '1')
  expect(await page.evaluate(() => window.scrollY)).toBe(before)
  await undoButton(page).tap()
  for (const id of [1, 8, 15]) await expect(cell(page, id)).toHaveAttribute('data-mark', '0')
  await redoButton(page).tap()
  for (const id of [1, 8, 15]) await expect(cell(page, id)).toHaveAttribute('data-mark', '1')
  // Reposition explicitly, because scrolling a toolbar into view is legitimate.
  await positionBoard()
  const current = await page.evaluate(() => window.scrollY)
  const fixed = (await cell(page, 0).boundingBox())!
  const x = fixed.x + fixed.width / 2, y = fixed.y + fixed.height / 2
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-cell]')?.getAttribute('data-cell'), { x, y })).toBe('0')
  await drag([{ x, y }, { x, y: y + 50 }, { x, y: y + 100 }])
  expect(await page.evaluate(() => window.scrollY)).toBe(current)
  await cell(page, 0).tap()
  await expect(page.locator('.nurikabe-island-status')).toBeVisible()
  // Start below the board and move upward: outside-board swipes still scroll.
  const lower = (await page.locator('.nurikabe-board').boundingBox())!
  const start = lower.y + lower.height + 45
  expect(start).toBeLessThan(590)
  await drag([{ x: 10, y: start }, { x: 10, y: start - 60 }, { x: 10, y: start - 120 }])
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(current)
  await cdp.detach()
})
