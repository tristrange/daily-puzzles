import { expect, test } from '@playwright/test'
import { cell, openPlayablePuzzle } from './helpers'
import { PUZZLES } from './fixtures/puzzles'

/**
 * Touch/pointer drag selection regression tests.
 *
 * A fast drag across exactly two cells must reliably select both, even when
 * the browser coalesces pointermove events and the release cell never receives
 * an intervening pointermove. The fix processes the release cell during
 * pointerup. These tests dispatch PointerEvents through the browser's event
 * system (the same path real touch input takes) to deterministically reproduce
 * the coalesced-move scenario.
 *
 * Physical iOS Safari testing remains unverified — the iphone project is
 * Chromium-based emulation, not a real device.
 */

/**
 * Dispatch a pointer drag from one cell to another through the browser's event
 * system. With `move: false`, no pointermove is fired — simulating a fast
 * gesture where the browser coalesces moves and the release cell never receives
 * one. The pointerup handler must process the release cell.
 */
async function dispatchDrag(
  page: import('@playwright/test').Page,
  from: number,
  to: number,
  options: { move?: boolean; pointerType?: string } = {},
) {
  await page.evaluate(
    ({ from, to, move, pointerType }) => {
      const grid = document.querySelector('[role="grid"]')!
      const cellEl = (index: number) => document.querySelector(`[data-cell="${index}"]`)!
      const center = (index: number) => {
        const rect = cellEl(index).getBoundingClientRect()
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      }
      const a = center(from), b = center(to)
      const fire = (type: string, target: Element, x: number, y: number) => {
        target.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 1, pointerType,
          clientX: x, clientY: y, button: 0,
          buttons: type === 'pointerup' ? 0 : 1, isPrimary: true,
        }))
      }
      // pointerdown must target the source cell: SudokuBoard's start handler
      // uses event.target.closest('[data-cell]'), not elementFromPoint.
      fire('pointerdown', cellEl(from), a.x, a.y)
      if (move) fire('pointermove', grid, b.x, b.y)
      fire('pointerup', grid, b.x, b.y)
    },
    { from, to, move: options.move ?? false, pointerType: options.pointerType ?? 'touch' },
  )
}

/** Find two adjacent non-given/non-tree cell indices in the rendered board. */
async function adjacentPair(page: import('@playwright/test').Page, skip: 'given' | 'tree') {
  return page.evaluate((skip) => {
    const cells = [...document.querySelectorAll<HTMLElement>('[data-cell]')]
    const info = cells.map(c => ({
      index: Number(c.dataset.cell),
      skip: skip === 'given' ? c.dataset.given === 'true' : c.dataset.tree === 'true',
    }))
    const size = Math.sqrt(info.length)
    const free = info.filter(c => !c.skip).map(c => c.index)
    const first = free[0]!
    const right = first % size < size - 1 && free.includes(first + 1) ? first + 1 : first - 1
    const below = first + size < info.length && free.includes(first + size) ? first + size : first - size
    return { first, right, below, size }
  }, skip)
}

test.describe('Sudoku drag selection', () => {
  test('a fast two-cell horizontal drag with no intervening move selects both cells', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.sudoku)
    const { first, right } = await adjacentPair(page, 'given')
    await dispatchDrag(page, first, right, { move: false })
    await expect(cell(page, first)).toHaveAttribute('aria-selected', 'true')
    await expect(cell(page, right)).toHaveAttribute('aria-selected', 'true')
  })

  test('a fast two-cell vertical drag with no intervening move selects both cells', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.sudoku)
    const { first, below } = await adjacentPair(page, 'given')
    await dispatchDrag(page, first, below, { move: false })
    await expect(cell(page, first)).toHaveAttribute('aria-selected', 'true')
    await expect(cell(page, below)).toHaveAttribute('aria-selected', 'true')
  })

  test('a three-cell drag with one intervening move selects all three', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.sudoku)
    const { first, right, size } = await adjacentPair(page, 'given')
    const third = right % size < size - 1 ? right + 1 : right - 1
    await page.evaluate(
      ({ from, mid, to }) => {
        const grid = document.querySelector('[role="grid"]')!
        const cellEl = (index: number) => document.querySelector(`[data-cell="${index}"]`)!
        const center = (index: number) => {
          const rect = cellEl(index).getBoundingClientRect()
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
        }
        const a = center(from), b = center(mid), c = center(to)
        const fire = (type: string, target: Element, x: number, y: number) => {
          target.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
            clientX: x, clientY: y, button: 0,
            buttons: type === 'pointerup' ? 0 : 1, isPrimary: true,
          }))
        }
        fire('pointerdown', cellEl(from), a.x, a.y)
        fire('pointermove', grid, b.x, b.y)
        fire('pointerup', grid, c.x, c.y)
      },
      { from: first, mid: right, to: third },
    )
    await expect(cell(page, first)).toHaveAttribute('aria-selected', 'true')
    await expect(cell(page, right)).toHaveAttribute('aria-selected', 'true')
    await expect(cell(page, third)).toHaveAttribute('aria-selected', 'true')
  })

  test('a single tap still selects exactly one cell', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.sudoku)
    const { first } = await adjacentPair(page, 'given')
    await dispatchDrag(page, first, first, { move: false })
    await expect(cell(page, first)).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('[aria-selected="true"]')).toHaveCount(1)
  })

  test('release outside the board does not select an unrelated cell', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.sudoku)
    const { first } = await adjacentPair(page, 'given')
    await page.evaluate((from) => {
      const grid = document.querySelector('[role="grid"]')!
      const cellEl = document.querySelector(`[data-cell="${from}"]`)!
      const rect = cellEl.getBoundingClientRect()
      const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2
      const fire = (type: string, target: Element, cx: number, cy: number) => {
        target.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
          clientX: cx, clientY: cy, button: 0,
          buttons: type === 'pointerup' ? 0 : 1, isPrimary: true,
        }))
      }
      fire('pointerdown', cellEl, x, y)
      // Release far outside the board.
      fire('pointerup', grid, x, y - 500)
    }, first)
    await expect(cell(page, first)).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('[aria-selected="true"]')).toHaveCount(1)
  })
})

test.describe('Tents drag selection', () => {
  test('a fast two-cell highlight drag with no intervening move selects both cells', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tents)
    await page.locator('.tents-picker label', { hasText: 'Highlight' }).click()
    await expect(page.locator('input[aria-label="Highlight"]')).toBeChecked()
    const { first, right } = await adjacentPair(page, 'tree')
    await dispatchDrag(page, first, right, { move: false })
    await expect(cell(page, first)).toHaveAttribute('aria-selected', 'true')
    await expect(cell(page, right)).toHaveAttribute('aria-selected', 'true')
  })

  test('a fast two-cell mark drag with no intervening move applies the mark to both cells', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tents)
    await page.locator('.tents-picker label', { hasText: 'Grass' }).click()
    await expect(page.locator('input[aria-label="Grass"]')).toBeChecked()
    const { first, right } = await adjacentPair(page, 'tree')
    await dispatchDrag(page, first, right, { move: false })
    await expect(cell(page, first)).toHaveAttribute('aria-label', /Grass/)
    await expect(cell(page, right)).toHaveAttribute('aria-label', /Grass/)
  })

  test('a three-cell highlight drag with one intervening move selects all three', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.tents)
    await page.locator('.tents-picker label', { hasText: 'Highlight' }).click()
    await expect(page.locator('input[aria-label="Highlight"]')).toBeChecked()
    const { first, right, size } = await adjacentPair(page, 'tree')
    const third = right % size < size - 1 ? right + 1 : right - 1
    await page.evaluate(
      ({ from, mid, to }) => {
        const grid = document.querySelector('[role="grid"]')!
        const cellEl = (index: number) => document.querySelector(`[data-cell="${index}"]`)!
        const center = (index: number) => {
          const rect = cellEl(index).getBoundingClientRect()
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
        }
        const a = center(from), b = center(mid), c = center(to)
        const fire = (type: string, target: Element, x: number, y: number) => {
          target.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
            clientX: x, clientY: y, button: 0,
            buttons: type === 'pointerup' ? 0 : 1, isPrimary: true,
          }))
        }
        fire('pointerdown', cellEl(from), a.x, a.y)
        fire('pointermove', grid, b.x, b.y)
        fire('pointerup', grid, c.x, c.y)
      },
      { from: first, mid: right, to: third },
    )
    await expect(cell(page, first)).toHaveAttribute('aria-selected', 'true')
    await expect(cell(page, right)).toHaveAttribute('aria-selected', 'true')
    await expect(cell(page, third)).toHaveAttribute('aria-selected', 'true')
  })
})

test.describe('Word Paths drag tracing', () => {
  // The fixture board is 6x6. FAN is cells [31, 25, 24]:
  //   31 (row 5, col 1) → 25 (row 4, col 1) → 24 (row 4, col 0).
  // A fast drag can coalesce pointermove events so intermediate cells never
  // receive one; the release must still trace the full adjacent path.

  async function dispatchWordDrag(
    page: import('@playwright/test').Page,
    cells: number[],
    options: { skipMoves?: boolean; pointerType?: string } = {},
  ) {
    await page.evaluate(
      ({ cells, skipMoves, pointerType }) => {
        const grid = document.querySelector('.word-board')!
        const cellEl = (index: number) => document.querySelector(`[data-cell="${index}"]`)!
        const center = (index: number) => {
          const rect = cellEl(index).getBoundingClientRect()
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
        }
        const fire = (type: string, target: Element, x: number, y: number) => {
          target.dispatchEvent(new PointerEvent(type, {
            bubbles: true, cancelable: true, pointerId: 1, pointerType,
            clientX: x, clientY: y, button: 0,
            buttons: type === 'pointerup' ? 0 : 1, isPrimary: true,
          }))
        }
        const first = center(cells[0]!)
        fire('pointerdown', cellEl(cells[0]!), first.x, first.y)
        if (!skipMoves) {
          for (let i = 1; i < cells.length; i++) {
            const c = center(cells[i]!)
            fire('pointermove', grid, c.x, c.y)
          }
        }
        const last = center(cells[cells.length - 1]!)
        fire('pointerup', grid, last.x, last.y)
      },
      { cells, skipMoves: options.skipMoves ?? false, pointerType: options.pointerType ?? 'touch' },
    )
  }

  test('ambiguous diagonal release with no observed corner does not submit an invented route', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.words)
    // Cell 31 (row 5, col 1) → cell 24 (row 4, col 0) is diagonal: the two
    // possible L-routes go through cell 25 or cell 30 (blocked). With no
    // pointermove observed, the corner is ambiguous and must not be invented.
    await dispatchWordDrag(page, [31, 25, 24], { skipMoves: true })
    await expect(page.locator('.word-slots li.filled')).toHaveCount(0)
    await expect(page.locator('.word-selection output')).toHaveText('Select letters')
  })

  test('fast drag with only the first move processed still traces and submits FAN', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.words)
    // pointerdown on 31, pointermove to 25 (the turn is observed), pointerup
    // on 24. From cell 25 (row 4, col 1), cell 24 (row 4, col 0) shares the
    // same row — a straight horizontal gap — so it is interpolated.
    await page.evaluate(() => {
      const grid = document.querySelector('.word-board')!
      const cellEl = (index: number) => document.querySelector(`[data-cell="${index}"]`)!
      const center = (index: number) => {
        const rect = cellEl(index).getBoundingClientRect()
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      }
      const fire = (type: string, target: Element, x: number, y: number) => {
        target.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
          clientX: x, clientY: y, button: 0,
          buttons: type === 'pointerup' ? 0 : 1, isPrimary: true,
        }))
      }
      const a = center(31), b = center(25), c = center(24)
      fire('pointerdown', cellEl(31), a.x, a.y)
      fire('pointermove', grid, b.x, b.y)
      // No pointermove to cell 24 — only pointerup arrives there.
      fire('pointerup', grid, c.x, c.y)
    })
    await expect(page.locator('.word-slots', { hasText: 'FAN' })).toBeVisible()
  })

  test('normal drag with all pointermoves traces and submits FAN', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.words)
    await dispatchWordDrag(page, [31, 25, 24], { skipMoves: false })
    await expect(page.locator('.word-slots', { hasText: 'FAN' })).toBeVisible()
  })

  test('observed turn plus long same-row gap interpolates skipped cells and submits EVENLY', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.words)
    // EVENLY is [6, 0, 1, 2, 3, 4]: 6→0 is a vertical turn (observed via
    // pointermove), then 0→4 is a same-row horizontal gap across cells
    // 1, 2, 3 (no pointermoves — interpolated unambiguously).
    await page.evaluate(() => {
      const grid = document.querySelector('.word-board')!
      const cellEl = (index: number) => document.querySelector(`[data-cell="${index}"]`)!
      const center = (index: number) => {
        const rect = cellEl(index).getBoundingClientRect()
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      }
      const fire = (type: string, target: Element, x: number, y: number) => {
        target.dispatchEvent(new PointerEvent(type, {
          bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch',
          clientX: x, clientY: y, button: 0,
          buttons: type === 'pointerup' ? 0 : 1, isPrimary: true,
        }))
      }
      const a = center(6), b = center(0), c = center(4)
      fire('pointerdown', cellEl(6), a.x, a.y)
      fire('pointermove', grid, b.x, b.y)
      // No pointermoves to cells 1, 2, 3 — only pointerup arrives on cell 4.
      fire('pointerup', grid, c.x, c.y)
    })
    await expect(page.locator('.word-slots', { hasText: 'EVENLY' })).toBeVisible()
  })

  test('tap on a single cell traces one letter without submitting', async ({ page }) => {
    await openPlayablePuzzle(page, PUZZLES.words)
    await dispatchWordDrag(page, [31], { skipMoves: true })
    // The letter is traced but no word is accepted.
    await expect(page.locator('.word-selection output')).not.toHaveText('Select letters')
    await expect(page.locator('.word-slots li.filled')).toHaveCount(0)
  })
})
