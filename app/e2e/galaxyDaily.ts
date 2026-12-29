import { expect, type BrowserContext, type Page } from '@playwright/test'
import { dismissOnboarding } from './helpers'

export const BASE = '/daily-puzzles'
export const DAILY_ID = '2026-09-26-galaxies'
export const PROGRESS_KEY = `daily-puzzles.galaxies.v1.${DAILY_ID}`
export const SOLUTION_PATH = `${BASE}/solutions/galaxies/${DAILY_ID}.json`

type SolutionAsset = {
  solution: number[]
  board: { size: number; centres: number[][] }
}

export async function isolateDaily(context: BrowserContext, baseURL: string) {
  const origin = new URL(baseURL).origin
  const isLocalFixture = (raw: string) => {
    const url = new URL(raw)
    return url.origin === origin && url.pathname.startsWith(`${BASE}/`)
  }
  await context.route('**/*', route =>
    isLocalFixture(route.request().url()) ? route.continue() : route.abort('blockedbyclient'))
  await context.routeWebSocket('**/*', async socket => {
    if (isLocalFixture(socket.url())) socket.connectToServer()
    else await socket.close({ code: 1008, reason: 'External network blocked by fixture test' })
  })
}

export async function expectDailyReady(page: Page): Promise<void> {
  await expect(page.locator('article.puzzle')).toBeVisible()
  await expect(page.locator('.galaxy-board:not(.galaxy-walkthrough-board)')).toBeVisible()
  await dismissOnboarding(page)
}

export async function openDaily(page: Page, id = DAILY_ID): Promise<void> {
  await page.goto(`#/archive/${id}`)
  await expectDailyReady(page)
}

export async function solutionWalls(page: Page): Promise<string[]> {
  const response = await page.request.get(SOLUTION_PATH)
  expect(response.ok()).toBe(true)
  const asset = await response.json() as SolutionAsset
  const { size, solution } = { size: asset.board.size, solution: asset.solution }
  const walls: string[] = []
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const cell = row * size + column
      if (column + 1 < size && solution[cell] !== solution[cell + 1]) walls.push(`${cell}:${cell + 1}`)
      if (row + 1 < size && solution[cell] !== solution[cell + size]) walls.push(`${cell}:${cell + size}`)
    }
  }
  return walls
}

export async function drawWalls(page: Page, walls: readonly string[]): Promise<void> {
  for (const wall of walls) await page.locator(`[data-galaxy-edge="${wall}"]`).click()
}
