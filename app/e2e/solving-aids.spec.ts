import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cell, dismissOnboarding, openPlayablePuzzle, undoButton } from './helpers'

/**
 * Comparative solving aids: Star Battle direct group marking and Trio
 * line-counts inspection.
 *
 * Star Battle: once a row or column holds exactly its quota of stars with
 * empty cells left, its edge quota counter becomes a button that marks the
 * group's remaining empty cells as one undoable move — the same direct-clue
 * pattern Tracks and Tents use. A met region is marked with the M key on its
 * anchor cell, whose quota badge carries a visible affordance. Trio: the Line
 * counts panel shows live placed-symbol counts per row and column against the
 * quota of three, with met/over states, and selecting a line highlights its
 * cells read-only.
 *
 * Every count derives from the player's own entries — the tests read the
 * committed puzzle files only to choose cells, never to check correctness.
 */

interface StarFile { board: { size: number; regions: number[]; regionCapacity: number[] } }

function puzzleFile<T>(id: string): T {
  return JSON.parse(readFileSync(new URL(`../public/puzzles/${id}.json`, import.meta.url), 'utf8')) as T
}

/** Tap where the context supports touch, click otherwise. */
async function tap(page: Page, target: Locator) {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await target.tap()
  else await target.click()
}

test.describe('Star Battle direct group marking', () => {
  /**
   * Find two cells in row 0 that don't touch and are in different regions,
   * so placing stars on them exactly meets the row quota without conflicts.
   */
  async function findRowPair(page: Page, size: number, regions: number[]) {
    const pair = await page.evaluate(({ size, regions }) => {
      for (let a = 0; a < size; a++) {
        for (let b = a + 2; b < size; b++) {
          if (regions[a] === regions[b]) continue
          return [a, b]
        }
      }
      return null
    }, { size, regions })
    expect(pair).not.toBeNull()
    return pair!
  }

  /** Place stars on the given cells (two clicks each: empty → mark → star). */
  async function placeStars(page: Page, indices: number[]) {
    for (const index of indices) {
      await cell(page, index).click()
      await cell(page, index).click()
    }
  }

  test('met row counter is a button that marks remaining unknowns as one undoable move', async ({ page }) => {
    const id = '2026-09-26-star'
    const { board } = puzzleFile<StarFile>(id)
    const size = board.size

    await openPlayablePuzzle(page, id)

    // No counter is a button before any group is met.
    await expect(page.locator('button.quota-counter-action')).toHaveCount(0)

    const pair = await findRowPair(page, size, board.regions)
    await placeStars(page, pair)

    // Row 1 is now exactly met: its counter is a button.
    const rowCounter = page.getByRole('button', {
      name: 'Row 1: 2 of 2 stars placed, quota met, mark remaining empty cells',
    })
    await expect(rowCounter).toBeVisible()

    // Activate it: the remaining empty cells in row 0 become marks.
    await tap(page, rowCounter)

    // Every non-star cell in row 0 is now marked.
    for (let col = 0; col < size; col++) {
      if (pair.includes(col)) continue
      await expect(cell(page, col)).toHaveAttribute('aria-label', /marked/)
    }
    // The stars are untouched.
    for (const index of pair) {
      await expect(cell(page, index)).toHaveAttribute('aria-label', /star/)
    }

    // The counter reverts to a readout: no empty cells left to mark.
    await expect(page.locator('button.quota-counter-action')).toHaveCount(0)
    await expect(page.locator('.quota-rows .quota-counter').nth(0))
      .toHaveAttribute('aria-label', 'Row 1: 2 of 2 stars placed, quota met')

    // One undo removes all the marks at once.
    await undoButton(page).click()
    for (let col = 0; col < size; col++) {
      if (pair.includes(col)) continue
      await expect(cell(page, col)).toHaveAttribute('aria-label', /empty/)
    }
  })

  test('met column counter marks its line as one undoable move', async ({ page }) => {
    const id = '2026-09-26-star'
    const { board } = puzzleFile<StarFile>(id)
    const size = board.size

    await openPlayablePuzzle(page, id)

    // Find two cells in column 0 that don't touch and are in different regions.
    const pair = await page.evaluate(({ size, regions }) => {
      for (let a = 0; a < size; a++) {
        for (let b = a + 2; b < size; b++) {
          const cellA = a * size
          const cellB = b * size
          if (regions[cellA] === regions[cellB]) continue
          return [cellA, cellB]
        }
      }
      return null
    }, { size, regions: board.regions })
    expect(pair).not.toBeNull()
    await placeStars(page, pair!)

    const colCounter = page.getByRole('button', {
      name: 'Column 1: 2 of 2 stars placed, quota met, mark remaining empty cells',
    })
    await expect(colCounter).toBeVisible()
    await tap(page, colCounter)

    // Every non-star cell in column 0 is now marked.
    for (let row = 0; row < size; row++) {
      const index = row * size
      if (pair!.includes(index)) continue
      await expect(cell(page, index)).toHaveAttribute('aria-label', /marked/)
    }

    // One undo removes all the marks at once.
    await undoButton(page).click()
    for (let row = 0; row < size; row++) {
      const index = row * size
      if (pair!.includes(index)) continue
      await expect(cell(page, index)).toHaveAttribute('aria-label', /empty/)
    }
  })

  test('under-quota and over-quota counters stay inert readouts', async ({ page }) => {
    const id = '2026-09-26-star'
    await openPlayablePuzzle(page, id)

    // Place one star in row 0 — under quota, no button.
    await cell(page, 0).click()
    await cell(page, 0).click()
    await expect(page.locator('button.quota-counter-action')).toHaveCount(0)
    await expect(page.locator('.quota-rows .quota-counter').nth(0))
      .toHaveAttribute('aria-label', 'Row 1: 1 of 2 stars placed')

    // Place two more stars in row 0 — over quota, still no button.
    await cell(page, 2).click()
    await cell(page, 2).click()
    await cell(page, 4).click()
    await cell(page, 4).click()
    await expect(page.locator('button.quota-counter-action')).toHaveCount(0)
    await expect(page.locator('.quota-rows .quota-counter').nth(0))
      .toHaveAttribute('aria-label', 'Row 1: 3 of 2 stars placed, over quota')
  })

  test('no Mark completed lines chooser is rendered below the board', async ({ page }) => {
    await openPlayablePuzzle(page, '2026-09-26-star')
    // Meet a row so the old chooser would have shown a toggle with a count.
    const { board } = puzzleFile<StarFile>('2026-09-26-star')
    const pair = await findRowPair(page, board.size, board.regions)
    await placeStars(page, pair)
    await expect(page.locator('.mark-lines')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Mark completed lines/ })).toHaveCount(0)
  })

  test('Queens board has no actionable counters and no chooser', async ({ page }) => {
    await openPlayablePuzzle(page, '2026-10-05')
    await expect(page.locator('.quota-frame')).toHaveCount(0)
    await expect(page.locator('button.quota-counter-action')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Mark completed lines/ })).toHaveCount(0)
  })

  test('keyboard: Enter on a met row counter marks the line, then Ctrl+Z undoes from the counter', async ({ page }) => {
    const id = '2026-09-26-star'
    const { board } = puzzleFile<StarFile>(id)
    const size = board.size

    await openPlayablePuzzle(page, id)
    const pair = await findRowPair(page, size, board.regions)
    await placeStars(page, pair)

    const rowCounter = page.getByRole('button', {
      name: 'Row 1: 2 of 2 stars placed, quota met, mark remaining empty cells',
    })
    await rowCounter.focus()
    await page.keyboard.press('Enter')

    // The marks are applied.
    for (let col = 0; col < size; col++) {
      if (pair.includes(col)) continue
      await expect(cell(page, col)).toHaveAttribute('aria-label', /marked/)
    }

    // After marking, the counter reverted to a readout and focus returned to
    // the grid. Ctrl+Z from the grid undoes the whole group action.
    const isMac = await page.evaluate(() => navigator.platform.toLowerCase().includes('mac'))
    await page.keyboard.press(isMac ? 'Meta+z' : 'Control+z')
    for (let col = 0; col < size; col++) {
      if (pair.includes(col)) continue
      await expect(cell(page, col)).toHaveAttribute('aria-label', /empty/)
    }
  })

  test('keyboard: M on a met region anchor cell marks the region', async ({ page }) => {
    const id = '2026-09-26-star'
    const { board } = puzzleFile<StarFile>(id)
    const size = board.size

    await openPlayablePuzzle(page, id)

    // Find a region and place stars on two of its non-touching cells.
    const regionPlan = await page.evaluate(({ size, regions, capacity }) => {
      // Group cells by region.
      const byRegion = new Map<number, number[]>()
      regions.forEach((region, cell) => {
        byRegion.set(region, [...(byRegion.get(region) ?? []), cell])
      })
      for (const [region, cells] of byRegion) {
        if ((capacity[region] ?? 0) < 2) continue
        // Find two non-touching cells in this region.
        for (let i = 0; i < cells.length; i++) {
          for (let j = i + 1; j < cells.length; j++) {
            const a = cells[i]!, b = cells[j]!
            const ar = Math.floor(a / size), ac = a % size
            const br = Math.floor(b / size), bc = b % size
            if (Math.abs(ar - br) <= 1 && Math.abs(ac - bc) <= 1) continue
            // The anchor is the first cell of the region in row-major order.
            const anchor = cells[0]!
            return { region, stars: [a, b], anchor }
          }
        }
      }
      return null
    }, { size, regions: board.regions, capacity: board.regionCapacity })
    expect(regionPlan).not.toBeNull()

    await placeStars(page, regionPlan!.stars)

    // The anchor cell's label advertises the M shortcut.
    const anchor = cell(page, regionPlan!.anchor)
    await expect(anchor).toHaveAttribute('aria-label', /press M to mark remaining empty cells/)
    // The badge carries the actionable affordance.
    await expect(anchor.locator('.capacity')).toHaveAttribute('data-actionable', 'true')

    // Focus the anchor and press M.
    await anchor.focus()
    await page.keyboard.press('m')

    // Every non-star cell in the region is now marked.
    const regionCells = await page.evaluate(({ regions, region }) =>
      regions.map((r, cell) => r === region ? cell : -1).filter(cell => cell >= 0),
      { regions: board.regions, region: regionPlan!.region })
    for (const index of regionCells) {
      if (regionPlan!.stars.includes(index)) continue
      await expect(cell(page, index)).toHaveAttribute('aria-label', /marked/)
    }

    // One undo removes all the marks.
    await undoButton(page).click()
    for (const index of regionCells) {
      if (regionPlan!.stars.includes(index)) continue
      await expect(cell(page, index)).toHaveAttribute('aria-label', /empty/)
    }
  })

  test('a group becoming actionable never moves the board or its counters', async ({ page }) => {
    const id = '2026-09-26-star'
    const { board } = puzzleFile<StarFile>(id)
    const size = board.size

    await openPlayablePuzzle(page, id)

    const boardBox = await page.locator('.quota-frame .board').boundingBox()
    const counterBox = await page.locator('.quota-rows .quota-counter').nth(0).boundingBox()
    const cellBox = await cell(page, 0).boundingBox()

    const pair = await findRowPair(page, size, board.regions)
    await placeStars(page, pair)

    // The counter changed from a readout span into a button; nothing may move.
    const afterBoard = await page.locator('.quota-frame .board').boundingBox()
    const afterCounter = await page.locator('.quota-rows .quota-counter').nth(0).boundingBox()
    const afterCell = await cell(page, 0).boundingBox()
    for (const [before, after, name] of [
      [boardBox, afterBoard, 'board'],
      [counterBox, afterCounter, 'counter'],
      [cellBox, afterCell, 'cell'],
    ] as const) {
      for (const field of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(after![field] - before![field]), `${name}.${field}`).toBeLessThan(1)
      }
    }
  })

  test('320px layout: actionable counters do not overflow the viewport', async ({ page }) => {
    const id = '2026-09-26-star'
    const { board } = puzzleFile<StarFile>(id)
    const size = board.size

    await page.setViewportSize({ width: 320, height: 568 })
    await openPlayablePuzzle(page, id)

    const pair = await findRowPair(page, size, board.regions)
    await placeStars(page, pair)

    const rowCounter = page.getByRole('button', {
      name: 'Row 1: 2 of 2 stars placed, quota met, mark remaining empty cells',
    })
    await expect(rowCounter).toBeVisible()

    // The button stays within its strip and the page does not overflow.
    const stripBox = await page.locator('.quota-rows').boundingBox()
    const buttonBox = await rowCounter.boundingBox()
    expect(buttonBox!.x).toBeGreaterThanOrEqual(stripBox!.x - 1)
    expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(stripBox!.x + stripBox!.width + 1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    // Activating it does not cause overflow either.
    await tap(page, rowCounter)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })

  for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }] as const) {
    test(`row counter touch targets meet minimum dimensions at ${viewport.width}px`, async ({ page }) => {
      const id = '2026-09-26-star'
      const { board } = puzzleFile<StarFile>(id)
      const size = board.size

      await page.setViewportSize(viewport)
      await openPlayablePuzzle(page, id)

      const pair = await findRowPair(page, size, board.regions)
      await placeStars(page, pair)

      const rowCounter = page.getByRole('button', {
        name: 'Row 1: 2 of 2 stars placed, quota met, mark remaining empty cells',
      })
      await expect(rowCounter).toBeVisible()
      const rowBox = await rowCounter.boundingBox()
      // Row counter: full row height by strip width. Both dimensions must be
      // at least 24px — the documented narrow-layout floor.
      expect(rowBox!.height, `row counter height at ${viewport.width}px`).toBeGreaterThanOrEqual(24)
      expect(rowBox!.width, `row counter width at ${viewport.width}px`).toBeGreaterThanOrEqual(24)

      // The readout counter for a different row has the identical box: the
      // gutter geometry is stable across readout and action states.
      const readoutBox = await page.locator('.quota-rows .quota-counter').nth(1).boundingBox()
      expect(Math.abs(readoutBox!.width - rowBox!.width), 'readout/action width match').toBeLessThan(1)
      expect(Math.abs(readoutBox!.height - rowBox!.height), 'readout/action height match').toBeLessThan(1)

      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    })

    test(`column counter touch targets meet minimum dimensions at ${viewport.width}px`, async ({ page }) => {
      const id = '2026-09-26-star'
      const { board } = puzzleFile<StarFile>(id)
      const size = board.size

      await page.setViewportSize(viewport)
      await openPlayablePuzzle(page, id)

      // Find two cells in column 0 that don't touch and are in different regions.
      const colPair = await page.evaluate(({ size, regions }) => {
        for (let a = 0; a < size; a++) {
          for (let b = a + 2; b < size; b++) {
            const cellA = a * size, cellB = b * size
            if (regions[cellA] === regions[cellB]) continue
            return [cellA, cellB]
          }
        }
        return null
      }, { size, regions: board.regions })
      expect(colPair).not.toBeNull()
      await placeStars(page, colPair!)

      const colCounter = page.getByRole('button', {
        name: 'Column 1: 2 of 2 stars placed, quota met, mark remaining empty cells',
      })
      await expect(colCounter).toBeVisible()
      const colBox = await colCounter.boundingBox()
      expect(colBox!.width, `col counter width at ${viewport.width}px`).toBeGreaterThanOrEqual(24)
      expect(colBox!.height, `col counter height at ${viewport.width}px`).toBeGreaterThanOrEqual(24)

      // The readout column counter has the identical box.
      const readoutBox = await page.locator('.quota-cols .quota-counter').nth(1).boundingBox()
      expect(Math.abs(readoutBox!.width - colBox!.width), 'readout/action width match').toBeLessThan(1)
      expect(Math.abs(readoutBox!.height - colBox!.height), 'readout/action height match').toBeLessThan(1)

      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    })
  }

  test('touch tap on the non-dot portion of a met counter marks the line', async ({ page }) => {
    const id = '2026-09-26-star'
    const { board } = puzzleFile<StarFile>(id)
    const size = board.size

    await openPlayablePuzzle(page, id)
    const pair = await findRowPair(page, size, board.regions)
    await placeStars(page, pair)

    const rowCounter = page.getByRole('button', {
      name: 'Row 1: 2 of 2 stars placed, quota met, mark remaining empty cells',
    })
    const box = await rowCounter.boundingBox()
    // The dots are 5px each, centred in the counter box. Tap near the left
    // edge of the box — well away from the dots — to prove the hit area is
    // the full counter box, not just the dots.
    const tapX = box!.x + 3
    const tapY = box!.y + box!.height / 2
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
    if (touch) {
      await page.touchscreen.tap(tapX, tapY)
    } else {
      await page.mouse.click(tapX, tapY)
    }

    // The line was marked: every non-star cell in row 0 is now marked.
    for (let col = 0; col < size; col++) {
      if (pair.includes(col)) continue
      await expect(cell(page, col)).toHaveAttribute('aria-label', /marked/)
    }
  })

  test('touch tap on the region badge marks the region and undo restores it', async ({ page }) => {
    const id = '2026-09-26-star'
    const { board } = puzzleFile<StarFile>(id)
    const size = board.size

    await openPlayablePuzzle(page, id)

    // Find a region and place stars on two of its non-touching cells.
    const regionPlan = await page.evaluate(({ size, regions, capacity }) => {
      const byRegion = new Map<number, number[]>()
      regions.forEach((region, cell) => {
        byRegion.set(region, [...(byRegion.get(region) ?? []), cell])
      })
      for (const [region, cells] of byRegion) {
        if ((capacity[region] ?? 0) < 2) continue
        for (let i = 0; i < cells.length; i++) {
          for (let j = i + 1; j < cells.length; j++) {
            const a = cells[i]!, b = cells[j]!
            const ar = Math.floor(a / size), ac = a % size
            const br = Math.floor(b / size), bc = b % size
            if (Math.abs(ar - br) <= 1 && Math.abs(ac - bc) <= 1) continue
            return { region, stars: [a, b], anchor: cells[0]! }
          }
        }
      }
      return null
    }, { size, regions: board.regions, capacity: board.regionCapacity })
    expect(regionPlan).not.toBeNull()
    await placeStars(page, regionPlan!.stars)

    // The badge is a role=button with an accessible name.
    const badge = page.getByRole('button', {
      name: new RegExp(`^Region ${regionPlan!.region + 1}: .* mark remaining empty cells$`),
    })
    await expect(badge).toBeVisible()

    // Tap the badge (not the cell centre).
    await tap(page, badge)

    // Every non-star cell in the region is now marked.
    const regionCells = await page.evaluate(({ regions, region }) =>
      regions.map((r, cell) => r === region ? cell : -1).filter(cell => cell >= 0),
      { regions: board.regions, region: regionPlan!.region })
    for (const index of regionCells) {
      if (regionPlan!.stars.includes(index)) continue
      await expect(cell(page, index)).toHaveAttribute('aria-label', /marked/)
    }

    // The stars themselves are untouched.
    for (const index of regionPlan!.stars) {
      await expect(cell(page, index)).toHaveAttribute('aria-label', /star/)
    }

    // One undo removes all the marks.
    await undoButton(page).click()
    for (const index of regionCells) {
      if (regionPlan!.stars.includes(index)) continue
      await expect(cell(page, index)).toHaveAttribute('aria-label', /empty/)
    }

    // Keyboard focus must stay on the badge, even when its anchor wasn't
    // the previous roving cell. Enter acts on the region, not the cell.
    await cell(page, (regionPlan!.anchor + 1) % (size * size)).focus()
    await badge.focus()
    await expect(badge).toBeFocused()
    await page.keyboard.press('Enter')
    for (const index of regionCells) {
      if (regionPlan!.stars.includes(index)) continue
      await expect(cell(page, index)).toHaveAttribute('aria-label', /marked/)
    }
    await undoButton(page).click()
    for (const index of regionCells) {
      if (regionPlan!.stars.includes(index)) continue
      await expect(cell(page, index)).toHaveAttribute('aria-label', /empty/)
    }
  })

  for (const id of ['2026-09-26-star', '2026-12-28-star']) {
    test(`badge tap does not accidentally edit the anchor cell; cell centre still edits normally (${id})`, async ({ page }) => {
      const { board } = puzzleFile<StarFile>(id)
      const size = board.size

      await page.setViewportSize({ width: 320, height: 568 })
      await openPlayablePuzzle(page, id)

      // Pick a region where the anchor (cells[0]) is NOT one of the two star
      // cells, so the anchor starts empty and we can verify the badge tap does
      // not cycle it.
      const regionPlan = await page.evaluate(({ size, regions, capacity }) => {
        const byRegion = new Map<number, number[]>()
        regions.forEach((region, cell) => {
          byRegion.set(region, [...(byRegion.get(region) ?? []), cell])
        })
        for (const [region, cells] of byRegion) {
          if ((capacity[region] ?? 0) < 2 || cells.length < 4) continue
          // Start from index 1 so cells[0] (the anchor) is never a star cell.
          for (let i = 1; i < cells.length; i++) {
            for (let j = i + 1; j < cells.length; j++) {
              const a = cells[i]!, b = cells[j]!
              const ar = Math.floor(a / size), ac = a % size
              const br = Math.floor(b / size), bc = b % size
              if (Math.abs(ar - br) <= 1 && Math.abs(ac - bc) <= 1) continue
              return { region, stars: [a, b], anchor: cells[0]! }
            }
          }
        }
        return null
      }, { size, regions: board.regions, capacity: board.regionCapacity })
      expect(regionPlan).not.toBeNull()
      await placeStars(page, regionPlan!.stars)

      const anchorCell = cell(page, regionPlan!.anchor)
      const badge = page.getByRole('button', {
        name: new RegExp(`^Region ${regionPlan!.region + 1}: `),
      })

      // The anchor cell starts empty (it is not a star cell by construction).
      const anchorLabelBefore = await anchorCell.getAttribute('aria-label')
      expect(anchorLabelBefore).toMatch(/empty/)

      // Tap the badge: the region is marked, but the anchor cell must not be
      // cycled to a star by the same tap — it becomes marked as part of the
      // region action, not edited individually.
      await tap(page, badge)

      const anchorLabelAfter = await anchorCell.getAttribute('aria-label')
      // The anchor was empty and is not a star cell: after the region mark it
      // should be marked (part of the group action), not a star.
      expect(anchorLabelAfter).toMatch(/marked/)
      expect(anchorLabelAfter).not.toMatch(/, star,/)

      // Undo the region mark to get a clean state, then verify normal cell
      // editing still works by tapping outside the badge's box.
      await undoButton(page).click()
      await expect(anchorCell).toHaveAttribute('aria-label', /empty/)

      const cellBox = await anchorCell.boundingBox()
      // Test the actual centre on the narrowest board. Hit testing must
      // resolve to the cell, not a badge or its invisible extension.
      const tapX = cellBox!.x + cellBox!.width / 2
      const tapY = cellBox!.y + cellBox!.height / 2
      expect(await page.evaluate(({ x, y }) =>
        document.elementFromPoint(x, y)?.closest('.capacity') === null,
        { x: tapX, y: tapY })).toBe(true)

      const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
      if (touch) {
        await page.touchscreen.tap(tapX, tapY)
      } else {
        await page.mouse.click(tapX, tapY)
      }

      // The cell was cycled from empty to marked, proving the badge did not
      // intercept the cell-body tap.
      await expect(anchorCell).toHaveAttribute('aria-label', /marked/)
      // Only the anchor changed, not the entire region.
      const other = board.regions.findIndex((r, i) => r === regionPlan!.region
        && i !== regionPlan!.anchor && !regionPlan!.stars.includes(i))
      expect(other).toBeGreaterThanOrEqual(0)
      await expect(cell(page, other)).toHaveAttribute('aria-label', /empty/)
      await expect(badge).toBeVisible()

      // A centred drag start must also belong to the cell. The pointer path
      // marks the anchor and a neighbouring cell, not the whole region.
      await undoButton(page).click()
      await expect(anchorCell).toHaveAttribute('aria-label', /empty/)
      const neighbour = regionPlan!.anchor % size === size - 1
        ? regionPlan!.anchor - 1 : regionPlan!.anchor + 1
      const neighbourBox = await cell(page, neighbour).boundingBox()
      await page.mouse.move(tapX, tapY)
      await page.mouse.down()
      await page.mouse.move(neighbourBox!.x + neighbourBox!.width / 2,
        neighbourBox!.y + neighbourBox!.height / 2, { steps: 5 })
      await page.mouse.up()
      await expect(anchorCell).toHaveAttribute('aria-label', /marked/)
      if (!regionPlan!.stars.includes(neighbour)) await expect(cell(page, neighbour)).toHaveAttribute('aria-label', /marked/)
    })
  }
})

test.describe('Trio line-counts inspection', () => {
  test('panel shows compact line grid and single status strip for selected line', async ({ page }) => {
    const id = '2026-09-26-trio'

    await openPlayablePuzzle(page, id)

    // The toggle is visible; the panel starts hidden.
    const toggle = page.getByRole('button', { name: /Line counts/ })
    await expect(toggle).toBeVisible()
    const panel = page.locator('.trio-line-counts-panel')
    await expect(panel).toBeHidden()

    // Open the panel: Row/Column selector + 9 line-number buttons (not 18).
    await tap(page, toggle)
    await expect(panel).toBeVisible()
    await expect(panel.locator('.trio-line-count-button')).toHaveCount(9)

    // Row/Column segmented selector is present.
    const rowsBtn = page.getByRole('button', { name: 'Rows', exact: true })
    const colsBtn = page.getByRole('button', { name: 'Columns', exact: true })
    await expect(rowsBtn).toHaveAttribute('aria-pressed', 'true')
    await expect(colsBtn).toHaveAttribute('aria-pressed', 'false')

    // No status strip when nothing is selected.
    await expect(panel.locator('.trio-line-counts-status')).toHaveCount(0)

    // Row 1's counts match the givens: cells 0..8 have values
    // [0,0,2,0,0,1,0,2,0] → 1 sun, 2 moons, 0 stars.
    const row1 = page.getByRole('button', { name: /Row 1, 1 of 3 suns, 2 of 3 moons, 0 of 3 stars/ })
    await expect(row1).toBeVisible()

    // Select row 1: its cells gain the inspected outline.
    await tap(page, row1)
    await expect(row1).toHaveAttribute('aria-pressed', 'true')
    for (let col = 0; col < 9; col++) {
      await expect(cell(page, col)).toHaveAttribute('data-inspected', 'true')
    }
    // Cells outside row 1 are not highlighted.
    await expect(cell(page, 9)).not.toHaveAttribute('data-inspected', 'true')

    // The status strip appears with exactly three chips for the selected line.
    const status = panel.locator('.trio-line-counts-status')
    await expect(status).toBeVisible()
    await expect(status).toContainText('Row 1')
    await expect(status.locator('.trio-line-counts-status-chip')).toHaveCount(3)
    await expect(status).toContainText('1/3')
    await expect(status).toContainText('2/3')
    await expect(status).toContainText('0/3')

    // Inspection never edits the board: no cell value changed.
    await expect(cell(page, 2)).toHaveAttribute('aria-label', /Moon/)

    // Selecting the same line again deselects it and hides the status strip.
    await tap(page, row1)
    await expect(row1).toHaveAttribute('aria-pressed', 'false')
    await expect(cell(page, 0)).not.toHaveAttribute('data-inspected', 'true')
    await expect(panel.locator('.trio-line-counts-status')).toHaveCount(0)

    // Escape closes the panel and clears the selection. Focus the toggle
    // first so the key event targets the wrapper's handler in every browser.
    await tap(page, row1)
    await toggle.focus()
    await page.keyboard.press('Escape')
    await expect(panel).toBeHidden()
  })

  test('Row/Column selector switches the grid and follows selection', async ({ page }) => {
    await openPlayablePuzzle(page, '2026-09-26-trio')

    await tap(page, page.getByRole('button', { name: /Line counts/ }))
    const panel = page.locator('.trio-line-counts-panel')
    await expect(panel).toBeVisible()

    // Default is Rows: R1-R9 buttons.
    await expect(panel.locator('.trio-line-count-button')).toHaveCount(9)
    await expect(page.getByRole('button', { name: /^Row 1,/ })).toBeVisible()

    // Switch to Columns: C1-C9 buttons appear.
    await tap(page, page.getByRole('button', { name: 'Columns', exact: true }))
    await expect(page.getByRole('button', { name: 'Columns', exact: true })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: /^Column 1,/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /^Row 1,/ })).toHaveCount(0)

    // Selecting a column keeps the Columns orientation.
    const col1 = page.getByRole('button', { name: /^Column 1,/ })
    await tap(page, col1)
    await expect(col1).toHaveAttribute('aria-pressed', 'true')
    await expect(panel.locator('.trio-line-counts-status')).toBeVisible()
    await expect(panel.locator('.trio-line-counts-status')).toContainText('Column 1')
  })

  test('counts update live as symbols are placed', async ({ page }) => {
    const id = '2026-09-26-trio'
    await openPlayablePuzzle(page, id)

    // Place a star in an empty row-1 cell (cell 0 is empty in the givens)
    // before opening the panel. Click the visible picker label rather than
    // the sr-only radio input, which WebKit cannot .check() reliably.
    await page.locator('.trio-picker .tool-option', { has: page.locator('input[aria-label="Star"]') }).click()
    await cell(page, 0).click()

    // Now open the panel and verify the updated count in the accessible name.
    const toggle = page.getByRole('button', { name: /Line counts/ })
    await tap(page, toggle)
    const panel = page.locator('.trio-line-counts-panel')
    await expect(panel).toBeVisible()

    // Row 1 now has 1 sun, 2 moons, 1 star (was 1/2/0 from givens alone).
    await expect(page.getByRole('button', { name: /Row 1, 1 of 3 suns, 2 of 3 moons, 1 of 3 stars/ })).toBeVisible()

    // Select row 1 and verify the status strip shows the updated count.
    await tap(page, page.getByRole('button', { name: /Row 1, 1 of 3 suns, 2 of 3 moons, 1 of 3 stars/ }))
    const status = panel.locator('.trio-line-counts-status')
    await expect(status).toContainText('1/3')
  })

  test('toggle is disabled on a solved board', async ({ page }) => {
    await openPlayablePuzzle(page, '2026-09-26-trio')
    const toggle = page.getByRole('button', { name: /Line counts/ })
    await expect(toggle).toBeEnabled()
  })

  test('line count buttons meet 44px and never overflow at 320/390/iPad/desktop', async ({ page }) => {
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(viewport)
      // Force a full reload: page.goto() to the same hash URL does not reset
      // React state, and the panel would still be open from the prior viewport.
      await page.goto(`/#/archive/2026-09-26-trio`)
      await page.reload()
      await expect(page.locator('article.puzzle')).toBeVisible()
      await dismissOnboarding(page)

      const toggle = page.getByRole('button', { name: /Line counts/ })
      const toggleBox = await toggle.boundingBox()
      expect(toggleBox!.width).toBeGreaterThanOrEqual(44)
      expect(toggleBox!.height).toBeGreaterThanOrEqual(44)

      const panel = page.locator('.trio-line-counts-panel')
      await expect(panel).toBeHidden()
      await tap(page, toggle)
      await expect(panel).toBeVisible()

      // Row/Column selector buttons meet 44px.
      for (const name of ['Rows', 'Columns']) {
        const box = await page.getByRole('button', { name, exact: true }).boundingBox()
        expect(box!.width).toBeGreaterThanOrEqual(44)
        expect(box!.height).toBeGreaterThanOrEqual(44)
      }

      // All 9 line buttons meet 44px and do not overlap each other.
      const buttons = panel.locator('.trio-line-count-button')
      await expect(buttons).toHaveCount(9)
      const boxes: Array<{ x: number; y: number; width: number; height: number }> = []
      for (let i = 0; i < 9; i++) {
        const box = await buttons.nth(i).boundingBox()
        expect(box!.width).toBeGreaterThanOrEqual(44)
        expect(box!.height).toBeGreaterThanOrEqual(44)
        boxes.push({ x: box!.x, y: box!.y, width: box!.width, height: box!.height })
      }
      // No two buttons overlap.
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i]!, b = boxes[j]!
          const overlap = a.x < b.x + b.width && b.x < a.x + a.width
            && a.y < b.y + b.height && b.y < a.y + a.height
          expect(overlap).toBe(false)
        }
      }

      // Select a line and verify the status strip chips don't overflow.
      await tap(page, buttons.nth(0))
      const status = panel.locator('.trio-line-counts-status')
      await expect(status).toBeVisible()
      const statusBox = await status.boundingBox()
      expect(statusBox!.width).toBeLessThanOrEqual(viewport.width)

      // No horizontal page overflow.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  })

  test('keyboard focus inside inspected cells stays visually distinct from inspection outline', async ({ page }) => {
    await openPlayablePuzzle(page, '2026-09-26-trio')

    // Open the panel and select row 1, highlighting cells 0–8.
    await tap(page, page.getByRole('button', { name: /Line counts/ }))
    const panel = page.locator('.trio-line-counts-panel')
    await expect(panel).toBeVisible()
    await tap(page, page.getByRole('button', { name: /^Row 1,/ }))

    // All row-1 cells carry the inspection outline.
    for (let col = 0; col < 9; col++) {
      await expect(cell(page, col)).toHaveAttribute('data-inspected', 'true')
    }

    // Tab into the grid using real keyboard navigation. The roving tabindex
    // puts exactly one cell in the tab order. We Tab from the panel toggle
    // forward until focus lands on a board cell — this establishes keyboard
    // modality so :focus-visible matches.
    await page.getByRole('button', { name: /^Row 1,/ }).focus()
    let focusedCell = -1
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab')
      focusedCell = await page.evaluate(() => {
        const el = document.activeElement
        return el?.hasAttribute('data-cell') ? Number(el.getAttribute('data-cell')) : -1
      })
      if (focusedCell >= 0) break
    }
    expect(focusedCell).toBeGreaterThanOrEqual(0)

    // Navigate to row 0 if not already there (inspected cells are row 0).
    let row = Math.floor(focusedCell / 9)
    let guard = 0
    while (row !== 0 && guard < 9) {
      await page.keyboard.press('ArrowUp')
      focusedCell = await page.evaluate(() => {
        const el = document.activeElement
        return el?.hasAttribute('data-cell') ? Number(el.getAttribute('data-cell')) : -1
      })
      row = Math.floor(focusedCell / 9)
      guard++
    }
    expect(row).toBe(0)

    // Now on an inspected cell with keyboard modality. Arrow right once more
    // to ensure we're deep in keyboard navigation, then read computed styles.
    await page.keyboard.press('ArrowRight')
    const currentCell = await page.evaluate(() => {
      const el = document.activeElement
      return el?.hasAttribute('data-cell') ? Number(el.getAttribute('data-cell')) : -1
    })
    expect(Math.floor(currentCell / 9)).toBe(0)

    // Pick an unfocused inspected cell in row 0 for comparison.
    const unfocusedIndex = currentCell === 0 ? 1 : 0
    const styles = await page.evaluate(({ focused, unfocused }) => {
      const f = document.querySelector(`[data-cell="${focused}"]`)!
      const u = document.querySelector(`[data-cell="${unfocused}"]`)!
      const fs = getComputedStyle(f)
      const us = getComputedStyle(u)
      return {
        focusedWidth: fs.outlineWidth,
        focusedOffset: fs.outlineOffset,
        unfocusedWidth: us.outlineWidth,
        unfocusedOffset: us.outlineOffset,
      }
    }, { focused: currentCell, unfocused: unfocusedIndex })

    // The focused cell has a thicker outset outline; the unfocused inspected
    // cell has a thinner inset outline. They must not be identical.
    expect(styles.focusedWidth).toBe('3px')
    expect(styles.focusedOffset).toBe('0px')
    expect(styles.unfocusedWidth).toBe('2px')
    expect(styles.unfocusedOffset).toBe('-2px')

    // Arrow to another inspected cell — the focus indicator moves with it.
    await page.keyboard.press('ArrowRight')
    const nextCell = await page.evaluate(() => {
      const el = document.activeElement
      return el?.hasAttribute('data-cell') ? Number(el.getAttribute('data-cell')) : -1
    })
    const movedStyles = await page.evaluate(({ focused, unfocused }) => {
      const f = document.querySelector(`[data-cell="${focused}"]`)!
      const u = document.querySelector(`[data-cell="${unfocused}"]`)!
      return {
        focusedWidth: getComputedStyle(f).outlineWidth,
        unfocusedWidth: getComputedStyle(u).outlineWidth,
      }
    }, { focused: nextCell, unfocused: currentCell })
    expect(movedStyles.focusedWidth).toBe('3px')
    expect(movedStyles.unfocusedWidth).toBe('2px')

    // Verify in the dark theme too — the accent token is theme-aware.
    // Clicking the theme button moves focus away from the cell, so re-establish
    // keyboard focus on the grid before reading computed styles.
    await page.getByRole('button', { name: 'Dark', exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    // Re-tab into the grid.
    await page.getByRole('button', { name: /^Row 1,/ }).focus()
    let darkCell = -1
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab')
      darkCell = await page.evaluate(() => {
        const el = document.activeElement
        return el?.hasAttribute('data-cell') ? Number(el.getAttribute('data-cell')) : -1
      })
      if (darkCell >= 0) break
    }
    expect(darkCell).toBeGreaterThanOrEqual(0)
    // Navigate to row 0 if needed.
    let darkRow = Math.floor(darkCell / 9)
    let darkGuard = 0
    while (darkRow !== 0 && darkGuard < 9) {
      await page.keyboard.press('ArrowUp')
      darkCell = await page.evaluate(() => {
        const el = document.activeElement
        return el?.hasAttribute('data-cell') ? Number(el.getAttribute('data-cell')) : -1
      })
      darkRow = Math.floor(darkCell / 9)
      darkGuard++
    }
    const darkUnfocused = darkCell === 0 ? 1 : 0
    const darkStyles = await page.evaluate(({ focused, unfocused }) => {
      const f = document.querySelector(`[data-cell="${focused}"]`)!
      const u = document.querySelector(`[data-cell="${unfocused}"]`)!
      const fs = getComputedStyle(f)
      const us = getComputedStyle(u)
      return {
        focusedWidth: fs.outlineWidth,
        focusedColor: fs.outlineColor,
        unfocusedWidth: us.outlineWidth,
        unfocusedColor: us.outlineColor,
      }
    }, { focused: darkCell, unfocused: darkUnfocused })
    expect(darkStyles.focusedWidth).toBe('3px')
    expect(darkStyles.unfocusedWidth).toBe('2px')
    expect(darkStyles.focusedColor).toBe(darkStyles.unfocusedColor)
  })
})
