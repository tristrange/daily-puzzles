/**
 * The app's Trio hint engine must agree with the engine's on every solution
 * prefix of every committed trio puzzle.
 *
 * `engine/tools/trio_baseline.py` walks each puzzle the way a player does —
 * every prefix of the unique solution — and records, per prefix, the candidate
 * masks after the deduction fixed point (one base-8 digit per cell) and every
 * deduction step as `[cell, before, after, rule]`; a contradictory prefix is
 * recorded as null. This rebuilds each prefix from the app's own `solveTrio`
 * (pinned separately by `solutionBaseline.test.ts`) and asserts `deduceTrio`
 * produces the same candidates and the same step sequence. The curated
 * `conformance/hint-cases/` pins marks and a few sudoku positions; this is the
 * sweep for the other direct-rule port.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isTrioPuzzle, parsePuzzle } from './puzzle'
import { deduceTrio } from './trioHints'
import { solveTrio } from './trioCheck'

const REPO_ROOT = new URL('../../..', import.meta.url).pathname
const ARCHIVE = join(REPO_ROOT, 'app', 'public', 'puzzles')
const BASELINE = join(REPO_ROOT, 'engine', 'tests', 'fixtures', 'trio-baseline.json')

/** `[placed, candidates | null, steps | null]`, as the engine recorded them. */
type Row = [number, string | null, [number, number, number, string][] | null]

const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, Row[]>

describe('trio hint baseline', () => {
  it('covers every committed trio puzzle', () => {
    const onDisk = readdirSync(ARCHIVE)
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.slice(0, -5))
      .filter((stem) => isTrioPuzzle(parsePuzzle(JSON.parse(readFileSync(join(ARCHIVE, `${stem}.json`), 'utf8')))))
    expect(Object.keys(baseline).sort()).toEqual(onDisk.sort())
  })

  it('agrees with the engine on every recorded prefix', { timeout: 120_000 }, () => {
    const disagreements: string[] = []
    let checked = 0

    for (const [stem, rows] of Object.entries(baseline)) {
      const puzzle = parsePuzzle(JSON.parse(readFileSync(join(ARCHIVE, `${stem}.json`), 'utf8')))
      if (!isTrioPuzzle(puzzle)) { disagreements.push(`${stem}: not a trio puzzle`); continue }
      const solution = solveTrio(puzzle.board)
      if (solution.kind !== 'unique') { disagreements.push(`${stem}: trio solver returned ${solution.kind}`); continue }
      const cells = solution.cells
      for (const [placed, expectedCandidates, expectedSteps] of rows) {
        // Givens always stay; the prefix adds the first `placed` solution cells.
        const prefix = cells.map((value, cell) => (cell < placed ? value : puzzle.board.givens[cell] ?? 0))
        const deduction = deduceTrio(puzzle.board, prefix)
        checked += 1
        if (expectedCandidates === null) {
          if (deduction !== null) disagreements.push(`${stem} +${placed}: app deduced, engine contradicted`)
          continue
        }
        if (deduction === null) { disagreements.push(`${stem} +${placed}: app contradicted, engine deduced`); continue }
        const foundCandidates = deduction.candidates.map(String).join('')
        const foundSteps = deduction.steps.map((step) => [step.cell, step.before, step.after, step.rule])
        if (foundCandidates !== expectedCandidates) {
          disagreements.push(`${stem} +${placed}: candidates app ${foundCandidates}, engine ${expectedCandidates}`)
        }
        if (JSON.stringify(foundSteps) !== JSON.stringify(expectedSteps)) {
          disagreements.push(`${stem} +${placed}: steps app ${JSON.stringify(foundSteps)}, engine ${JSON.stringify(expectedSteps)}`)
        }
      }
    }

    expect(checked).toBe(Object.values(baseline).reduce((sum, rows) => sum + rows.length, 0))
    expect(disagreements).toEqual([])
  })
})
