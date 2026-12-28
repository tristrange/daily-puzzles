import { children, matchesButton } from './stageTestHelpers'
import { afterEach, expect, it, vi } from 'vitest'
import { WordGrid } from '../domain/wordPaths'
import { createWordGame, submitWord, type WordGame } from '../domain/wordGame'
import type { Puzzle } from '../domain/puzzle'
import { readWordProgress, storeWordProgress } from '../lib/wordProgress'
import { readStoredStats } from '../lib/stats'
import { copyText } from '../lib/share'
import { WordPathsStage } from './WordPathsStage'
import { WordPathsBoard } from './WordPathsBoard'
import { HintPanel } from './HintPanel'

const publication = vi.hoisted(() => ({ offerSolve: vi.fn() }))
vi.mock('../lib/useLeaderboard', () => ({ useLeaderboard: () => ({ offerSolve: publication.offerSolve }) }))

// Same persistent-hook harness as TracksStage: real rules, storage and handlers, no DOM dependency.
const hooks = vi.hoisted(() => ({ values: [] as unknown[], cursor: 0 }))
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
  useContext: () => false, useCallback: (fn: unknown) => fn, useEffect: () => {}, useMemo: (fn: () => unknown) => fn(), useId: () => 'hint-id',
}))
vi.mock('../lib/share', async (original) => ({ ...await original<typeof import('../lib/share')>(),
  copyText: vi.fn(async () => true), puzzleShareLink: (id: string) => `https://example.test/#/archive/${id}` }))
const grid = new WordGrid(4, 2, ['C', 'A', 'T', null, 'L', 'I', 'O', 'N'], [3, 4], 2)
function playing(game = createWordGame(grid), hints = 0) {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) })
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true })
  const puzzle: Puzzle = { id: '2026-10-19-words', puzzleType: 'word-paths', seed: 1, generatorVersion: 2, board: grid, difficulty: null }
  storeWordProgress(puzzle.id, game, { elapsedMs: 5000 }, false, hints)
  const render = () => { hooks.cursor = 0; return children(WordPathsStage({ puzzle, grid, timeZone: 'UTC' })) }
  const board = () => render().find((el) => el.type === WordPathsBoard)!.props
  const panel = () => render().find((el) => el.type === HintPanel)
  const click = (name: string) => { (render().find((el) => matchesButton(el, name))!.props['onClick'] as () => void)() }
  return { board, panel, click, render, id: puzzle.id }
}
afterEach(() => { hooks.values = []; hooks.cursor = 0; vi.unstubAllGlobals(); vi.clearAllMocks() })

it('offers an explained teaching hint first, tracing the forced word on apply', () => {
  const { board, panel, click, id } = playing({ ...createWordGame(grid), trace: [4] }, 2)
  click('Hint')
  // Fresh 4x2 grid: disjoint elimination proves CAT (AIL blocks all 4-letter paths).
  expect(board()['hintPath']).toEqual([0, 1, 2])
  expect((board()['game'] as WordGame).trace).toEqual([4])
  expect(readWordProgress(id, grid)?.hints).toBe(3)
  const teachPanel = panel()!
  expect(teachPanel.props['variant']).toBe('logic')
  // Apply traces the path for the player to review and submit.
  ;(teachPanel.props['onApply'] as () => void)()
  expect((board()['game'] as WordGame).trace).toEqual([0, 1, 2])
  expect(panel()).toBeUndefined()
  // Submit the traced word, then the next hint is also a teaching hint.
  ;(board()['onSubmit'] as () => void)()
  click('Hint')
  // After CAT, only LION fits the 4-letter slot → forced-slot.
  expect(board()['hintPath']).toEqual([4, 5, 6, 7])
  expect(panel()!.props['variant']).toBe('logic')
  click('Undo')
  expect(panel()).toBeUndefined()
  click('Redo')
  expect(panel()).toBeUndefined()
})

it('counts teaching hints and preserved reveal hints in the solved result and share', async () => {
  const game = submitWord({ ...createWordGame(grid), trace: [0, 1, 2] }).game
  const { board, click, render, id } = playing(game, 3)
  click('Hint')
  // After CAT, forced-slot fires for LION. Apply traces it.
  const teachPanel = render().find((el) => el.type === HintPanel)!
  ;(teachPanel.props['onApply'] as () => void)()
  ;(board()['onSubmit'] as () => void)()
  // The solve is stored under the cross-tab lock; flush the write first.
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(board()['locked']).toBe(true)
  expect(readStoredStats()).toMatchObject([{ id, hints: 4 }])
  expect(readWordProgress(id, grid)).toBeNull()
  expect(publication.offerSolve).toHaveBeenCalledExactlyOnceWith(readStoredStats()[0])
  const solved = render().find((el) => typeof el.type === 'function' && el.type.name === 'SolvedPanel')!
  await (solved.props['onShare'] as (variant: string) => Promise<void>)('result')
  expect(copyText).toHaveBeenLastCalledWith(expect.stringContaining('4 hints'))
})

it('explains a dead end without charging a hint or changing the accepted word', () => {
  const game = submitWord({ ...createWordGame(grid), trace: [1, 5, 4] }).game
  const { board, panel, click, render, id } = playing(game, 2)
  click('Hint')
  expect(panel()).toBeUndefined()
  expect((board()['game'] as WordGame).words).toEqual([[1, 5, 4]])
  expect(readWordProgress(id, grid)?.hints).toBe(2)
  expect(render().some((el) => el.props['role'] === 'status'
    && String(el.props['children']).includes('Undo'))).toBe(true)
})

it('offers a clearly-labelled reveal when no explained hint is available, without charging for the stall', () => {
  // LOSARETUN on 3x3 with [4,5] is a true stall: solvable (TUNE + SOLAR)
  // but no forced slot, forced cell, or disjoint elimination applies.
  // The reveal fallback finds TUNE, then SOLAR completes the puzzle.
  const stallGrid = new WordGrid(3, 3, 'LOSARETUN'.split(''), [4, 5], 2)
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) })
  vi.stubGlobal('document', { hidden: false, hasFocus: () => true })
  const puzzle: Puzzle = { id: '2026-10-19-words', puzzleType: 'word-paths', seed: 1, generatorVersion: 2, board: stallGrid, difficulty: null }
  storeWordProgress(puzzle.id, createWordGame(stallGrid), { elapsedMs: 5000 }, false, 0)
  const render = () => { hooks.cursor = 0; return children(WordPathsStage({ puzzle, grid: stallGrid, timeZone: 'UTC' })) }
  const click = (name: string) => { (render().find((el) => matchesButton(el, name))!.props['onClick'] as () => void)() }
  const board = () => render().find((el) => el.type === WordPathsBoard)!.props
  const panel = () => render().find((el) => el.type === HintPanel)

  click('Hint')
  // Stall: no hint charged, no HintPanel shown, reveal offered instead.
  expect(readWordProgress(puzzle.id, stallGrid)?.hints).toBe(0)
  expect(panel()).toBeUndefined()
  expect(render().some((el) => el.props['role'] === 'status'
    && String(el.props['children']).includes('No explained hint'))).toBe(true)
  // The reveal offer is a separate, labelled action.
  click('Reveal a word instead')
  // Reveal finds TUNE. One hint charged, reveal panel shown with variant="word".
  expect(readWordProgress(puzzle.id, stallGrid)?.hints).toBe(1)
  expect(panel()!.props['variant']).toBe('word')
  expect(board()['hintPath']).toEqual([6])
  // Reveal next letter costs another hint.
  ;(panel()!.props['onApply'] as () => void)()
  expect(readWordProgress(puzzle.id, stallGrid)?.hints).toBe(2)
  expect(board()['hintPath']).toEqual([6, 7])
})

it('apply teaching hint records history: undo restores pre-hint trace on fresh board', () => {
  const { board, panel, click } = playing(createWordGame(grid), 0)
  click('Hint')
  expect(panel()).toBeDefined()
  // Apply traces the path and records history.
  ;(panel()!.props['onApply'] as () => void)()
  expect((board()['game'] as WordGame).trace).toEqual([0, 1, 2])
  // Undo is now enabled (history was recorded) and restores the empty trace.
  click('Undo')
  expect((board()['game'] as WordGame).trace).toEqual([])
  expect((board()['game'] as WordGame).words).toEqual([])
  // Redo restores the hint-applied trace.
  click('Redo')
  expect((board()['game'] as WordGame).trace).toEqual([0, 1, 2])
})

it('apply teaching hint preserves partial trace on undo', () => {
  // Start with a partial trace [4, 5], then apply a hint that traces [0,1,2].
  const { board, panel, click } = playing({ ...createWordGame(grid), trace: [4, 5] }, 0)
  click('Hint')
  ;(panel()!.props['onApply'] as () => void)()
  expect((board()['game'] as WordGame).trace).toEqual([0, 1, 2])
  // Undo restores the partial trace [4, 5], not the empty trace.
  click('Undo')
  expect((board()['game'] as WordGame).trace).toEqual([4, 5])
})

it('apply teaching hint with accepted words: undo restores pre-hint state, not word removal', () => {
  // Accept CAT first, then apply a hint for LION. Undo must restore the
  // pre-hint state (CAT accepted, empty trace), not remove CAT.
  const withCat = submitWord({ ...createWordGame(grid), trace: [0, 1, 2] }).game
  const { board, panel, click } = playing(withCat, 0)
  click('Hint')
  ;(panel()!.props['onApply'] as () => void)()
  expect((board()['game'] as WordGame).trace).toEqual([4, 5, 6, 7])
  expect((board()['game'] as WordGame).words).toEqual([[0, 1, 2]])
  // Undo restores the pre-hint state: CAT still accepted, trace empty.
  click('Undo')
  expect((board()['game'] as WordGame).trace).toEqual([])
  expect((board()['game'] as WordGame).words).toEqual([[0, 1, 2]])
})

it('no-op hint application does not create history or clear redo', () => {
  // Apply a hint, undo, then apply the same hint again. Since the trace
  // is already [0,1,2] after redo, applying the same hint is a no-op and
  // must not clear the redo stack or create a duplicate history entry.
  const { board, panel, click } = playing(createWordGame(grid), 0)
  click('Hint')
  ;(panel()!.props['onApply'] as () => void)()
  expect((board()['game'] as WordGame).trace).toEqual([0, 1, 2])
  click('Undo')
  expect((board()['game'] as WordGame).trace).toEqual([])
  click('Redo')
  expect((board()['game'] as WordGame).trace).toEqual([0, 1, 2])
  // Now request a hint and apply it — the trace is already [0,1,2] so this
  // is a no-op. The redo stack should be preserved (though there's nothing
  // to redo at this point, the history should not gain a duplicate entry).
  click('Hint')
  ;(panel()!.props['onApply'] as () => void)()
  expect((board()['game'] as WordGame).trace).toEqual([0, 1, 2])
  // Undo should still work (goes back to the pre-first-application state).
  click('Undo')
  expect((board()['game'] as WordGame).trace).toEqual([])
})
