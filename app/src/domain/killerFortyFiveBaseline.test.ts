/**
 * The app's Rule-of-45 port must agree with the engine's, on every recorded position.
 *
 * `engine/tools/killer45_baseline.py` walks every Killer Sudoku board in the
 * snapshot — dailies through 2027-01-01, the previews and the 45-rule lesson boards —
 * through solution prefixes and records the first 45-rule move and the first
 * place move at each position, alongside the certified solution both sides
 * reconstruct states from. This asserts `./killerFortyFiveHints` produces the
 * identical move at every one of those positions; the engine test replays the
 * same file and re-verifies soundness against the certified solutions.
 *
 * Like the hint baseline, a curated fixture list only covers the states
 * someone thought to write down; this sweep is the corpus.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import previews from '../data/killer-sudoku-previews.json'
import lessons from '../data/killer-forty-five-lessons.json'
import { isKillerSudokuBoard, parseKillerPreviews, type KillerSudokuBoard } from './killerSudoku'
import { fortyFiveMoves, type KillerFortyFiveMove } from './killerFortyFiveHints'
import { findKillerSudokuHint } from './killerSudokuHints'
import { createSudokuGame } from './sudoku'
import { isSudokuPuzzle, parsePuzzle } from './puzzle'

const REPO_ROOT = new URL('../../..', import.meta.url).pathname
const ARCHIVE = join(REPO_ROOT, 'app', 'public', 'puzzles')
const BASELINE = join(REPO_ROOT, 'engine', 'tests', 'fixtures', 'killer45-baseline.json')

/** `[kind, unitKind, unitIndex, side, cageIndexes, targetCells, combinedTotal, targetTotal, insideTotal, touchingTotal, cell, before, after]` */
type MoveTuple = readonly [string, string, number, string, readonly number[], readonly number[], number, number, number, number, number, number, number]
type Position = readonly [number, MoveTuple | null, MoveTuple | null]

const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, { solution: string; positions: Position[] } | { tool: string }>

const tuple = (move: KillerFortyFiveMove): MoveTuple => [
  move.kind, move.unitKind, move.unitIndex, move.side, move.cageIndexes, move.targetCells,
  move.combinedTotal, move.targetTotal, move.insideTotal, move.touchingTotal,
  move.cell, move.before, move.after,
]

function loadBoards(): Map<string, KillerSudokuBoard> {
  const boards = new Map<string, KillerSudokuBoard>()
  for (const name of readdirSync(ARCHIVE).filter(file => file.includes('killer-sudoku') && file.endsWith('.json')).sort()) {
    if (name.slice(0, 10) > '2027-01-01') continue // tools.killer45_baseline.SNAPSHOT_END
    const puzzle = parsePuzzle(JSON.parse(readFileSync(join(ARCHIVE, name), 'utf8')))
    if (!isSudokuPuzzle(puzzle) || !isKillerSudokuBoard(puzzle.board)) throw new Error(`Expected a Killer Sudoku: ${name}`)
    boards.set(puzzle.id, puzzle.board)
  }
  for (const raw of [previews, lessons]) {
    for (const board of parseKillerPreviews(raw, true)) boards.set(board.id, board)
  }
  return boards
}

describe('killer 45-rule baseline', () => {
  it('covers every board in the reviewed archive snapshot', () => {
    const boards = loadBoards()
    expect([...Object.keys(baseline)].filter(key => key !== 'meta').sort()).toEqual([...boards.keys()].sort())
  })

  it('agrees with the engine on every recorded position', { timeout: 120_000 }, () => {
    const boards = loadBoards()
    const disagreements: string[] = []
    let checked = 0
    for (const [boardId, recorded] of Object.entries(baseline)) {
      if (boardId === 'meta') continue
      const board = boards.get(boardId)
      if (!board) throw new Error(`Missing board ${boardId}`)
      const { solution, positions } = recorded as { solution: string; positions: Position[] }
      const digits = [...solution].map(Number)
      const game = createSudokuGame(board)
      const openCells = board.givens.map((value, cell) => (value === 0 ? cell : -1)).filter(cell => cell >= 0)
      for (const [k, first, firstPlace] of positions) {
        const cells = [...board.givens]
        for (const cell of openCells.slice(0, k)) cells[cell] = digits[cell]!
        const result = findKillerSudokuHint(board, { ...game, cells })
        if (k === openCells.length ? result.kind !== 'none'
          : result.kind !== 'hint' || result.hint.rule?.startsWith('rule-of-45')
            || result.hint.candidates !== 1 << (digits[result.hint.cell]! - 1)) {
          throw Error(`Expected the existing direct placement or a finished board at ${boardId} k=${k}`)
        }
        const moves = fortyFiveMoves(board, cells)
        const found = moves[0] ? tuple(moves[0]) : null
        const place = moves.find(move => move.kind === 'place')
        const foundPlace = place ? tuple(place) : null
        if (JSON.stringify(found) !== JSON.stringify(first) || JSON.stringify(foundPlace) !== JSON.stringify(firstPlace)) {
          disagreements.push(`${boardId} k=${k}: app ${JSON.stringify(found)}/${JSON.stringify(foundPlace)} != engine ${JSON.stringify(first)}/${JSON.stringify(firstPlace)}`)
        }
        checked++
      }
    }
    expect(disagreements.slice(0, 5)).toEqual([])
    expect(checked).toBe(22_067)
  })
})
