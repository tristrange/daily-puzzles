import { readFileSync } from 'node:fs'

const solutions = JSON.parse(
  readFileSync(new URL('./solutions.json', import.meta.url), 'utf8'),
) as Record<string, { type: string; solution: unknown }>

/**
 * Deterministic puzzle fixtures: committed archive puzzles (never today's
 * date-dependent id) plus their solutions.
 *
 * The solutions in `solutions.json` were computed with the Python engine's
 * exact solvers (uniqueness asserted while generating them) and are pinned
 * against the app's own solvers by `src/domain/e2eSolutionFixtures.test.ts`,
 * so a fixture can never drift from what the engine would publish.
 */
export const PUZZLES = {
  queens: '2026-10-05',
  star: '2026-09-26-star',
  tracks: '2026-09-26-tracks',
  sudoku: '2026-09-26-sudoku-easy',
  killer: '2026-09-26-killer-sudoku-easy',
  trio: '2026-09-26-trio',
  tents: '2026-09-26-tents',
  nurikabe: '2026-09-26-nurikabe',
  words: '2026-09-26-words',
} as const

export type FixtureFamily = keyof typeof PUZZLES
export type FixtureId = (typeof PUZZLES)[FixtureFamily]


const ENTRIES = solutions

export function familyOf(id: string): string {
  const entry = ENTRIES[id]
  if (!entry) throw new Error(`no solution fixture for ${id}`)
  return entry.type
}

/** Marks/tents: sorted piece cells. Sudoku-family/trio/tracks: per-cell values. */
export function cellSolutionOf(id: string): number[] {
  const entry = ENTRIES[id]
  if (!entry) throw new Error(`no solution fixture for ${id}`)
  if (!Array.isArray(entry.solution) || entry.solution.some((v) => typeof v !== 'number')) {
    throw new Error(`${id} has a non-cell solution`)
  }
  return entry.solution as number[]
}

/** Word paths: the covering words with the cell path that spells each. */
export function wordSolutionOf(id: string): Array<[string, number[]]> {
  const entry = ENTRIES[id]
  if (!entry) throw new Error(`no solution fixture for ${id}`)
  if (!Array.isArray(entry.solution)) throw new Error(`${id} has no word solution`)
  return (entry.solution as Array<[string, number[]]>).map(([word, cells]) => [word, [...cells]])
}
