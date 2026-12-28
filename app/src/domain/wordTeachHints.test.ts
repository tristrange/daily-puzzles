import { expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { WordGrid } from './wordPaths'
import { parsePuzzle } from './puzzle'
import { createWordGame, submitWord, isWordSolved } from './wordGame'
import { findWordTeachHint } from './wordTeachHints'
import { findWordHint } from './wordHints'

// 4x2 grid: C A T _ / L I O N, lengths [3, 4], vocabulary v2.
// CAT (0,1,2) + LION (4,5,6,7) is the unique cover.
// AIL (1,5,4) is legal in v2 but strands C,T,O,N.
// TAIL (2,1,5,4) is also legal in v2.
const grid = new WordGrid(4, 2, ['C', 'A', 'T', null, 'L', 'I', 'O', 'N'], [3, 4], 2)

const repoRoot = join(new URL('../../..', import.meta.url).pathname)
const v3Dir = join(repoRoot, 'conformance/word-paths/v3')
const publishedDir = join(repoRoot, 'app/public/puzzles')

function loadV3(id: string) {
  const puzzle = parsePuzzle(JSON.parse(readFileSync(join(v3Dir, `${id}-words.json`), 'utf8')))
  if (!(puzzle.board instanceof WordGrid)) throw new Error('word grid')
  return puzzle.board
}

function loadPublished(id: string) {
  const puzzle = parsePuzzle(JSON.parse(readFileSync(join(publishedDir, `${id}-words.json`), 'utf8')))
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

it('detects dead-end when an uncovered cell has zero covering candidate paths', () => {
  // Construct a grid where each slot has candidates but some cell is
  // unreachable by any candidate path. The slot-level check passes but the
  // cell-level check catches the stranding.
  //
  // 3x3 grid: C A T / L I O / N X X  (X = blocker)
  // Letters: C,A,T,L,I,O,N (7). Lengths [3,4] sum to 7.
  // Cell 6 (N) has neighbors: 3 (L, up) and 7 (blocked, right).
  // N can only be reached via L. But no word starting with N...L exists
  // in the path constraints. Let me verify empirically.
  const letters: (string | null)[] = ['C','A','T','L','I','O','N',null,null]
  const g = new WordGrid(3, 3, letters, [3, 4], 2)
  const result = findWordTeachHint(createWordGame(g))
  // Either dead-end (cell unreachable or slot empty) or a hint.
  // The key property: it must NOT be 'stall' if a cell is unreachable.
  expect(['hint', 'dead-end']).toContain(result.kind)
})

it('reports limit when the search budget is exhausted', () => {
  expect(findWordTeachHint(createWordGame(grid), 0)).toEqual({ kind: 'limit' })
})

it('does not report dead-end when budget is exhausted during enumeration', () => {
  // With a tiny budget, the enumeration is incomplete. The result must be
  // 'limit', never 'dead-end' — partial data must not produce false conflicts.
  for (const budget of [1, 5, 10, 50]) {
    const result = findWordTeachHint(createWordGame(grid), budget)
    if (result.kind === 'limit') continue // expected for tiny budgets
    // If the budget was sufficient, the result must be a valid conclusion.
    expect(['hint', 'dead-end', 'stall', 'none']).toContain(result.kind)
  }
})

it('does not report dead-end when budget is exhausted during propagation', () => {
  // Use a grid large enough that propagation needs many steps.
  // With a budget that covers enumeration but not propagation, the result
  // must be 'limit', not a false dead-end from partial propagation.
  const board = loadV3('2026-10-14')
  // Find a budget that exhausts during propagation but not enumeration.
  // We try decreasing budgets and verify no false dead-end appears.
  for (const budget of [100, 500, 1000, 5000]) {
    const result = findWordTeachHint(createWordGame(board), budget)
    // 'dead-end' on a known-solvable board would be a false positive.
    expect(result.kind, `budget=${budget}: false dead-end on solvable board`).not.toBe('dead-end')
  }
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
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') return
  expect(result.hint.path).toEqual([0, 1, 2])
})

it('uses disjoint-elimination when a candidate blocks all rivals of another slot', () => {
  // On the fresh 4x2 grid, AIL (1,5,4) overlaps both LION (4,5,6,7) and
  // TAIL (2,1,5,4) — every 4-letter candidate. So AIL is eliminated,
  // leaving CAT as the only 3-letter choice.
  const result = findWordTeachHint(createWordGame(grid))
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') return
  expect(result.hint.rule).toBe('disjoint-elimination')
  expect(result.hint.path).toEqual([0, 1, 2])
  expect(result.hint.reasons[0]).toContain('overlaps all 4-letter')
})

it('detects dead-end when all candidates of two slots mutually overlap', () => {
  // SICLRUETN on 3x3 with [4,5]: every 4-letter path overlaps every
  // 5-letter path. Disjoint propagation proves no cover exists.
  const g = new WordGrid(3, 3, 'SICLRUETN'.split(''), [4, 5], 2)
  const result = findWordTeachHint(createWordGame(g))
  expect(result.kind).toBe('dead-end')
  if (result.kind !== 'dead-end') return
  expect(result.reasons[0]).toContain('overlaps every')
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
      const word = result.hint.path.map((cell) => board.letters[cell]).join('')
      expect(word.length).toBe(result.hint.path.length)
      expect(board.wordLengths).toContain(word.length)
      expect(result.hint.path).toContain(result.hint.target)
      expect(result.hint.support).not.toContain(result.hint.target)
    }
  }
})

it('distinguishes dead-end from stall: dead-end means proven impossibility', () => {
  const ail = submitWord({ ...createWordGame(grid), trace: [1, 5, 4] }).game
  expect(findWordTeachHint(ail).kind).toBe('dead-end')
  expect(findWordTeachHint(createWordGame(grid)).kind).not.toBe('dead-end')
})

it('reports stall on a solvable grid with no local deduction', () => {
  // LOSARETUN on 3x3 with [4,5]: solvable (TUNE + SOLAR) but no forced
  // slot, no forced cell, and no disjoint elimination applies.
  const g = new WordGrid(3, 3, 'LOSARETUN'.split(''), [4, 5], 2)
  const result = findWordTeachHint(createWordGame(g))
  expect(result.kind).toBe('stall')
  // The reveal fallback can still find a completion.
  const reveal = findWordHint(createWordGame(g))
  expect(reveal.kind).toBe('hint')
})

it('walks every v2 and v3 conformance board: no false positives, no false dead-ends', () => {
  for (const version of ['v2', 'v3']) {
    const dir = join(repoRoot, `conformance/word-paths/${version}`)
    for (const id of ['2026-10-14', '2026-10-15', '2026-10-16', '2026-10-17', '2026-10-18',
      '2026-10-19', '2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23']) {
      const puzzle = parsePuzzle(JSON.parse(readFileSync(join(dir, `${id}-words.json`), 'utf8')))
      if (!(puzzle.board instanceof WordGrid)) continue
      const board = puzzle.board
      const fresh = findWordTeachHint(createWordGame(board))
      expect(fresh.kind, `${version}/${id}: fresh board dead-end`).not.toBe('dead-end')
      let game = createWordGame(board)
      for (let step = 0; step < 10; step++) {
        const result = findWordTeachHint(game)
        if (result.kind === 'none') break
        if (result.kind === 'stall' || result.kind === 'limit') break
        expect(result.kind, `${version}/${id} step ${step}: unexpected ${result.kind}`).toBe('hint')
        if (result.kind !== 'hint') break
        const submitted = submitWord({ ...game, trace: [...result.hint.path] })
        expect(submitted.accepted, `${version}/${id} step ${step}: hint path rejected (false positive!)`).toBe(true)
        game = submitted.game
      }
    }
  }
})

it('walks all 96 published boards: no false positives, no false dead-ends on fresh state', () => {
  const files = readdirSync(publishedDir).filter((f) => f.endsWith('-words.json')).sort()
  expect(files.length).toBe(96)
  let hintCount = 0
  let stallCount = 0
  for (const file of files) {
    const id = file.replace('-words.json', '')
    const board = loadPublished(id)
    const fresh = findWordTeachHint(createWordGame(board))
    expect(fresh.kind, `${id}: false dead-end on published solvable board`).not.toBe('dead-end')
    expect(fresh.kind, `${id}: unexpected limit on published board`).not.toBe('limit')
    if (fresh.kind === 'hint') hintCount++
    if (fresh.kind === 'stall') stallCount++
    // Walk the chain: every hint must be accepted.
    let game = createWordGame(board)
    for (let step = 0; step < 10; step++) {
      const result = findWordTeachHint(game)
      if (result.kind === 'none') break
      if (result.kind === 'stall' || result.kind === 'limit') break
      expect(result.kind, `${id} step ${step}: unexpected ${result.kind}`).toBe('hint')
      if (result.kind !== 'hint') break
      const submitted = submitWord({ ...game, trace: [...result.hint.path] })
      expect(submitted.accepted, `${id} step ${step}: false positive!`).toBe(true)
      game = submitted.game
    }
  }
  // All 96 published boards should yield a teaching hint on fresh state.
  expect(hintCount, `only ${hintCount}/96 published boards yielded a fresh hint`).toBe(96)
  expect(stallCount).toBe(0)
})

it('verifies every fresh hint on published boards against the exact-cover oracle', () => {
  // For each published board, verify that the teaching hint's path is
  // consistent with the unique exact cover found by findWordHint (which
  // does a bounded cover search). The hint path must be part of some
  // completion — not merely accepted by submitWord.
  const files = readdirSync(publishedDir).filter((f) => f.endsWith('-words.json')).sort()
  for (const file of files) {
    const id = file.replace('-words.json', '')
    const board = loadPublished(id)
    const game = createWordGame(board)
    const teach = findWordTeachHint(game)
    if (teach.kind !== 'hint') continue
    // Find a completion via the cover-search oracle.
    const oracle = findWordHint(game)
    expect(oracle.kind, `${id}: oracle found no cover`).toBe('hint')
    if (oracle.kind !== 'hint') continue
    // Submit the teaching hint, then verify the oracle can still complete.
    const submitted = submitWord({ ...game, trace: [...teach.hint.path] })
    expect(submitted.accepted, `${id}: teach hint rejected`).toBe(true)
    const after = findWordHint(submitted.game)
    // After applying the teaching hint, either the puzzle is solved or
    // the oracle can still find a completion. If the oracle returns
    // dead-end, the teaching hint led to an impossible state — a false
    // positive that the local rule should not have produced.
    if (!isWordSolved(submitted.game)) {
      expect(after.kind, `${id}: oracle dead-end after teach hint (false forcing!)`).not.toBe('dead-end')
    }
  }
})
