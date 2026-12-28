/**
 * Multiset-aware teaching hints for Word Paths — isolated prototype.
 *
 * Not wired into the app. Not activated. Exists to prove that public-clue
 * deduction works correctly when word lengths may repeat (a multiset).
 *
 * ## Key difference from wordTeachHints.ts
 *
 * The existing engine assumes distinct lengths: `remaining` is a list of
 * lengths, and submitting a word of length L removes L from the list.
 * With duplicate lengths this breaks — submitting one 5-letter word would
 * incorrectly remove ALL 5-letter slots.
 *
 * This engine models remaining slots as **counts per length**
 * (`Map<number, number>`), not as an ordered list of slots. Same-length
 * slots are interchangeable.
 *
 * ## Cell tracking: Set<number>, not bitmasks
 *
 * The existing engine uses `1 << bit` masks, which works because distinct
 * lengths 3–7 allow at most 25 letters (fits in JavaScript's 32-bit
 * bitwise operations). Fully-covered 6×6 multiset boards have 36 letters,
 * exceeding 32 bits — `1 << 35` aliases to `1 << 3`. This engine uses
 * `Set<number>` for cell tracking, which is correct at any grid size.
 *
 * ## Deduction rules (conservative — never claim false forcing)
 *
 *   dead-end              — fewer candidate paths than remaining count for
 *                           some length, or an uncovered cell with zero
 *                           covering candidates.
 *   forced-cell           — an uncovered cell is covered by exactly one
 *                           candidate path across all remaining lengths.
 *                           Safe for multisets: the path must be in any
 *                           complete cover.
 *   forced-slot-group     — a length L with remaining count k has exactly
 *                           k candidate paths that are pairwise disjoint.
 *                           All k must be in the solution. We hint one.
 *                           Conservative: may miss cases where candidates
 *                           overlap but only one valid combination exists.
 *   stall                 — no rule fires. Honest: no guess, no charge.
 *   limit                 — budget exhausted. Nothing proved.
 *
 * ## What this deliberately does NOT do
 *
 *   - Disjoint-elimination propagation across lengths (complex with
 *     multiplicities: eliminating candidate p from length A requires
 *     checking p against all valid k-combinations from length B).
 *   - Fixed-order assumptions: words can be found in any order.
 *   - Answer selection: the shipped solution is never consulted.
 */
import { WORD_PATHS_V3_VOCABULARY } from './wordVocabulary'

export interface MultiGrid {
  readonly width: number
  readonly height: number
  readonly letters: readonly (string | null)[]
  readonly wordLengths: readonly number[]
  readonly vocabularyVersion: number
  readonly cellCount: number
}

export interface MultiWordGame {
  readonly grid: MultiGrid
  readonly words: readonly (readonly number[])[]
}

export type MultiTeachRule = 'forced-cell' | 'forced-slot-group' | 'dead-end'

export interface MultiTeachHint {
  rule: MultiTeachRule
  path: readonly number[]
  target: number
  support: readonly number[]
  reasons: readonly string[]
}

export type MultiTeachHintResult =
  | { kind: 'hint'; hint: MultiTeachHint }
  | { kind: 'dead-end'; reasons: readonly string[] }
  | { kind: 'stall' | 'limit' | 'none' }

interface CandidatePath {
  cells: readonly number[]
  cellSet: ReadonlySet<number>
  word: string
}

const dictionaries = new Map<number, { words: Set<string>; prefixes: Set<string> }>()

function dictionary(version: number) {
  let result = dictionaries.get(version)
  if (!result) {
    const source = WORD_PATHS_V3_VOCABULARY
    const words = new Set(source)
    const prefixes = new Set<string>()
    for (const word of words) {
      for (let n = 1; n <= word.length; n++) prefixes.add(word.slice(0, n))
    }
    result = { words, prefixes }
    dictionaries.set(version, result)
  }
  return result
}

function neighbours(grid: MultiGrid, cell: number): number[] {
  const row = Math.floor(cell / grid.width)
  const col = cell % grid.width
  return [
    row > 0 ? cell - grid.width : -1,
    col + 1 < grid.width ? cell + 1 : -1,
    row + 1 < grid.height ? cell + grid.width : -1,
    col > 0 ? cell - 1 : -1,
  ].filter((other) => other >= 0 && grid.letters[other] !== null)
}

function cellName(grid: MultiGrid, cell: number): string {
  return `row ${Math.floor(cell / grid.width) + 1}, column ${cell % grid.width + 1}`
}

function setsOverlap(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
  for (const cell of a) {
    if (b.has(cell)) return true
  }
  return false
}

/**
 * Remaining slot counts per length. Same-length slots are interchangeable:
 * submitting one 5-letter word decrements the 5-letter count by one, not
 * removes the length entirely.
 */
export function remainingCounts(game: MultiWordGame): Map<number, number> {
  const counts = new Map<number, number>()
  for (const len of game.grid.wordLengths) {
    counts.set(len, (counts.get(len) ?? 0) + 1)
  }
  for (const path of game.words) {
    const len = path.length
    const current = counts.get(len) ?? 0
    if (current <= 1) counts.delete(len)
    else counts.set(len, current - 1)
  }
  return counts
}

/**
 * Format remaining counts for public display.
 * e.g. "2× 5-letter, 1× 6-letter" instead of listing individual slots.
 */
export function formatRemainingCounts(counts: Map<number, number>): string {
  const parts = [...counts.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([len, count]) => (count === 1 ? `1× ${len}-letter` : `${count}× ${len}-letter`))
  return parts.join(', ')
}

/**
 * Find a teaching hint from public state using multiset-aware deduction.
 *
 * Conservative by design: a forced-slot-group claim requires exactly k
 * pairwise-disjoint candidates for a length with remaining count k. This
 * never produces false forced-slot claims when same-length slots exist.
 */
export function findMultiTeachHint(
  game: MultiWordGame,
  maxStates = 50_000,
): MultiTeachHintResult {
  if (!Number.isSafeInteger(maxStates) || maxStates < 0) {
    throw new RangeError('Invalid word search budget')
  }
  const { grid } = game
  const counts = remainingCounts(game)
  if (counts.size === 0) return { kind: 'none' }

  const exhausted = new Error('Word teach search limit')
  let spent = 0
  const step = () => {
    if (++spent > maxStates) throw exhausted
  }

  try {
    step()
    const { words, prefixes } = dictionary(grid.vocabularyVersion)

    // Cell tracking via Set<number> — correct for grids larger than 32 cells.
    const occupied = new Set<number>(game.words.flat())
    const adjacent = grid.letters.map((letter, cell) =>
      letter === null ? [] : neighbours(grid, cell),
    )
    const longest = Math.max(...counts.keys())

    // Enumerate candidate paths per remaining length
    const byLength = new Map<number, CandidatePath[]>()
    for (const length of counts.keys()) byLength.set(length, [])
    const seen = new Set<string>()

    const walk = (
      cell: number,
      prefix: string,
      cells: readonly number[],
      used: ReadonlySet<number>,
    ) => {
      step()
      const word = prefix + grid.letters[cell]!
      if (!prefixes.has(word)) return
      const next = [...cells, cell]
      const nextUsed = new Set(used)
      nextUsed.add(cell)
      if (byLength.has(next.length) && words.has(word)) {
        // Deduplicate by (word, sorted cell set) — same traversal canonicalised
        const key = `${word}:${[...nextUsed].sort((a, b) => a - b).join(',')}`
        if (!seen.has(key)) {
          seen.add(key)
          byLength.get(next.length)!.push({ cells: next, cellSet: nextUsed, word })
        }
      }
      if (next.length === longest) return
      for (const other of adjacent[cell]!) {
        if (!nextUsed.has(other) && !occupied.has(other)) {
          walk(other, word, next, nextUsed)
        }
      }
    }

    for (let cell = 0; cell < grid.cellCount; cell++) {
      if (grid.letters[cell] !== null && !occupied.has(cell)) walk(cell, '', [], new Set())
    }

    // --- Rule 1: Dead-end — fewer candidates than remaining count ---
    for (const [length, count] of counts) {
      step()
      const candidates = byLength.get(length)!
      if (candidates.length < count) {
        return {
          kind: 'dead-end',
          reasons: [
            `Only ${candidates.length} ${length}-letter path${candidates.length === 1 ? '' : 's'} can be traced, but ${count} more ${length}-letter word${count === 1 ? '' : 's'} needed.`,
            'Remove a word or use Undo to try a different path.',
          ],
        }
      }
    }

    // --- Rule 2: Dead-end — uncovered cell with zero covering candidates ---
    const cellCoverage = new Map<number, CandidatePath[]>()
    for (const [length] of counts) {
      for (const candidate of byLength.get(length)!) {
        step()
        for (const cell of candidate.cells) {
          const list = cellCoverage.get(cell) ?? []
          list.push(candidate)
          cellCoverage.set(cell, list)
        }
      }
    }

    for (let cell = 0; cell < grid.cellCount; cell++) {
      step()
      if (grid.letters[cell] === null || occupied.has(cell)) continue
      if (!cellCoverage.has(cell)) {
        return {
          kind: 'dead-end',
          reasons: [
            `The letter at ${cellName(grid, cell)} (${grid.letters[cell]}) cannot be reached by any remaining word path.`,
            'Remove a word or use Undo to try a different path.',
          ],
        }
      }
    }

    // --- Rule 3: Forced-cell — exactly one candidate covers a cell ---
    const uncoveredCells = [...cellCoverage.entries()]
      .filter(([cell]) => !occupied.has(cell))
      .sort((a, b) => a[1].length - b[1].length)

    for (const [cell, covering] of uncoveredCells) {
      step()
      if (covering.length === 1) {
        const path = covering[0]!
        return {
          kind: 'hint',
          hint: {
            rule: 'forced-cell',
            path: path.cells,
            target: cell,
            support: path.cells.filter((c) => c !== cell),
            reasons: [
              `The letter at ${cellName(grid, cell)} appears in only one possible word path.`,
              'No other word of any remaining length can cover that cell, and every letter must be used.',
              `The word spells ${path.word}, starting at ${cellName(grid, path.cells[0]!)}.`,
            ],
          },
        }
      }
    }

    // --- Rule 4: Forced-slot-group — exactly k pairwise-disjoint candidates
    // for a length with remaining count k. All k must be in the solution.
    for (const [length, count] of [...counts.entries()].sort((a, b) => a[0] - b[0])) {
      step()
      const candidates = byLength.get(length)!
      if (candidates.length !== count) continue

      let allDisjoint = true
      for (let i = 0; i < candidates.length && allDisjoint; i++) {
        for (let j = i + 1; j < candidates.length; j++) {
          step()
          if (setsOverlap(candidates[i]!.cellSet, candidates[j]!.cellSet)) {
            allDisjoint = false
            break
          }
        }
      }
      if (!allDisjoint) continue

      const path = candidates[0]!
      const reasons =
        count === 1
          ? [
              `Only one ${length}-letter word can be traced through the uncovered letters.`,
              `It starts at ${cellName(grid, path.cells[0]!)} and spells ${path.word}.`,
              'Trace it and submit to confirm.',
            ]
          : [
              `Exactly ${count} ${length}-letter paths can be traced, and ${count} ${length}-letter words are still needed.`,
              'These paths do not overlap, so all of them must be used.',
              `One of them spells ${path.word}, starting at ${cellName(grid, path.cells[0]!)}.`,
              'Trace it and submit to confirm.',
            ]
      return {
        kind: 'hint',
        hint: {
          rule: 'forced-slot-group',
          path: path.cells,
          target: path.cells[0]!,
          support: path.cells.slice(1),
          reasons,
        },
      }
    }

    return { kind: 'stall' }
  } catch (error) {
    if (error === exhausted) return { kind: 'limit' }
    throw error
  }
}

/**
 * Submit a word path in the multiset game. Unlike the existing submitWord,
 * this allows multiple words of the same length (up to the multiset count).
 */
export function submitMultiWord(
  game: MultiWordGame,
  trace: readonly number[],
): { game: MultiWordGame; accepted: boolean; message: string } {
  const reject = (message: string) => ({ game, accepted: false, message })
  const { grid } = game

  if (trace.length === 0 || new Set(trace).size !== trace.length) {
    return reject('Choose an adjoining path of letters first.')
  }
  for (let i = 0; i < trace.length; i++) {
    const cell = trace[i]!
    if (!Number.isInteger(cell) || cell < 0 || cell >= grid.cellCount) {
      return reject('Path cell is out of range.')
    }
    if (grid.letters[cell] === null) return reject('A path cannot enter a blocked cell.')
    if (i > 0) {
      const prev = trace[i - 1]!
      const rowDiff = Math.abs(Math.floor(cell / grid.width) - Math.floor(prev / grid.width))
      const colDiff = Math.abs((cell % grid.width) - (prev % grid.width))
      if (rowDiff + colDiff !== 1) return reject('Path steps must be orthogonally adjacent.')
    }
  }

  if (game.words.some((path) => path.some((cell) => trace.includes(cell)))) {
    return reject('Those letters already belong to an accepted word.')
  }

  const word = trace.map((cell) => grid.letters[cell]!).join('')
  const counts = remainingCounts(game)
  const remaining = counts.get(word.length) ?? 0
  if (remaining === 0) return reject('That length has no remaining word slot.')

  const { words } = dictionary(grid.vocabularyVersion)
  if (!words.has(word)) return reject('That spelling is not in this game’s English word list.')

  const usedWords = new Set(
    game.words.map((path) => path.map((cell) => grid.letters[cell]!).join('')),
  )
  if (usedWords.has(word)) return reject('That word is already accepted.')

  const next = { ...game, words: [...game.words, [...trace]] }
  return { game: next, accepted: true, message: `${word} accepted.` }
}

/** Check if the multiset game is solved. */
export function isMultiWordSolved(game: MultiWordGame): boolean {
  const counts = remainingCounts(game)
  if (counts.size > 0) return false
  const totalLetters = game.grid.letters.filter((l) => l !== null).length
  const covered = game.words.reduce((sum, path) => sum + path.length, 0)
  return covered === totalLetters
}
