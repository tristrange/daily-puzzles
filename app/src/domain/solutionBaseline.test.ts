/**
 * The app's exact solvers must reproduce the engine's solution on every committed
 * puzzle the app can solve.
 *
 * `engine/tools/solution_baseline.py` records, per puzzle, the SHA-256 of the
 * canonical solution payload (a flat int list: sorted piece cells for marks and
 * tents, per-cell arrays for tracks/trio/sudoku, sea bits for nurikabe, the
 * certified optimal score for enclosure, ownership labels for Galaxies). This recomputes each hash from the app's own solvers and validated published witnesses —
 * the ones Check uses — and asserts equality, so a solver port that diverges on
 * any board fails here instead of shipping. An ad-hoc differential once found
 * 0 disagreements over the archive; this makes that a CI assertion.
 *
 * Word Paths is excluded: the app has no exact cover solver, and
 * `conformance/word-paths/` already pins that family from both sides.
 */

import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseEnclosureSolution } from '../lib/enclosureSolution'
import { parseGalaxySolution } from '../lib/galaxySolution'
import { solveMarks } from './checkedHints'
import { evaluate } from './enclosure'
import { isKillerSudokuBoard } from './killerSudoku'
import { solveKillerSudoku } from './killerSudokuHints'
import { solveNurikabe } from './nurikabeSolve'
import {
  isEnclosurePuzzle, isGalaxyPuzzle, isMarksPuzzle, isNurikabePuzzle, isSudokuPuzzle,
  isTentsPuzzle, isTracksPuzzle, isTrioPuzzle, parsePuzzle,
} from './puzzle'
import { solveSudoku } from './sudoku'
import { solveTents } from './tentsCheck'
import { solveTracks } from './tracksCheck'
import { solveTrio } from './trioCheck'
import { WordGrid } from './wordPaths'

const REPO_ROOT = new URL('../../..', import.meta.url).pathname
const ARCHIVE = join(REPO_ROOT, 'app', 'public', 'puzzles')
const SOLUTIONS = join(REPO_ROOT, 'app', 'public', 'solutions')
const BASELINE = join(REPO_ROOT, 'engine', 'tests', 'fixtures', 'solution-hashes.json')

const hashes = JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, string>

/** Same bytes as the engine's `json.dumps(payload, separators=(',', ':'))`. */
const hash = (payload: readonly number[]) =>
  createHash('sha256').update(JSON.stringify(payload)).digest('hex')

function appPayload(stem: string): number[] | null {
  const puzzle = parsePuzzle(JSON.parse(readFileSync(join(ARCHIVE, `${stem}.json`), 'utf8')))
  return puzzlePayload(puzzle, stem, SOLUTIONS)
}

function puzzlePayload(puzzle: ReturnType<typeof parsePuzzle>, stem: string, solutions: string): number[] | null {
  if (puzzle.board instanceof WordGrid) return null
  if (isMarksPuzzle(puzzle)) {
    const solution = solveMarks(puzzle.board)
    if (solution.kind !== 'unique') throw new Error(`${stem}: marks solver returned ${solution.kind}`)
    return [...solution.cells].sort((a, b) => a - b)
  }
  if (isTracksPuzzle(puzzle)) {
    const solution = solveTracks(puzzle.board)
    if (solution.kind !== 'unique') throw new Error(`${stem}: tracks solver returned ${solution.kind}`)
    return [...solution.pieces]
  }
  if (isTrioPuzzle(puzzle)) {
    const solution = solveTrio(puzzle.board)
    if (solution.kind !== 'unique') throw new Error(`${stem}: trio solver returned ${solution.kind}`)
    return [...solution.cells]
  }
  if (isTentsPuzzle(puzzle)) {
    const solution = solveTents(puzzle.board)
    if (solution.kind !== 'unique') throw new Error(`${stem}: tents solver returned ${solution.kind}`)
    return [...solution.tents].sort((a, b) => a - b)
  }
  if (isSudokuPuzzle(puzzle)) {
    const solution = isKillerSudokuBoard(puzzle.board)
      ? solveKillerSudoku(puzzle.board)
      : solveSudoku(puzzle.board)
    if (solution.kind !== 'unique') throw new Error(`${stem}: sudoku solver returned ${solution.kind}`)
    return [...solution.cells]
  }
  if (isNurikabePuzzle(puzzle)) {
    const solution = solveNurikabe(puzzle.board)
    if (solution.kind !== 'unique') throw new Error(`${stem}: nurikabe solver returned ${solution.kind}`)
    // The engine's solver answers in land bits; pin sea bits to match it.
    return solution.cells.map((mark) => (mark === 1 ? 1 : 0))
  }
  if (isGalaxyPuzzle(puzzle)) {
    const raw = JSON.parse(readFileSync(join(solutions, 'galaxies', `${stem}.json`), 'utf8'))
    const solution = parseGalaxySolution(raw, puzzle.id, puzzle.board, puzzle.generatorVersion)
    if (!solution) throw new Error(`${stem}: published Galaxies solution does not validate`)
    return [...solution.solution]
  }
  if (isEnclosurePuzzle(puzzle)) {
    const raw = JSON.parse(readFileSync(join(solutions, 'enclosure', `${stem}.json`), 'utf8'))
    const solution = parseEnclosureSolution(raw, puzzle.id, puzzle.board)
    if (!solution) throw new Error(`${stem}: published enclosure solution does not validate`)
    // Several wall sets can reach the optimum; the certified fact is the score.
    return [evaluate(puzzle.board, solution.walls).score]
  }
  throw new Error(`${stem}: no app solver for this family`)
}

describe('solution hashes', () => {
  it('pins the Galaxies fixture witness with the same app path as a published board', () => {
    const puzzle = parsePuzzle(JSON.parse(readFileSync(join(REPO_ROOT, 'conformance', 'schema-cases', 'galaxies.accept.json'), 'utf8')))
    const payload = puzzlePayload(puzzle, '2026-09-26-galaxies', join(REPO_ROOT, 'conformance'))
    expect(payload).not.toBeNull()
    expect(hash(payload!)).toBe('eb9ce613b326ecae4058d1390193df6060cb665ca0e5ab4841f1c457452baeeb')
  })

  it('covers every committed puzzle except word paths', () => {
    const stems = readdirSync(ARCHIVE).filter((name) => name.endsWith('.json')).map((name) => name.slice(0, -5))
    const wordPaths = stems.filter((stem) => parsePuzzle(JSON.parse(readFileSync(join(ARCHIVE, `${stem}.json`), 'utf8'))).board instanceof WordGrid)
    expect(Object.keys(hashes).sort()).toEqual(stems.filter((stem) => !wordPaths.includes(stem)).sort())
  })

  it('matches the engine hash on every puzzle', { timeout: 120_000 }, () => {
    const mismatches: string[] = []
    let checked = 0
    for (const [stem, expected] of Object.entries(hashes)) {
      const payload = appPayload(stem)
      if (payload === null) { mismatches.push(`${stem}: word paths must not be pinned here`); continue }
      checked += 1
      const found = hash(payload)
      if (found !== expected) mismatches.push(`${stem}: app ${found}, engine ${expected}`)
    }
    expect(checked).toBe(Object.keys(hashes).length)
    expect(mismatches).toEqual([])
  })
})
