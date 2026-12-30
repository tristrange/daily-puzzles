import { expect, test, type Page } from '@playwright/test'
import {
  cell,
  checkButton,
  dismissOnboarding,
  hintButton,
  hintPanel,
  redoButton,
  undoButton,
} from './helpers'

/** Held-out deep-qualified Tents previews appended to the existing route. */
const BOARDS = [
  { id: 'tents-preview-10', rank: 1, board: 10 },
  { id: 'tents-preview-11', rank: 2, board: 11 },
  { id: 'tents-preview-12', rank: 3, board: 12 },
] as const
const COMMON_FREE_CELLS = [2, 3, 5, 6, 7, 9, 10, 11] as const
const FORBIDDEN_REQUEST = /(leaderboard|supabase|\/rest\/|\/functions\/|\/solutions\/|score)/i

function forbiddenRequest(url: string): boolean {
  if (new URL(url).pathname.startsWith('/assets/')) return false
  return FORBIDDEN_REQUEST.test(url)
}

function trackRequests(page: Page): string[] {
  const urls: string[] = []
  void page.route('**/*', (route) => {
    const url = route.request().url()
    urls.push(url)
    const parsed = new URL(url)
    if (parsed.protocol === 'data:' || parsed.protocol === 'blob:' ||
      parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') return route.continue()
    return route.abort()
  })
  return urls
}

async function trackFetchCalls(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const calls: string[] = []
    ;(window as unknown as { __tentsFetchCalls: string[] }).__tentsFetchCalls = calls
    const original = window.fetch
    window.fetch = (...args) => {
      const input = args[0]
      calls.push(typeof input === 'string' ? input : input instanceof Request ? input.url : String(input))
      return original(...args)
    }
  })
}

async function expectNoScoreOrDailyTraffic(page: Page, recorded: string[]): Promise<void> {
  const fetches = await page.evaluate(() => (window as unknown as { __tentsFetchCalls: string[] }).__tentsFetchCalls)
  const resources = await page.evaluate(() => performance.getEntriesByType('resource').map((entry) => entry.name))
  for (const url of [...recorded, ...fetches, ...resources]) expect(forbiddenRequest(url), `unexpected request ${url}`).toBe(false)
  const storage = await page.evaluate(() => ({
    keys: Object.keys(localStorage),
    stats: localStorage.getItem('daily-puzzles:stats'),
  }))
  expect(storage.keys.filter((key) => key.startsWith('daily-puzzles.tents.v1.'))).toEqual([])
  expect(storage.stats === null || JSON.parse(storage.stats).length === 0).toBe(true)
}

async function openPreview(page: Page, id: string): Promise<void> {
  await page.goto(`/#/preview/tents?board=${id}`)
  await expect(page.locator('.tents-board-shell')).toBeVisible()
  await dismissOnboarding(page)
}

const markLabel = (label: string | null) => label!.replace(/, hint target$/, '')

async function loadTracks(page: Page): Promise<string[]> {
  await trackFetchCalls(page)
  return trackRequests(page)
}

test('direct qualified URLs expose clear labels, stable IDs and public-only data', async ({ page }) => {
  const requests = await loadTracks(page)
  for (const { id, rank, board } of BOARDS) {
    await openPreview(page, id)
    await expect(page.locator('.puzzle-detail')).toHaveText(
      `Unranked qualified preview ${rank} of 3 · Board ${board} of 12 · 10×10`,
    )
    const select = page.locator('#tents-preview-board')
    await expect(select).toHaveValue(id)
    await expect(select.locator('option:checked')).toHaveText(
      `Qualified preview ${rank} of 3 · Board ${board} of 12 · 10×10`,
    )
    await expect(select.locator('option')).toHaveCount(12)
    expect(await select.locator('option').evaluateAll((options) => options.slice(0, 9).map((option) => (option as HTMLOptionElement).value)))
      .toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9'])
    await expect(select.locator('optgroup')).toHaveAttribute('label', 'Qualified · Unranked')
    expect(await select.locator('optgroup option').evaluateAll((options) => options.map((option) => (option as HTMLOptionElement).value)))
      .toEqual(BOARDS.map((entry) => entry.id))
    await expect(page.locator('[role="gridcell"]')).toHaveCount(100)
    await expect(page.locator('.tents-cell[data-tree="true"]')).toHaveCount(18)
    await expect(page.getByText('Qualification describes solver deductions, not human difficulty.')).toBeVisible()
    await expect(page.locator('.preview-note')).toContainText('Preview solves do not count toward daily stats or streaks.')
    await expect(page.locator('.puzzle-rules')).toHaveAttribute('href', '#/how-to-play#tents')
  }
  // Numeric aliases still resolve to the same immutable preview IDs.
  await openPreview(page, '11')
  await expect(page.locator('#tents-preview-board')).toHaveValue('tents-preview-11')
  await expect(page.locator('.puzzle-detail')).toContainText('Unranked qualified preview 2 of 3 · Board 11 of 12')
  await expectNoScoreOrDailyTraffic(page, requests)
})

test('public Check, Hint, Apply, keyboard save and reload stay preview-local', async ({ page }) => {
  const requests = await loadTracks(page)
  await openPreview(page, 'tents-preview-10')

  await hintButton(page).click()
  await expect(hintPanel(page)).toBeVisible()
  const target = page.locator('[data-hint="target"]')
  await expect(target).toHaveCount(1)
  const targetCell = await target.getAttribute('data-cell')
  const before = markLabel(await target.getAttribute('aria-label'))
  await expect(hintPanel(page).locator('p').first()).not.toBeEmpty()
  await hintPanel(page).locator('.apply-hint').click()
  await expect(hintPanel(page)).toBeHidden()
  await expect(cell(page, Number(targetCell))).not.toHaveAttribute('aria-label', before)
  const after = await cell(page, Number(targetCell)).getAttribute('aria-label')

  await checkButton(page).click()
  await expect(page.locator('.tents-game')).toContainText('Your tents and grass are correct so far.')
  await undoButton(page).click()
  await expect(cell(page, Number(targetCell))).toHaveAttribute('aria-label', before)
  await redoButton(page).click()
  await expect(cell(page, Number(targetCell))).toHaveAttribute('aria-label', after!)

  let marked = -1
  for (const index of COMMON_FREE_CELLS) {
    if ((await cell(page, index).getAttribute('aria-label'))?.includes('Empty')) { marked = index; break }
  }
  expect(marked).toBeGreaterThanOrEqual(0)
  await cell(page, marked).focus()
  await page.keyboard.press('2')
  await expect(cell(page, marked)).toHaveAttribute('aria-label', /Grass/)
  const key10 = 'daily-puzzles.tents-preview.v1.tents-preview-10'
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), key10)).not.toBeNull()

  const select = page.locator('#tents-preview-board')
  await select.selectOption('tents-preview-11')
  await expect(page).toHaveURL(/#\/preview\/tents\?board=tents-preview-11$/)
  await expect(page.locator('.puzzle-detail')).toContainText('Unranked qualified preview 2 of 3 · Board 11 of 12')
  await expect(cell(page, marked)).toHaveAttribute('aria-label', /Empty/)
  expect(await page.evaluate(() => localStorage.getItem('daily-puzzles.tents-preview.v1.tents-preview-11'))).toBeNull()
  expect(await page.evaluate((key) => localStorage.getItem(key), key10)).not.toBeNull()

  await select.selectOption('tents-preview-10')
  await expect(page).toHaveURL(/#\/preview\/tents\?board=tents-preview-10$/)
  await expect(cell(page, marked)).toHaveAttribute('aria-label', /Grass/)
  await page.reload()
  await expect(page.locator('.tents-board-shell')).toBeVisible()
  await dismissOnboarding(page)
  await expect(cell(page, marked)).toHaveAttribute('aria-label', /Grass/)
  await expect(undoButton(page)).toBeDisabled()

  let second = -1
  for (const index of COMMON_FREE_CELLS) {
    if (index !== marked && (await cell(page, index).getAttribute('aria-label'))?.includes('Empty')) { second = index; break }
  }
  expect(second).toBeGreaterThanOrEqual(0)
  await cell(page, second).focus()
  await page.keyboard.press('1')
  await expect(cell(page, second)).toHaveAttribute('aria-label', /Tent/)
  await undoButton(page).click()
  await expect(cell(page, second)).toHaveAttribute('aria-label', /Empty/)
  await expect(cell(page, marked)).toHaveAttribute('aria-label', /Grass/)

  await expectNoScoreOrDailyTraffic(page, requests)
})

test('touch taps place and clear marks with working Undo and Redo', async ({ page, hasTouch }) => {
  test.skip(!hasTouch, 'touch project only')
  const requests = await loadTracks(page)
  await openPreview(page, 'tents-preview-12')
  await page.locator('.tents-picker label').filter({ hasText: /^Grass$/ }).tap()
  const first = cell(page, COMMON_FREE_CELLS[0])
  await first.tap()
  await expect(first).toHaveAttribute('aria-label', /Grass/)
  await first.tap()
  await expect(first).toHaveAttribute('aria-label', /Empty/)
  await first.tap()
  await expect(first).toHaveAttribute('aria-label', /Grass/)
  await undoButton(page).tap()
  await expect(first).toHaveAttribute('aria-label', /Empty/)
  await redoButton(page).tap()
  await expect(first).toHaveAttribute('aria-label', /Grass/)
  await page.locator('.tents-picker label').filter({ hasText: /^Tent$/ }).tap()
  const second = cell(page, COMMON_FREE_CELLS[1])
  await second.tap()
  await expect(second).toHaveAttribute('aria-label', /Tent/)
  await expectNoScoreOrDailyTraffic(page, requests)
})

test('82 public Hint/Apply actions solve every qualified preview', async ({ page, browserName, hasTouch }) => {
  test.skip(browserName !== 'chromium' || hasTouch, 'full walk on desktop Chromium; other projects cover interaction')
  test.setTimeout(180_000)
  const requests = await loadTracks(page)
  for (const { id, rank, board } of BOARDS) {
    await openPreview(page, id)
    await expect(page.locator('.puzzle-detail')).toHaveText(
      `Unranked qualified preview ${rank} of 3 · Board ${board} of 12 · 10×10`,
    )
    for (let step = 0; step < 82; step++) {
      await hintButton(page).click()
      await expect(hintPanel(page)).toBeVisible()
      const target = page.locator('[data-hint="target"]')
      await expect(target).toHaveCount(1)
      const index = Number(await target.getAttribute('data-cell'))
      const before = markLabel(await target.getAttribute('aria-label'))
      await hintPanel(page).locator('.apply-hint').click()
      await expect(hintPanel(page)).toBeHidden()
      await expect(cell(page, index)).not.toHaveAttribute('aria-label', before)
    }
    await expect(page.locator('.trio-feedback')).toContainText('Solved in')
    await expect(hintButton(page)).toBeDisabled()
    await expect(page.locator('[data-hint="target"]')).toHaveCount(0)
    await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), `daily-puzzles.tents-preview.v1.${id}`)).toBeNull()
  }
  await expectNoScoreOrDailyTraffic(page, requests)
})

test('qualified previews never overflow at 320, 390 or desktop widths', async ({ page }) => {
  const requests = await loadTracks(page)
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: width === 320 ? 568 : width === 390 ? 844 : 900 })
    for (const { id } of BOARDS) {
      await openPreview(page, id)
      const layout = await page.evaluate(() => {
        const doc = document.documentElement
        const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
        const board = rect('.tents-board-shell')
        const toolbar = rect('.game-toolbar')
        const select = rect('#tents-preview-board')
        return {
          overflow: doc.scrollWidth - doc.clientWidth,
          clientWidth: doc.clientWidth,
          board: [board.left, board.right],
          toolbar: [toolbar.left, toolbar.right],
          select: [select.left, select.right],
        }
      })
      expect(layout.overflow, `${id} ${width}px overflow`).toBe(0)
      for (const [left, right] of [layout.board, layout.toolbar, layout.select]) {
        expect(left, `${id} ${width}px left`).toBeGreaterThanOrEqual(-0.5)
        expect(right, `${id} ${width}px right`).toBeLessThanOrEqual(layout.clientWidth + 0.5)
      }
    }
  }
  await expectNoScoreOrDailyTraffic(page, requests)
})
