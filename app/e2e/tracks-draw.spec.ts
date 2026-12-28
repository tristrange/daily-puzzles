import { expect, test } from '@playwright/test'
import { cell, openPlayablePuzzle, undoButton, redoButton } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Route-drawing integration tests. These drive real pointer events through
 * the browser (not synthetic prefilled progress) to verify:
 *
 * - The pencil is the tenth exclusive radio in the picker's single radiogroup.
 * - Selecting the pencil unselects any brush and vice versa (one checked radio).
 * - A tap with the pencil places the omnidirectional ? (MAYBE).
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

/** The pencil radio in the track picker (for assertions). */
function pencilRadio(page: import('@playwright/test').Page) {
  return page.getByRole('radio', { name: 'Draw route' })
}

/**
 * Select a picker tool by clicking its label. The radio inputs are visually
 * hidden (`.sr-only`), so Playwright cannot click them directly — the label
 * that wraps each input is the click target, same as a real pointer.
 */
function pickTool(page: import('@playwright/test').Page, title: string) {
  return page.locator(`.track-picker label[title="${title}"]`).click()
}

/** Select the pencil tool. */
async function selectPencil(page: import('@playwright/test').Page) {
  await pickTool(page, 'Draw route')
}

test.describe('Train Tracks route drawing', () => {
  test('pencil is the tenth exclusive radio; selecting it switches board class', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    const pencil = pencilRadio(page)
    await expect(pencil).toBeVisible()
    await expect(pencil).not.toBeChecked()
    await expect(page.locator('.board.draw-mode')).toHaveCount(0)

    await selectPencil(page)
    await expect(pencil).toBeChecked()
    await expect(page.locator('.board.draw-mode')).toHaveCount(1)

    // Selecting a brush unselects the pencil.
    await pickTool(page, 'Marked out')
    await expect(pencil).not.toBeChecked()
    await expect(page.locator('.board.draw-mode')).toHaveCount(0)
  })

  test('picker holds exactly ten equal radios in one group, each >=44px', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    const picker = page.locator('.tool-picker.track-picker')
    await expect(picker).toBeVisible()

    // Ten native radios in a single radiogroup — no separate toggle button.
    await expect(picker.locator('input[type="radio"]')).toHaveCount(10)
    await expect(picker).toHaveAttribute('role', 'radiogroup')
    await expect(page.locator('button.draw-mode-toggle')).toHaveCount(0)
    await expect(picker.locator('[aria-pressed]')).toHaveCount(0)

    // All ten radios share one group name (one tab stop, arrow navigation).
    const names = await picker.locator('input[type="radio"]').evaluateAll((els) =>
      [...new Set(els.map((el) => (el as HTMLInputElement).name))],
    )
    expect(names).toHaveLength(1)

    // Every face measures at least 44x44 CSS pixels and they are all the same size.
    const faces = picker.locator('.tool-face')
    await expect(faces).toHaveCount(10)
    const boxes: { width: number; height: number }[] = []
    for (let i = 0; i < 10; i += 1) {
      const box = await faces.nth(i).boundingBox()
      expect(box, `face ${i}`).not.toBeNull()
      expect(box!.width, `face ${i} width`).toBeGreaterThanOrEqual(44)
      expect(box!.height, `face ${i} height`).toBeGreaterThanOrEqual(44)
      boxes.push({ width: box!.width, height: box!.height })
    }
    // All ten faces are equal-sized.
    for (const box of boxes) {
      expect(Math.abs(box.width - boxes[0]!.width)).toBeLessThan(1)
      expect(Math.abs(box.height - boxes[0]!.height)).toBeLessThan(1)
    }
  })

  test('picker targets stay >=44px and the page has no horizontal overflow at 320, 390, iPad and desktop widths', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 810, height: 1080 },
      { width: 1280, height: 900 },
    ]) {
      await page.setViewportSize(viewport)
      const faces = page.locator('.tool-picker.track-picker .tool-face')
      await expect(faces).toHaveCount(10)
      for (let i = 0; i < 10; i += 1) {
        const box = await faces.nth(i).boundingBox()
        expect(box!.width, `${viewport.width}px face ${i} width`).toBeGreaterThanOrEqual(44)
        expect(box!.height, `${viewport.width}px face ${i} height`).toBeGreaterThanOrEqual(44)
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `${viewport.width}px horizontal overflow`,
      ).toBe(true)
    }
  })

  test('exactly one radio is checked across pencil -> cross -> pencil transitions', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    const picker = page.locator('.tool-picker.track-picker')
    const checkedCount = () => picker.locator('input[type="radio"]:checked').count()

    // Default: one brush checked, pencil not.
    await expect(await checkedCount()).toBe(1)
    await expect(pencilRadio(page)).not.toBeChecked()

    // Pencil -> cross: pencil unchecks, cross checks, still exactly one.
    await selectPencil(page)
    await expect(await checkedCount()).toBe(1)
    await expect(pencilRadio(page)).toBeChecked()

    await pickTool(page, 'Marked out')
    await expect(await checkedCount()).toBe(1)
    await expect(pencilRadio(page)).not.toBeChecked()
    await expect(page.getByRole('radio', { name: 'Marked out' })).toBeChecked()

    // Cross -> pencil: cross unchecks, pencil checks, still exactly one.
    await selectPencil(page)
    await expect(await checkedCount()).toBe(1)
    await expect(pencilRadio(page)).toBeChecked()
    await expect(page.getByRole('radio', { name: 'Marked out' })).not.toBeChecked()
  })

  test('the undecided note uses the track stub glyph in both picker and board cells', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    // The picker face for the undecided brush renders the SVG glyph.
    const pickerGlyph = page.locator('.track-picker .undecided-track')
    await expect(pickerGlyph).toHaveCount(1)
    await expect(pickerGlyph.locator('.undecided-stubs')).toHaveCount(1)
    await expect(pickerGlyph.locator('.undecided-question')).toHaveCount(1)

    // Place a ? on a free cell; the board cell renders the same SVG glyph.
    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()
    await page.locator('.track-picker label[title*="direction not decided"]').click()
    await cell(page, pair!.from).click()
    const cellGlyph = cell(page, pair!.from).locator('.undecided-track')
    await expect(cellGlyph).toHaveCount(1)
    await expect(cellGlyph.locator('.undecided-stubs')).toHaveCount(1)
    await expect(cellGlyph.locator('.undecided-question')).toHaveCount(1)
    // The cell still reads as undecided track to a screen reader.
    expect(await cellContent(page, pair!.from)).toBe('a track, direction not decided')
  })

  test('the radiogroup contains all ten radios in the accessibility snapshot', async ({ page }) => {
    // All ten entries — nine brushes and the pencil — are native radios inside
    // the one radiogroup. There is no separate toggle button and no wrapper
    // box splitting the group.
    await openPlayablePuzzle(page, PUZZLES.tracks)
    const snapshot = await page.locator('.tool-picker.track-picker').ariaSnapshot()
    expect(snapshot).toContain('radiogroup')
    expect(snapshot).toContain('"What to put in a cell"')
    // Ten radios inside the group.
    expect(snapshot.match(/- radio /g)).toHaveLength(10)
    // The pencil is a radio, not a button.
    expect(snapshot).toContain('radio "Draw route"')
    expect(snapshot).not.toContain('button "Draw route"')
  })

  test('a single tap with the pencil places the omnidirectional ? (MAYBE)', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await selectPencil(page)

    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()

    // A tap (pointer down + up on the same cell, no drag) places MAYBE.
    await cell(page, pair!.from).click()
    expect(await cellContent(page, pair!.from)).toBe('a track, direction not decided')

    // The ? is one undoable move.
    await undoButton(page).click()
    expect(await cellContent(page, pair!.from)).toBe('empty')
    await redoButton(page).click()
    expect(await cellContent(page, pair!.from)).toBe('a track, direction not decided')
  })

  test('dragging with the pencil lays a route; one stroke is one undo entry', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await selectPencil(page)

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
    await selectPencil(page)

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

    // Now select the pencil and drag from that cell to its neighbour and back.
    await selectPencil(page)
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
    await selectPencil(page)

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
    await selectPencil(page)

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

  test('brush drag still paints notes across cells when a brush is selected', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    // Select the cross brush (not the pencil) and drag across two cells.
    await pickTool(page, 'Marked out')

    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()

    await dragThrough(page, [pair!.from, pair!.to])

    // Both cells should show the cross mark.
    expect(await cellContent(page, pair!.from)).toBe('marked out')
    expect(await cellContent(page, pair!.to)).toBe('marked out')
  })

  test('multi-cell brush paint works across all normal brushes', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)

    // Find three collinear free cells.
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

    // Cross brush: drag paints × across all three.
    await pickTool(page, 'Marked out')
    await dragThrough(page, [a, b, c])
    expect(await cellContent(page, a)).toBe('marked out')
    expect(await cellContent(page, b)).toBe('marked out')
    expect(await cellContent(page, c)).toBe('marked out')
    await undoButton(page).click()

    // Maybe brush: drag paints ? across all three.
    await page.locator('.track-picker label[title*="direction not decided"]').click()
    await dragThrough(page, [a, b, c])
    expect(await cellContent(page, a)).toBe('a track, direction not decided')
    expect(await cellContent(page, b)).toBe('a track, direction not decided')
    expect(await cellContent(page, c)).toBe('a track, direction not decided')
    await undoButton(page).click()

    // Horizontal track brush: drag paints the piece across all three.
    await pickTool(page, 'A horizontal track')
    await dragThrough(page, [a, b, c])
    expect(await cellContent(page, a)).toBe('a horizontal track')
    expect(await cellContent(page, b)).toBe('a horizontal track')
    expect(await cellContent(page, c)).toBe('a horizontal track')
  })

  test('keyboard editing is unchanged when the pencil is selected', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await selectPencil(page)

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

  test('keyboard Enter with the pencil selected places ?', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await selectPencil(page)

    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()
    await cell(page, pair!.from).focus()
    await page.keyboard.press('Enter')
    expect(await cellContent(page, pair!.from)).toBe('a track, direction not decided')
  })

  test('rejected diagonal move does not fall back to brush on release', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await selectPencil(page)

    // Find a free cell with a diagonal free neighbour.
    const diag = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      const size = Math.sqrt(cells.length)
      const free = new Set(
        cells
          .map((c) => ({ index: Number(c.dataset.cell), given: c.classList.contains('given') }))
          .filter((c) => !c.given)
          .map((c) => c.index),
      )
      for (const index of free) {
        const row = Math.floor(index / size)
        const col = index % size
        if (row + 1 < size && col + 1 < size && free.has(index + size + 1)) {
          return { from: index, diagonal: index + size + 1 }
        }
      }
      return null
    })
    expect(diag).not.toBeNull()

    const beforeFrom = await cellContent(page, diag!.from)
    const beforeDiag = await cellContent(page, diag!.diagonal)

    // Drag from the free cell to its diagonal neighbour. The diagonal move is
    // rejected by extendRoutePath, but the gesture is marked as moved.
    await dragThrough(page, [diag!.from, diag!.diagonal])

    // Neither cell should have the brush applied — the rejected move must not
    // fall back to tap/brush on release.
    expect(await cellContent(page, diag!.from)).toBe(beforeFrom)
    expect(await cellContent(page, diag!.diagonal)).toBe(beforeDiag)
  })

  test('drawn route survives a daily reload', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await selectPencil(page)

    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()

    await dragThrough(page, [pair!.from, pair!.to])

    const afterFrom = await cellContent(page, pair!.from)
    const afterTo = await cellContent(page, pair!.to)
    expect(afterFrom).not.toBe('empty')
    expect(afterTo).not.toBe('empty')

    // Reload the page — the drawn route must persist.
    await page.reload()
    await expect(page.locator('article.puzzle')).toBeVisible()

    expect(await cellContent(page, pair!.from)).toBe(afterFrom)
    expect(await cellContent(page, pair!.to)).toBe(afterTo)
  })

  test('two strokes: second stroke bends to preserve the first stroke connection', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await selectPencil(page)

    // Find an L-shaped trio of free cells: a → b (horizontal), b → c (vertical).
    const trio = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
      const size = Math.sqrt(cells.length)
      const free = new Set(
        cells
          .map((c) => ({ index: Number(c.dataset.cell), given: c.classList.contains('given') }))
          .filter((c) => !c.given)
          .map((c) => c.index),
      )
      for (const index of free) {
        const row = Math.floor(index / size)
        const col = index % size
        // a=index, b=index+1 (east), c=index+1+size (south of b)
        if (col + 1 < size && row + 1 < size) {
          const b = index + 1
          const c = b + size
          if (free.has(b) && free.has(c)) return { a: index, b, c }
        }
      }
      return null
    })
    expect(trio).not.toBeNull()
    const { a, b, c } = trio!

    // First stroke: a → b (horizontal).
    await dragThrough(page, [a, b])
    const afterB = await cellContent(page, b)
    expect(afterB).not.toBe('empty')

    // Second stroke: start from b (which now has a horizontal piece with a
    // connected W arm to a) and drag south to c. The endpoint at b should bend
    // to preserve the W connection while adding an S arm.
    await dragThrough(page, [b, c])

    // Cell b should now hold a corner piece (not the straight horizontal from
    // stroke 1), and cell a should be untouched.
    const bContent = await cellContent(page, b)
    expect(bContent).toContain('turning')
    expect(await cellContent(page, a)).not.toBe('empty')
    expect(await cellContent(page, c)).not.toBe('empty')
  })

  test('right-click erase is unchanged regardless of selected tool', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)

    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()

    // Place a cross with the cross brush.
    await pickTool(page, 'Marked out')
    await cell(page, pair!.from).click()
    expect(await cellContent(page, pair!.from)).toBe('marked out')

    // Switch to the pencil, then right-click to erase.
    await selectPencil(page)
    await cell(page, pair!.from).click({ button: 'right' })
    expect(await cellContent(page, pair!.from)).toBe('empty')
    // The pencil is still the selected tool after the right-click.
    await expect(pencilRadio(page)).toBeChecked()
  })
})

test.describe('Train Tracks route drawing — true touch input', () => {
  /**
   * Dispatch a real touch drag via CDP Input.dispatchTouchEvent (Chromium) or
   * synthetic touch pointer events with awaited frames (WebKit/Firefox).
   * page.mouse in an iPhone viewport is NOT touch — these tests use the actual
   * touch input path.
   */
  async function touchDrag(
    page: import('@playwright/test').Page,
    cells: number[],
  ) {
    const points: Array<{ x: number; y: number }> = []
    for (const index of cells) {
      const box = await cell(page, index).boundingBox()
      if (!box) throw new Error(`no bounding box for cell ${index}`)
      points.push({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
    }

    const isChromium = page.context().browser()?.browserType().name() === 'chromium'

    if (isChromium) {
      const client = await page.context().newCDPSession(page)
      const first = points[0]!
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: first.x, y: first.y, id: 1 }],
      })
      for (let i = 1; i < points.length; i += 1) {
        const pt = points[i]!
        // Separate awaited frames so each move is processed independently.
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))))
        await client.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: pt.x, y: pt.y, id: 1 }],
        })
      }
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))))
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchEnd',
        touchPoints: [],
      })
      await client.detach()
    } else {
      // WebKit/Firefox: dispatch pointer events with pointerType 'touch' and
      // awaited animation frames between each move.
      const first = points[0]!
      await page.evaluate(
        ({ x, y }) => {
          const el = document.elementFromPoint(x, y)
          el?.dispatchEvent(
            new PointerEvent('pointerdown', {
              bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
              clientX: x, clientY: y, button: 0, buttons: 1, isPrimary: true,
            }),
          )
        },
        first,
      )
      for (let i = 1; i < points.length; i += 1) {
        const pt = points[i]!
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))))
        await page.evaluate(
          ({ x, y }) => {
            const el = document.elementFromPoint(x, y) ?? document.querySelector('[role="grid"]')
            el?.dispatchEvent(
              new PointerEvent('pointermove', {
                bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
                clientX: x, clientY: y, button: 0, buttons: 1, isPrimary: true,
              }),
            )
          },
          pt,
        )
      }
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))))
      const last = points[points.length - 1]!
      await page.evaluate(
        ({ x, y }) => {
          const el = document.elementFromPoint(x, y) ?? document.querySelector('[role="grid"]')
          el?.dispatchEvent(
            new PointerEvent('pointerup', {
              bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
              clientX: x, clientY: y, button: 0, buttons: 0, isPrimary: true,
            }),
          )
        },
        last,
      )
    }
  }

  test('true touch drag with the pencil lays a route', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await selectPencil(page)

    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()

    const beforeFrom = await cellContent(page, pair!.from)
    const beforeTo = await cellContent(page, pair!.to)

    await touchDrag(page, [pair!.from, pair!.to])

    expect(await cellContent(page, pair!.from)).not.toBe(beforeFrom)
    expect(await cellContent(page, pair!.to)).not.toBe(beforeTo)

    // One undo restores both.
    await undoButton(page).click()
    expect(await cellContent(page, pair!.from)).toBe(beforeFrom)
    expect(await cellContent(page, pair!.to)).toBe(beforeTo)
  })

  test('true touch tap with the pencil places ?', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await selectPencil(page)

    const pair = await adjacentFreePair(page)
    expect(pair).not.toBeNull()

    // A single touch tap (no movement) places MAYBE.
    const box = await cell(page, pair!.from).boundingBox()
    expect(box).not.toBeNull()
    const isChromium = page.context().browser()?.browserType().name() === 'chromium'
    if (isChromium) {
      const client = await page.context().newCDPSession(page)
      await client.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: box!.x + box!.width / 2, y: box!.y + box!.height / 2, id: 1 }],
      })
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))))
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await client.detach()
    } else {
      // WebKit/Firefox: dispatch pointerdown, wait a frame so React attaches
      // the window-level pointerup listener, then dispatch pointerup.
      await page.evaluate(
        ({ x, y }) => {
          const el = document.elementFromPoint(x, y)
          el?.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
            clientX: x, clientY: y, button: 0, buttons: 1, isPrimary: true,
          }))
        },
        { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
      )
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))))
      await page.evaluate(
        ({ x, y }) => {
          const el = document.elementFromPoint(x, y) ?? document.querySelector('[role="grid"]')
          el?.dispatchEvent(new PointerEvent('pointerup', {
            bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
            clientX: x, clientY: y, button: 0, buttons: 0, isPrimary: true,
          }))
        },
        { x: box!.x + box!.width / 2, y: box!.y + box!.height / 2 },
      )
    }

    expect(await cellContent(page, pair!.from)).toBe('a track, direction not decided')
  })

  test('large daily board touch route bends, retracts and survives reload @smoke', async ({ page }) => {
    await openPlayablePuzzle(page, '2026-12-27-tracks-large')
    await selectPencil(page)
    await page.locator('.tracks').scrollIntoViewIfNeeded()
    const a = await page.evaluate(() => {
      const cells = [...document.querySelectorAll<HTMLElement>('[role="grid"] [data-cell]')]
      const size = Math.sqrt(cells.length)
      if (size !== 12) throw new Error('expected published large 12×12 board')
      const free = new Set(cells.filter(c => !c.classList.contains('given')).map(c => Number(c.dataset.cell)))
      return [...free].find(x => x % size >= 1 && x % size < size - 3 &&
        x >= size && x < size * (size - 2) &&
        [x + 1, x + 2, x + 2 + size, x + 2 + 2 * size].every(i => free.has(i)))
    })
    expect(a).toBeDefined()
    // Skip one cell on a fast straight drag, then turn and retract one cell.
    await touchDrag(page, [a!, a! + 2, a! + 14, a! + 26, a! + 14])
    const expected = ['a horizontal track', 'a horizontal track', 'a track turning south to west', 'a vertical track', 'empty']
    const indices = [a!, a! + 1, a! + 2, a! + 14, a! + 26]
    const contents = () => Promise.all(indices.map(i => cellContent(page, i)))
    expect(await contents()).toEqual(expected)
    await undoButton(page).click()
    expect(await contents()).toEqual(indices.map(() => 'empty'))
    await redoButton(page).click()
    expect(await contents()).toEqual(expected)
    await page.reload()
    await expect(cell(page, a! + 2)).toHaveAttribute('aria-label', /turning south to west/)
    expect(await contents()).toEqual(expected)
  })

  test('true touch partial retrace withdraws retracted cells', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    await selectPencil(page)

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

    const beforeC = await cellContent(page, c)

    // Touch drag a → b → c → b (retracting c).
    await touchDrag(page, [a, b, c, b])

    expect(await cellContent(page, a)).not.toBe('empty')
    expect(await cellContent(page, b)).not.toBe('empty')
    expect(await cellContent(page, c)).toBe(beforeC)
  })

  test('true touch multi-cell brush paint across crossed cells', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tracks)
    // Select the cross brush and touch-drag across three cells.
    await pickTool(page, 'Marked out')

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

    await touchDrag(page, [a, b, c])

    expect(await cellContent(page, a)).toBe('marked out')
    expect(await cellContent(page, b)).toBe('marked out')
    expect(await cellContent(page, c)).toBe('marked out')
  })
})
