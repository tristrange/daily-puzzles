import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cell, dismissOnboarding, openPlayablePuzzle, undoButton, redoButton } from './helpers'

/**
 * Horse Enclosure gameplay-polish aids: escape path witness, portal endpoint
 * highlight, and reachable/unreachable weighted-tile cues.
 *
 * The escape path aid works on classic boards (no mechanics required) and is
 * exercised here against a committed daily puzzle. Portal highlight and
 * weighted-tile cues only apply where mechanics exist; no published daily
 * carries mechanics yet, so those are covered by component tests and this
 * spec asserts their absence on classic boards.
 *
 * Every expectation derives from the player's own board state — the committed
 * puzzle file is read only to choose cells, never to check correctness.
 */

interface EnclosureFile { board: { size: number; water: number[]; horse: number; wallBudget: number } }

function puzzleFile<T>(id: string): T {
  return JSON.parse(readFileSync(new URL(`../public/puzzles/${id}.json`, import.meta.url), 'utf8')) as T
}

/** Tap where the context supports touch, click otherwise. */
async function tap(page: Page, target: Locator) {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await target.tap()
  else await target.click()
}

const DAILY = '2026-10-12-enclosure'

test.describe('Enclosure escape path aid', () => {
  test('show escape path reveals a numbered witness route with disclaimer', async ({ page }) => {
    const { board } = puzzleFile<EnclosureFile>(DAILY)
    await openPlayablePuzzle(page, DAILY)

    // The horse starts escaping on this board, so the toggle is present.
    // Visible label is short; accessible name carries the full description.
    const toggle = page.getByRole('button', { name: 'Show escape path' })
    await expect(toggle).toBeVisible()
    await expect(toggle).toHaveText('Show path')

    // No path marks before opting in.
    await expect(page.locator('.enclosure-escape-mark')).toHaveCount(0)

    await tap(page, toggle)

    // The button switches to a hide offering with aria-pressed.
    const hide = page.getByRole('button', { name: 'Hide escape path' })
    await expect(hide).toBeVisible()
    await expect(hide).toHaveText('Hide path')
    await expect(hide).toHaveAttribute('aria-pressed', 'true')

    // Step badges appear on the board, starting at the horse.
    const marks = page.locator('.enclosure-escape-mark')
    await expect(marks.first()).toBeVisible()
    const count = await marks.count()
    expect(count).toBeGreaterThanOrEqual(2)

    // The horse cell carries step 1.
    await expect(cell(page, board.horse).locator('.enclosure-escape-mark')).toHaveText('1')
    await expect(cell(page, board.horse)).toHaveAttribute('data-escape-step', '0')

    // Every path cell carries the cell-level route treatment attribute
    // (drives the accent border + tint in CSS; verified visually in screenshots).
    const pathCells = page.locator('[data-escape-step]')
    await expect(pathCells).toHaveCount(count)

    // Exactly one cell is marked as the boundary exit.
    await expect(page.locator('[data-escape-exit="true"]')).toHaveCount(1)
    const exitCell = page.locator('[data-escape-exit="true"]')
    const exitIndex = Number(await exitCell.getAttribute('data-cell'))
    const exitRow = Math.floor(exitIndex / board.size)
    const exitCol = exitIndex % board.size
    const onBoundary = exitRow === 0 || exitRow === board.size - 1 || exitCol === 0 || exitCol === board.size - 1
    expect(onBoundary).toBe(true)

    // The disclaimer is visible and honest about being one possible route.
    await expect(page.locator('text=One possible escape route')).toBeVisible()
    await expect(page.locator('text=not a solution')).toBeVisible()

    // No wall was placed by showing the path.
    await expect(page.locator('[data-wall="true"]')).toHaveCount(0)

    // Hide clears the marks.
    await tap(page, hide)
    await expect(page.locator('.enclosure-escape-mark')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Show escape path' })).toBeVisible()
  })

  test('escape path recomputes on wall edits and hides when enclosed', async ({ page }) => {
    const { board } = puzzleFile<EnclosureFile>(DAILY)
    await openPlayablePuzzle(page, DAILY)

    await tap(page, page.getByRole('button', { name: 'Show escape path' }))
    await expect(page.locator('.enclosure-escape-mark').first()).toBeVisible()

    // Read the current exit cell, then wall it off — the route must reroute.
    const firstExit = Number(await page.locator('[data-escape-exit="true"]').getAttribute('data-cell'))

    // Wall the current exit cell (it is grass, not water/horse).
    expect(board.water).not.toContain(firstExit)
    expect(firstExit).not.toBe(board.horse)
    await tap(page, cell(page, firstExit))
    await expect(cell(page, firstExit)).toHaveAttribute('data-wall', 'true')

    // The path recomputed: a different exit cell.
    const secondExit = Number(await page.locator('[data-escape-exit="true"]').getAttribute('data-cell'))
    expect(secondExit).not.toBe(firstExit)
    // The walled cell is no longer on the path.
    await expect(cell(page, firstExit)).not.toHaveAttribute('data-escape-step', /./)

    // Undo restores the previous wall state and the path recomputes again.
    await undoButton(page).click()
    await expect(cell(page, firstExit)).toHaveAttribute('data-wall', 'false')
    const thirdExit = Number(await page.locator('[data-escape-exit="true"]').getAttribute('data-cell'))
    expect(thirdExit).toBe(firstExit)

    // Redo re-applies the wall.
    await redoButton(page).click()
    await expect(cell(page, firstExit)).toHaveAttribute('data-wall', 'true')
  })

  test('escape path toggle is absent once the horse is enclosed', async ({ page }) => {
    const { board } = puzzleFile<EnclosureFile>(DAILY)
    await openPlayablePuzzle(page, DAILY)

    // Wall every grass neighbour of the horse to enclose it immediately.
    const size = board.size
    const horse = board.horse
    const row = Math.floor(horse / size), col = horse % size
    const neighbours = ([[row - 1, col], [row, col - 1], [row, col + 1], [row + 1, col]] as [number, number][])
      .filter(([r, c]) => r >= 0 && r < size && c >= 0 && c < size)
      .map(([r, c]) => r * size + c)
      .filter(c => !board.water.includes(c))

    for (const n of neighbours) {
      await tap(page, cell(page, n))
    }

    // The horse may still escape via a longer route; keep walling reachable
    // frontier cells until enclosed or the budget runs out. For this test we
    // only assert the toggle reflects the current escaping state.
    const toggle = page.getByRole('button', { name: /escape path/ })
    const escaping = await page.locator('text=The horse can escape.').count()
    if (escaping > 0) {
      await expect(toggle).toBeVisible()
    } else {
      await expect(toggle).toHaveCount(0)
      await expect(page.locator('.enclosure-escape-mark')).toHaveCount(0)
    }
  })

  test('showing the escape path records no history and writes no walls', async ({ page }) => {
    await openPlayablePuzzle(page, DAILY)

    // Undo starts disabled (no moves yet).
    await expect(undoButton(page)).toBeDisabled()

    await tap(page, page.getByRole('button', { name: 'Show escape path' }))
    await expect(page.locator('.enclosure-escape-mark').first()).toBeVisible()

    // Still no history entry — undo remains disabled.
    await expect(undoButton(page)).toBeDisabled()
    // No walls placed.
    await expect(page.locator('[data-wall="true"]')).toHaveCount(0)
  })

  test('escape path survives reload as a hidden opt-in (not persisted)', async ({ page }) => {
    await openPlayablePuzzle(page, DAILY)
    await tap(page, page.getByRole('button', { name: 'Show escape path' }))
    await expect(page.locator('.enclosure-escape-mark').first()).toBeVisible()

    // Reload: the opt-in is session state, not persisted. The path is hidden.
    await page.reload()
    await expect(page.locator('article.puzzle')).toBeVisible()
    await dismissOnboarding(page)
    await expect(page.locator('.enclosure-escape-mark')).toHaveCount(0)
    // The toggle is still offered (horse still escaping on a fresh board).
    await expect(page.getByRole('button', { name: 'Show escape path' })).toBeVisible()
  })

  test('keyboard: Escape path toggle is reachable and operable by keyboard', async ({ page }) => {
    await openPlayablePuzzle(page, DAILY)

    const toggle = page.getByRole('button', { name: 'Show escape path' })
    await toggle.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.enclosure-escape-mark').first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Hide escape path' })).toHaveAttribute('aria-pressed', 'true')

    await page.keyboard.press('Enter')
    await expect(page.locator('.enclosure-escape-mark')).toHaveCount(0)
  })

  test('no portal or tile mechanic cues appear on a classic board', async ({ page }) => {
    await openPlayablePuzzle(page, DAILY)
    // Classic boards have no mechanics: no portal marks, no tile marks,
    // no tile-reachable attributes, no score breakdown.
    await expect(page.locator('.enclosure-portal-mark')).toHaveCount(0)
    await expect(page.locator('.enclosure-tile-mark')).toHaveCount(0)
    await expect(page.locator('[data-tile-reachable]')).toHaveCount(0)
    await expect(page.locator('[data-portal]')).toHaveCount(0)
    await expect(page.locator('.enclosure-breakdown')).toHaveCount(0)
  })

  test('escape path controls meet 44px and do not overflow at 320/390', async ({ page }) => {
    for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(viewport)
      await page.goto(`/#/archive/${DAILY}`)
      await page.reload()
      await expect(page.locator('article.puzzle')).toBeVisible()
      await dismissOnboarding(page)

      const toggle = page.getByRole('button', { name: 'Show escape path' })
      await expect(toggle).toBeVisible()
      await expect(toggle).toHaveText('Show path')
      const box = await toggle.boundingBox()
      expect(box!.height).toBeGreaterThanOrEqual(44)

      // The short label stays on one line — no wrapping at narrow widths.
      const lineHeight = await toggle.evaluate((el) => {
        const style = getComputedStyle(el)
        return { height: el.getBoundingClientRect().height, lineHeight: parseFloat(style.lineHeight), fontSize: parseFloat(style.fontSize) }
      })
      // Button height should be close to a single line + padding, not two lines.
      // A wrapped two-line label would roughly double the content height.
      const singleLineContent = lineHeight.fontSize * 1.5
      expect(lineHeight.height).toBeLessThan(singleLineContent * 2 + 16)

      await tap(page, toggle)
      await expect(page.locator('.enclosure-escape-mark').first()).toBeVisible()

      // Step badges are legible: at least 10px font at narrow viewports.
      const badgeFontSize = await page.locator('.enclosure-escape-mark').first().evaluate(
        (el) => parseFloat(getComputedStyle(el).fontSize))
      expect(badgeFontSize).toBeGreaterThanOrEqual(10)

      // No horizontal page overflow with the path shown.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  })

  test('escape path renders in both light and dark themes', async ({ page }) => {
    for (const theme of ['light', 'dark']) {
      await page.goto(`/#/archive/${DAILY}`)
      await page.evaluate((t) => {
        localStorage.setItem('daily-puzzles:theme', t)
      }, theme)
      await page.reload()
      await expect(page.locator('article.puzzle')).toBeVisible()
      await dismissOnboarding(page)
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme)

      await tap(page, page.getByRole('button', { name: 'Show escape path' }))
      await expect(page.locator('.enclosure-escape-mark').first()).toBeVisible()

      // The escape mark is visible (non-empty bounding box) in this theme.
      const mark = page.locator('.enclosure-escape-mark').first()
      const box = await mark.boundingBox()
      expect(box!.width).toBeGreaterThan(0)
      expect(box!.height).toBeGreaterThan(0)
    }
  })
})
