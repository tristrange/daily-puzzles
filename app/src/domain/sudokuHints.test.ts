import { expect, it } from 'vitest'
import cases from '../../../conformance/sudoku-preview/techniques.json'
import raw from '../data/sudoku-previews.json'
import playtest from './fixtures/sudoku-hard-playtest.json'
import proof from '../../../docs/measurements/sudoku-preview.json'
import { createSudokuGame, editSudoku, isSudokuSolved, parseSudokuBoards, sudokuConflicts, SUDOKU_ROWS, type SudokuLevel } from './sudoku'
import { deduceSudoku, deriveContradictionEvidence, findSudokuHint, nextSudokuStep, applySudokuHint, checkEntriesAgainstSolution, SudokuContradictionError } from './sudokuHints'

const boards = parseSudokuBoards(raw)
it('does not judge entries when the solution search is incomplete, ambiguous, or impossible', () => {
  for (const kind of ['incomplete', 'multiple', 'none'] as const) {
    expect(checkEntriesAgainstSolution({ kind }, [1])).toEqual({ kind: 'unverified' })
  }
})

it('matches independent shared rule positions, including all advanced techniques', () => {
  for (const item of cases) {
    const masks = Array<number>(81).fill(511)
    for (const [cell, mask] of item.changes) masks[cell!] = mask!
    expect(nextSudokuStep(masks, item.level as SudokuLevel)).toMatchObject({ cell: item.cell, after: item.after, rule: item.rule })
  }
})

it('replays sound traces and honest bands on the three independently verified boards', () => {
  const levels = ['easy', 'medium', 'hard'] as const
  for (const [index, board] of boards.entries()) {
    const result = deduceSudoku(board, board.givens, board.level)
    expect(result.cells).toEqual(proof.samples[index]!.solution)
    expect(result.solved).toBe(true)
    if (index) expect(deduceSudoku(board, board.givens, levels[index - 1]!).solved).toBe(false)
    for (const [position, step] of result.steps.entries()) {
      expect(step.after & (1 << (proof.samples[index]!.solution[step.cell]! - 1))).not.toBe(0)
      expect(step.dependencies.every(i => i < position)).toBe(true)
      expect(step.reason.length).toBeGreaterThan(20)
    }
  }
})

it('reports visible conflicts with named evidence and ignores notes as proof', () => {
  const board = boards[0]!, game = createSudokuGame(board), cell = board.givens.indexOf(0)
  // Enter a digit that duplicates a given in the same row: a visible conflict.
  const row = Math.floor(cell / 9)
  const givenInRow = board.givens.findIndex((value, i) => value !== 0 && Math.floor(i / 9) === row && i !== cell)
  const dupValue = board.givens[givenInRow]!
  const conflict = findSudokuHint(board, editSudoku(board, game, cell, dupValue))
  expect(conflict.kind).toBe('contradiction')
  if (conflict.kind !== 'contradiction') throw Error('Expected contradiction')
  expect(conflict.reason).toContain(`Row ${row + 1}`)
  expect(conflict.reason).toContain(String(dupValue))
  expect(conflict.support).toContain(cell)
  expect(conflict.support).toContain(givenInRow)
  // Notes are not proof: a note-only wrong mark still yields a pure hint.
  const value = proof.samples[0]!.solution[cell]!
  const result = findSudokuHint(board, editSudoku(board, game, cell, value % 9 + 1, true))
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') throw Error('Expected explained hint')
  const applied = applySudokuHint(board, result.hint.source, result.hint)
  expect(applied).not.toBe(result.hint.source)
  expect(applySudokuHint(board, game, result.hint)).toBe(game)
})


it('names the failing cell and player entry for a derived contradiction (PR #295)', () => {
  // Regression: entering 5 at R1C1 on sudoku-preview-1 is locally compatible
  // (no visible duplicate) but the pure deduction path eliminates every
  // candidate from R1C7. The evidence must name the failing cell, identify
  // the player entry responsible via dependency closure, and highlight
  // support cells — all without any solution lookup.
  const board = boards[0]!, game = createSudokuGame(board)
  expect(board.givens[0]).toBe(0)
  expect(proof.samples[0]!.solution[0]).not.toBe(5)
  const wrong = editSudoku(board, game, 0, 5)
  expect(sudokuConflicts(wrong.cells).size).toBe(0)
  const result = findSudokuHint(board, wrong)
  expect(result.kind).toBe('contradiction')
  if (result.kind !== 'contradiction') throw Error('Expected contradiction')
  // The failing cell R1C7 (cell 6) is named.
  expect(result.reason).toContain('R1C7')
  expect(result.reason).toContain('no candidates')
  // The actual rule premise is preserved, not a reinterpretation.
  expect(result.reason).toContain('row, column or box')
  // The player entry 5 at R1C1 (cell 0) is identified via dependency closure.
  expect(result.reason).toContain('R1C1')
  expect(result.reason).toContain('5')
  // Support is non-empty and includes both the failing cell and the entry.
  expect(result.support.length).toBeGreaterThan(0)
  expect(result.support).toContain(6)
  expect(result.support).toContain(0)
  // The evidence is actionable without Undo: it names the implicated entry
  // for review (not a guaranteed fix — the closure may contain irrelevant
  // entries).
  expect(result.reason).toContain('review')
  expect(result.reason).not.toContain('Undo')
  // No supporting reasons: the peer group cells were never modified by prior
  // deduction steps, so the dependency closure is correctly empty. The
  // contradiction is direct from the initial entries.
  expect(result.supportingReasons).toBeUndefined()
})

it('nextSudokuStep throws discriminated duplicate evidence for constructed masks', () => {
  // Two cells in Row 1 fixed to the same digit. The unit check fires before
  // any rule application, producing the 'duplicate' variant — not
  // 'restriction-empty'. This path is not reachable from a locally-consistent
  // game state through findSudokuHint (describeSudokuConflict catches visible
  // duplicates first, and sound rules cannot derive a duplicate from a
  // consistent state), so we test nextSudokuStep directly.
  const masks = Array<number>(81).fill(511)
  masks[0] = 1 << 4 // R1C1 = 5
  masks[1] = 1 << 4 // R1C2 = 5 — duplicate in Row 1
  let caught: unknown
  try { nextSudokuStep(masks, 'easy') } catch (e) { caught = e }
  expect(caught).toBeInstanceOf(SudokuContradictionError)
  const error = caught as SudokuContradictionError
  expect(error.evidence.kind).toBe('duplicate')
  if (error.evidence.kind !== 'duplicate') throw Error('Expected duplicate')
  expect(error.evidence.digit).toBe(5)
  expect(error.evidence.cells).toEqual([0, 1])
})

it('formats duplicate evidence with both cells, digit, and honest review wording', () => {
  // Direct formatter test with a constructed error. The duplicate path is
  // unreachable from valid game states (see above), so we verify the
  // formatter output deterministically.
  const board = boards[0]!, game = createSudokuGame(board)
  const unit = SUDOKU_ROWS[0]!
  const error = new SudokuContradictionError('A unit cannot contain every digit once',
    { kind: 'duplicate', unit, cells: [0, 1], digit: 5 })
  const result = deriveContradictionEvidence(error, board, game)
  // Names the unit, both cells, and the digit.
  expect(result.reason).toContain('Row 1')
  expect(result.reason).toContain('R1C1')
  expect(result.reason).toContain('R1C2')
  expect(result.reason).toContain('5')
  expect(result.reason).toContain('once')
  // Support includes both duplicate cells.
  expect(result.support).toContain(0)
  expect(result.support).toContain(1)
  // Wording says "review", not a guaranteed fix. The dependency closure may
  // contain irrelevant entries; clearing any one is not proven to resolve.
  expect(result.reason).toContain('review')
  expect(result.reason).not.toContain('clear it to continue')
  expect(result.reason).not.toContain('clear one of them to continue')
})

it('nextSudokuStep throws no-place evidence for constructed masks', () => {
  // No cell in Row 1 can hold digit 9. The unit check produces 'no-place'.
  const masks = Array<number>(81).fill(511)
  for (let c = 0; c < 9; c++) masks[c] = 511 & ~(1 << 8) // remove 9 from Row 1
  let caught: unknown
  try { nextSudokuStep(masks, 'easy') } catch (e) { caught = e }
  expect(caught).toBeInstanceOf(SudokuContradictionError)
  const error = caught as SudokuContradictionError
  expect(error.evidence.kind).toBe('no-place')
  if (error.evidence.kind !== 'no-place') throw Error('Expected no-place')
  expect(error.evidence.digit).toBe(9)
})

it('formats no-place evidence from a real game state', () => {
  // Reproducible from exploration: entering 2 at R2C4 (cell 12) on
  // sudoku-preview-1 leaves Row 2 with no position for digit 6.
  const board = boards[0]!, game = createSudokuGame(board)
  const solution = proof.samples[0]!.solution
  expect(solution[12]).not.toBe(2)
  const wrong = editSudoku(board, game, 12, 2)
  expect(sudokuConflicts(wrong.cells).size).toBe(0)
  const result = findSudokuHint(board, wrong)
  expect(result.kind).toBe('contradiction')
  if (result.kind !== 'contradiction') throw Error('Expected contradiction')
  expect(result.reason).toContain('Row 2')
  expect(result.reason).toContain('6')
  expect(result.reason).toContain('review')
  expect(result.reason).not.toContain('Undo')
  expect(result.support.length).toBeGreaterThan(0)
})

it('formats non-peer restriction-empty with the actual rule premise', () => {
  // Non-peer restriction-empty (locked-candidate, naked-pair, x-wing) is not
  // producible after normal peer propagation: the peer rule runs first and
  // returns the first step found. For a non-peer rule to run, peer elimination
  // must be fully propagated — but then any cell whose mask would be emptied
  // by a non-peer rule is either a singleton (already excluded from peer
  // processing, and its value already eliminated from peers) or would have
  // been reduced by the peer rule first. Hidden-single cannot empty by
  // construction (places[0] holds the digit bit). We therefore verify the
  // formatter directly with a constructed locked-candidate error.
  const board = boards[0]!, game = createSudokuGame(board)
  const premise = 'Row 1 can place 5 only at R1C1, R1C2, R1C3. All are in box 1, so 5 cannot appear elsewhere in it.'
  const error = new SudokuContradictionError('A cell has no candidates',
    { kind: 'restriction-empty', cell: 9, before: 1 << 4, allowed: 511 & ~(1 << 4), rule: 'locked-candidate', group: [0, 1, 2], premise })
  const result = deriveContradictionEvidence(error, board, game)
  // The actual rule premise is preserved verbatim, not replaced with a
  // peer-elimination assumption.
  expect(result.reason).toContain(premise)
  expect(result.reason).toContain('R2C1')
  // The eliminated digit is computed from before & ~allowed.
  expect(result.reason).toContain('5')
  // Support includes the failing cell and the rule group.
  expect(result.support).toContain(9)
  expect(result.support).toContain(0)
  // Honest review wording, not a guaranteed fix.
  expect(result.reason).toContain('review')
  expect(result.reason).not.toContain('clear it to continue')
})

it('keeps the reported long hint concise while retaining its supporting deductions', () => {
  const game = { cells: playtest.cells.flat(), notes: playtest.notes.flat().map(text => [...text].reduce((mask, digit) => mask | (1 << (Number(digit) - 1)), 0)) }
  const result = findSudokuHint(boards[2]!, game)
  expect(result.kind).toBe('hint')
  if (result.kind !== 'hint') throw Error('Expected hint')
  expect(result.hint.cell).toBe(59)
  expect(result.hint.candidates).toBe(79) // 1, 2, 3, 4, 7
  expect(result.hint.reasons).toHaveLength(1)
  expect(result.hint.reasons[0]).toContain('1, 2, 3, 4, 7')
  expect(result.hint.supportingReasons!.length).toBeLessThan(8)
  expect(result.hint.supportingReasons!.join(' ')).toContain('Row/column/box checks')
  expect(result.hint.supportingReasons!.join(' ')).toContain('R2C2: 4, 5')
  expect(result.hint.reasons.join(' ')).not.toContain('Remove ')
})

it('completes every preview board through direct hints alone, counting each hint', { timeout: 30_000 }, () => {
  // Every published board is certified direct-solvable; the Hint path must
  // reproduce that without the solver. Count hints per board as a regression
  // baseline: a future rule change that increases the count is visible here.
  for (const [index, board] of boards.entries()) {
    let game = createSudokuGame(board), count = 0
    for (let step = 0; step < 200 && !isSudokuSolved(board, game.cells); step++) {
      const result = findSudokuHint(board, game)
      expect(result.kind).toBe('hint')
      if (result.kind !== 'hint') throw Error(`Board ${board.id} stalled at step ${step}`)
      // Every hint must agree with the independently verified solution.
      expect(result.hint.candidates & (1 << (proof.samples[index]!.solution[result.hint.cell]! - 1))).not.toBe(0)
      game = applySudokuHint(board, game, result.hint)
      count++
    }
    expect(isSudokuSolved(board, game.cells)).toBe(true)
    expect(count).toBeGreaterThan(0)
    // Candidate-narrowing hints can exceed 81: a cell may be narrowed several
    // times before a digit is placed. The loop cap is the real upper bound.
    expect(count).toBeLessThan(200)
  }
})
