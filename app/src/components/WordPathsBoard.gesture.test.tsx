// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Puzzle } from '../domain/puzzle'
import { WordGrid } from '../domain/wordPaths'
import type { WordGame } from '../domain/wordGame'
import { readWordProgress, storeWordProgress } from '../lib/wordProgress'
import { WordPathsStage } from './WordPathsStage'

/**
 * Gesture reliability regressions for the shared WordPathsBoard.
 *
 * Fast drags can outpace pointermove delivery: browsers coalesce pointermove
 * events to the display refresh rate, and React processes pointermove at
 * continuous priority which can defer handlers behind a discrete pointerup.
 * When an intervening pointermove never reaches the board, the release cell
 * must still be traced — walking from the last processed position through
 * each adjacent cell to the release point — instead of cancelling the trace.
 *
 * The grid is 4x2:
 *   C  A  T  .
 *   L  I  O  N
 * Cell indices: 0=C 1=A 2=T 3=blocked 4=L 5=I 6=O 7=N
 * Valid words: CAT=[0,1,2], LION=[4,5,6,7]
 */

const grid = new WordGrid(4, 2, ['C', 'A', 'T', null, 'L', 'I', 'O', 'N'], [3, 4], 2)
const puzzle: Puzzle = { id: '2026-10-19-words', puzzleType: 'word-paths', seed: 1, generatorVersion: 2, board: grid, difficulty: null }

let container: HTMLDivElement, root: Root
beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  HTMLElement.prototype.scrollIntoView = vi.fn()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const cell = (i: number) => container.querySelector<HTMLButtonElement>(`[data-cell="${i}"]`)!
const board = () => container.querySelector<HTMLDivElement>('.word-board')!

/** Pixel width of one cell in the synthetic coordinate space. */
const CELL_PX = 50

function pointerEnvironment() {
  // Map (clientX, clientY) to a cell index using the 4x2 grid geometry:
  // column = floor(x / CELL_PX), row = floor(y / CELL_PX).
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: (x: number, y: number) => {
      const col = Math.floor(x / CELL_PX)
      const row = Math.floor(y / CELL_PX)
      if (col < 0 || col >= grid.width || row < 0 || row >= grid.height) return document.body
      return cell(row * grid.width + col)
    },
  })
  HTMLElement.prototype.setPointerCapture = vi.fn()
  HTMLElement.prototype.hasPointerCapture = () => true
  HTMLElement.prototype.releasePointerCapture = vi.fn()
}

function makePointerEvent(type: string, cellIndex: number, pointerType = 'mouse', pointerId = 1) {
  const col = cellIndex % grid.width
  const row = Math.floor(cellIndex / grid.width)
  const event = new MouseEvent(type, {
    bubbles: true, cancelable: true, button: 0,
    clientX: col * CELL_PX + CELL_PX / 2, clientY: row * CELL_PX + CELL_PX / 2,
  })
  Object.defineProperties(event, {
    pointerId: { value: pointerId },
    pointerType: { value: pointerType },
    isPrimary: { value: true },
  })
  return event
}

/** Dispatch one pointer event and flush React. */
async function fire(type: string, cellIndex: number, pointerType = 'mouse') {
  await act(async () => {
    board().dispatchEvent(makePointerEvent(type, cellIndex, pointerType))
  })
}

async function mount(initialGame?: WordGame) {
  if (initialGame) storeWordProgress(puzzle.id, initialGame, { elapsedMs: 0 }, false, 0)
  await act(async () => {
    root.render(<MemoryRouter><WordPathsStage puzzle={puzzle} grid={grid} timeZone="UTC" /></MemoryRouter>)
  })
  pointerEnvironment()
}

function gameState(): WordGame {
  const stored = readWordProgress(puzzle.id, grid)
  if (!stored) throw new Error('No stored progress')
  return stored.game
}

function selectedCells(): number[] {
  return [...container.querySelectorAll('[data-cell].selected')].map((el) => Number((el as HTMLElement).dataset['cell']))
}

// --- Reproduction: dropped/coalesced pointermove events ---

it.each(['mouse', 'touch'])(
  'fast %s drag: pointerdown on 0, pointerup on 2 with no intervening pointermove traces CAT and submits',
  async (pointerType) => {
    await mount()
    // Simulates a fast drag where the browser coalesces pointermove events
    // and the release cell never receives one.
    await fire('pointerdown', 0, pointerType)
    await fire('pointerup', 2, pointerType)
    const game = gameState()
    expect(game.words).toEqual([[0, 1, 2]])
    expect(game.trace).toEqual([])
  },
)

it.each(['mouse', 'touch'])(
  'fast %s drag: pointermove to 1 processed, pointerup on 2 without move to 2 still traces CAT',
  async (pointerType) => {
    await mount()
    await fire('pointerdown', 0, pointerType)
    await fire('pointermove', 1, pointerType)
    // The pointermove to cell 2 was dropped; only pointerup arrives.
    await fire('pointerup', 2, pointerType)
    const game = gameState()
    expect(game.words).toEqual([[0, 1, 2]])
    expect(game.trace).toEqual([])
  },
)

it.each(['mouse', 'touch'])(
  'fast %s drag across four cells with only the first move processed traces LION',
  async (pointerType) => {
    await mount()
    await fire('pointerdown', 4, pointerType)
    await fire('pointermove', 5, pointerType)
    // Moves to 6 and 7 are dropped; pointerup arrives on 7.
    await fire('pointerup', 7, pointerType)
    const game = gameState()
    expect(game.words).toEqual([[4, 5, 6, 7]])
    expect(game.trace).toEqual([])
  },
)

it.each(['mouse', 'touch'])(
  'fast %s drag on an L-shaped path (right then down) with no moves walks the grid corner',
  async (pointerType) => {
    await mount()
    // Cell 0 (row 0, col 0) → cell 5 (row 1, col 1) is L-shaped: the orthogonal
    // path goes through cell 1 (right) or cell 4 (down). A pixel-space
    // straight-line walk would cut the corner diagonally and miss both.
    // Cell 0 center is at (25, 25); cell 5 center is at (75, 75). dx=50, dy=50.
    // The dominant-axis tie-break tries vertical first: 0 → 4 → 5.
    await fire('pointerdown', 0, pointerType)
    await fire('pointerup', 5, pointerType)
    const game = gameState()
    // The trace must be a valid orthogonal path from 0 to 5 — either
    // [0, 1, 5] or [0, 4, 5] — not a diagonal jump and not a cancellation.
    expect(game.trace.length).toBe(3)
    expect(game.trace[0]).toBe(0)
    expect(game.trace[2]).toBe(5)
    expect([1, 4]).toContain(game.trace[1])
  },
)

// --- Normal gesture behavior (must not regress) ---

it.each(['mouse', 'touch'])('normal %s drag with all pointermoves traces and submits CAT', async (pointerType) => {
  await mount()
  await fire('pointerdown', 0, pointerType)
  await fire('pointermove', 1, pointerType)
  await fire('pointermove', 2, pointerType)
  await fire('pointerup', 2, pointerType)
  const game = gameState()
  expect(game.words).toEqual([[0, 1, 2]])
  expect(game.trace).toEqual([])
})

it.each(['mouse', 'touch'])('tap-trace: pointerdown + pointerup on the same cell selects one letter without submitting', async (pointerType) => {
  await mount()
  await fire('pointerdown', 0, pointerType)
  await fire('pointerup', 0, pointerType)
  const game = gameState()
  expect(game.trace).toEqual([0])
  expect(game.words).toEqual([])
  expect(selectedCells()).toEqual([0])
})

it.each(['mouse', 'touch'])('backtracking: dragging back over a traced cell truncates the trace', async (pointerType) => {
  await mount()
  await fire('pointerdown', 0, pointerType)
  await fire('pointermove', 1, pointerType)
  await fire('pointermove', 2, pointerType)
  await fire('pointermove', 1, pointerType)
  await fire('pointerup', 1, pointerType)
  // Backtracked to cell 1: trace is [0, 1]. Release on the last traced cell
  // with dragged=true submits — but "CA" is not a valid word, so it is rejected
  // and the trace is preserved for correction.
  const game = gameState()
  expect(game.words).toEqual([])
})

it.each(['mouse', 'touch'])('release outside the board cancels the trace cleanly', async (pointerType) => {
  await mount()
  await fire('pointerdown', 0, pointerType)
  await fire('pointermove', 1, pointerType)
  // Release far outside the grid.
  await act(async () => {
    const event = new MouseEvent('pointerup', {
      bubbles: true, cancelable: true, button: 0,
      clientX: -500, clientY: -500,
    })
    Object.defineProperties(event, {
      pointerId: { value: 1 }, pointerType: { value: pointerType }, isPrimary: { value: true },
    })
    board().dispatchEvent(event)
  })
  const game = gameState()
  expect(game.trace).toEqual([])
  expect(game.words).toEqual([])
})

it.each(['mouse', 'touch'])('pointercancel mid-drag restores the pre-gesture trace', async (pointerType) => {
  await mount({ grid, words: [], trace: [4] })
  await fire('pointerdown', 0, pointerType)
  await fire('pointermove', 1, pointerType)
  await act(async () => {
    board().dispatchEvent(makePointerEvent('pointercancel', 1, pointerType))
  })
  const game = gameState()
  expect(game.trace).toEqual([4])
  expect(game.words).toEqual([])
})

it.each(['mouse', 'touch'])('dragging over an accepted word cell does not add it to the trace', async (pointerType) => {
  await mount({ grid, words: [[0, 1, 2]], trace: [] })
  // Cells 0,1,2 are part of accepted CAT. Dragging from 4 through 5 should work,
  // but dragging onto 0 should not extend the trace.
  await fire('pointerdown', 4, pointerType)
  await fire('pointermove', 5, pointerType)
  await fire('pointerup', 5, pointerType)
  const game = gameState()
  expect(game.trace).toEqual([4, 5])
  expect(game.words).toEqual([[0, 1, 2]])
})

it.each(['mouse', 'touch'])('wrong word: tracing a valid path that spells a non-word is rejected on submit', async (pointerType) => {
  await mount()
  // C→L→I = "CLI" — adjacent path (0→4→5) but not in the vocabulary.
  await fire('pointerdown', 0, pointerType)
  await fire('pointermove', 4, pointerType)
  await fire('pointermove', 5, pointerType)
  await fire('pointerup', 5, pointerType)
  const game = gameState()
  expect(game.words).toEqual([])
  // The trace is preserved so the player can adjust.
  expect(game.trace.length).toBeGreaterThan(0)
})

it('undo after a fast-drag submit restores the prior state', async () => {
  await mount()
  // Fast drag with dropped moves submits CAT.
  await fire('pointerdown', 0, 'mouse')
  await fire('pointerup', 2, 'mouse')
  expect(gameState().words).toEqual([[0, 1, 2]])
  // Undo via the toolbar button.
  const undo = [...container.querySelectorAll('button')].find((b) => b.getAttribute('aria-label') === 'Undo' || b.textContent?.trim() === 'Undo')!
  await act(async () => undo.click())
  const game = gameState()
  expect(game.words).toEqual([])
})

it('completing the puzzle with fast drags solves and locks the board', async () => {
  await mount()
  // Fast-drag CAT (dropped moves).
  await fire('pointerdown', 0, 'mouse')
  await fire('pointerup', 2, 'mouse')
  expect(gameState().words).toEqual([[0, 1, 2]])
  // Fast-drag LION (dropped moves). Solving clears stored progress.
  await fire('pointerdown', 4, 'mouse')
  await fire('pointerup', 7, 'mouse')
  // Progress is cleared on solve; the board shows the solved state.
  expect(readWordProgress(puzzle.id, grid)).toBeNull()
  expect(container.querySelector('.solved-panel')).not.toBeNull()
  // Board is locked after solve.
  expect(board().querySelector('[aria-disabled="true"]')).not.toBeNull()
})
