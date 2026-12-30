import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
const terrain = JSON.parse(readFileSync(new URL('../../conformance/enclosure-cases/v5-playtest.json', import.meta.url), 'utf8')) as typeof import('../../conformance/enclosure-cases/v5-playtest.json')

test.use({
  serviceWorkers: 'block',
  viewport: async ({ browserName, viewport }, provide) => provide(browserName === 'webkit' ? { width: 390, height: 844 } : viewport),
  isMobile: async ({ browserName, isMobile }, provide) => provide(browserName === 'webkit' || isMobile),
  hasTouch: async ({ browserName, hasTouch }, provide) => provide(browserName === 'webkit' || hasTouch),
})

test('fixed terrain previews use the published app without a daily submission', async ({ page, hasTouch }) => {
  const board = terrain.boards[0]!
  const blocked: string[] = []
  await page.route(/\/solutions\/|\/rest\/v1\/|\.supabase\.co\//, route => {
    blocked.push(route.request().url())
    return route.abort()
  })
  await page.goto('/#/preview/enclosure/terrain?board=' + board.key)
  await expect(page.getByRole('heading', { name: 'Horse Enclosure v5' })).toBeVisible()
  await expect(page.getByText('Experimental · Unranked playtest')).toBeVisible()
  const picker = page.getByRole('combobox', { name: 'Board' })
  await expect(picker).toHaveValue(board.key)
  await expect(page.locator('[data-tile="bonus"]')).toHaveCount(2)
  await expect(page.locator('[data-tile="penalty"]')).toHaveCount(2)
  const snapshot = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)
    .filter(([k]) => k === 'daily-puzzles:stats' || k.startsWith('daily-puzzles:leaderboard:'))))
  const before = await snapshot()
  const portal = page.locator('[data-portal="a"]')
  if (hasTouch) await portal.tap(); else await portal.click()
  await expect(page.locator('[data-portal="b"]')).toHaveAttribute('data-portal-linked', 'true')
  for (const cell of board.solution.walls) {
    const target = page.locator(`[data-cell="${cell}"]`)
    if (hasTouch) await target.tap(); else await target.click()
  }
  await expect(page.getByText(`Enclosed! Score: ${board.optimalScore} points`)).toBeVisible()
  await page.getByRole('button', { name: 'Save best score' }).click()
  await page.getByRole('button', { name: 'Show optimal solution' }).click()
  await expect(page.locator('[data-readonly="true"]')).toBeVisible()
  await page.getByRole('button', { name: 'Hide optimal solution' }).click()
  await expect(page.getByText(`Best score: ${board.optimalScore}`)).toBeVisible()
  await picker.selectOption(terrain.boards[1]!.key)
  await expect(page.locator('[data-wall="true"]')).toHaveCount(0)
  await picker.selectOption(board.key)
  await expect(page.locator('[data-wall="true"]')).toHaveCount(board.solution.walls.length)
  await page.reload()
  await expect(page.locator('[data-wall="true"]')).toHaveCount(board.solution.walls.length)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(await snapshot()).toEqual(before)
  expect(blocked).toEqual([])
})
