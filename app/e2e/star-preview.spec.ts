import { expect, test, type Locator } from '@playwright/test'
import { cell, checkButton, hintButton, hintPanel, redoButton, resetButton, undoButton } from './helpers'

test.use({ serviceWorkers: 'block' })

const path = '/#/preview/star-battle'
const prefix = 'daily-puzzles.star-preview.v1.'

test('Rules opens the unranked board with live, actionable quotas and isolated progress', async ({ page, hasTouch }) => {
  if (hasTouch) await page.setViewportSize({ width: 375, height: 667 })
  const press = (target: Locator) => hasTouch ? target.tap() : target.click()
  await page.goto('/#/how-to-play#star-battle')
  await press(page.getByRole('link', { name: /Try three 10×10 Star Battle/ }))
  await expect(page).toHaveURL(new RegExp(path + '$'))
  await expect(page.getByRole('heading', { name: 'Star Battle' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  await expect(page.locator('.quota-rows .quota-counter')).toHaveCount(10)
  await expect(page.locator('.quota-cols .quota-counter')).toHaveCount(10)
  await expect(page.locator('.capacity')).toHaveText(Array(10).fill('0/2'))
  const picker = page.getByRole('combobox', { name: 'Choose a board' })
  await expect(picker).toHaveValue('star-preview-v1-1')
  const board = page.locator('.marks-board')
  const first = cell(page, 0)
  for (const index of [0, 2, 20]) {
    await press(cell(page, index))
    await press(cell(page, index))
    await expect(cell(page, index)).toHaveAttribute('aria-label', /, star,/)
  }
  if (process.env['STAR_PREVIEW_SCREENSHOTS'] && hasTouch) {
    await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: '../docs/screenshots/star-battle/challenge-phone.png', fullPage: true, scale: 'css' })
  }
  await expect(first.locator('.capacity')).toHaveText('2/2')
  if (hasTouch) await page.setViewportSize({ width: 320, height: 568 })
  const geometry = await board.evaluate(el => {
    const rects = (selector: string) => [...el.querySelectorAll(selector)].map(node => node.getBoundingClientRect())
    const cells = rects('[data-cell]')
    return {
      fits: document.documentElement.scrollWidth <= innerWidth,
      pitch: cells[0]!.width,
      aligned: rects('.quota-cols .quota-counter').every((r, i) => Math.abs(r.x - cells[i]!.x) < 1)
        && rects('.quota-rows .quota-counter').every((r, i) => Math.abs(r.y - cells[i * 10]!.y) < 1),
    }
  })
  expect(geometry.fits && geometry.aligned).toBe(true)
  expect(geometry.pitch).toBeGreaterThanOrEqual(24)
  const marked = board.locator('[aria-label*=", marked,"]')
  for (const [label, count] of [['Row 1', 8], ['Column 1', 8], ['Region 5', 10]] as const) {
    const action = page.getByRole('button', { name: `${label}: 2 of 2 stars placed, quota met, mark remaining empty cells` })
    await press(action)
    await expect(marked).toHaveCount(count)
    await expect(action).toHaveCount(0)
    await press(undoButton(page))
    await expect(marked).toHaveCount(0)
    await press(redoButton(page))
    await expect(marked).toHaveCount(count)
    await press(undoButton(page))
  }
  await press(checkButton(page))
  await expect(page.locator('.game-check-result')).toContainText('disagrees')
  await picker.selectOption('star-preview-v1-2')
  await expect(first).toHaveAttribute('aria-label', /, empty,/)
  await press(hintButton(page))
  await press(page.getByRole('button', { name: 'Apply move' }))
  await picker.selectOption('star-preview-v1-1')
  await page.reload()
  await expect(first).toHaveAttribute('aria-label', /, star,/)
  await expect(undoButton(page)).toBeDisabled()
  await expect(redoButton(page)).toBeDisabled()
  page.once('dialog', dialog => dialog.accept())
  await press(resetButton(page))
  await expect(first).toHaveAttribute('aria-label', /, empty,/)
  await press(undoButton(page))
  await expect(first).toHaveAttribute('aria-label', /, star,/)
  await picker.selectOption('star-preview-v1-2')
  await expect(marked).toHaveCount(1)
  await expect(page.locator('.game-status')).toContainText('Hints used: 1')
  await expect(undoButton(page)).toBeDisabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

for (const [number, moves, step, target, reason] of [
  [1, 79, 26, 67, 'R7C1, R7C2 are all that remain and every pair touches'],
  [2, 69, 50, 60, 'Only R4C4 and R10C4 can fit'],
  [3, 70, 44, 45, 'With R7C5 and R8C9, row 8 needs 1 more star, but no cells remain'],
] as const) {
  test(`Star Battle challenge ${number} finishes with public Hint and Apply`, async ({ page, hasTouch }) => {
    test.setTimeout(90_000)
    const press = (button: Locator) => hasTouch ? button.tap() : button.click()
    const id = `star-preview-v1-${number}`
    const blocked: string[] = []
    await page.route(/\/solutions\/|\/rest\/v1\/|\.supabase\.co\//, route => {
      blocked.push(route.request().url())
      return route.abort()
    })
    if (number === 2 && !hasTouch) await page.setViewportSize({ width: 1280, height: 1080 })
    await page.goto(`${path}?board=${id}`)
    await expect(page.getByRole('combobox', { name: 'Choose a board' })).toHaveValue(id)
    const snapshot = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)
      .filter(([k]) => k === 'daily-puzzles:stats' || k.startsWith('daily-puzzles:leaderboard:') || k.includes('marks-progress'))))
    const before = await snapshot()
    const apply = page.getByRole('button', { name: 'Apply move' })
    for (let i = 1; i <= moves; i++) {
      await press(hintButton(page))
      if (i === step) {
        await expect(cell(page, target)).toHaveAttribute('data-hint', 'target')
        await expect(page.locator('[data-hint="support"]').first()).toBeVisible()
        await press(hintPanel(page).locator('summary'))
        await expect(hintPanel(page).locator('.hint-supporting ol')).toContainText(reason)
        if (number === 2 && !hasTouch) {
          // The expanded proof and Apply should fit beside the board on a tall desktop.
          const panel = await hintPanel(page).boundingBox()
          const grid = await page.locator('.quota-frame').boundingBox()
          expect(panel!.x).toBeGreaterThanOrEqual(grid!.x + grid!.width)
          await expect(apply).toBeInViewport({ ratio: 1 })
        }
        if (process.env['STAR_PREVIEW_SCREENSHOTS'] && number === 2 && test.info().project.name === 'chromium') {
          await page.screenshot({ path: '../docs/screenshots/star-battle/challenge-proof.png', fullPage: true, scale: 'css' })
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
      }
      await press(apply)
      if (i === step) {
        const label = number === 3 ? /, marked,/ : /, star,/
        await expect(cell(page, target)).toHaveAttribute('aria-label', label)
        await press(undoButton(page))
        await expect(cell(page, target)).toHaveAttribute('aria-label', /, empty,/)
        await press(redoButton(page))
        await page.reload()
        await expect(cell(page, target)).toHaveAttribute('aria-label', label)
        await expect(page.locator('.game-status')).toContainText(`Hints used: ${step}`)
        await expect(undoButton(page)).toBeDisabled()
      }
    }
    await expect(page.locator('.marks-game .status')).toContainText('Preview solved')
    await expect(page.locator('.capacity')).toHaveText(Array(10).fill('2/2'))
    await expect(page.locator('.quota-counter[data-state="met"]')).toHaveCount(20)
    expect(await page.evaluate(key => localStorage.getItem(key), prefix + id)).toBeNull()
    expect(await snapshot()).toEqual(before)
    expect(blocked).toEqual([])
  })
}
