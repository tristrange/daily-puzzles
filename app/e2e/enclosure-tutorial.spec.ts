import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cell, dismissOnboarding, resetBoard } from './helpers'

/**
 * Enclosure first-run walkthrough and ranked-vs-best comparison regression.
 *
 * Covers the interactive first-run walkthrough (which replaced the static
 * classic + weighted onboarding examples):
 * - The onboarding panel opens the EnclosureWalkthrough on the classic
 *   practice board, with the live board inert behind it.
 * - The weighted stage renders cherries, the bee and the portal, and the
 *   wall-the-exit rehearsal shows the exact score arithmetic through the real
 *   engine (5 area + 5 cherry − 3 bee = 7).
 * - On narrow viewports the Skip walkthrough button stays reachable and the
 *   walkthrough never overflows horizontally.
 * - The classic preview route still renders without mechanics.
 * - The ranking status line distinguishes the ranked first result from the
 *   personal best, shows both when they differ, and persists across reload.
 *
 * Signed (negative) score semantics are verified by
 * EnclosureStageWeightedDaily.test.tsx at the component level; this spec
 * exercises the comparison UI end-to-end on a published classic board.
 * The walkthrough's full step/rehearsal matrix lives in
 * word-enclosure-walkthrough.spec.ts.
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

test.describe('Enclosure first-run walkthrough', () => {
  test('opens the interactive walkthrough on the classic practice board', async ({ page }) => {
    await page.goto(`/#/archive/${DAILY}`)
    await expect(page.locator('.onboarding-panel')).toBeVisible()

    const walkthrough = page.locator('.enclosure-walkthrough')
    await expect(walkthrough).toBeVisible()
    await expect(walkthrough.locator('.walkthrough-progress')).toContainText('Step 1 of 10')
    await expect(walkthrough.locator('.walkthrough-title')).toContainText('Meet the board')

    // The practice board reuses the live visual language: horse artwork,
    // water marks and the walls-left budget readout.
    await expect(walkthrough.locator('.enclosure-horse')).toBeVisible()
    await expect(walkthrough.locator('.enclosure-water-mark')).not.toHaveCount(0)
    await expect(walkthrough.locator('.enclosure-scores')).toContainText('Walls left')
    // No walls yet: the real engine reports the escape.
    await expect(walkthrough.locator('.enclosure-status[aria-live]')).toContainText('The horse can escape')

    // The static examples are gone; the walkthrough replaced them.
    await expect(page.locator('.onboarding-example-grid')).toHaveCount(0)
    await expect(page.locator('.onboarding-extra-example')).toHaveCount(0)

    // The live board behind the dialog is inert and untouched.
    const liveInert = await page.evaluate(() => {
      const cell = document.querySelector('.enclosure-board [data-cell]')
      return cell?.closest('[inert]') !== null
    })
    expect(liveInert).toBe(true)
    await expect(page.locator('.enclosure-walkthrough [data-cell]')).toHaveCount(0)
  })

  test('stages the weighted arithmetic through the wall-the-exit rehearsal', async ({ page }) => {
    await page.goto(`/#/archive/${DAILY}`)
    const walkthrough = page.locator('.enclosure-walkthrough')
    await expect(walkthrough).toBeVisible()

    // Classic steps render no tiles, portals or breakdown.
    await expect(walkthrough.locator('.enclosure-tile-mark')).toHaveCount(0)
    await expect(walkthrough.locator('.enclosure-breakdown')).toHaveCount(0)

    // Walk to the weighted stage: cherry +5, bee −3 and portal A/B render.
    for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(walkthrough.locator('.walkthrough-title')).toContainText('Special boards')
    await expect(walkthrough.locator('.enclosure-tile-mark')).not.toHaveCount(0)
    await expect(walkthrough.locator('.enclosure-portal-mark')).toHaveCount(2)

    // Wall-the-exit rehearsal: tap cell 19 and the real engine scores
    // 5 area + 5 cherry − 3 bee = 7, shown in the live-style breakdown.
    for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Next step' }).click()
    await expect(walkthrough.locator('.walkthrough-title')).toContainText('Wall the exit')
    await walkthrough.locator('[data-wt-cell="19"]').click()
    await expect(walkthrough.locator('.enclosure-status[aria-live]')).toContainText('Enclosed! Score: 7')
    const breakdown = walkthrough.locator('.enclosure-breakdown')
    await expect(breakdown).toContainText('Area 5')
    await expect(breakdown).toContainText('Bonus +5')
    await expect(breakdown).toContainText('Penalty -3')
    await expect(walkthrough.locator('.walkthrough-rehearse-success')).toContainText('5 area + 5 cherry − 3 bee')
  })

  test('mobile 320px: Skip walkthrough reachable, no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.goto(`/#/archive/${DAILY}`)
    await expect(page.locator('.onboarding-panel')).toBeVisible()

    const skip = page.getByRole('button', { name: 'Skip walkthrough' })
    await expect(skip).toBeVisible()
    const box = await skip.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)

    // The walkthrough scrolls into view without horizontal overflow.
    const walkthrough = page.locator('.enclosure-walkthrough')
    await expect(walkthrough).toBeAttached()
    await walkthrough.scrollIntoViewIfNeeded()
    await expect(walkthrough).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    await tap(page, skip)
    await expect(page.locator('.onboarding-panel')).toBeHidden()
    await expect(page.locator('.enclosure-board')).toBeVisible()
  })

  test('mobile 390px: Skip walkthrough reachable, no horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(`/#/archive/${DAILY}`)
    await expect(page.locator('.onboarding-panel')).toBeVisible()

    const skip = page.getByRole('button', { name: 'Skip walkthrough' })
    await expect(skip).toBeVisible()
    const box = await skip.boundingBox()
    expect(box!.height).toBeGreaterThanOrEqual(44)

    const walkthrough = page.locator('.enclosure-walkthrough')
    await expect(walkthrough).toBeAttached()
    await walkthrough.scrollIntoViewIfNeeded()
    await expect(walkthrough).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    await tap(page, skip)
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
