import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cell, dismissOnboarding, openPlayablePuzzle, undoButton } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Live player-state feedback added in the live-solving-feedback batch:
 * Galaxies completed-region shading, Nurikabe clue-tap island inspection and
 * Star Battle live quotas. Every count here derives from the player's own
 * marks and pieces — the tests drive the real published daily routes through
 * the hash router, on desktop and iPhone touch emulation alike.
 */

/** Tap where the context supports touch, click otherwise. */
async function tap(page: Page, target: Locator) {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await target.tap()
  else await target.click()
}

/** The published Galaxies solution asset, read straight from the repo. */
function galaxySolution(id: string): { size: number; solution: number[] } {
  const raw = JSON.parse(readFileSync(new URL(`../public/solutions/galaxies/${id}.json`, import.meta.url), 'utf8')) as
    { board: { size: number }; solution: number[] }
  return { size: raw.board.size, solution: raw.solution }
}

/** How many shaded cells belong to the given cell set. */
function shadedCells(page: Page, cells: number[]): Promise<number> {
  return page.evaluate((owned) => [...document.querySelectorAll('.galaxy-complete')]
    .filter(el => owned.includes(Number(el.getAttribute('data-cell')))).length, cells)
}

/**
 * Docs screenshot capture, opt-in via LIVE_FEEDBACK_SCREENSHOTS=1 and limited
 * to the iPhone project so the images show the narrow-phone layout. Themes are
 * switched through the app's own theme buttons, like a player would.
 */
async function captureDocsScreenshots(page: Page, info: { project: { name: string } }, name: string, focus?: Locator) {
  if (!process.env['LIVE_FEEDBACK_SCREENSHOTS'] || info.project.name !== 'iphone') return
  for (const theme of ['Light', 'Dark'] as const) {
    await page.getByRole('button', { name: theme, exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
    if (focus) await focus.evaluate(el => el.scrollIntoView({ block: 'center' }))
    else await page.evaluate(() => window.scrollTo(0, 0))
    await page.screenshot({ path: `../docs/screenshots/${name}-${theme.toLowerCase()}.png`, scale: 'css' })
  }
}

/**
 * The wall ids bounding the galaxy that owns `owner` in the solution, using
 * the same doubled-coordinate edge ids as the app (`a:b`, a < b).
 */
function regionWalls(size: number, solution: number[], owner: number): string[] {
  const walls: string[] = []
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    const a = r * size + c
    if (c + 1 < size && solution[a] !== solution[a + 1] && (solution[a] === owner || solution[a + 1] === owner)) {
      walls.push(`${a}:${a + 1}`)
    }
    if (r + 1 < size && solution[a] !== solution[a + size] && (solution[a] === owner || solution[a + size] === owner)) {
      walls.push(`${a}:${a + size}`)
    }
  }
  return walls
}

test.describe('Galaxies completed-region shading', () => {
  for (const id of ['2026-09-26-galaxies', '2026-09-27-galaxies']) {
    test(`daily ${id} shades a locally complete galaxy and clears it on edit`, async ({ page }, info) => {
      const { size, solution } = galaxySolution(id)
      const owner = solution[0]!
      const regionSize = solution.filter(value => value === owner).length
      const walls = regionWalls(size, solution, owner)
      expect(walls.length).toBeGreaterThan(0)

      // The Galaxies board marks edges and centres, not data-cell, so open it
      // directly and dismiss the first-entry introduction.
      await page.goto(`/#/archive/${id}`)
      await expect(page.locator('article.puzzle')).toBeVisible()
      await expect(page.locator('.galaxy-board:not(.galaxy-walkthrough-board)')).toBeVisible()
      await dismissOnboarding(page)
      const ownerCells = solution.map((value, cell) => value === owner ? cell : -1).filter(cell => cell >= 0)
      const shaded = () => shadedCells(page, ownerCells)
      await expect.poll(shaded).toBe(0)

      // Draw every boundary wall but the last: the region is not yet enclosed,
      // so none of its cells shade. (A neighbouring region fully ringed by
      // this one may legitimately shade already; only this region is asserted.)
      for (const wall of walls.slice(0, -1)) await page.locator(`[data-galaxy-edge="${wall}"]`).click()
      await expect.poll(shaded).toBe(0)

      // The final wall completes the region: every one of its cells shades.
      await page.locator(`[data-galaxy-edge="${walls[walls.length - 1]!}"]`).click()
      await expect.poll(shaded).toBe(regionSize)

      // Erasing one wall opens the region and clears the shading.
      await page.locator(`[data-galaxy-edge="${walls[0]!}"]`).click()
      await expect.poll(shaded).toBe(0)
      await page.locator(`[data-galaxy-edge="${walls[0]!}"]`).click()
      await expect.poll(shaded).toBe(regionSize)
      await captureDocsScreenshots(page, info, `galaxies/daily-${size}x${size}-complete-region`)
    })
  }

  test('shading stays visible and pointer-inert under the symmetry guide in both themes', async ({ page }) => {
    const id = '2026-09-26-galaxies'
    const { size, solution } = galaxySolution(id)
    const owner = solution[0]!
    const regionSize = solution.filter(value => value === owner).length
    const walls = regionWalls(size, solution, owner)
    await page.goto(`/#/archive/${id}`)
    await expect(page.locator('.galaxy-board:not(.galaxy-walkthrough-board)')).toBeVisible()
    await dismissOnboarding(page)
    for (const wall of walls) await page.locator(`[data-galaxy-edge="${wall}"]`).click()
    const shaded = page.locator('.galaxy-complete')
    await expect(shaded).toHaveCount(regionSize)

    // Selecting a circle raises the orange guide; the shading remains.
    await page.locator('.galaxy-centre').first().click()
    await expect(page.locator('.galaxy-symmetry-guide')).toBeVisible()
    await expect(shaded).toHaveCount(regionSize)

    for (const theme of ['Light', 'Dark'] as const) {
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
      const style = await shaded.first().evaluate(el => {
        const cs = getComputedStyle(el)
        return { background: cs.backgroundColor, pointerEvents: cs.pointerEvents }
      })
      // Subdued but real: a translucent fill, never fully transparent, and
      // never intercepting pointer input meant for edges and centres.
      const channels = style.background.match(/rgba?\(([^)]+)\)/)?.[1]?.split(',').map(part => Number(part.trim()))
      const alpha = channels && channels.length === 4 ? channels[3]! : 1
      expect(alpha).toBeGreaterThan(0)
      expect(alpha).toBeLessThanOrEqual(0.25)
      expect(style.pointerEvents).toBe('none')
    }
  })
})

test.describe('Nurikabe clue-tap island inspection', () => {
  test('daily Nurikabe inspects, counts live and leaves saved board and history unchanged', async ({ page }, info) => {
    await openPlayablePuzzle(page, PUZZLES.nurikabe)
    const status = page.locator('.nurikabe-island-status')
    await expect(status).toHaveCount(0)

    // Locate a clue with target above one and a non-clue orthogonal neighbour
    // that touches no other clue, so one land mark grows only this island.
    const pick = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      const size = Math.round(Math.sqrt(cells.length))
      const clues = cells.map(c => c.dataset['clue'] === 'true')
      const adjacent = (index: number) => {
        const row = Math.floor(index / size), col = index % size
        return [row > 0 ? index - size : -1, row + 1 < size ? index + size : -1,
          col > 0 ? index - 1 : -1, col + 1 < size ? index + 1 : -1].filter(next => next >= 0)
      }
      for (let index = 0; index < cells.length; index++) {
        if (!clues[index]) continue
        const target = Number(cells[index]!.textContent)
        if (target < 2) continue
        const neighbour = adjacent(index).find(next => !clues[next] && adjacent(next).every(n => n === index || !clues[n]))
        if (neighbour !== undefined) return { clue: index, neighbour, target }
      }
      return null
    })
    expect(pick).not.toBeNull()
    const { clue, neighbour, target } = pick!

    // The play clock legitimately flushes every 500ms or on focus/blur.
    // Seed a persisted snapshot via a real clock flush, then compare all
    // storage except that puzzle's elapsed-time and save-timestamp fields.
    // This checks the actual saved board, hints and unrelated keys even if a
    // slower browser crosses a tick while inspecting.
    const savedBoard = () => page.evaluate(key => {
      window.dispatchEvent(new Event('blur'))
      const stored = { ...localStorage }
      if (!stored[key]) throw new Error('Expected the play clock to persist Nurikabe progress')
      const record = JSON.parse(stored[key]!) as Record<string, unknown>
      delete record.elapsedMs
      delete record.attemptElapsedMs
      delete record.savedAt
      stored[key] = JSON.stringify(record)
      return stored
    }, `daily-puzzles.nurikabe.v1.${PUZZLES.nurikabe}`)
    const savedBefore = await savedBoard()
    await expect(undoButton(page)).toBeDisabled()
    await tap(page, cell(page, clue))
    await expect(status).toBeVisible()
    await expect(status).toContainText(`1/${target}`)
    await expect(cell(page, clue)).toHaveAttribute('data-island', 'progress')
    await expect(cell(page, clue)).toHaveAttribute('aria-label', /selected island/)

    // Toggling inspection alone changes neither board progress nor history.
    await tap(page, cell(page, clue))
    await expect(status).toHaveCount(0)
    expect(await savedBoard()).toEqual(savedBefore)
    await expect(undoButton(page)).toBeDisabled()

    // Mark land next to the clue: the count follows the brush live.
    await tap(page, cell(page, clue))
    await page.locator('.nurikabe-picker label').nth(1).click()
    await tap(page, cell(page, neighbour))
    await expect(status).toContainText(`2/${target}`)
    await expect(cell(page, neighbour)).toHaveAttribute('data-island', /progress|at-size/)
    await captureDocsScreenshots(page, info, 'nurikabe/island-inspection', status)

    // Undo withdraws the mark and the count with it.
    await undoButton(page).click()
    await expect(status).toContainText(`1/${target}`)
  })
})

test.describe('Star Battle live quotas', () => {
  test('daily 8x8 shows edge counters and region labels that fill live', async ({ page }, info) => {
    await openPlayablePuzzle(page, PUZZLES.star)
    await expect(page.locator('.quota-frame')).toBeVisible()
    await expect(page.locator('.quota-cols .quota-counter')).toHaveCount(8)
    await expect(page.locator('.quota-rows .quota-counter')).toHaveCount(8)
    await expect(page.locator('.capacity')).toHaveText(['0/2', '0/2', '0/2', '0/2', '0/2', '0/2', '0/2', '0/2'])

    // Place a star by keyboard: the row, column and region counts follow.
    await cell(page, 0).focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.quota-rows .quota-counter').nth(0))
      .toHaveAttribute('aria-label', 'Row 1: 1 of 2 stars placed')
    await expect(page.locator('.quota-cols .quota-counter').nth(0))
      .toHaveAttribute('aria-label', 'Column 1: 1 of 2 stars placed')
    await expect(page.locator('.quota-rows .quota-counter').nth(0).locator('.quota-dot.filled')).toHaveCount(1)

    // A second star in the same row, far enough away to avoid touching.
    const size = 8
    const second = await page.evaluate((size) => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      const first = 0
      const firstRegion = cells[first]!.getAttribute('style')
      for (let index = 2; index < size; index++) {
        if (cells[index]!.getAttribute('style') !== firstRegion) return index
      }
      return -1
    }, size)
    expect(second).toBeGreaterThan(0)
    await cell(page, second).focus()
    await page.keyboard.press('Enter')
    // Row 1 is met with empty cells left: the counter is now an action button.
    await expect(page.locator('.quota-rows .quota-counter').nth(0))
      .toHaveAttribute('aria-label', 'Row 1: 2 of 2 stars placed, quota met, mark remaining empty cells')
    await expect(page.locator('.quota-rows .quota-counter').nth(0)).toHaveAttribute('data-state', 'met')
    await captureDocsScreenshots(page, info, 'star-battle/quotas-met')

    // A third star in the row overfills it: a rotated square appears.
    const third = await page.evaluate((size) => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      for (let index = 1; index < size; index++) {
        if (index !== 2 && !cells[index]!.querySelector('.marker')) return index
      }
      return -1
    }, size)
    await cell(page, third).focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.quota-rows .quota-counter').nth(0))
      .toHaveAttribute('aria-label', 'Row 1: 3 of 2 stars placed, over quota')
    await expect(page.locator('.quota-rows .quota-counter').nth(0)).toHaveAttribute('data-state', 'over')
    await expect(page.locator('.quota-rows .quota-counter').nth(0).locator('.quota-dot.over-marker')).toHaveCount(1)

    // Undo removes the star and the over state with it.
    await undoButton(page).click()
    await expect(page.locator('.quota-rows .quota-counter').nth(0)).toHaveAttribute('data-state', 'met')
  })

  test('daily 9x9 variant shows nine counters per edge', async ({ page }) => {
    await openPlayablePuzzle(page, '2026-10-07-star')
    await expect(page.locator('.quota-frame')).toBeVisible()
    await expect(page.locator('.quota-cols .quota-counter')).toHaveCount(9)
    await expect(page.locator('.quota-rows .quota-counter')).toHaveCount(9)
    await expect(page.locator('.capacity')).toHaveCount(9)
  })

  test('extreme overfill never resizes the board or overflows a 320px screen', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await openPlayablePuzzle(page, '2026-10-07-star')
    const board = page.locator('.marks-board .board')
    const strip = page.locator('.quota-rows')
    const before = await cell(page, 40).boundingBox()
    const boardBefore = await board.boundingBox()
    const stripBefore = await strip.boundingBox()

    // Fill row 1 and column 1 completely: nine stars each against a quota of two.
    for (let index = 0; index < 9; index++) {
      await cell(page, index).focus()
      await page.keyboard.press('Enter')
    }
    for (let row = 1; row < 9; row++) {
      await cell(page, row * 9).focus()
      await page.keyboard.press('Enter')
    }
    const rowCounter = page.locator('.quota-rows .quota-counter').nth(0)
    await expect(rowCounter).toHaveAttribute('aria-label', 'Row 1: 9 of 2 stars placed, over quota')
    await expect(rowCounter).toHaveAttribute('data-state', 'over')
    // The single reserved marker shows only on over counters.
    await expect(rowCounter.locator('.quota-dot.over-marker')).toBeVisible()
    await expect(page.locator('.quota-rows .quota-counter').nth(1).locator('.quota-dot.over-marker')).toBeHidden()
    await expect(rowCounter.locator('.quota-dot')).toHaveCount(3)

    // Geometry is untouched: same cell size, same board box, same strip width.
    const after = await cell(page, 40).boundingBox()
    expect(after!.width).toBeCloseTo(before!.width, 1)
    expect(after!.height).toBeCloseTo(before!.height, 1)
    const boardAfter = await board.boundingBox()
    expect(boardAfter!.width).toBeCloseTo(boardBefore!.width, 1)
    expect(boardAfter!.height).toBeCloseTo(boardBefore!.height, 1)
    // Square within sub-pixel layout rounding (grid tracks vs content height).
    expect(boardAfter!.width).toBeCloseTo(boardAfter!.height, 0)
    const stripAfter = await strip.boundingBox()
    expect(stripAfter!.width).toBeCloseTo(stripBefore!.width, 1)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

    // The anchor label and the star marker never overlap on the smallest 9x9.
    const overlap = await page.evaluate(() => {
      const anchor = document.querySelector('[data-cell="0"]')!
      const label = anchor.querySelector('.capacity')!.getBoundingClientRect()
      const marker = anchor.querySelector('.marker')!.getBoundingClientRect()
      return !(label.right <= marker.left || marker.right <= label.left
        || label.bottom <= marker.top || marker.bottom <= label.top)
    })
    expect(overlap).toBe(false)
  })

  /** Relative luminance and WCAG contrast ratio for parsed rgb channels. */
function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map(v => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
function contrastRatio(a: number[], b: number[]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + 0.05) / (lo! + 0.05)
}
const parseRgb = (s: string) => (s.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)

test('region quota labels keep measured contrast on dark and light cells in both themes', async ({ page }) => {
  await openPlayablePuzzle(page, PUZZLES.star)
  // Two regions from the committed board file: one filled exactly to quota
  // (met label), one overfilled (over label), so both underline states
  // coexist for the contrast checks.
  const raw = JSON.parse(readFileSync(new URL(`../public/puzzles/${PUZZLES.star}.json`, import.meta.url), 'utf8')) as
    { board: { regions: number[] } }
  const regions = new Map<number, number[]>()
  raw.board.regions.forEach((region, cell) => regions.set(region, [...(regions.get(region) ?? []), cell]))
  const groups = [...regions.values()]
  expect(groups.length).toBeGreaterThanOrEqual(2)
  const place = async (indices: number[]) => {
    for (const index of indices) {
      await cell(page, index).focus()
      await page.keyboard.press('Enter')
    }
  }
  await place(groups[0]!.slice(0, 2))
  await expect(page.locator('.capacity[data-state="met"]')).toHaveCount(1)
  await place(groups[1]!.slice(0, 3))
  await expect(page.locator('.capacity[data-state="over"]')).toHaveCount(1)

  for (const theme of ['Light', 'Dark'] as const) {
    await page.getByRole('button', { name: theme, exact: true }).click()
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
    const labels = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.capacity')].map(el => {
        const cs = getComputedStyle(el)
        return {
          text: cs.color,
          chip: cs.backgroundColor,
          underline: cs.borderBottomColor,
          state: el.dataset['state'] ?? '',
          cell: getComputedStyle(el.parentElement!).backgroundColor,
        }
      }))
    expect(labels.length).toBeGreaterThan(0)
    // The sample covers both dark navy and pale sand region backgrounds
    // (the palette spans roughly 0.02 to 0.58 relative luminance).
    const cellLuminances = labels.map(l => luminance(parseRgb(l.cell)))
    expect(cellLuminances.some(l => l < 0.1)).toBe(true)
    expect(cellLuminances.some(l => l > 0.5)).toBe(true)
    for (const label of labels) {
      // Count text on its opaque backing: body-text contrast on any region.
      expect(contrastRatio(parseRgb(label.text), parseRgb(label.chip))).toBeGreaterThanOrEqual(4.5)
      // The met/over underline on the same backing.
      if (label.state === 'met' || label.state === 'over') {
        expect(contrastRatio(parseRgb(label.underline), parseRgb(label.chip))).toBeGreaterThanOrEqual(3)
      }
    }
  }
})

test('Queens keeps its exact previous board with no quota frame', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.queens)
    await expect(page.locator('.quota-frame')).toHaveCount(0)
    await expect(page.locator('.marks-board .board')).toBeVisible()
  })
})
