import { expect, test, type Page } from '@playwright/test'
import sample from '../../conformance/word-paths/v4/2026-09-26-words.json' with { type: 'json' }
import stall from '../../conformance/word-paths/v4/stall.json' with { type: 'json' }
import { checkButton, hintButton, hintPanel, openPlayablePuzzle, undoButton } from './helpers'

// Never install the fixture in the archive or allow cached responses to bypass interception.
test.use({ serviceWorkers: 'block' })

async function openCandidate(page: Page, puzzle = sample) {
  const requests: string[] = []
  page.on('request', request => {
    if (request.url().includes('/solutions/')) requests.push(request.url())
  })
  await page.route(`**/puzzles/${sample.id}.json*`, route => route.fulfill({ json: puzzle }))
  await openPlayablePuzzle(page, sample.id)
  await expect(checkButton(page)).toBeVisible()
  return requests
}

async function submitHint(page: Page, expected: string) {
  await hintButton(page).click()
  const panel = hintPanel(page)
  await expect(panel).toContainText('Explained hint')
  await panel.locator('.apply-hint').click()
  await expect(page.locator('.word-selection output')).toHaveText(expected)
  await page.getByRole('button', { name: 'Submit word' }).click()
}

test('Word Paths V4 counts, same-length removal, undo, reload and complete public walk', async ({ page }) => {
  const requests = await openCandidate(page)
  const fours = page.locator('.word-slots li:not(.filled)').filter({ hasText: '4 letters' })
  await expect(fours).toContainText('2 left')
  await submitHint(page, 'MAIL')
  await expect(fours).toContainText('1 left')
  await checkButton(page).click()
  await expect(page.locator('.word-feedback')).toContainText('allow a complete cover')
  await expect(page.locator('.game-status')).toContainText('Hints used: 1')
  await submitHint(page, 'VISIT')
  await expect(fours).toContainText('1 left')
  await submitHint(page, 'NICE')
  await expect(fours).toHaveCount(0)
  await page.reload()
  const nice = page.getByRole('button', { name: 'Remove NICE, 4 letters' })
  const mail = page.getByRole('button', { name: 'Remove MAIL, 4 letters' })
  await expect(mail).toBeVisible()
  await expect(page.locator('[data-cell="35"] small')).toHaveText('B')
  await expect(page.locator('[data-cell="3"] small')).toHaveText('C')
  await nice.click()
  await expect(mail).toBeVisible()
  await expect(nice).toHaveCount(0)
  await expect(fours).toContainText('1 left')
  await undoButton(page).click()
  await expect(nice).toBeVisible()
  await expect(fours).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const word of ['NEARBY', 'ARRIVE', 'SPOON', 'NATURE']) await submitHint(page, word)
  await expect(page.locator('.word-cell.accepted')).toHaveCount(36)
  await expect(page.locator('.word-selection output')).toHaveText('All letters used')
  expect(requests).toEqual([])
})

test('Word Paths V4 unique stall is free and does not offer a reveal', async ({ page }) => {
  const requests = await openCandidate(page, { ...sample, ...stall })
  await submitHint(page, 'SIGNAL')
  await hintButton(page).click()
  await expect(page.locator('.word-feedback')).toContainText('No explained hint')
  await expect(hintPanel(page)).toHaveCount(0)
  await expect(page.locator('.game-status')).toContainText('Hints used: 1')
  expect(requests).toEqual([])
})

test.describe('unranked Word Paths preview', () => {
  // Exercise the existing WebKit project with phone layout and touch support here only.
  test.use({
    viewport: async ({ browserName, viewport }, provide) => provide(browserName === 'webkit' ? { width: 390, height: 844 } : viewport),
    isMobile: async ({ browserName, isMobile }, provide) => provide(browserName === 'webkit' || isMobile),
    hasTouch: async ({ browserName, hasTouch }, provide) => provide(browserName === 'webkit' || hasTouch),
  })

  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 664 }]) {
    test(`preview cells fill a short ${viewport.width}px phone without horizontal overflow`, async ({ page }) => {
      await page.setViewportSize(viewport)
      await page.goto('/#/preview/word-paths?board=v4-pairs')
      const cell = page.getByRole('gridcell').first()
      await expect(cell).toBeVisible()
      const box = await cell.boundingBox()
      expect(box?.width).toBeGreaterThanOrEqual(44)
      expect(box?.height).toBeGreaterThanOrEqual(44)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    })
  }

  test('fast drag, repeated lengths, public overlap evidence and preview-only completion', async ({ page, hasTouch }) => {
    const requests: string[] = []
    await page.route(/\/solutions\/|\/rest\/v1\//, route => {
      requests.push(route.request().url())
      return route.abort()
    })
    await page.addInitScript(() => {
      const write = Storage.prototype.setItem
      Storage.prototype.setItem = function (key, value) {
        if (this === localStorage && (key === 'daily-puzzles:stats' || key.startsWith('daily-puzzles:leaderboard:')
          || (key.startsWith('daily-puzzles.word-progress.') && !key.startsWith('daily-puzzles.word-progress.preview.')))) {
          write.call(sessionStorage, 'unexpected-write', key)
        }
        write.call(this, key, value)
      }
    })
    await page.goto('/#/preview/word-paths?board=2')
    const picker = page.getByLabel('Choose a board')
    await expect(picker).toHaveValue('2')
    await picker.selectOption('v4-pairs')
    await expect(page).toHaveURL(/#\/preview\/word-paths\?board=v4-pairs$/)
    await expect(page.getByText('Experimental preview · Unranked')).toBeVisible()
    const grid = page.getByRole('grid', { name: 'Word Paths board' })
    await expect(grid.getByRole('gridcell')).toHaveCount(36)
    const sixes = page.locator('.word-slots li:not(.filled)').filter({ hasText: '6 letters' })
    await expect(sixes).toContainText('2 left')
    await grid.evaluate(board => board.scrollIntoView({ block: 'center' }))
    const start = await page.locator('[data-cell="35"]').boundingBox()
    const end = await page.locator('[data-cell="5"]').boundingBox()
    if (!start || !end) throw Error('Missing drag endpoints')
    // The 44px target is for touch, not the compact desktop board.
    if (hasTouch) expect(start.width).toBeGreaterThanOrEqual(44)
    const x = start.x + start.width / 2
    await page.mouse.move(x, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(x, end.y + end.height / 2, { steps: 1 })
    await page.mouse.up()
    const twelve = page.getByRole('button', { name: 'Remove TWELVE, 6 letters' })
    await expect(twelve).toBeVisible()
    await expect(sixes).toContainText('1 left')
    await submitHint(page, 'CLIMATE')
    await hintButton(page).click()
    await expect(hintPanel(page)).toContainText('“EXPEL”')
    await expect(hintPanel(page)).toContainText('misses r2c5 and overlaps those paths at r4c5, r4c5')
    await expect(grid.locator('[data-hint="target"]')).toHaveAttribute('data-cell', '9')
    await expect(grid.locator('[data-hint="support"]')).toHaveCount(6)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await hintPanel(page).locator('.apply-hint').click()
    await page.getByRole('button', { name: 'Submit word' }).click()
    await submitHint(page, 'BALLET')
    await expect(sixes).toHaveCount(0)
    await page.reload()
    await expect(twelve).toBeVisible()
    if (hasTouch) await twelve.tap()
    else await twelve.click()
    await expect(page.getByRole('button', { name: 'Remove BALLET, 6 letters' })).toBeVisible()
    await expect(sixes).toContainText('1 left')
    await undoButton(page).click()
    await expect(twelve).toBeVisible()
    await checkButton(page).click()
    await expect(page.locator('.word-feedback')).toContainText('allow a complete cover')
    await expect(page.locator('.game-status')).toContainText('Hints used: 3')
    await submitHint(page, 'THREE')
    await submitHint(page, 'SHARE')
    await expect(grid.locator('.accepted')).toHaveCount(36)
    await expect(page.locator('.solved-banner')).toBeVisible()
    await expect(page.locator('.leaderboard-panel')).toHaveCount(0)
    expect(await page.evaluate(() => sessionStorage.getItem('unexpected-write'))).toBeNull()
    expect(requests).toEqual([])
  })
})
