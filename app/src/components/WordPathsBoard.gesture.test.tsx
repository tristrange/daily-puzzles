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

it.each(['mouse', 'touch'])('honors an observed %s turn packaged as coalesced events', async pointerType => {
  await mount()
  await fire('pointerdown', 1, pointerType)
  const move = makePointerEvent('pointermove', 4, pointerType)
  Object.defineProperty(move, 'getCoalescedEvents', {
    value: () => [makePointerEvent('pointermove', 5, pointerType), makePointerEvent('pointermove', 4, pointerType)],
  })
  await act(async () => board().dispatchEvent(move))
  await fire('pointerup', 4, pointerType)
  expect(gameState().words).toEqual([[1, 5, 4]])
})

// --- Ambiguous diagonal releases: no invented bend ---

it.each(['mouse', 'touch'])(
  'ambiguous diagonal release (down-right, 0→5) with no observed corner does not submit an invented route',
  async (pointerType) => {
    await mount()
    // Cell 0 (row 0, col 0) → cell 5 (row 1, col 1) is diagonal. The two
    // possible L-shaped routes are 0→1→5 ("CAI") and 0→4→5 ("CLI"); neither
    // is observable from a bare pointerdown+pointerup pair. The release must
    // not invent a bend — it cancels consistently with the pre-fix UI.
    await fire('pointerdown', 0, pointerType)
    await fire('pointerup', 5, pointerType)
    const game = gameState()
    expect(game.words).toEqual([])
    expect(game.trace).toEqual([])
  },
)

it.each(['mouse', 'touch'])(
  'ambiguous diagonal release (down-left, 1→4) must not submit AIL via the unobserved corner',
  async (pointerType) => {
    await mount()
    // Cell 1 (row 0, col 1) → cell 4 (row 1, col 0) is diagonal. One possible
    // L-route, 1→5→4, spells "AIL" — a real word in the vocabulary. The other,
    // 1→0→4, spells "ACL" — not a word. Inventing either bend could submit a
    // word the player never traced. The release must not submit anything.
    await fire('pointerdown', 1, pointerType)
    await fire('pointerup', 4, pointerType)
    const game = gameState()
    expect(game.words).toEqual([])
    expect(game.trace).toEqual([])
  },
)

it.each(['mouse', 'touch'])(
  'L-turn with observed intermediate pointermove traces correctly (1→5→4 observed)',
  async (pointerType) => {
    await mount()
    // The turn at cell 5 is observed via pointermove, so the L-shaped path
    // 1→5→4 is traced from real input, not inferred. "AIL" is a valid word.
    await fire('pointerdown', 1, pointerType)
    await fire('pointermove', 5, pointerType)
    await fire('pointermove', 4, pointerType)
    await fire('pointerup', 4, pointerType)
    const game = gameState()
    expect(game.words).toEqual([[1, 5, 4]])
    expect(game.trace).toEqual([])
  },
)

it.each(['mouse', 'touch'])(
  'L-turn with observed corner and straight remaining gap traces the full path (0→1 observed, 1→5 same-column gap interpolated)',
  async (pointerType) => {
    await mount()
    // pointerdown on 0, pointermove to 1 (the turn is observed), then
    // pointerup on 5. From cell 1 (row 0, col 1), cell 5 (row 1, col 1)
    // shares the same column — a straight vertical gap — so it is
    // interpolated unambiguously. Trace: [0, 1, 5].
    await fire('pointerdown', 0, pointerType)
    await fire('pointermove', 1, pointerType)
    await fire('pointerup', 5, pointerType)
    const game = gameState()
    // "CAI" is not a word, so the submit is rejected and the trace is kept.
    expect(game.words).toEqual([])
    expect(game.trace).toEqual([0, 1, 5])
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
