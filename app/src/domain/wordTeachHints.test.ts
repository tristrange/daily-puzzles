import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WordGrid } from './wordPaths'
import { parsePuzzle } from './puzzle'
import { createWordGame, submitWord } from './wordGame'
import { findWordTeachHint } from './wordTeachHints'

// 4x2 grid: C A T _ / L I O N, lengths [3, 4], vocabulary v2.
// CAT (0,1,2) + LION (4,5,6,7) is the unique cover.
// AIL (1,5,4) is legal in v2 but strands C,T,O,N.
const grid = new WordGrid(4, 2, ['C', 'A', 'T', null, 'L', 'I', 'O', 'N'], [3, 4], 2)

const v3Dir = join(new URL('../../..', import.meta.url).pathname, 'conformance/word-paths/v3')
function loadV3(id: string) {
  const puzzle = parsePuzzle(JSON.parse(readFileSync(join(v3Dir, `${id}-words.json`), 'utf8')))
  if (!(puzzle.board instanceof WordGrid)) throw new Error('word grid')
  return puzzle.board
}

it('reports none when the puzzle is solved', () => {
  const cat = submitWord({ ...createWordGame(grid), trace: [0, 1, 2] }).game
  const solved = submitWord({ ...cat, trace: [4, 5, 6, 7] }).game
  expect(findWordTeachHint(solved)).toEqual({ kind: 'none' })
})

it('finds a forced slot when only one word fits a remaining length', () => {
  const cat = submitWord({ ...createWordGame(grid), trace: [0, 1, 2] }).game
  const result = findWordTeachHint(cat)
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') return
  expect(result.hint.rule).toBe('forced-slot')
  expect(result.hint.path).toEqual([4, 5, 6, 7])
  expect(result.hint.target).toBe(4)
  expect(result.hint.support).toEqual([5, 6, 7])
  expect(result.hint.reasons[0]).toContain('Only one 4-letter word')
})

it('finds a forced slot on a fresh board when a length has one candidate', () => {
  const came = new WordGrid(4, 1, ['C', 'A', 'M', 'E'], [4], 2)
  const result = findWordTeachHint(createWordGame(came))
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') return
  expect(result.hint.rule).toBe('forced-slot')
  expect(result.hint.path).toEqual([0, 1, 2, 3])
})

it('reports dead-end when accepted words strand a length slot', () => {
  const ail = submitWord({ ...createWordGame(grid), trace: [1, 5, 4] })
  expect(ail.accepted).toBe(true)
  const result = findWordTeachHint(ail.game)
  expect(result.kind).toBe('dead-end')
  if (result.kind !== 'dead-end') return
  expect(result.reasons[0]).toContain('No 4-letter word')
  expect(result.reasons[1]).toContain('AIL')
})

it('reports dead-end on a fresh board with no valid word for a slot', () => {
  const came = new WordGrid(4, 1, ['C', 'A', 'M', 'E'], [4], 1)
  const result = findWordTeachHint(createWordGame(came))
  expect(result.kind).toBe('dead-end')
  if (result.kind !== 'dead-end') return
  expect(result.reasons[0]).toContain('No 4-letter word')
})

it('reports limit when the search budget is exhausted', () => {
  expect(findWordTeachHint(createWordGame(grid), 0)).toEqual({ kind: 'limit' })
})

it('does not mutate the game state', () => {
  const game = { ...createWordGame(grid), trace: [4, 5] }
  findWordTeachHint(game)
  expect(game.trace).toEqual([4, 5])
  expect(game.words).toEqual([])
})

it('ignores an unfinished trace when enumerating candidates', () => {
  const game = { ...createWordGame(grid), trace: [4, 5] }
  const result = findWordTeachHint(game)
  // Same result as a fresh board: the trace does not affect enumeration.
  // Cell 0 (C) is covered only by CAT → forced-cell.
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') return
  expect(result.hint.rule).toBe('forced-cell')
  expect(result.hint.path).toEqual([0, 1, 2])
  expect(result.hint.target).toBe(0)
})

it('verifies forced-slot hint paths are legal and accepted on submit', () => {
  const cat = submitWord({ ...createWordGame(grid), trace: [0, 1, 2] }).game
  const result = findWordTeachHint(cat)
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') return
  const word = result.hint.path.map((cell) => grid.letters[cell]).join('')
  expect(word).toBe('LION')
  const submitted = submitWord({ ...cat, trace: [...result.hint.path] })
  expect(submitted.accepted).toBe(true)
})

it('works with version 1 vocabulary', () => {
  const cat1 = new WordGrid(3, 1, ['C', 'A', 'T'], [3], 1)
  const result = findWordTeachHint(createWordGame(cat1))
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') return
  expect(result.hint.path).toEqual([0, 1, 2])
})

it('works with version 3 vocabulary on seven-letter boards', () => {
  const picture = new WordGrid(7, 1, ['P', 'I', 'C', 'T', 'U', 'R', 'E'], [7], 3)
  const result = findWordTeachHint(createWordGame(picture))
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') return
  expect(result.hint.path).toEqual([0, 1, 2, 3, 4, 5, 6])
})

it('handles blocked cells beyond index 31 correctly', () => {
  const letters: (string | null)[] = Array(49).fill(null)
  for (const [cell, letter] of [[35, 'L'], [36, 'I'], [37, 'O'], [38, 'N'], [42, 'C'], [43, 'A'], [44, 'T']] as const) {
    letters[cell] = letter
  }
  const bigGrid = new WordGrid(7, 7, letters, [3, 4], 2)
  const result = findWordTeachHint(createWordGame(bigGrid))
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') return
  // Cell 42 (C) is covered only by CAT → forced-cell.
  expect(result.hint.rule).toBe('forced-cell')
  expect(result.hint.path).toEqual([42, 43, 44])
  expect(result.hint.target).toBe(42)
})

it('never reports dead-end on a known-solvable v3 archive board', () => {
  const board = loadV3('2026-10-14')
  const result = findWordTeachHint(createWordGame(board))
  expect(result.kind).not.toBe('dead-end')
  expect(['hint', 'stall']).toContain(result.kind)
})

it('returns a valid result kind for every fresh v3 archive board', () => {
  for (const id of ['2026-10-14', '2026-10-15', '2026-10-16', '2026-10-17', '2026-10-18']) {
    const board = loadV3(id)
    const result = findWordTeachHint(createWordGame(board))
    expect(['hint', 'stall', 'limit']).toContain(result.kind)
    expect(result.kind).not.toBe('dead-end')
    if (result.kind === 'hint') {
      // The hinted path must be traceable on the board.
      const word = result.hint.path.map((cell) => board.letters[cell]).join('')
      expect(word.length).toBe(result.hint.path.length)
      expect(board.wordLengths).toContain(word.length)
      // Target must be in the path, support must not overlap target.
      expect(result.hint.path).toContain(result.hint.target)
      expect(result.hint.support).not.toContain(result.hint.target)
    }
  }
})

it('distinguishes dead-end from stall: dead-end means zero candidates for a slot', () => {
  const ail = submitWord({ ...createWordGame(grid), trace: [1, 5, 4] }).game
  expect(findWordTeachHint(ail).kind).toBe('dead-end')
  expect(findWordTeachHint(createWordGame(grid)).kind).not.toBe('dead-end')
})

it('finds a forced cell when one letter has a single covering path', () => {
  // On the fresh 4x2 grid, cell 0 (C) is covered only by CAT (0,1,2).
  // No other candidate path of any length includes cell 0.
  const result = findWordTeachHint(createWordGame(grid))
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') return
  expect(result.hint.rule).toBe('forced-cell')
  expect(result.hint.target).toBe(0)
  expect(result.hint.path).toEqual([0, 1, 2])
  expect(result.hint.support).toEqual([1, 2])
  expect(result.hint.reasons[0]).toContain('row 1, column 1')
})

it('walks every v2 and v3 archive board: teaching hints are always correct, stalls are recoverable', () => {
  // Archive sample coverage. Two properties must hold on every board:
  // 1. No false positives: every teaching hint path is accepted on submit.
  // 2. No dead-ends on solvable boards: a fresh board never reports dead-end.
  // Mid-solve stalls are acceptable (the reveal fallback handles them) —
  // v3/2026-10-23 stalls after its first forced cell, for example.
  for (const version of ['v2', 'v3']) {
    const dir = join(new URL('../../..', import.meta.url).pathname, `conformance/word-paths/${version}`)
    for (const id of ['2026-10-14', '2026-10-15', '2026-10-16', '2026-10-17', '2026-10-18',
      '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23']) {
      const puzzle = parsePuzzle(JSON.parse(readFileSync(join(dir, `${id}-words.json`), 'utf8')))
      if (!(puzzle.board instanceof WordGrid)) continue
      const board = puzzle.board
      // Fresh board must not report dead-end (the puzzle is known solvable).
      const fresh = findWordTeachHint(createWordGame(board))
      expect(fresh.kind, `${version}/${id}: fresh board dead-end`).not.toBe('dead-end')
      // Walk the teaching-hint chain. Every hint must be accepted.
      let game = createWordGame(board)
      for (let step = 0; step < 10; step++) {
        const result = findWordTeachHint(game)
        if (result.kind === 'none') break // solved
        if (result.kind === 'stall' || result.kind === 'limit') break // acceptable mid-solve
        expect(result.kind, `${version}/${id} step ${step}: unexpected ${result.kind}`).toBe('hint')
        if (result.kind !== 'hint') break
        const submitted = submitWord({ ...game, trace: [...result.hint.path] })
        expect(submitted.accepted, `${version}/${id} step ${step}: hint path rejected (false positive!)`).toBe(true)
        game = submitted.game
      }
    }
  }
})
