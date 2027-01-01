import { expect, it, vi } from 'vitest'
import certificates from '../../../docs/measurements/sudoku-advanced-lessons.json'
import positions from '../data/sudoku-advanced-lessons.json'
import { createSudokuGame, isSudokuSolved, solveSudoku, sudokuSingle, type SudokuBoard } from './sudoku'
import { expertSteps } from './sudokuExpert'
import { applySudokuHint, deduceSudoku, findSudokuHint } from './sudokuHints'

vi.mock('./sudoku', async importOriginal => ({
  ...await importOriginal<typeof import('./sudoku')>(),
  solveSudoku: vi.fn(() => { throw Error('Hint consulted the exact solver') }),
}))

it.each(certificates.lessons)('reproduces $id from certified masks and preserves the exact digit on every alternative', certificate => {
  const xy = positions['xy-wing'].find(p => p.id === certificate.id)
  const fish = positions.swordfish.find(p => p.id === certificate.id)
  const exercise = (xy ?? fish)!
  const steps = [...expertSteps(certificate.candidates)]
  const step = steps.find(s => s.cell === exercise.cell && s.rule === (xy ? 'xy-wing' : 'swordfish')
    && (s.before ^ s.after) === 1 << (exercise.digit - 1))
  expect(step).toBeDefined()
  if (xy) expect(step!.support).toEqual([xy.pivot, ...xy.wings])
  if (fish) {
    const source = fish.lines.flatMap(i => fish.offsets.map(j => fish.axis === 'row' ? i * 9 + j : j * 9 + i))
    expect(step!.support).toEqual(source.filter(i => certificate.candidates[i]! & (1 << (fish.digit - 1))))
    expect(step!.group).toHaveLength(27)
  }
  for (const s of steps) {
    expect(s.before).toBe(certificate.candidates[s.cell])
    expect(sudokuSingle(s.before ^ s.after)).toBe(true)
    expect(s.before & s.after).toBe(s.after)
    expect(s.after & (1 << (certificate.unique_solution[s.cell]! - 1))).not.toBe(0)
    expect(s.support).not.toContain(s.cell)
  }
})

it('requires a two-digit pivot, two complementary visible wings and a target seeing both', () => {
  // R1C1 sees R1C4 and R4C1. Only R4C4 sees both and has the third digit.
  const masks = Array<number>(81).fill(511)
  masks[0] = 3
  masks[3] = 5
  masks[27] = 6
  expect([...expertSteps(masks)]).toMatchObject([{ cell: 30, support: [0, 3, 27], after: 507 }])
  for (const [cell, mask] of [[0, 7], [3, 13], [27, 5], [27, 10], [30, 507], [30, 4]] as const) {
    expect([...expertSteps(masks.with(cell, mask))]).toEqual([])
  }
  expect([...expertSteps(masks.with(27, 511).with(31, 6))]).toEqual([])
  // Move both wings into one box. They now see each other.
  expect([...expertSteps(masks.with(3, 511).with(27, 511).with(1, 5).with(9, 6))]).toEqual([])
})

it.each([false, true])('requires three genuine source and crossing lines (transpose %s)', transpose => {
  const at = (i: number, j: number) => transpose ? j * 9 + i : i * 9 + j
  const fish = (offsets: number[][]) => {
    const masks = Array<number>(81).fill(511)
    offsets.forEach((places, i) => {
      for (let j = 0; j < 9; j++) if (!places.includes(j)) masks[at(i * 3, j)] = 510
    })
    return [...expertSteps(masks)]
  }
  const steps = fish([[0, 3], [3, 6], [0, 6]])
  expect(steps).toHaveLength(18)
  expect(steps[0]).toMatchObject({ rule: 'swordfish', cell: at(1, 0), after: 510 })
  expect(steps[0]!.reason).toContain(transpose ? 'Columns 1, 4, 7' : 'Rows 1, 4, 7')
  expect(fish([[0, 3], [3, 6]])).toEqual([])
  expect(fish([[0], [3, 6], [0, 6]])).toEqual([])
  expect(fish([[0, 3], [3, 6], [0, 6, 8]])).toEqual([])
  expect(fish([[0, 3], [0, 3], [0, 3]])).toEqual([])
  expect(fish([[0, 3], [0, 3], [0, 6]])).toEqual([])
})

// Offline research cases only. The second solves but misses the depth gate.
const cases = [
  { root: 2219156, hardOpen: 29, moves: 67, rules: [[38, 'xy-wing'], [42, 'xy-wing']],
    clues: '000003000090008007701060380000005070210906500800000400000050040020300005600007000' },
  { root: 2215482, hardOpen: 51, moves: 75, rules: [[24, 'swordfish'], [25, 'xy-wing']],
    clues: '000500800300060001600074000520040000007020000100007000903010020000309067006000003' },
]

it.each(cases)('finishes $root by public Hint and Apply where ordinary Hard stalls', async sample => {
  const board: SudokuBoard = { id: `research-v1-${sample.root}`, level: 'hard', givens: [...sample.clues].map(Number) }
  const exact = (await vi.importActual<typeof import('./sudoku')>('./sudoku')).solveSudoku(board)
  if (exact.kind !== 'unique') throw Error('Expected a unique solution')
  const answer = exact.cells.map(digit => 1 << (digit - 1))
  const hard = deduceSudoku(board, board.givens)
  expect(hard.cells.filter(v => !v)).toHaveLength(sample.hardOpen)
  expect(deduceSudoku(board, board.givens, 'medium').solved).toBe(false)
  const trace = deduceSudoku(board, board.givens, 'hard', expertSteps)
  expect(trace.steps.slice(0, hard.steps.length)).toEqual(hard.steps)
  expect(trace.cells).toEqual(exact.cells)
  for (const step of trace.steps) expect(step.after & answer[step.cell]!).not.toBe(0)

  let game = createSudokuGame(board)
  const rules = []
  for (let move = 1; move <= sample.moves; move++) {
    const result = findSudokuHint(board, game, expertSteps)
    if (result.kind !== 'hint') throw Error(`Stalled at move ${move}`)
    const { hint } = result
    expect(hint.candidates & answer[hint.cell]!).not.toBe(0)
    const next = applySudokuHint(board, game, hint)
    expect(next).not.toBe(game)
    if (hint.rule === 'xy-wing' || hint.rule === 'swordfish') {
      rules.push([move, hint.rule])
      expect(hint.supportingReasons?.length).toBeGreaterThan(0)
      expect(hint.support).not.toContain(hint.cell)
      expect(applySudokuHint(board, next, hint)).toBe(next)
      if (sample.root === 2215482 && move === 24) {
        expect(hint).toMatchObject({ cell: 44, candidates: 264, support: [19, 20, 29, 35, 55, 62] })
        expect(hint.reasons[0]).toContain('Rows 3, 4, 7')
        expect(hint.reasons[0]).toContain('Remove 8 from R5C9')
        expect(next.cells).toEqual(game.cells)
        expect(next.notes).toEqual(game.notes.with(44, 264))
        // Incomplete notes on the sources cannot establish or invalidate the fish.
        // On the target, keep 4, remove 8 and restore the overlooked 9.
        const partial = { ...game, notes: game.notes.with(19, 0).with(20, 1).with(44, 136) }
        const again = findSudokuHint(board, partial, expertSteps)
        if (again.kind !== 'hint') throw Error('Lost deduction')
        expect(again.hint).toMatchObject({ cell: 44, candidates: 264, reasons: hint.reasons, support: hint.support })
        expect(applySudokuHint(board, partial, again.hint).notes).toEqual(partial.notes.with(44, 264))
      }
      if (sample.root === 2215482 && move === 25) {
        expect(hint).toMatchObject({ cell: 35, candidates: 128, support: [36, 29, 44] })
        expect(hint.reasons[0]).toContain('R5C1 is the pivot')
        expect(hint.reasons[0]).toContain('R4C9 sees both wings')
        expect(next.cells).toEqual(game.cells.with(35, 8))
      }
    }
    game = next
  }
  expect(rules).toEqual(sample.rules)
  expect(isSudokuSolved(board, game.cells)).toBe(true)
  expect(game.cells).toEqual(exact.cells)
  expect(solveSudoku).not.toHaveBeenCalled()
}, 20_000)

it('stops at the remaining public stall even after both new techniques', () => {
  const board: SudokuBoard = { id: 'research-v1-2210852', level: 'hard',
    givens: [...'060750000008001390000800706000000100080430000400000000710000900036007800009102000'].map(Number) }
  const trace = deduceSudoku(board, board.givens, 'hard', expertSteps)
  expect(trace.solved).toBe(false)
  expect(trace.steps.map(s => s.rule)).toEqual(expect.arrayContaining(['xy-wing', 'swordfish']))
  const notes = trace.candidates.map((mask, i) => trace.cells[i] ? 0 : mask)
  expect(findSudokuHint(board, { cells: trace.cells, notes }, expertSteps)).toEqual({ kind: 'none' })
  expect(solveSudoku).not.toHaveBeenCalled()
})
