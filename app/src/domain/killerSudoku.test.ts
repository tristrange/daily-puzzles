import { expect, it } from 'vitest'
import raw from '../data/killer-sudoku-previews.json'
import certificate from '../../../docs/measurements/killer-sudoku-preview.json'
import { createSudokuGame, isSudokuSolved, SUDOKU_PEERS, sudokuDigits } from './sudoku'
import { editKillerSudoku, inspectKillerCage, isKillerSolved, killerCageFeasibility, killerConflicts, parseKillerPreviews } from './killerSudoku'

const boards = parseKillerPreviews(raw)

it.each(boards)('$id has a complete valid certified solution', board => {
  const solution = certificate.samples.find(sample => sample.id === board.id)!.solution
  expect(isKillerSolved(board, solution)).toBe(true)
  expect(board.cages.flatMap(cage => cage.cells).sort((a, b) => a - b)).toEqual(Array.from({ length: 81 }, (_, i) => i))
})

it('requires cage totals in addition to ordinary Sudoku rules', () => {
  const board = { ...boards[0]!, givens: Array<number>(81).fill(0) }
  const solution = certificate.samples[0]!.solution.map(value => value === 1 ? 2 : value === 2 ? 1 : value)
  expect(isSudokuSolved(board, solution)).toBe(true)
  expect(isKillerSolved(board, solution)).toBe(false)
  expect(killerConflicts(board, solution).size).toBeGreaterThan(0)
})

it('flags repeats across a cage even when they are not Sudoku peers and clears related notes', () => {
  const board = boards[0]!, cage = board.cages.find(c => c.cells.includes(6) && c.cells.includes(14))!
  expect(cage).toBeDefined()
  expect(SUDOKU_PEERS[6]).not.toContain(14)
  const original = createSudokuGame(board), notes = [...original.notes]
  notes[14] = 1 << 2
  const placed = editKillerSudoku(board, { ...original, notes }, 6, 3)
  expect(placed.notes[14]).toBe(0)
  const duplicate = editKillerSudoku(board, placed, 14, 3)
  expect(killerConflicts(board, duplicate.cells).has(6)).toBe(true)
  expect(killerConflicts(board, duplicate.cells).has(14)).toBe(true)
})

it('rejects malformed, disconnected or overlapping cages', () => {
  expect(() => parseKillerPreviews([{ ...raw[0], cages: raw[0]!.cages.slice(1) }])).toThrow()
  expect(() => parseKillerPreviews([{ ...raw[0], cages: [...raw[0]!.cages, raw[0]!.cages[0]] }])).toThrow()
  const cages = raw[0]!.cages.map((cage, i) => i === 0 ? { ...cage, cells: [0, 80] } : cage)
  expect(() => parseKillerPreviews([{ ...raw[0], cages }])).toThrow()
})

it('flags an overfilled or completed incorrect cage', () => {
  const board = boards[0]!, cells = [...board.givens]
  cells[0] = 8; cells[9] = 9 // The two-cell cage totals 13, not 17.
  expect(killerConflicts(board, cells).has(0)).toBe(true)
  expect(killerConflicts(board, cells).has(9)).toBe(true)
})

it('lists all distinct digit combinations without depending on the solution', async () => {
  const { killerCombinations } = await import('./killerSudoku')
  const combinations = (sum: number, size: number) => killerCombinations({ sum, cells: Array.from({ length: size }, (_, i) => i) }).map(sudokuDigits)
  expect(combinations(17, 2)).toEqual([[8, 9]])
  expect(combinations(15, 2)).toEqual([[6, 9], [7, 8]])
  expect(combinations(10, 4)).toEqual([[1, 2, 3, 4]])
})

// --- Cage inspection: feasible combinations from visible entries only ---

it('inspection reports remaining sum, empty cells and all theoretical combinations on a fresh cage', () => {
  // A synthetic 3-cell cage summing to 15 with no placed digits and no peers.
  const cage = { sum: 15, cells: [0, 1, 2] }
  const cells = Array<number>(81).fill(0)
  const inspection = inspectKillerCage(cage, cells)
  expect(inspection.contradiction).toBeNull()
  expect(inspection.remainingSum).toBe(15)
  expect(inspection.emptyCells).toEqual([0, 1, 2])
  expect(inspection.filledSum).toBe(0)
  // 3 distinct digits summing to 15: {1,5,9},{1,6,8},{2,4,9},{2,5,8},{2,6,7},{3,4,8},{3,5,7},{4,5,6}
  expect(inspection.combinations.map(sudokuDigits)).toEqual([
    [1, 5, 9], [1, 6, 8], [2, 4, 9], [2, 5, 8], [2, 6, 7], [3, 4, 8], [3, 5, 7], [4, 5, 6],
  ])
})

it('inspection narrows combinations by digits already placed in the cage', () => {
  const cage = { sum: 15, cells: [0, 1, 2] }
  const cells = Array<number>(81).fill(0)
  cells[0] = 5
  const inspection = inspectKillerCage(cage, cells)
  expect(inspection.contradiction).toBeNull()
  expect(inspection.remainingSum).toBe(10)
  expect(inspection.emptyCells).toEqual([1, 2])
  // 2 distinct digits (not 5) summing to 10: {1,9},{2,8},{3,7},{4,6}
  expect(inspection.combinations.map(sudokuDigits)).toEqual([[1, 9], [2, 8], [3, 7], [4, 6]])
})

it('inspection narrows combinations by Sudoku peers of the empty cells', () => {
  // Cells 0 and 1 share box 0. Cell 9 is in box 0, so a 9 placed at cell 9
  // blocks 9 from both cage cells, eliminating the {1,9} combination.
  const cage = { sum: 10, cells: [0, 1] }
  const cells = Array<number>(81).fill(0)
  cells[9] = 9 // box peer of both cell 0 and cell 1
  const inspection = inspectKillerCage(cage, cells)
  expect(inspection.contradiction).toBeNull()
  expect(inspection.remainingSum).toBe(10)
  expect(inspection.combinations.map(sudokuDigits)).toEqual([[2, 8], [3, 7], [4, 6]])
})

it('inspection eliminates a combination when peers block a digit from every empty cell', () => {
  // 2-cell cage {0, 1} summing to 10. Cell 9 (column peer of 0) and cell 10
  // (column peer of 1) both hold 9, so neither cage cell can be 9. The {1,9}
  // combination is eliminated; {2,8},{3,7},{4,6} survive.
  const cage = { sum: 10, cells: [0, 1] }
  const cells = Array<number>(81).fill(0)
  cells[9] = 9  // column peer of cell 0
  cells[10] = 9 // column peer of cell 1
  const inspection = inspectKillerCage(cage, cells)
  expect(inspection.contradiction).toBeNull()
  expect(inspection.combinations.map(sudokuDigits)).toEqual([[2, 8], [3, 7], [4, 6]])
  expect(sudokuDigits(inspection.cellMasks.get(0)!)).not.toContain(9)
  expect(sudokuDigits(inspection.cellMasks.get(1)!)).not.toContain(9)
})

it('inspection ignores notes — they are hypotheses, not facts', () => {
  const cage = { sum: 10, cells: [0, 1] }
  const cells = Array<number>(81).fill(0)
  const notes = Array<number>(81).fill(0)
  notes[0] = 0b000000010 // note "2" on cell 0
  notes[1] = 0b100000000 // note "9" on cell 1
  // Notes must not constrain the inspection: it only reads `cells`.
  const inspection = inspectKillerCage(cage, cells)
  expect(inspection.contradiction).toBeNull()
  expect(inspection.combinations.map(sudokuDigits)).toEqual([[1, 9], [2, 8], [3, 7], [4, 6]])
})

it('inspection reports a repeated digit in the cage as a contradiction', () => {
  const cage = { sum: 15, cells: [0, 1, 2] }
  const cells = Array<number>(81).fill(0)
  cells[0] = 5
  cells[1] = 5
  const inspection = inspectKillerCage(cage, cells)
  expect(inspection.contradiction).toContain('repeats a digit')
  expect(inspection.combinations).toEqual([])
})

it('inspection reports an exceeded cage sum as a contradiction', () => {
  const cage = { sum: 10, cells: [0, 1] }
  const cells = Array<number>(81).fill(0)
  cells[0] = 8
  cells[1] = 5
  const inspection = inspectKillerCage(cage, cells)
  expect(inspection.contradiction).toContain('exceeding')
  expect(inspection.combinations).toEqual([])
})

it('inspection reports a full cage with the wrong sum as a contradiction', () => {
  const cage = { sum: 10, cells: [0, 1] }
  const cells = Array<number>(81).fill(0)
  cells[0] = 3
  cells[1] = 4
  const inspection = inspectKillerCage(cage, cells)
  expect(inspection.contradiction).toContain('full but totals 7 instead of 10')
  expect(inspection.combinations).toEqual([])
})

it('inspection reports a reached sum with empty cells remaining as a contradiction', () => {
  const cage = { sum: 10, cells: [0, 1, 2] }
  const cells = Array<number>(81).fill(0)
  cells[0] = 4
  cells[1] = 6
  const inspection = inspectKillerCage(cage, cells)
  expect(inspection.contradiction).toContain('still empty')
  expect(inspection.combinations).toEqual([])
})

it('inspection reports when no feasible combination remains given peer constraints', () => {
  // 2-cell cage {0, 40} (non-peer cells) summing to 3. Only {1,2} works
  // theoretically. Row peers block both 1 and 2 from each cage cell, so no
  // feasible assignment remains.
  const cage = { sum: 3, cells: [0, 40] }
  const cells = Array<number>(81).fill(0)
  cells[1] = 1  // row peer of 0: blocks 1 from cell 0
  cells[2] = 2  // row peer of 0: blocks 2 from cell 0
  cells[41] = 1 // row peer of 40: blocks 1 from cell 40
  cells[42] = 2 // row peer of 40: blocks 2 from cell 40
  const inspection = inspectKillerCage(cage, cells)
  expect(inspection.contradiction).toContain('No valid digit combination')
  expect(inspection.combinations).toEqual([])
})

it('inspection of a correctly filled cage reports no contradiction', () => {
  const cage = { sum: 10, cells: [0, 1] }
  const cells = Array<number>(81).fill(0)
  cells[0] = 4
  cells[1] = 6
  const inspection = inspectKillerCage(cage, cells)
  expect(inspection.contradiction).toBeNull()
  expect(inspection.emptyCells).toEqual([])
  expect(inspection.remainingSum).toBe(0)
})

it('inspection of a single-cell cage narrows to the remaining digit', () => {
  const cage = { sum: 7, cells: [0] }
  const cells = Array<number>(81).fill(0)
  const inspection = inspectKillerCage(cage, cells)
  expect(inspection.contradiction).toBeNull()
  expect(inspection.combinations.map(sudokuDigits)).toEqual([[7]])
  expect(sudokuDigits(inspection.cellMasks.get(0)!)).toEqual([7])
})

it('killerCageFeasibility matches the certified solution on a real board', () => {
  const board = boards[0]!
  const solution = certificate.samples.find(sample => sample.id === board.id)!.solution
  // On the fresh board (givens only), every cage's feasibility must include
  // the solution's digits for that cage's open cells.
  for (const cage of board.cages) {
    const feasibility = killerCageFeasibility(cage, board.givens)
    if (feasibility.open.length === 0) continue
    const openSolutionMask = feasibility.open
      .map(cell => solution[cell]!)
      .reduce((mask, digit) => mask | (1 << (digit - 1)), 0)
    expect(feasibility.combinations).toContain(openSolutionMask)
    for (const cell of feasibility.open) {
      expect(feasibility.cellMasks.get(cell)! & (1 << (solution[cell]! - 1))).toBeTruthy()
    }
  }
})
