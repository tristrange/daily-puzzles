/**
 * The app's hints must agree with the engine's, on every reachable position.
 *
 * `conformance/hint-cases/` pins a dozen positions exactly. That caught nothing
 * when the intersection rule was ported unsound in #52: every fixture was a
 * single-star board, so a rule that is wrong for every multi-star board passed
 * all of them, and it shipped telling players to mark solution cells dead. A
 * fixture list only covers the states someone thought to write down.
 *
 * `engine/tools/hint_baseline.py` generates the corpus instead — every prefix of
 * every committed puzzle's solution, with the marks the engine can itself
 * justify — and this asserts the app produces the same move the engine recorded.
 * 428 positions, of which a curated dozen were previously the whole of it.
 *
 * A curated case still earns its place, for the states deduction reaches that no
 * prefix does. This is the sweep; that is the example.
 */

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkedQueensHint } from './queensPressure'
import { firstHint } from './hints'
import { isMarksPuzzle, parsePuzzle } from './puzzle'
import { marksBoard } from './helpers'

const REPO_ROOT = new URL('../../..', import.meta.url).pathname
const ARCHIVE = join(REPO_ROOT, 'app', 'public', 'puzzles')
const BASELINE = join(REPO_ROOT, 'engine', 'tests', 'fixtures', 'hint-baseline.json')

/** `[queens, marks, [cell, action, rule] | null]`, as the engine recorded it. */
type Row = [number[], number[], [number, string, string] | null]

const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as Record<string, Row[]>

describe('hint baseline', () => {
  // The corpus grows with the archive, so this test's runtime grows too: 1,299
  // positions take ~730ms now, and at a few hundred puzzles the default 5s
  // timeout would fail it for a reason unrelated to any hint being wrong. Given a
  // generous ceiling, so a slower machine or a loaded runner is not a red build.
  it('agrees with the engine on every recorded position', { timeout: 60_000 }, () => {
    const disagreements: string[] = []
    let checked = 0

    for (const [stem, rows] of Object.entries(baseline)) {
      const puzzle = parsePuzzle(JSON.parse(readFileSync(join(ARCHIVE, `${stem}.json`), 'utf8')))
      // Marks families only, because this baseline is the hint engine's corpus
      // and the hint engine is a marks thing. A family without hints has no
      // forced moves to record, so its absence is not a gap here — and the
      // engine's `hint_baseline` skips them for the same reason.
      if (!isMarksPuzzle(puzzle)) continue
      const board = marksBoard(puzzle)
      for (const [queens, marks, expected] of rows) {
        const result = puzzle.puzzleType === 'queens' && puzzle.generatorVersion === 4
          ? checkedQueensHint({ board, queens: new Set(queens), marks: new Set(marks) })
          : null
        const hint = result === null ? firstHint(board, new Set(queens), new Set(marks))
          : result.kind === 'hint' ? result.hint : null
        expect(result?.kind).not.toBe('unverified')
        const found = hint === null ? null : [hint.cell, hint.action, hint.rule]
        checked += 1
        if (JSON.stringify(found) !== JSON.stringify(expected)) {
          disagreements.push(
            `${stem} +${queens.length} -${marks.length}: app ${JSON.stringify(found)}, engine ${JSON.stringify(expected)}`,
          )
        }
      }
    }

    expect(disagreements).toEqual([])
    expect(checked).toBeGreaterThan(400)
  })

  it('pins every committed puzzle, so a newly published one cannot slip past', () => {
    // The engine asserts the same from its side. Here it matters as a second
    // reader of the file: a puzzle published without re-running `--write` would
    // be absent from the baseline, and this sweep would quietly test one puzzle
    // fewer without anyone being told.
    const onDisk = readdirSync(ARCHIVE)
      .filter((name) => name.endsWith('.json'))
      .map((name) => name.replace(/\.json$/, ''))
      .filter((stem) => {
        const puzzle = parsePuzzle(JSON.parse(readFileSync(join(ARCHIVE, `${stem}.json`), 'utf8')))
        return isMarksPuzzle(puzzle)
      })
    expect(Object.keys(baseline).sort()).toEqual(onDisk.sort())
  })
})
