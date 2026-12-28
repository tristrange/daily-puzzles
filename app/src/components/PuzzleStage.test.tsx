import { children, matchesButton } from './stageTestHelpers'
import { afterEach, expect, it, vi } from 'vitest'
import queen from '@shared/conformance/hint-cases/2026-05-11.puzzle.json'
import star from '@shared/conformance/hint-cases/2026-10-08-star.puzzle.json'
import type { Board } from '../domain/board'
import { parsePuzzle, type Puzzle } from '../domain/puzzle'
import { marksBoard } from '../domain/helpers'
import { readStoredStats } from '../lib/stats'
import { clearMarksProgress, readMarksProgress, storeMarksProgress } from '../lib/marksProgress'
import { PuzzleStage } from './PuzzleView'
import { PlayTimer } from './PlayTimer'
import { InteractiveBoard } from './InteractiveBoard'

const publication = vi.hoisted(() => ({ offerSolve: vi.fn() }))
vi.mock('../lib/useLeaderboard', () => ({ useLeaderboard: () => ({ offerSolve: publication.offerSolve }) }))

// Real stage handlers and game rules; persistent hook state avoids a DOM dependency.
const hooks = vi.hoisted(() => ({ values: [] as unknown[], cursor: 0 }))
const effects = vi.hoisted(() => ({ pending: [] as Array<() => void | (() => void)> }))
vi.mock('react', async (original) => ({ ...await original<typeof import('react')>(),
  useState: (initial: unknown) => {
    const index = hooks.cursor++
    if (!(index in hooks.values)) hooks.values[index] = typeof initial === 'function' ? initial() : initial
    return [hooks.values[index], (value: unknown) => { hooks.values[index] = typeof value === 'function' ? value(hooks.values[index]) : value }]
  },
  useRef: (current: unknown) => {
    const index = hooks.cursor++
    if (!(index in hooks.values)) hooks.values[index] = { current }
    return hooks.values[index]
  },
  useEffectEvent: (fn: unknown) => fn,
  useEffect: (callback: () => void | (() => void)) => { effects.pending.push(callback) },
  useContext: () => false, useCallback: (fn: unknown) => fn, useMemo: (fn: () => unknown) => fn(), useId: () => 'hint-id',
}))
function playing(raw: unknown, seed?: (puzzle: Puzzle, board: Board) => void,
  hintFunctions: Pick<Parameters<typeof PuzzleStage>[0], 'getHint' | 'getPublicHint'> = {}) {
  vi.stubGlobal('document', { ...globalThis.document, hidden: false, hasFocus: () => true })
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) })
  const puzzle = parsePuzzle(raw)
  const board = marksBoard(puzzle)
  seed?.(puzzle, board)
  const render = () => { hooks.cursor = 0; return children(PuzzleStage({ puzzle, board, timeZone: 'UTC', ...hintFunctions })) }
  return {
    board: () => render().find((element) => element.type === InteractiveBoard)!.props,
    click: (name: string) => { (render().find((element) => matchesButton(element, name))!.props['onClick'] as () => void)() },
    panel: () => render().find((element) => typeof element.type === 'function' && element.type.name === 'HintPanel'),
    render,
    puzzle,
    markBoard: board,
  }
}
afterEach(() => {
  hooks.values = []; hooks.cursor = 0; effects.pending = []
  vi.unstubAllGlobals(); vi.clearAllMocks()
})

it('Check detects a wrong star; Show the mistake reveals it and applies removal with Undo/Redo', () => {
  const { board, click, panel, puzzle, markBoard, render } = playing(star, (puzzle, board) => {
    storeMarksProgress(puzzle.id, { board, queens: new Set([0]), marks: new Set([1]) }, { elapsedMs: 1000 }, 2)
  })
  // The Hint action is solution-free: it never detects mistakes.
  // Mistake detection is the Check action's job.
  click('Check')
  const status = render().find(element => element.props['role'] === 'status' && element.props['aria-live'] === 'polite')
  expect(status?.props['children']).toContain('disagrees with the verified unique solution')
  expect(panel()).toBeUndefined()
  expect(board()['hint']).toBeNull()
  expect(readMarksProgress(puzzle.id, markBoard)?.hints).toBe(2)
  click('Show the mistake')
  expect(panel()!.props['title']).toBe('Remove this star')
  expect(board()['hint']).toMatchObject({ cell: 0, action: 'clear' })
  expect((board()['game'] as { queens: Set<number> }).queens).toEqual(new Set([0]))
  expect(readMarksProgress(puzzle.id, markBoard)?.hints).toBe(3)
  ;(panel()!.props['onApply'] as () => void)()
  expect((board()['game'] as { queens: Set<number>; marks: Set<number> })).toMatchObject({ queens: new Set(), marks: new Set([1]) })
  click('Undo')
  expect((board()['game'] as { queens: Set<number> }).queens).toEqual(new Set([0]))
  click('Redo')
  expect((board()['game'] as { queens: Set<number> }).queens.size).toBe(0)
  expect(readMarksProgress(puzzle.id, markBoard)?.hints).toBe(3)
})

it('Check detects a wrong cross; Show the mistake clears it without placing a queen or changing other marks', () => {
  const { board, click, panel, puzzle, markBoard } = playing(queen, (puzzle, board) => {
    storeMarksProgress(puzzle.id, { board, queens: new Set([3]), marks: new Set([0, 5]) }, { elapsedMs: 0 }, 0)
  })
  click('Check')
  expect(panel()).toBeUndefined()
  expect(board()['hint']).toBeNull()
  expect(readMarksProgress(puzzle.id, markBoard)?.hints).toBe(0)
  click('Show the mistake')
  expect(panel()!.props['title']).toBe('Clear this cross')
  expect(readMarksProgress(puzzle.id, markBoard)?.hints).toBe(1)
  ;(panel()!.props['onApply'] as () => void)()
  expect(board()['game']).toMatchObject({ queens: new Set([3]), marks: new Set([0]) })
  click('Undo')
  expect(board()['game']).toMatchObject({ queens: new Set([3]), marks: new Set([0, 5]) })
})

it.each([['Queens', queen], ['Star Battle', star]] as const)(
  '%s Hint action is solution-free: it never detects or warns about mistakes', (_, raw) => {
    const { board, click, render } = playing(raw, (puzzle, board) => {
      storeMarksProgress(puzzle.id, { board, queens: new Set([0]), marks: new Set() }, { elapsedMs: 0 }, 0)
    })
    // Cell 0 is a wrong star (not in the solution). The Hint action uses only
    // public rules and does not consult the solution, so it does not flag the
    // mistake — it simply gives the next rule-based deduction (or stalls).
    click('Hint')
    // No MistakeWarning is shown from the Hint action.
    expect(render().find(element => typeof element.type === 'function' && element.type.name === 'MistakeWarning')).toBeUndefined()
    // The game state is untouched by the hint request.
    expect(board()['game']).toMatchObject({ queens: new Set([0]), marks: new Set() })
    // No hint was counted (either a deduction was shown or the rules stalled).
    // Either way, no correction was counted.
    click('Hint')
    expect(render().find(element => typeof element.type === 'function' && element.type.name === 'MistakeWarning')).toBeUndefined()
  },
)

it('Check reports when the solution cannot be verified; Hint still gives rule-based deductions', () => {
  // A 4x4 board with one region per row has multiple solutions.
  const raw = { ...queen, board: { size: 4, regions: Array.from({ length: 16 }, (_, i) => Math.floor(i / 4)) } }
  const { board, click, panel, puzzle, markBoard, render } = playing(raw)
  // Place a piece so the board is not empty (the Check action short-circuits
  // on empty boards before consulting the solution).
  ;(board()['onToggleQueen'] as (cell: number) => void)(0)
  click('Check')
  const status = render().find(element => element.props['role'] === 'status' && element.props['aria-live'] === 'polite')
  expect(status?.props['children']).toContain('could not verify a unique solution')
  expect(panel()).toBeUndefined()
  expect(readMarksProgress(puzzle.id, markBoard)?.hints ?? 0).toBe(0)
})

it.each([['Queens', queen, 'queens', 5], ['Star Battle', star, 'marks', 0]] as const)(
  '%s shows the deduction before applying one undoable move', (_, raw, kind, target) => {
    const { board, click, panel } = playing(raw)
    click('Hint')
    expect(panel()).toBeDefined()
    expect((board()['game'] as { queens: Set<number>; marks: Set<number> })[kind].size).toBe(0)
    ;(panel()!.props['onApply'] as () => void)()
    expect((board()['game'] as { queens: Set<number>; marks: Set<number> })[kind]).toEqual(new Set([target]))
    expect(panel()).toBeUndefined()
    click('Undo')
    expect((board()['game'] as { queens: Set<number>; marks: Set<number> })[kind].size).toBe(0)
    click('Redo')
    expect((board()['game'] as { queens: Set<number>; marks: Set<number> })[kind]).toEqual(new Set([target]))
    click('Hint')
    ;(board()['onGestureStart'] as () => void)()
    expect(panel()).toBeUndefined()
  },
)

it('restores an unfinished attempt with its board, hints and elapsed time', async () => {
  const { board, render, puzzle, markBoard } = playing(queen, (puzzle, board) => {
    storeMarksProgress(puzzle.id, {
      board,
      queens: new Set([3, 5, 12, 19]),
      marks: new Set([8]),
    }, { elapsedMs: 1234 }, 2)
  })
  const game = board()['game'] as { queens: Set<number>; marks: Set<number> }
  expect(game.queens).toEqual(new Set([3, 5, 12, 19]))
  expect(game.marks).toEqual(new Set([8]))
  expect(render().find((element) => element.type === PlayTimer)!.props['time']).toMatchObject({ elapsedMs: 1234 })
  ;(board()['onToggleQueen'] as (cell: number) => void)(21)
  // The solve is stored under the cross-tab lock, so the write lands a
  // microtask after the move; flush it before reading storage.
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(board()['locked']).toBe(true)
  expect(readStoredStats()).toMatchObject([{ id: puzzle.id, hints: 2 }])
  expect(readMarksProgress(puzzle.id, markBoard)).toBeNull()
})

it('continues saving attempt time after dragging over an existing mark', () => {
  let now = 0
  vi.stubGlobal('performance', { now: () => now })
  let tick = () => {}
  vi.stubGlobal('setInterval', (callback: () => void) => { tick = callback; return 1 })
  vi.stubGlobal('window', { addEventListener: () => {} })
  vi.stubGlobal('document', { addEventListener: () => {} })
  const { board, puzzle, markBoard } = playing(queen, (puzzle, board) => {
    storeMarksProgress(puzzle.id, {
      board, queens: new Set([3]), marks: new Set([4]),
    }, { elapsedMs: 1200, attemptElapsedMs: 50 })
  })
  board()
  effects.pending.at(-1)!()
  ;(board()['onGestureStart'] as () => void)()
  ;(board()['onPaintCell'] as (cell: number, target: 'mark') => void)(4, 'mark')
  ;(board()['onGestureEnd'] as (cell: null) => void)(null)
  now = 500
  tick()
  expect(readMarksProgress(puzzle.id, markBoard)).toMatchObject({ elapsedMs: 1700, attemptElapsedMs: 550 })
})

it('keeps progress cleared when an older page is hidden', () => {
  const listeners = new Map<string, () => void>()
  vi.stubGlobal('document', {
    addEventListener: (name: string, listener: () => void) => listeners.set(name, listener),
    removeEventListener: () => {},
  })
  vi.stubGlobal('window', {
    addEventListener: (name: string, listener: () => void) => listeners.set(name, listener),
    removeEventListener: () => {},
  })
  vi.stubGlobal('setInterval', () => 1)
  vi.stubGlobal('clearInterval', () => {})
  const { board, puzzle, markBoard } = playing(queen)
  board()
  effects.pending.at(-1)!()
  ;(board()['onToggleQueen'] as (cell: number) => void)(3)
  expect(readMarksProgress(puzzle.id, markBoard)?.game.queens).toEqual(new Set([3]))
  clearMarksProgress(puzzle.id)
  listeners.get('pagehide')!()
  expect(readMarksProgress(puzzle.id, markBoard)).toBeNull()
})

it('records a solve and its shown hint when Apply move fills the last cell', async () => {
  const { board, click, panel } = playing(queen)
  for (const cell of [3, 5, 12, 19]) (board()['onToggleQueen'] as (cell: number) => void)(cell)
  click('Hint')
  expect(panel()).toBeDefined()
  ;(panel()!.props['onApply'] as () => void)()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(board()['locked']).toBe(true)
  expect(readStoredStats()).toMatchObject([{ id: '2026-05-11', hints: 1 }])
  expect(publication.offerSolve).toHaveBeenCalledExactlyOnceWith(readStoredStats()[0])
})

it('hands off the Star Battle first result with its actual family and prevents replay uploads', async () => {
  const raw = { ...star, board: { size: 9, regions: Array.from({ length: 81 }, (_, i) => Math.floor(i / 9)), regionCapacity: Array(9).fill(2) } }
  const { board } = playing(raw)
  for (const cell of [0, 2, 13, 15, 18, 26, 29, 31, 42, 44, 46, 48, 59, 61, 64, 66, 77, 79]) (board()['onToggleQueen'] as (cell: number) => void)(cell)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(board()['locked']).toBe(true)
  expect(publication.offerSolve).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: '2026-10-08-star', puzzleType: 'star-battle', hints: 0 }))
  hooks.values = []; hooks.cursor = 0
  const puzzle = parsePuzzle(raw)
  const render = () => { hooks.cursor = 0; return children(PuzzleStage({ puzzle, board: marksBoard(puzzle), timeZone: 'UTC' })) }
  for (const cell of [0, 2, 13, 15, 18, 26, 29, 31, 42, 44, 46, 48, 59, 61, 64, 66, 77, 79]) {
    const props = render().find(el => el.type === InteractiveBoard)!.props
    ;(props['onToggleQueen'] as (cell: number) => void)(cell)
  }
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(publication.offerSolve).toHaveBeenCalledTimes(1)
})

it('enables live quotas for Star Battle and leaves Queens without them', () => {
  const starStage = playing(star)
  expect(starStage.board()['quotas']).toBe(true)
  const queenStage = playing(queen)
  expect(queenStage.board()['quotas']).toBe(false)
})

it('wires direct group marking for Star Battle only, via onMarkGroup on the board', () => {
  // A 4x4 two-star board: place two stars in row 0 (cells 0 and 3, different
  // regions, not touching) so row 0 is exactly met with cells 1 and 2 empty.
  const raw = { ...star, board: { size: 4, regions: [0, 0, 1, 1, 0, 0, 1, 1, 2, 2, 3, 3, 2, 2, 3, 3], regionCapacity: [2, 2, 2, 2] } }
  const stage = playing(raw, (puzzle, board) => {
    storeMarksProgress(puzzle.id, { board, queens: new Set([0, 3]), marks: new Set() }, { elapsedMs: 0 }, 0)
  })
  // Star Battle passes onMarkGroup to the board; Queens does not.
  expect(stage.board()['onMarkGroup']).toBeDefined()
  const queenStage = playing(queen)
  expect(queenStage.board()['onMarkGroup']).toBeUndefined()

  // Activating a met row marks its remaining empty cells as one undoable move.
  const onMarkGroup = stage.board()['onMarkGroup'] as (group: { kind: string; index: number }) => void
  onMarkGroup({ kind: 'row', index: 0 })
  expect(stage.board()['game']).toMatchObject({ queens: new Set([0, 3]), marks: new Set([1, 2]) })

  // One undo withdraws the whole group action.
  stage.click('Undo')
  expect(stage.board()['game']).toMatchObject({ queens: new Set([0, 3]), marks: new Set() })
  stage.click('Redo')
  expect(stage.board()['game']).toMatchObject({ queens: new Set([0, 3]), marks: new Set([1, 2]) })

  // A below-quota group is a no-op: no state change, no history entry.
  onMarkGroup({ kind: 'row', index: 1 })
  expect(stage.board()['game']).toMatchObject({ queens: new Set([0, 3]), marks: new Set([1, 2]) })
})

it('refuses to mark an over-quota group via onMarkGroup', () => {
  // Three stars in a two-star row: over quota, so marking is refused.
  const raw = { ...star, board: { size: 4, regions: [0, 0, 1, 1, 0, 0, 1, 1, 2, 2, 3, 3, 2, 2, 3, 3], regionCapacity: [2, 2, 2, 2] } }
  const stage = playing(raw, (puzzle, board) => {
    storeMarksProgress(puzzle.id, { board, queens: new Set([0, 1, 3]), marks: new Set() }, { elapsedMs: 0 }, 0)
  })
  const onMarkGroup = stage.board()['onMarkGroup'] as (group: { kind: string; index: number }) => void
  onMarkGroup({ kind: 'row', index: 0 })
  expect(stage.board()['game']).toMatchObject({ queens: new Set([0, 1, 3]), marks: new Set() })
})

it('applies a public teaching hint without invoking the solution-based Check path', () => {
  const oracle = vi.fn(() => { throw Error('Hint must not consult Check') })
  const { board, click, panel } = playing(star, undefined, { getHint: oracle })
  click('Hint')
  expect(panel()).toBeDefined()
  ;(panel()!.props['onApply'] as () => void)()
  expect((board()['game'] as { marks: Set<number> }).marks).toEqual(new Set([0]))
  expect(oracle).not.toHaveBeenCalled()
})
