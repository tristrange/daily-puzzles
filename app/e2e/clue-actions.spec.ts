import { expect, test, type Locator, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { cell, dismissOnboarding, openPlayablePuzzle, redoButton, undoButton } from './helpers'

/**
 * Met-clue line actions and local Tents conflict marking.
 *
 * Tracks: while a row or column holds exactly its clue, its clue becomes a
 * button that crosses out the line's remaining empty cells as one undoable
 * move. Tents: the same gesture grasses over the line's remaining unknown
 * non-tree cells, and conflict marking judges each tent-tree component on its
 * own instead of condemning every tent when one cluster cannot be paired.
 *
 * Every count derives from the player's own marks — the tests read the
 * committed puzzle files only to choose cells, never to check correctness.
 * The suite runs on desktop Chromium, desktop WebKit and iPhone touch
 * emulation alike, and includes 320px layout passes.
 */

interface TracksFile { board: { width: number; height: number; rowClues: number[]; colClues: number[]; givens: number[] } }
interface TentsFile { board: { size: number; trees: number[]; rowClues: number[]; colClues: number[] } }

function puzzleFile<T>(id: string): T {
  return JSON.parse(readFileSync(new URL(`../public/puzzles/${id}.json`, import.meta.url), 'utf8')) as T
}

/** Tap where the context supports touch, click otherwise. */
async function tap(page: Page, target: Locator) {
  const touch = await page.evaluate(() => navigator.maxTouchPoints > 0)
  if (touch) await target.tap()
  else await target.click()
}

/** The content word of a Tracks cell label: "empty", "marked out", ... */
function contentOf(label: string | null): string {
  const match = label?.match(/^Row \d+, column \d+, (.+?), row \d+ of \d+/)
  return match?.[1] ?? label ?? ''
}

async function cellContent(page: Page, index: number): Promise<string> {
  return contentOf(await cell(page, index).getAttribute('aria-label'))
}

/**
 * The stored progress payload with the accumulating clock fields removed, so a
 * comparison sees board state and hints only — the play clock rewrites the
 * time fields every 500 ms while a test runs.
 */
async function progressPayload(page: Page, key: string) {
  return page.evaluate((k) => {
    const raw = localStorage.getItem(k)
    if (raw === null) return null
    const value = JSON.parse(raw) as Record<string, unknown>
    for (const field of ['elapsedMs', 'attemptElapsedMs', 'savedAt']) delete value[field]
    return value
  }, key)
}

const tracksKey = (id: string) => `daily-puzzles.track-progress.${id}`
const tentsKey = (id: string) => `daily-puzzles.tents.v1.${id}`

/**
 * Pick a Tracks row to meet by hand: at least two placements needed (so one
 * can be a ? and still meet the clue) and at least two cells left empty
 * afterwards, so the crossing has something visible to do.
 */
function planTracksRow(board: TracksFile['board']) {
  const { width, height, rowClues, givens } = board
  for (let row = 0; row < height; row++) {
    const cells = Array.from({ length: width }, (_, col) => row * width + col)
    const given = cells.filter(c => givens[c] !== 0)
    const free = cells.filter(c => givens[c] === 0)
    const needed = rowClues[row]! - given.length
    if (needed >= 2 && free.length >= needed + 2) return { row, clue: rowClues[row]!, given, free, needed }
  }
  throw new Error('no suitable tracks row in fixture')
}

/** Pick a Tracks column that can be met with clicked pieces alone. */
function planTracksCol(board: TracksFile['board']) {
  const { width, height, colClues, givens } = board
  for (let col = 0; col < width; col++) {
    const cells = Array.from({ length: height }, (_, row) => row * width + col)
    const given = cells.filter(c => givens[c] !== 0)
    const free = cells.filter(c => givens[c] === 0)
    const needed = colClues[col]! - given.length
    if (needed >= 1 && free.length >= needed + 1) return { col, clue: colClues[col]!, given, free, needed }
  }
  throw new Error('no suitable tracks column in fixture')
}

/**
 * Meet a planned row with `needed - 1` clicked pieces and one keyboard ?.
 * Pieces prefer interior cells: a piece at the board edge adds a third open
 * end next to the givens' two, which is a real conflict the crossing has
 * nothing to do with — the docs screenshots should show the feature, not an
 * unrelated red cell.
 */
async function meetTracksRow(page: Page, plan: ReturnType<typeof planTracksRow>, width: number) {
  const interior = plan.free.filter(c => c % width > 0 && c % width < width - 1)
  const ordered = [...interior, ...plan.free.filter(c => !interior.includes(c))]
  const pieceCells = ordered.slice(0, plan.needed - 1)
  const maybeCell = ordered[plan.needed - 1]!
  for (const index of pieceCells) await tap(page, cell(page, index))
  await cell(page, maybeCell).focus()
  await page.keyboard.press('?')
  return { pieceCells, maybeCell, remaining: ordered.slice(plan.needed) }
}

const tracksRowClue = (page: Page, row: number) => page.locator('.tracks-line').nth(row).locator('.tracks-count')
const tentsRowClue = (page: Page, row: number) => page.locator('.tents-row').nth(row).locator('.tents-clue')
const markLinesToggle = (page: Page) => page.getByRole('button', { name: /^Mark completed lines/ })
const markLinesPanel = (page: Page) => page.locator('.mark-lines-panel')

/**
 * Every chooser target — the toggle and each option — measures at least 44x44
 * CSS pixels in the browser's own layout, and no two options overlap. This is
 * real geometry, not an enlarged hitbox: the boxes are what a finger lands on.
 * The panel must be open before calling.
 *
 * Touch keeps a button's :active press feedback (the app-wide 0.97 scale)
 * briefly after a tap, so the toggle is polled until its resting geometry is
 * measured rather than sampled mid-press.
 */
async function expectCompliantChooserTargets(page: Page) {
  await expect.poll(async () => {
    const box = await markLinesToggle(page).boundingBox()
    return box === null ? 0 : Math.min(box.width, box.height)
  }).toBeGreaterThanOrEqual(44)
  const options = page.locator('.mark-line-option')
  const count = await options.count()
  expect(count).toBeGreaterThanOrEqual(2)
  const boxes: { x: number; y: number; width: number; height: number }[] = []
  for (let index = 0; index < count; index += 1) {
    const box = await options.nth(index).boundingBox()
    expect(box!.width, `option ${index} width`).toBeGreaterThanOrEqual(44)
    expect(box!.height, `option ${index} height`).toBeGreaterThanOrEqual(44)
    boxes.push(box!)
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i]!, b = boxes[j]!
      const overlap = a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
      expect(overlap, `options ${i} and ${j} overlap`).toBe(false)
    }
  }
}

const TRACKS_VARIANTS = [
  ['small', '2026-09-26-tracks-small'],
  ['medium', '2026-09-26-tracks-medium'],
  ['large', '2026-09-26-tracks-large'],
] as const

test.describe('Tracks met-clue marking', () => {
  for (const [variant, id] of TRACKS_VARIANTS) {
    test(`daily ${variant} crosses a met row's remaining empty cells as one undoable move`, async ({ page }) => {
      const { board } = puzzleFile<TracksFile>(id)
      const plan = planTracksRow(board)
      await openPlayablePuzzle(page, id)
      const { pieceCells, maybeCell, remaining } = await meetTracksRow(page, plan, board.width)

      // The met row's clue is now a button with an explicit accessible name.
      const clue = tracksRowClue(page, plan.row)
      await expect(clue).toHaveAttribute('aria-label',
        `Row ${plan.row + 1}, ${plan.clue} of ${plan.clue} tracks, mark remaining empty cells as no track`)

      await tap(page, clue)
      for (const index of remaining) await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)
      // Placed pieces, the ? and any givens in the line are preserved.
      for (const index of pieceCells) expect(await cellContent(page, index)).toBe('a horizontal track')
      expect(await cellContent(page, maybeCell)).toBe('a track, direction not decided')
      for (const index of plan.given) expect(await cellContent(page, index)).toMatch(/^given /)
      // A cell outside the line is untouched.
      const outside = Array.from({ length: board.width * board.height }, (_, i) => i)
        .find(i => Math.floor(i / board.width) !== plan.row && board.givens[i] === 0)!
      expect(await cellContent(page, outside)).toBe('empty')

      // A second activation has nothing left to mark: no write, no history.
      await expect(clue).toHaveAttribute('aria-label',
        `Row ${plan.row + 1}, ${plan.clue} of ${plan.clue} tracks, no empty cells left to mark`)
      const before = await progressPayload(page, tracksKey(id))
      await tap(page, clue)
      expect(await progressPayload(page, tracksKey(id))).toEqual(before)

      // One undo withdraws the whole crossing — the no-op added no entry.
      await undoButton(page).click()
      for (const index of remaining) expect(await cellContent(page, index)).toBe('empty')
      expect(await cellContent(page, maybeCell)).toBe('a track, direction not decided')
      await redoButton(page).click()
      for (const index of remaining) await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)

      // The crossing survives a reload through the ordinary progress format.
      await page.reload()
      await expect(page.locator('[data-cell]').first()).toBeVisible()
      for (const index of remaining) await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)
    })
  }

  test('a below-quota clue stays inert and an over-quota clue is not a button', async ({ page }) => {
    const id = '2026-09-26-tracks-small'
    const { board } = puzzleFile<TracksFile>(id)
    await openPlayablePuzzle(page, id)
    // Row 1 wants 2 and holds only its given: under, and no button.
    await expect(tracksRowClue(page, 0)).toHaveAttribute('data-status', 'under')
    await expect(page.locator('.tracks-line').nth(0).locator('button.tracks-count')).toHaveCount(0)

    // Three pieces beside the given overfill the row: still not a button.
    const free = Array.from({ length: board.width }, (_, col) => col).filter(c => board.givens[c] === 0)
    for (const index of free.slice(0, 3)) await tap(page, cell(page, index))
    await expect(tracksRowClue(page, 0)).toHaveAttribute('data-status', 'over')
    await expect(page.locator('.tracks-line').nth(0).locator('button.tracks-count')).toHaveCount(0)
    expect(await cellContent(page, free[3]!)).toBe('empty')
  })

  test('keyboard activation crosses the line without painting, and draw mode survives', async ({ page }) => {
    const id = '2026-09-26-tracks-small'
    const { board } = puzzleFile<TracksFile>(id)
    const plan = planTracksRow(board)
    await openPlayablePuzzle(page, id)
    const { pieceCells, maybeCell, remaining } = await meetTracksRow(page, plan, board.width)

    // Draw route stays on across the clue action.
    const drawToggle = page.getByRole('button', { name: 'Draw route' })
    await drawToggle.click()
    await expect(drawToggle).toHaveAttribute('aria-pressed', 'true')

    // Keyboard: focus the met row clue (inside the grid's row) and press Enter.
    const clue = tracksRowClue(page, plan.row)
    await clue.focus()
    await page.keyboard.press('Enter')
    for (const index of remaining) await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)
    // Keyboard activation paints nothing: the previously focused cell and the
    // placed pieces are exactly as they were — the board ignores keys that are
    // not aimed at a cell, so the bubbled Enter cannot apply the brush.
    expect(await cellContent(page, maybeCell)).toBe('a track, direction not decided')
    for (const index of pieceCells) expect(await cellContent(page, index)).toBe('a horizontal track')
    await expect(drawToggle).toHaveAttribute('aria-pressed', 'true')

    // Route drawing still commits after the clue action: drag through two
    // adjacent empty cells and both take pieces.
    const pair = await page.evaluate((width) => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      const isEmpty = (el: HTMLElement) => /^Row \d+, column \d+, empty,/.test(el.getAttribute('aria-label') ?? '')
      for (let index = 0; index < cells.length; index++) {
        if (!isEmpty(cells[index]!) || (index + 1) % width === 0) continue
        if (isEmpty(cells[index + 1]!)) return { from: index, to: index + 1 }
      }
      return null
    }, board.width)
    expect(pair).not.toBeNull()
    const fromBox = await cell(page, pair!.from).boundingBox()
    const toBox = await cell(page, pair!.to).boundingBox()
    await page.mouse.move(fromBox!.x + fromBox!.width / 2, fromBox!.y + fromBox!.height / 2)
    await page.mouse.down()
    await page.mouse.move(toBox!.x + toBox!.width / 2, toBox!.y + toBox!.height / 2, { steps: 5 })
    await page.mouse.up()
    await expect(cell(page, pair!.from)).not.toHaveAttribute('aria-label', /, empty,/)
    await expect(cell(page, pair!.to)).not.toHaveAttribute('aria-label', /, empty,/)
  })

  test('keyboard activation of a column clue crosses the line', async ({ page }) => {
    const id = '2026-09-26-tracks-small'
    const { board } = puzzleFile<TracksFile>(id)
    const plan = planTracksCol(board)
    await openPlayablePuzzle(page, id)
    for (const index of plan.free.slice(0, plan.needed)) await tap(page, cell(page, index))
    const clue = page.getByRole('button', { name: new RegExp(`^Column ${plan.col + 1},`) })
    await expect(clue).toHaveAttribute('aria-label',
      new RegExp(`^Column ${plan.col + 1}, ${plan.clue} of ${plan.clue} tracks, mark remaining empty cells as no track$`))
    await clue.focus()
    await page.keyboard.press('Enter')
    for (const index of plan.free.slice(plan.needed)) {
      await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)
    }
  })

  test('a zero clue with nothing placed is met, looks actionable, and crosses its line', async ({ page }) => {
    const id = '2026-10-10-tracks'
    const { board } = puzzleFile<TracksFile>(id)
    await openPlayablePuzzle(page, id)
    // This legacy daily ships zero clues: rows 5-7 want no track at all.
    const row = 4
    expect(board.rowClues[row]).toBe(0)
    const clue = tracksRowClue(page, row)
    // The actionable zero clue reads as met — a button, where an inert readout
    // stays a plain span (like the under-quota rows).
    await expect(page.locator('.tracks-line').nth(row).locator('button.tracks-count')).toHaveCount(1)
    await expect(clue).toHaveAttribute('data-status', 'met')
    await expect(clue).toHaveAttribute('aria-label',
      `Row ${row + 1}, 0 of 0 tracks, mark remaining empty cells as no track`)
    await expect(tracksRowClue(page, 0)).toHaveAttribute('data-status', 'under')
    await expect(page.locator('.tracks-line').nth(0).locator('button.tracks-count')).toHaveCount(0)
    await tap(page, clue)
    for (let col = 0; col < board.width; col++) {
      await expect(cell(page, row * board.width + col)).toHaveAttribute('aria-label', /marked out/)
    }
  })

  test('a line becoming met never shifts the board, a cell, or its clue', async ({ page }) => {
    const id = '2026-09-26-tracks-small'
    const { board } = puzzleFile<TracksFile>(id)
    const plan = planTracksRow(board)
    await openPlayablePuzzle(page, id)
    const box = async (locator: Locator) => await locator.boundingBox()
    const before = {
      board: await box(page.locator('.tracks')),
      cell: await box(cell(page, 0)),
      clue: await box(tracksRowClue(page, plan.row)),
    }
    await meetTracksRow(page, plan, board.width)
    const after = {
      board: await box(page.locator('.tracks')),
      cell: await box(cell(page, 0)),
      clue: await box(tracksRowClue(page, plan.row)),
    }
    // The clue changed from a readout span into a button; nothing may move.
    for (const key of ['board', 'cell', 'clue'] as const) {
      for (const field of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(after[key]![field] - before[key]![field]), `${key}.${field}`).toBeLessThan(1)
      }
    }
  })

  test('320px layout keeps a met row clue aligned with its line', async ({ page }) => {
    const id = '2026-09-26-tracks-large'
    const { board } = puzzleFile<TracksFile>(id)
    const plan = planTracksRow(board)
    await page.setViewportSize({ width: 320, height: 568 })
    await openPlayablePuzzle(page, id)
    await meetTracksRow(page, plan, board.width)

    const clue = tracksRowClue(page, plan.row)
    await expect(clue).toHaveAttribute('aria-label', /mark remaining empty cells as no track/)
    const lineBox = await page.locator('.tracks-line').nth(plan.row).boundingBox()
    const clueBox = await clue.boundingBox()
    // The button sits inside its line, vertically centred like the readout was.
    expect(clueBox!.y).toBeGreaterThanOrEqual(lineBox!.y - 1)
    expect(clueBox!.y + clueBox!.height).toBeLessThanOrEqual(lineBox!.y + lineBox!.height + 1)
    expect(Math.abs((clueBox!.y + clueBox!.height / 2) - (lineBox!.y + lineBox!.height / 2))).toBeLessThan(2)

    // Crossing never widens the page.
    await tap(page, clue)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })

  test('320px layout keeps a met column clue aligned with its column', async ({ page }) => {
    const id = '2026-09-26-tracks-large'
    const { board } = puzzleFile<TracksFile>(id)
    const plan = planTracksCol(board)
    await page.setViewportSize({ width: 320, height: 568 })
    await openPlayablePuzzle(page, id)
    for (const index of plan.free.slice(0, plan.needed)) await tap(page, cell(page, index))

    const clue = page.getByRole('button', { name: new RegExp(`^Column ${plan.col + 1},`) })
    await expect(clue).toHaveAttribute('aria-label',
      new RegExp(`^Column ${plan.col + 1}, ${plan.clue} of ${plan.clue} tracks, mark remaining empty cells as no track$`))
    const cellBox = await cell(page, plan.col).boundingBox()
    const clueBox = await clue.boundingBox()
    expect(Math.abs((clueBox!.x + clueBox!.width / 2) - (cellBox!.x + cellBox!.width / 2))).toBeLessThan(2)

    await tap(page, clue)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
})

test.describe('Tents met-clue grassing', () => {
  const id = '2026-09-26-tents'

  test('daily 10x10 grasses a met row, preserving tents, trees and grass', async ({ page }) => {
    const { board } = puzzleFile<TentsFile>(id)
    await openPlayablePuzzle(page, id)
    // Row 4 (index 3) wants one tent and holds the tree at cell 35; a tent at
    // cell 34 meets it and pairs with that tree, so no conflict noise.
    const row = 3, tentCell = 34, treeCell = 35
    expect(board.rowClues[row]).toBe(1)
    expect(board.trees).toContain(treeCell)
    await tap(page, cell(page, tentCell))
    await expect(cell(page, tentCell)).toHaveAttribute('data-mark', '1')

    const clue = tentsRowClue(page, row)
    await expect(clue).toHaveAttribute('aria-label',
      `Row ${row + 1}, 1 of 1 tents, mark remaining unknown cells as grass`)
    await tap(page, clue)

    const grassed = Array.from({ length: board.size }, (_, col) => row * board.size + col)
      .filter(index => index !== tentCell && index !== treeCell)
    for (const index of grassed) await expect(cell(page, index)).toHaveAttribute('data-mark', '2')
    // The tent, the tree and cells outside the row are untouched.
    await expect(cell(page, tentCell)).toHaveAttribute('data-mark', '1')
    await expect(cell(page, treeCell)).toHaveAttribute('data-tree', 'true')
    await expect(cell(page, treeCell)).toHaveAttribute('data-mark', '0')
    await expect(cell(page, 0)).toHaveAttribute('data-mark', '0')

    // Nothing left to grass: a second activation writes nothing.
    await expect(clue).toHaveAttribute('aria-label', `Row ${row + 1}, 1 of 1 tents, no unknown cells left to mark as grass`)
    const before = await progressPayload(page, tentsKey(id))
    await tap(page, clue)
    expect(await progressPayload(page, tentsKey(id))).toEqual(before)

    // One undo withdraws the whole grassing; redo brings it back.
    await undoButton(page).click()
    for (const index of grassed) await expect(cell(page, index)).toHaveAttribute('data-mark', '0')
    await expect(cell(page, tentCell)).toHaveAttribute('data-mark', '1')
    await redoButton(page).click()
    for (const index of grassed) await expect(cell(page, index)).toHaveAttribute('data-mark', '2')

    // The grassing survives a reload.
    await page.reload()
    await expect(page.locator('[data-cell]').first()).toBeVisible()
    for (const index of grassed) await expect(cell(page, index)).toHaveAttribute('data-mark', '2')
  })

  test('below-quota clues stay inert and over-quota clues are not buttons', async ({ page }) => {
    await openPlayablePuzzle(page, id)
    // Row 1 wants three tents and holds none.
    await expect(page.locator('.tents-row').nth(0).locator('button.tents-clue')).toHaveCount(0)
    // Two tents in a row that wants one: over, and still not a button.
    await tap(page, cell(page, 34))
    await tap(page, cell(page, 30))
    await expect(tentsRowClue(page, 3)).toHaveAttribute('data-state', 'error')
    await expect(page.locator('.tents-row').nth(3).locator('button.tents-clue')).toHaveCount(0)
  })

  test('keyboard activation grasses the line without painting, and the highlight brush is not disturbed', async ({ page }) => {
    const { board } = puzzleFile<TentsFile>(id)
    await openPlayablePuzzle(page, id)
    await tap(page, cell(page, 34))
    // Choose the Highlight brush: the clue action must not paint or select.
    await page.locator('.tents-picker label', { hasText: 'Highlight' }).click()
    await expect(page.locator('input[aria-label="Highlight"]')).toBeChecked()
    // Focus an empty cell outside the line first: the bubbled Enter must not
    // toggle it (the board ignores keys that are not aimed at a cell).
    const outside = 5
    expect(board.trees).not.toContain(outside)
    await cell(page, outside).focus()
    const clue = tentsRowClue(page, 3)
    await clue.focus()
    await page.keyboard.press('Enter')
    await expect(cell(page, 30)).toHaveAttribute('data-mark', '2')
    await expect(cell(page, 34)).toHaveAttribute('data-mark', '1')
    await expect(cell(page, outside)).toHaveAttribute('data-mark', '0')
    await expect(cell(page, outside)).not.toHaveAttribute('data-selected', 'true')
    // No selection was created and the brush is unchanged.
    await expect(page.locator('button.tents-clear-selection')).toHaveCount(0)
    await expect(page.locator('input[aria-label="Highlight"]')).toBeChecked()
  })

  test('keyboard activation of a column clue grasses the line', async ({ page }) => {
    const { board } = puzzleFile<TentsFile>(id)
    await openPlayablePuzzle(page, id)
    // Column 1 (index 0) wants one tent; cell 0 is free and not a tree.
    expect(board.colClues[0]).toBe(1)
    expect(board.trees).not.toContain(0)
    await tap(page, cell(page, 0))
    const clue = page.getByRole('button', { name: /^Column 1,/ })
    await expect(clue).toHaveAttribute('aria-label',
      /^Column 1, 1 of 1 tents, mark remaining unknown cells as grass$/)
    await clue.focus()
    await page.keyboard.press('Enter')
    await expect(cell(page, 10)).toHaveAttribute('data-mark', '2')
    await expect(cell(page, 0)).toHaveAttribute('data-mark', '1')
  })

  test('320px layout keeps the clue button aligned with its row', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await openPlayablePuzzle(page, id)
    await tap(page, cell(page, 34))
    const clue = tentsRowClue(page, 3)
    await expect(clue).toHaveAttribute('aria-label', /mark remaining unknown cells as grass/)
    const rowBox = await page.locator('.tents-row').nth(3).boundingBox()
    const clueBox = await clue.boundingBox()
    expect(Math.abs((clueBox!.y + clueBox!.height / 2) - (rowBox!.y + rowBox!.height / 2))).toBeLessThan(2)
    await tap(page, clue)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
})

test.describe('Tents local conflict marking', () => {
  const id = '2026-09-26-tents'

  test('only the unsaturable tent-tree component is marked, not every tent', async ({ page }) => {
    const { board } = puzzleFile<TentsFile>(id)
    await openPlayablePuzzle(page, id)
    // Cells 25 and 45 both border only the tree at 35 — two tents, one tree —
    // while cell 39 borders only the tree at 49 on its own. The global matching
    // fails, but only the first cluster is actually broken.
    for (const index of [25, 45, 39]) {
      expect(board.trees).not.toContain(index)
      await tap(page, cell(page, index))
      await expect(cell(page, index)).toHaveAttribute('data-mark', '1')
    }
    await expect(cell(page, 25)).toHaveAttribute('data-conflict', 'true')
    await expect(cell(page, 45)).toHaveAttribute('data-conflict', 'true')
    await expect(cell(page, 39)).toHaveAttribute('data-conflict', 'false')
    await expect(page.locator('.trio-feedback')).toContainText('cannot each be paired with a different tree')

    // Undoing the unrelated tent changes nothing; undoing its cluster mate
    // repairs the component and the marks clear.
    await undoButton(page).click()
    await expect(cell(page, 39)).toHaveAttribute('data-mark', '0')
    await expect(cell(page, 25)).toHaveAttribute('data-conflict', 'true')
    await expect(cell(page, 45)).toHaveAttribute('data-conflict', 'true')
    await undoButton(page).click()
    await expect(cell(page, 25)).toHaveAttribute('data-conflict', 'false')
    await expect(cell(page, 45)).toHaveAttribute('data-conflict', 'false')
  })
})

/**
 * The deliberate mark-lines chooser. The compact gutter clues keep their
 * footprint so a line becoming met never moves the board; this control below
 * the board carries the same transition at the 44x44 CSS pixel target size
 * the specs require, with real non-overlapping geometry at phone and desktop
 * widths, and lists only lines whose mark would change something.
 */
test.describe('Mark completed lines chooser', () => {
  test('tracks chooser targets are >=44x44 and non-overlapping at 320, 390 and desktop widths', async ({ page }) => {
    // This legacy daily ships zero clues, so five lines are genuinely met and
    // eligible from the first render: rows 5-7 and columns 6-7.
    await openPlayablePuzzle(page, '2026-10-10-tracks')
    const toggle = markLinesToggle(page)
    await expect(toggle).toContainText('Mark completed lines (5)')
    await tap(page, toggle)
    await expect(markLinesPanel(page)).toBeVisible()
    for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1280, height: 900 }]) {
      await page.setViewportSize(viewport)
      await expectCompliantChooserTargets(page)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  })

  test('tents chooser targets are >=44x44 and non-overlapping at 320, 390 and desktop widths', async ({ page }) => {
    await openPlayablePuzzle(page, '2026-09-26-tents')
    // A tent at cell 34 meets both its row and its column (each clue 1), and
    // both lines still hold unknown cells, so the chooser offers two lines.
    await tap(page, cell(page, 34))
    const toggle = markLinesToggle(page)
    await expect(toggle).toContainText('Mark completed lines (2)')
    await tap(page, toggle)
    await expect(markLinesPanel(page)).toBeVisible()
    for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1280, height: 900 }]) {
      await page.setViewportSize(viewport)
      await expectCompliantChooserTargets(page)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }
  })

  test('tracks chooser touch selection crosses exactly the chosen line as one move', async ({ page }) => {
    const id = '2026-09-26-tracks-small'
    const { board } = puzzleFile<TracksFile>(id)
    const plan = planTracksRow(board)
    await page.setViewportSize({ width: 390, height: 844 })
    await openPlayablePuzzle(page, id)
    const { pieceCells, maybeCell, remaining } = await meetTracksRow(page, plan, board.width)
    await tap(page, markLinesToggle(page))
    const option = markLinesPanel(page).getByRole('button', {
      name: new RegExp(`^Row ${plan.row + 1}, ${plan.clue} of ${plan.clue} tracks, mark remaining empty cells as no track$`),
    })
    await tap(page, option)
    for (const index of remaining) await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)
    // Everything the gutter clue would preserve is preserved.
    for (const index of pieceCells) expect(await cellContent(page, index)).toBe('a horizontal track')
    expect(await cellContent(page, maybeCell)).toBe('a track, direction not decided')
    for (const index of plan.given) expect(await cellContent(page, index)).toMatch(/^given /)
    await expect(markLinesPanel(page)).toBeHidden()
    await expect(markLinesToggle(page)).toBeFocused()
    // One undo withdraws the whole crossing: the selection was one move.
    await undoButton(page).click()
    for (const index of remaining) expect(await cellContent(page, index)).toBe('empty')
    expect(await cellContent(page, maybeCell)).toBe('a track, direction not decided')
  })

  test('tents chooser touch selection grasses exactly the chosen line as one move', async ({ page }) => {
    const id = '2026-09-26-tents'
    await page.setViewportSize({ width: 390, height: 844 })
    await openPlayablePuzzle(page, id)
    await tap(page, cell(page, 34))
    await tap(page, markLinesToggle(page))
    const option = markLinesPanel(page).getByRole('button', {
      name: /^Row 4, 1 of 1 tents, mark remaining unknown cells as grass$/,
    })
    await tap(page, option)
    const grassed = [30, 31, 32, 33, 36, 37, 38, 39]
    for (const index of grassed) await expect(cell(page, index)).toHaveAttribute('data-mark', '2')
    // The tent and the tree are preserved, and cells outside the row are untouched.
    await expect(cell(page, 34)).toHaveAttribute('data-mark', '1')
    await expect(cell(page, 35)).toHaveAttribute('data-tree', 'true')
    await expect(cell(page, 0)).toHaveAttribute('data-mark', '0')
    await expect(markLinesPanel(page)).toBeHidden()
    await undoButton(page).click()
    for (const index of grassed) await expect(cell(page, index)).toHaveAttribute('data-mark', '0')
    await expect(cell(page, 34)).toHaveAttribute('data-mark', '1')
  })

  test('the chooser lists only lines with something left to mark and opening it writes nothing', async ({ page }) => {
    const id = '2026-09-26-tracks-small'
    const { board } = puzzleFile<TracksFile>(id)
    const plan = planTracksRow(board)
    await openPlayablePuzzle(page, id)
    const { remaining } = await meetTracksRow(page, plan, board.width)
    const toggle = markLinesToggle(page)
    // Opening and closing the chooser is pure view state: no progress write.
    const before = await progressPayload(page, tracksKey(id))
    expect(before).not.toBeNull()
    await tap(page, toggle)
    await expect(markLinesPanel(page)).toBeVisible()
    await tap(page, toggle)
    await expect(markLinesPanel(page)).toBeHidden()
    expect(await progressPayload(page, tracksKey(id))).toEqual(before)

    // Selecting the met row performs the transition, and the row then leaves
    // the chooser because nothing is left to mark in it.
    await tap(page, toggle)
    await tap(page, markLinesPanel(page).getByRole('button', { name: new RegExp(`^Row ${plan.row + 1},`) }))
    for (const index of remaining) await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)
    await tap(page, toggle)
    await expect(markLinesPanel(page).getByRole('button', { name: new RegExp(`^Row ${plan.row + 1},`) })).toHaveCount(0)
  })
})

/**
 * History keys belong to the whole board, not just its cells: while a met
 * clue — row or column, either game — or the mark-lines chooser holds focus
 * after an activation, Ctrl/Command+Z and redo undo immediately, exactly
 * once, without painting. Editing keys stay restricted to cells, and a
 * cell-focused Ctrl+Z keeps its old meaning.
 */
test.describe('Clue-focused keyboard history', () => {
  test('Tracks row clue: Enter then Ctrl+Z and redo undo the crossing in place, without painting', async ({ page }) => {
    const id = '2026-09-26-tracks-small'
    const { board } = puzzleFile<TracksFile>(id)
    const plan = planTracksRow(board)
    await openPlayablePuzzle(page, id)
    const { pieceCells, maybeCell, remaining } = await meetTracksRow(page, plan, board.width)
    const clue = tracksRowClue(page, plan.row)
    await clue.focus()
    await page.keyboard.press('Enter')
    for (const index of remaining) await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)

    // One Ctrl+Z withdraws only the crossing — every placement survives, so
    // the history key was handled exactly once — and nothing was painted.
    await page.keyboard.press('Control+z')
    for (const index of remaining) expect(await cellContent(page, index)).toBe('empty')
    expect(await cellContent(page, maybeCell)).toBe('a track, direction not decided')
    for (const index of pieceCells) expect(await cellContent(page, index)).toBe('a horizontal track')

    await page.keyboard.press('Control+Shift+z')
    for (const index of remaining) await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)

    // Editing keys stay cell-only: 'x' with the clue focused paints nothing.
    await page.keyboard.press('x')
    expect(await cellContent(page, maybeCell)).toBe('a track, direction not decided')
    for (const index of pieceCells) expect(await cellContent(page, index)).toBe('a horizontal track')
  })

  test('Tracks column clue: Enter then Ctrl+Z and redo work from the clue strip', async ({ page }) => {
    const id = '2026-09-26-tracks-small'
    const { board } = puzzleFile<TracksFile>(id)
    const plan = planTracksCol(board)
    await openPlayablePuzzle(page, id)
    for (const index of plan.free.slice(0, plan.needed)) await tap(page, cell(page, index))
    const clue = page.getByRole('button', { name: new RegExp(`^Column ${plan.col + 1},`) })
    await clue.focus()
    await page.keyboard.press('Enter')
    const crossed = plan.free.slice(plan.needed)
    for (const index of crossed) await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)
    await page.keyboard.press('Control+z')
    for (const index of crossed) expect(await cellContent(page, index)).toBe('empty')
    // The placements that met the column survive: exactly one undo happened.
    for (const index of plan.free.slice(0, plan.needed)) expect(await cellContent(page, index)).toBe('a horizontal track')
    await page.keyboard.press('Control+Shift+z')
    for (const index of crossed) await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)
  })

  test('Tents row clue: Space then Ctrl+Z and redo work from the clue', async ({ page }) => {
    await openPlayablePuzzle(page, '2026-09-26-tents')
    await tap(page, cell(page, 34))
    const clue = tentsRowClue(page, 3)
    await clue.focus()
    await page.keyboard.press(' ')
    await expect(cell(page, 30)).toHaveAttribute('data-mark', '2')
    await page.keyboard.press('Control+z')
    await expect(cell(page, 30)).toHaveAttribute('data-mark', '0')
    // The tent survives: exactly one undo happened, and nothing was painted.
    await expect(cell(page, 34)).toHaveAttribute('data-mark', '1')
    await page.keyboard.press('Control+Shift+z')
    await expect(cell(page, 30)).toHaveAttribute('data-mark', '2')
  })

  test('Tents column clue: Enter then Ctrl+Z and redo work from the clue strip', async ({ page }) => {
    await openPlayablePuzzle(page, '2026-09-26-tents')
    await tap(page, cell(page, 0))
    const clue = page.getByRole('button', { name: /^Column 1,/ })
    await clue.focus()
    await page.keyboard.press('Enter')
    await expect(cell(page, 10)).toHaveAttribute('data-mark', '2')
    await page.keyboard.press('Control+z')
    await expect(cell(page, 10)).toHaveAttribute('data-mark', '0')
    await expect(cell(page, 0)).toHaveAttribute('data-mark', '1')
    await page.keyboard.press('Control+Shift+z')
    await expect(cell(page, 10)).toHaveAttribute('data-mark', '2')
  })

  test('cell-focused Ctrl+Z still undoes exactly one move in both games', async ({ page }) => {
    const id = '2026-09-26-tracks-small'
    const { board } = puzzleFile<TracksFile>(id)
    const plan = planTracksRow(board)
    await openPlayablePuzzle(page, id)
    const { pieceCells, maybeCell } = await meetTracksRow(page, plan, board.width)
    // Focus is on the ? cell after meeting the row; one Ctrl+Z withdraws the
    // ? and nothing else — the moved handler must not double-fire.
    await page.keyboard.press('Control+z')
    expect(await cellContent(page, maybeCell)).toBe('empty')
    for (const index of pieceCells) expect(await cellContent(page, index)).toBe('a horizontal track')
    await page.keyboard.press('Control+Shift+z')
    expect(await cellContent(page, maybeCell)).toBe('a track, direction not decided')

    await openPlayablePuzzle(page, '2026-09-26-tents')
    await cell(page, 30).focus()
    await page.keyboard.press('1')
    await expect(cell(page, 30)).toHaveAttribute('data-mark', '1')
    await page.keyboard.press('Control+z')
    await expect(cell(page, 30)).toHaveAttribute('data-mark', '0')
    await page.keyboard.press('Control+Shift+z')
    await expect(cell(page, 30)).toHaveAttribute('data-mark', '1')
  })

  test('the chooser is keyboard operable end to end and Ctrl+Z undoes from its toggle', async ({ page }) => {
    const id = '2026-09-26-tracks-small'
    const { board } = puzzleFile<TracksFile>(id)
    const plan = planTracksRow(board)
    await openPlayablePuzzle(page, id)
    const { pieceCells, maybeCell, remaining } = await meetTracksRow(page, plan, board.width)
    const toggle = markLinesToggle(page)
    await toggle.focus()
    await page.keyboard.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await expect(markLinesPanel(page)).toBeVisible()
    const option = markLinesPanel(page).getByRole('button', { name: new RegExp(`^Row ${plan.row + 1},`) })
    await option.focus()
    await page.keyboard.press('Enter')
    for (const index of remaining) await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)
    await expect(markLinesPanel(page)).toBeHidden()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')
    await expect(toggle).toBeFocused()
    // Ctrl+Z from the toggle undoes immediately; the placements survive.
    await page.keyboard.press('Control+z')
    for (const index of remaining) expect(await cellContent(page, index)).toBe('empty')
    expect(await cellContent(page, maybeCell)).toBe('a track, direction not decided')
    for (const index of pieceCells) expect(await cellContent(page, index)).toBe('a horizontal track')
    // Escape closes the chooser from the toggle and from inside the panel.
    await page.keyboard.press('Enter')
    await expect(markLinesPanel(page)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(markLinesPanel(page)).toBeHidden()
    await expect(toggle).toBeFocused()
    await page.keyboard.press('Enter')
    await option.focus()
    await page.keyboard.press('Escape')
    await expect(markLinesPanel(page)).toBeHidden()
    await expect(toggle).toBeFocused()
  })
})

/**
 * Docs screenshot capture, opt-in via CLUE_ACTION_SCREENSHOTS=1 and limited to
 * the iPhone project so the images show the narrow-phone layout. Themes are
 * switched through the app's own theme buttons, like a player would.
 */
test.describe('docs screenshots', () => {
  test('capture met-clue marking, the mark-lines chooser and local conflicts', async ({ page }, info) => {
    if (!process.env['CLUE_ACTION_SCREENSHOTS'] || info.project.name !== 'iphone') return
    /**
     * The stages save progress on pagehide, so clearing storage and reloading
     * cannot produce a fresh board — the outgoing page writes its state back
     * during unload, after the clear. An init script clears storage before
     * the app's own scripts run on every navigation, so each session below
     * starts from a genuinely empty board even when it reopens the same puzzle.
     */
    await page.addInitScript(() => {
      try { localStorage.clear() } catch { /* opaque origin */ }
    })
    /** Open a puzzle with no saved progress, so each theme starts clean. */
    const freshOpen = async (id: string) => {
      await openPlayablePuzzle(page, id)
      // A same-URL goto can be a same-document navigation that never reloads
      // the app, so force one; the init script above then clears storage
      // before the app's scripts run, whatever the outgoing page saved.
      await page.reload()
      await expect(page.locator('[data-cell]').first()).toBeVisible()
      await dismissOnboarding(page)
    }
    for (const theme of ['Light', 'Dark'] as const) {
      const tracksId = '2026-09-26-tracks-small'
      const { board } = puzzleFile<TracksFile>(tracksId)
      const plan = planTracksRow(board)
      await freshOpen(tracksId)
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
      const { remaining } = await meetTracksRow(page, plan, board.width)
      // The chooser open, offering the met row at full target size. It sits
      // below the board, so the shot scrolls to the bottom of the page.
      await tap(page, markLinesToggle(page))
      await expect(markLinesPanel(page)).toBeVisible()
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.screenshot({ path: `../docs/screenshots/tracks/mark-lines-chooser-${theme.toLowerCase()}.png`, scale: 'css' })
      await tap(page, markLinesToggle(page))
      await expect(markLinesPanel(page)).toBeHidden()
      await tap(page, tracksRowClue(page, plan.row))
      for (const index of remaining) await expect(cell(page, index)).toHaveAttribute('aria-label', /marked out/)
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: `../docs/screenshots/tracks/met-clue-marking-${theme.toLowerCase()}.png`, scale: 'css' })

      const tentsId = '2026-09-26-tents'
      // The chooser open on a fresh board: a tent at cell 34 meets its row
      // and its column, both still holding unknown cells, and pairs with the
      // adjacent tree so no conflict noise appears.
      await freshOpen(tentsId)
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
      await tap(page, cell(page, 34))
      await expect(cell(page, 34)).toHaveAttribute('data-conflict', 'false')
      await tap(page, markLinesToggle(page))
      await expect(markLinesPanel(page)).toBeVisible()
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
      await page.screenshot({ path: `../docs/screenshots/tents/mark-lines-chooser-${theme.toLowerCase()}.png`, scale: 'css' })

      await freshOpen(tentsId)
      await page.getByRole('button', { name: theme, exact: true }).click()
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme.toLowerCase())
      // A tent at cell 39 meets row 4 (index 3); grassing it preserves the tent.
      await tap(page, cell(page, 39))
      await tap(page, tentsRowClue(page, 3))
      await expect(cell(page, 30)).toHaveAttribute('data-mark', '2')
      await expect(cell(page, 39)).toHaveAttribute('data-mark', '1')
      // The conflict pair at cells 25 and 45 shares only tree 35; the tent at
      // 39 keeps its own tree and stays unmarked.
      for (const index of [25, 45]) await tap(page, cell(page, index))
      await expect(cell(page, 25)).toHaveAttribute('data-conflict', 'true')
      await expect(cell(page, 39)).toHaveAttribute('data-conflict', 'false')
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.screenshot({ path: `../docs/screenshots/tents/met-clue-grassing-${theme.toLowerCase()}.png`, scale: 'css' })
    }
  })
})
