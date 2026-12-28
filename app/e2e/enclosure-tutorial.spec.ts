import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cell, dismissOnboarding, resetBoard } from './helpers'

/**
 * Enclosure first-run tutorial and ranked-vs-best comparison regression.
 *
 * Covers the new behavior from the v4 weighted tutorial change:
 * - The onboarding panel shows both the classic example and the "Special
 *   boards" weighted example with exact cherry/bee/portal arithmetic.
 * - On narrow viewports the Start playing button stays reachable and the
 *   extra example scrolls into view without horizontal overflow.
 * - The classic preview route still renders without mechanics.
 * - The ranking status line distinguishes the ranked first result from the
 *   personal best, shows both when they differ, and persists across reload.
 *
 * Signed (negative) score semantics are verified by
 * EnclosureStageWeightedDaily.test.tsx at the component level; this spec
 * exercises the comparison UI end-to-end on a published classic board.
 */

const DAILY = '2026-10-12-enclosure'

interface EnclosureFile {
  board: { size: number; water: number[]; horse: number; wallBudget: number; optimalScore: number }
}

interface EnclosureSolutionFile {
  walls: number[]
}

function puzzleFile(id: string): EnclosureFile {
  return JSON.parse(readFileSync(new URL(`../public/puzzles/${id}.json`, import.meta.url), 'utf8')) as EnclosureFile
}

function solutionFile(id: string): EnclosureSolutionFile {
  return JSON.parse(readFileSync(new URL(`../public/solutions/enclosure/${id}.json`, import.meta.url), 'utf8')) as EnclosureSolutionFile
}

/** Tap where the context supports touch, click otherwise. */
async function tap(page: Page, target: ReturnType<Page['locator']>) {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await target.tap()
  else await target.click()
}

test.describe('Enclosure first-run tutorial', () => {
  test('shows both classic and weighted examples with exact arithmetic', async ({ page }) => {
    await page.goto(`/#/archive/${DAILY}`)
    await expect(page.locator('.onboarding-panel')).toBeVisible()

    // Classic example: structured enclosure grid with horse and walls.
    const classicExample = page.locator('.onboarding-example').first()
    await expect(classicExample.locator('.enclosure-onboarding-grid')).toBeVisible()
    await expect(classicExample.locator('.enclosure-onboarding-horse')).toBeVisible()
    expect(await classicExample.locator('.enclosure-onboarding-wall').count()).toBeGreaterThan(0)

    // Extra example section with its progressive-disclosure label.
    const extra = page.locator('.onboarding-extra-example')
    await expect(extra).toBeVisible()
    await expect(extra.locator('.onboarding-heading')).toContainText('Special boards')

    // Weighted example: cherry +5, bee −3, portal A and B all render.
    const bonus = extra.locator('.enclosure-onboarding-bonus')
    await expect(bonus).toBeVisible()
    await expect(bonus).toContainText('+5')
    const penalty = extra.locator('.enclosure-onboarding-penalty')
    await expect(penalty).toBeVisible()
    await expect(penalty).toContainText('-3')
    await expect(extra.locator('.enclosure-onboarding-portal-a')).toBeVisible()
    await expect(extra.locator('.enclosure-onboarding-portal-b')).toBeVisible()

    // Caption states the exact score arithmetic: 5 area + 5 cherry − 3 bee = 7.
    const caption = extra.locator('figcaption')
    await expect(caption).toContainText('5 area + 5 cherry')
    await expect(caption).toContainText('3 bee = 7')
  })

  test('mobile 320px: Start playing reachable, extra example scrolls into view', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto(`/#/archive/${DAILY}`)
    await expect(page.locator('.onboarding-panel')).toBeVisible()

    const start = page.getByRole('button', { name: 'Start playing' })
    await expect(start).toBeVisible()
    const box = await start.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)

    const extra = page.locator('.onboarding-extra-example')
    await expect(extra).toBeAttached()
    await extra.scrollIntoViewIfNeeded()
    await expect(extra).toBeVisible()

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    await tap(page, start)
    await expect(page.locator('.onboarding-panel')).toBeHidden()
    await expect(page.locator('.enclosure-board')).toBeVisible()
  })

  test('mobile 390px: Start playing reachable, extra example scrolls into view', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/#/archive/${DAILY}`)
    await expect(page.locator('.onboarding-panel')).toBeVisible()

    const start = page.getByRole('button', { name: 'Start playing' })
    await expect(start).toBeVisible()
    const box = await start.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)

    const extra = page.locator('.onboarding-extra-example')
    await expect(extra).toBeAttached()
    await extra.scrollIntoViewIfNeeded()
    await expect(extra).toBeVisible()

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    await tap(page, start)
    await expect(page.locator('.onboarding-panel')).toBeHidden()
    await expect(page.locator('.enclosure-board')).toBeVisible()
  })
})

test.describe('Enclosure classic preview', () => {
  test('preview board renders without mechanics', async ({ page }) => {
    await page.goto('/#/preview/enclosure')
    await expect(page.locator('article.puzzle')).toBeVisible()
    await dismissOnboarding(page)

    await expect(page.locator('.enclosure-board')).toBeVisible()
    await expect(page.locator('.enclosure-tile-mark')).toHaveCount(0)
    await expect(page.locator('.enclosure-portal-mark')).toHaveCount(0)
    await expect(page.locator('.enclosure-breakdown')).toHaveCount(0)
  })
})

test.describe('Enclosure ranked first vs personal best comparison', () => {
  test('shows both values when they differ and persists across reload', async ({ page }) => {
    const { board } = puzzleFile(DAILY)
    const { walls: optimalWalls } = solutionFile(DAILY)
    const size = board.size
    const horse = board.horse
    // The ranking status line is the .enclosure-status paragraph that carries
    // the ranked/best comparison text (other status lines report score, save
    // state, and optimal-solution availability).
    const rankingStatus = page.locator('.enclosure-status', { hasText: 'Ranked:' })

    await page.goto(`/#/archive/${DAILY}`)
    await expect(page.locator('article.puzzle')).toBeVisible()
    await dismissOnboarding(page)

    // First submission: wall all four orthogonal neighbours of the horse.
    // The horse can only reach itself, scoring 1.
    const row = Math.floor(horse / size), col = horse % size
    const neighbours = ([[row - 1, col], [row, col - 1], [row, col + 1], [row + 1, col]] as [number, number][])
      .filter(([r, c]) => r >= 0 && r < size && c >= 0 && c < size)
      .map(([r, c]) => r * size + c)
      .filter(c => !board.water.includes(c) && c !== horse)

    for (const n of neighbours) {
      await tap(page, cell(page, n))
    }
    await expect(page.locator('.enclosure-status[aria-live]')).toContainText('Enclosed! Score: 1')

    await page.getByRole('button', { name: 'Submit enclosure' }).click()
    // First submission: ranked and best are equal, so only the ranked score shows.
    // The save is async; wait for the ranking line to update.
    await expect(rankingStatus).toContainText('Ranked: first 1.')

    // Improve to the certified optimal layout via Reset + optimal walls.
    await resetBoard(page)
    for (const w of optimalWalls) {
      await tap(page, cell(page, w))
    }
    await expect(page.locator('.enclosure-status[aria-live]')).toContainText(`Enclosed! Score: ${board.optimalScore}`)

    await page.getByRole('button', { name: 'Save best score' }).click()
    // Now ranked (first = 1) and best (= optimal) differ: both are shown.
    await expect(rankingStatus).toContainText(`Ranked: first 1 · Best: ${board.optimalScore}.`)
    // Tie behavior is always explained.
    await expect(rankingStatus).toContainText('equal scores and times share rank')

    // Persistence: reload and the comparison message is still there.
    await page.reload()
    await expect(page.locator('article.puzzle')).toBeVisible()
    await dismissOnboarding(page)
    await expect(rankingStatus).toContainText(`Ranked: first 1 · Best: ${board.optimalScore}.`)
  })
})
