import { expect, test } from '@playwright/test'
import { cell, openPlayablePuzzle, undoButton, redoButton } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Route-drawing integration tests. These drive real pointer events through
 * the browser (not synthetic prefilled progress) to verify:
 *
 * - Preview is computed from the pre-stroke snapshot, so backtracking
 *   cleanly withdraws cells (no phantom paint).
 * - A fully retracted stroke restores the exact pre-stroke board, including
 *   overwritten ? notes and track tiles.
 * - pointercancel restores the snapshot with no undo entry and no write.
 * - Givens are never drawn through when incompatible.
 * - One stroke is one undo entry.
 *
 * Runs on chromium, webkit, and iphone (touch emulation) projects.
 *
 * Cell aria-labels have the form:
 *   "Row N, column M, <content>, row X of Y, column X of Y[...]"
 * The row/column counts in the label change as other cells are edited, so
 * tests compare the *content* portion (between the position and the first
 * ", row " segment) rather than the full label.
 */

/** Extract the content portion of a cell's aria-label (the "what" text). */
function contentOf(label: string | null): string {
  if (label === null) return ''
  // "Row N, column M, <content>, row X of Y..." → extract <content>.
  // Content may itself contain commas (e.g. "a track, direction not decided"),
  // so match up to the ", row " segment that begins the count summary.
  const match = label.match(/^Row \d+, column \d+, (.+?), row \d+ of \d+/)
  return match?.[1] ?? label
}

/** Find two adjacent non-given cells in the same row, returns their indices. */
async function adjacentFreePair(page: import('@playwright/test').Page) {
  return page.evaluate(() => {
    const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
    const size = Math.sqrt(cells.length)
    const free = cells
      .map((c) => ({ index: Number(c.dataset.cell), given: c.classList.contains('given') }))
      .filter((c) => !c.given)
    for (const c of free) {
      const right = c.index % size < size - 1 ? c.index + 1 : -1
      if (right >= 0 && free.some((f) => f.index === right)) {
        return { from: c.index, to: right, size }
      }
    }
    return null
  })
}

/** Drag through a sequence of cells using real mouse/pointer events. */
async function dragThrough(
  page: import('@playwright/test').Page,
  cells: number[],
  options: { steps?: number } = {},
) {
  const points: Array<{ x: number; y: number }> = []
  for (const index of cells) {
    const box = await cell(page, index).boundingBox()
    if (!box) throw new Error(`no bounding box for cell ${index}`)
    points.push({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
  }
  const first = points[0]!
  await page.mouse.move(first.x, first.y)
  await page.mouse.down()
  for (let i = 1; i < points.length; i += 1) {
    const pt = points[i]!
    await page.mouse.move(pt.x, pt.y, { steps: options.steps ?? 3 })
  }
  await page.mouse.up()
}

/** Read the content portion of a cell's aria-label. */
async function cellContent(page: import('@playwright/test').Page, index: number) {
  return contentOf(await cell(page, index).getAttribute('aria-label'))
}

test.describe('Train Tracks route drawing', () => {
  test('draw mode toggle is discoverable and switches board class', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    const toggle = page.getByRole('button', { name: 'Draw route' })
    await expect(toggle).toBeVisible()
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.board.draw-mode')).toHaveCount(1)
  })

  test('dragging lays a route; one stroke is one undo entry', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await page.getByRole('button', { name: 'Draw route' }).click()

    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()

    const beforeFrom = await cellContent(page, pair!.from)
    const beforeTo = await cellContent(page, pair!.to)

    await dragThrough(page, [pair!.from, pair!.to])

    // Both cells changed from their pre-stroke content.
    expect(await cellContent(page, pair!.from)).not.toBe(beforeFrom)
    expect(await cellContent(page, pair!.to)).not.toBe(beforeTo)

    // One undo restores both cells.
    await undoButton(page).click()
    expect(await cellContent(page, pair!.from)).toBe(beforeFrom)
    expect(await cellContent(page, pair!.to)).toBe(beforeTo)

    // Redo re-applies both.
    await redoButton(page).click()
    expect(await cellContent(page, pair!.from)).not.toBe(beforeFrom)
    expect(await cellContent(page, pair!.to)).not.toBe(beforeTo)
  })

  test('partial retrace withdraws the retracted cells from preview', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await page.getByRole('button', { name: 'Draw route' }).click()

    // Find three collinear free cells in a row.
    const triple = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      const size = Math.sqrt(cells.length)
      const free = new Set(
        cells
          .map((c) => ({ index: Number(c.dataset.cell), given: c.classList.contains('given') }))
          .filter((c) => !c.given)
          .map((c) => c.index),
      )
      for (const index of free) {
        const col = index % size
        if (col + 2 < size && free.has(index + 1) && free.has(index + 2)) {
          return [index, index + 1, index + 2]
        }
      }
      return null
    })
    expect(triple).not.toBeNull()
    const [a, b, c] = triple! as [number, number, number]

    const beforeA = await cellContent(page, a)
    const beforeB = await cellContent(page, b)
    const beforeC = await cellContent(page, c)

    // Drag a → b → c, then back to b (retracting c), then release.
    await dragThrough(page, [a, b, c, b])

    // Cells a and b were drawn; cell c was retracted before release.
    expect(await cellContent(page, a)).not.toBe(beforeA)
    expect(await cellContent(page, b)).not.toBe(beforeB)
    expect(await cellContent(page, c)).toBe(beforeC)
  })

  test('fully retracted stroke restores exact pre-stroke state including overwritten notes', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)

    // First, place a ? note on a free cell using the picker + tap.
    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()
    await page.locator('.track-picker label[title*="direction not decided"]').click()
    await cell(page, pair!.from).click()
    const withNote = await cellContent(page, pair!.from)
    expect(withNote).toContain('direction not decided')

    // Now enable draw mode and drag from that cell to its neighbour and back.
    await page.getByRole('button', { name: 'Draw route' }).click()
    await dragThrough(page, [pair!.from, pair!.to, pair!.from])

    // The ? note must be restored exactly — the stroke was fully retracted.
    expect(await cellContent(page, pair!.from)).toBe(withNote)
    // The neighbour cell was never committed.
    expect(await cellContent(page, pair!.to)).toBe('empty')

    // The fully retracted stroke created no undo entry: a single undo
    // reverses the ? note placement (the only prior move), not the stroke.
    await undoButton(page).click()
    expect(await cellContent(page, pair!.from)).toBe('empty')
  })

  test('pointercancel restores the snapshot with no undo entry', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await page.getByRole('button', { name: 'Draw route' }).click()

    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()
    const beforeFrom = await cellContent(page, pair!.from)
    const beforeTo = await cellContent(page, pair!.to)

    // Dispatch pointerdown + pointermove + pointercancel via the browser's
    // event system to simulate an interrupted gesture (e.g. a system gesture
    // taking over on touch devices).
    await page.evaluate(
      ({ from, to }) => {
        const cellEl = (i: number) => document.querySelector(`[data-cell="${i}"]`)!
        const center = (i: number) => {
          const r = cellEl(i).getBoundingClientRect()
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
        }
        const a = center(from)
        const b = center(to)
        const fire = (type: string, target: Element, x: number, y: number) => {
          target.dispatchEvent(
            new PointerEvent(type, {
              bubbles: true,
              cancelable: true,
              pointerId: 1,
              pointerType: 'touch',
              clientX: x,
              clientY: y,
              button: 0,
              buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1,
              isPrimary: true,
            }),
          )
        }
        fire('pointerdown', cellEl(from), a.x, a.y)
        fire('pointermove', document.querySelector('[role="grid"]')!, b.x, b.y)
        fire('pointercancel', document.querySelector('[role="grid"]')!, b.x, b.y)
      },
      { from: pair!.from, to: pair!.to },
    )

    // Both cells restored to their pre-stroke content.
    expect(await cellContent(page, pair!.from)).toBe(beforeFrom)
    expect(await cellContent(page, pair!.to)).toBe(beforeTo)
    // No undo entry.
    await expect(undoButton(page)).toBeDisabled()
  })

  test('route drawing never changes a given piece', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await page.getByRole('button', { name: 'Draw route' }).click()

    // Find a given cell and a free orthogonal neighbour.
    const setup = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      const size = Math.sqrt(cells.length)
      for (const c of cells) {
        if (!c.classList.contains('given')) continue
        const index = Number(c.dataset.cell)
        const col = index % size
        const row = Math.floor(index / size)
        // Try each orthogonal neighbour.
        for (const [dr, dc] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as Array<[number, number]>) {
          const nr = row + dr
          const nc = col + dc
          if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue
          const neighbour = cells.find((x) => Number(x.dataset.cell) === nr * size + nc)
          if (neighbour && !neighbour.classList.contains('given')) {
            return { given: index, free: nr * size + nc }
          }
        }
      }
      return null
    })

    if (setup) {
      const givenContentBefore = await cellContent(page, setup.given)
      // Drag from the free cell into the given. The given's content must not change.
      await dragThrough(page, [setup.free, setup.given])
      expect(await cellContent(page, setup.given)).toBe(givenContentBefore)
      expect(await cellContent(page, setup.given)).toContain('given')
    }
    // If no suitable given+free pair exists on this board, the test is a no-op
    // (the domain-level tests cover the rejection logic exhaustively).
  })

  test('clue counts show non-color status distinctions', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    // Every clue carries a data-status attribute.
    const statuses = await page.locator('.tracks-count[data-status]').evaluateAll((els) =>
      els.map((el) => ({
        status: el.getAttribute('data-status'),
        count: el.getAttribute('data-count'),
      })),
    )
    expect(statuses.length).toBeGreaterThan(0)
    for (const { status } of statuses) {
      expect(['under', 'met', 'over']).toContain(status)
    }
  })

  test('brush mode drag still paints notes across cells when draw mode is off', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    // Draw mode is off by default. Select the cross brush and drag across two cells.
    await page.locator('.track-picker label[title*="Marked out"]').click()

    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()

    await dragThrough(page, [pair!.from, pair!.to])

    // Both cells should show the cross mark.
    expect(await cellContent(page, pair!.from)).toBe('marked out')
    expect(await cellContent(page, pair!.to)).toBe('marked out')
  })

  test('keyboard editing is unchanged in draw mode', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await page.getByRole('button', { name: 'Draw route' }).click()

    // Focus a cell and use keyboard shortcuts.
    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()
    await cell(page, pair!.from).focus()
    await page.keyboard.press('x')
    expect(await cellContent(page, pair!.from)).toBe('marked out')

    await page.keyboard.press('?')
    expect(await cellContent(page, pair!.from)).toBe('a track, direction not decided')

    await page.keyboard.press('Delete')
    expect(await cellContent(page, pair!.from)).toBe('empty')
  })
})
