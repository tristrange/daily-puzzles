import { expect, it } from 'vitest'
import raw from '../data/sudoku-previews.json'
import killerRaw from '../data/killer-sudoku-previews.json'
import proof from '../../../docs/measurements/sudoku-preview.json'
import killerProof from '../../../docs/measurements/killer-sudoku-preview.json'
import { createSudokuGame, parseSudokuBoards, SUDOKU_PEERS, sudokuDigits, type SudokuBoard, type SudokuGame } from './sudoku'
import { killerCombinations, parseKillerPreviews, type KillerSudokuBoard } from './killerSudoku'
import { fillSudokuCandidates, killerCageMask, sudokuPeerMask } from './sudokuFill'

const boards = parseSudokuBoards(raw)
const killerBoards = parseKillerPreviews(killerRaw)
const bit = (digit: number) => 1 << (digit - 1)

/** A minimal plain board: the fill only reads givens, and cages when present. */
const emptyBoard = (id: string): SudokuBoard => ({ id, level: 'easy', givens: Array<number>(81).fill(0) })
const emptyKillerBoard = (id: string, cages: KillerSudokuBoard['cages']): KillerSudokuBoard => ({ ...emptyBoard(id), cages })

it('fills every empty cell from public peers and keeps givens untouched', () => {
  const board = boards[0]!, game = createSudokuGame(board)
  const filled = fillSudokuCandidates(board, game)
  expect(filled).not.toBe(game)
  for (let cell = 0; cell < 81; cell++) {
    if (board.givens[cell] !== 0) {
      expect(filled.cells[cell]).toBe(board.givens[cell])
      expect(filled.notes[cell]).toBe(0)
    } else {
      expect(filled.cells[cell]).toBe(0)
      expect(filled.notes[cell]).not.toBe(0)
      expect(filled.notes[cell]).toBe(sudokuPeerMask(game.cells, cell))
    }
  }
})

it('never eliminates the certified solution digit, on fresh and mid-game boards', () => {
  const cases: Array<{ board: SudokuBoard; solution: readonly number[] }> = [
    ...boards.map((board, index) => ({ board, solution: proof.samples[index]!.solution })),
    ...killerBoards.map(board => ({ board, solution: killerProof.samples.find(sample => sample.id === board.id)!.solution })),
  ]
  for (const { board, solution } of cases) {
    // Fresh board: givens only.
    const fresh = fillSudokuCandidates(board, createSudokuGame(board))
    for (let cell = 0; cell < 81; cell++) if (board.givens[cell] === 0) {
      expect(sudokuDigits(fresh.notes[cell]!)).toContain(solution[cell])
    }
    // Mid-game: the solution with a scatter of cells cleared, no notes.
    const cells = solution.map((value, cell) => cell % 4 === 0 && board.givens[cell] === 0 ? 0 : value)
    const midgame: SudokuGame = { cells, notes: Array<number>(81).fill(0) }
    const filled = fillSudokuCandidates(board, midgame)
    for (let cell = 0; cell < 81; cell++) if (cells[cell] === 0) {
      expect(filled.notes[cell]!).not.toBe(0)
      expect(sudokuDigits(filled.notes[cell]!)).toContain(solution[cell])
    }
  }
})

it('preserves manually curated notes verbatim, even when they disagree with the solution', () => {
  const board = boards[0]!, game = createSudokuGame(board)
  const cell = board.givens.indexOf(0)
  const curated = bit(1) | bit(2) // a hand-picked pair, not a computed mask
  const noted: SudokuGame = { ...game, notes: game.notes.map((mask, i) => i === cell ? curated : mask) }
  const filled = fillSudokuCandidates(board, noted)
  expect(filled.notes[cell]).toBe(curated)
  expect(filled.notes.every((value, i) => i === cell || board.givens[i] !== 0 || value !== 0)).toBe(true)
})

it('preserves placed values and excludes them from peer candidates', () => {
  const board = boards[0]!, game = createSudokuGame(board)
  const cell = board.givens.indexOf(0)
  const peer = board.givens.findIndex((value, i) => value === 0 && i !== cell && (Math.floor(i / 9) === Math.floor(cell / 9) || i % 9 === cell % 9))
  const cells = game.cells.map((value, i) => i === cell ? 5 : value)
  const filled = fillSudokuCandidates(board, { ...game, cells })
  expect(filled.cells[cell]).toBe(5)
  expect(filled.notes[cell]).toBe(0)
  expect(filled.notes[peer]! & bit(5)).toBe(0)
})

it('returns the same game object when nothing changes, so no-op callers write nothing', () => {
  const board = boards[0]!, game = createSudokuGame(board)
  const once = fillSudokuCandidates(board, game)
  expect(fillSudokuCandidates(board, once)).toBe(once)
  // Every empty cell already noted by hand.
  const noted: SudokuGame = { ...game, notes: game.notes.map((mask, i) => board.givens[i] === 0 ? 511 : mask) }
  expect(fillSudokuCandidates(board, noted)).toBe(noted)
})

it('leaves a cell with no public candidates unnoted instead of writing an empty note set', () => {
  const board = emptyBoard('contradicted')
  const cells = Array<number>(81).fill(0)
  for (let i = 1; i <= 8; i++) cells[i] = i // row 0 holds 1-8
  cells[9] = 9 // column 0 holds 9, so cell 0 has no candidate left
  const game: SudokuGame = { cells, notes: Array<number>(81).fill(0) }
  expect(sudokuPeerMask(cells, 0)).toBe(0)
  const filled = fillSudokuCandidates(board, game)
  expect(filled.notes[0]).toBe(0)
  expect(filled).not.toBe(game) // other cells still gained notes
})

it('keeps excluded cage combinations through a fill', () => {
  const board = killerBoards[0]!, game = createSudokuGame(board)
  const excluded = board.cages.map(() => [] as number[])
  excluded[0] = [killerCombinations(board.cages[0]!)[0]!]
  const withExclusions: SudokuGame = { ...game, excludedCageCombinations: excluded }
  const filled = fillSudokuCandidates(board, withExclusions)
  expect(filled.excludedCageCombinations).toBe(withExclusions.excludedCageCombinations)
})

it('applies the cage no-repeat rule to non-peer cage cells', () => {
  const board = killerBoards[0]!
  const cage = board.cages.find(entry => entry.cells.includes(6) && entry.cells.includes(14))!
  // Cells 6 and 14 share a cage but not a row, column or box.
  expect(cage.cells).toContain(6)
  expect(SUDOKU_PEERS[6]!).not.toContain(14)
  const cells = Array<number>(81).fill(0)
  cells[6] = 3
  const game: SudokuGame = { cells, notes: Array<number>(81).fill(0) }
  const filled = fillSudokuCandidates(board, game)
  expect(filled.notes[14]! & bit(3)).toBe(0)
  expect(filled.notes[14]).not.toBe(0)
})

it('uses published cage totals: a two-cell cage summing to 17 only holds 8 and 9', () => {
  const board = emptyKillerBoard('seventeen', [{ sum: 17, cells: [0, 1] }])
  const game: SudokuGame = { cells: Array<number>(81).fill(0), notes: Array<number>(81).fill(0) }
  const filled = fillSudokuCandidates(board, game)
  expect(filled.notes[0]).toBe(bit(8) | bit(9))
  expect(filled.notes[1]).toBe(bit(8) | bit(9))
  // Placing 8 leaves only 9 for its cage partner.
  const cells = game.cells.map((value, i) => i === 0 ? 8 : value)
  const advanced = fillSudokuCandidates(board, { ...game, cells })
  expect(advanced.notes[1]).toBe(bit(9))
})

it('falls back to the safe no-repeat rule when a cage is already contradictory', () => {
  // No published combination for a two-cell cage summing to 4 contains a 2.
  const board = emptyKillerBoard('impossible', [{ sum: 4, cells: [0, 1] }])
  const cells = Array<number>(81).fill(0)
  cells[0] = 2
  const game: SudokuGame = { cells, notes: Array<number>(81).fill(0) }
  expect(killerCageMask(board.cages[0]!, cells)).toBe(511 & ~bit(2))
  const filled = fillSudokuCandidates(board, game)
  expect(filled.notes[1]! & bit(2)).toBe(0)
  expect(filled.notes[1]! & bit(9)).not.toBe(0) // not everything was eliminated
  // A repeated digit in a cage is contradictory too: no-repeat still applies.
  const repeated = emptyKillerBoard('repeated', [{ sum: 20, cells: [0, 1, 2] }])
  const repeatedCells = Array<number>(81).fill(0)
  repeatedCells[0] = 8; repeatedCells[1] = 8
  const repeatedGame: SudokuGame = { cells: repeatedCells, notes: Array<number>(81).fill(0) }
  const repeatedFill = fillSudokuCandidates(repeated, repeatedGame)
  expect(repeatedFill.notes[2]! & bit(8)).toBe(0)
  expect(repeatedFill.notes[2]! & bit(9)).not.toBe(0)
})

it('derives candidates only from public state: no solution is passed or consulted', () => {
  // Two boards with identical public state must fill identically; the fill
  // API receives no solution at all.
  const board = boards[0]!, game = createSudokuGame(board)
  const twin: SudokuBoard = { ...board, id: 'twin' }
  expect(fillSudokuCandidates(twin, game)).toEqual(fillSudokuCandidates(board, game))
})
