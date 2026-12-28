/**
 * Evidence-first teaching hints for Word Paths, from public board state only.
 *
 * Unlike findWordHint (which searches for a completion and reveals part of
 * it), these rules enumerate bounded local candidate sets and report a
 * conclusion only when the enumeration is complete within budget and the
 * candidate set forces a single choice. The shipped solution is never
 * consulted. When no rule fires, the result is 'stall' and no hint is
 * charged.
 */
import type { WordGame } from './wordGame'
import { WORD_PATHS_VOCABULARY, type WordGrid } from './wordPaths'
import { WORD_PATHS_V2_VOCABULARY, WORD_PATHS_V3_VOCABULARY } from './wordVocabulary'

export type WordTeachRule = 'forced-slot' | 'forced-cell' | 'dead-end'

export interface WordTeachHint {
  rule: WordTeachRule
  /** The path the player should trace and submit. */
  path: readonly number[]
  /** Cell to highlight as the primary target (solid outline). */
  target: number
  /** Cells to highlight as supporting evidence (dashed outline). */
  support: readonly number[]
  /** Human-readable explanation of why this move is forced. */
  reasons: readonly string[]
}

export type WordTeachHintResult =
  | { kind: 'hint'; hint: WordTeachHint }
  | { kind: 'dead-end'; reasons: readonly string[] }
  | { kind: 'stall' | 'limit' | 'none' }

const dictionaries = new Map<number, { words: Set<string>; prefixes: Set<string> }>()
function dictionary(version: 1 | 2 | 3) {
  let result = dictionaries.get(version)
  if (!result) {
    const source = version === 1 ? WORD_PATHS_VOCABULARY
      : version === 2 ? WORD_PATHS_V2_VOCABULARY : WORD_PATHS_V3_VOCABULARY
    const words = new Set(source)
    const prefixes = new Set<string>()
    for (const word of words) for (let n = 1; n <= word.length; n++) prefixes.add(word.slice(0, n))
    result = { words, prefixes }
    dictionaries.set(version, result)
  }
  return result
}

function neighbours(grid: WordGrid, cell: number): number[] {
  const row = Math.floor(cell / grid.width), col = cell % grid.width
  return [row > 0 ? cell - grid.width : -1, col + 1 < grid.width ? cell + 1 : -1,
    row + 1 < grid.height ? cell + grid.width : -1, col > 0 ? cell - 1 : -1]
    .filter((other) => other >= 0 && grid.letters[other] !== null)
}

function cellName(grid: WordGrid, cell: number): string {
  return `row ${Math.floor(cell / grid.width) + 1}, column ${cell % grid.width + 1}`
}

interface CandidatePath {
  cells: readonly number[]
  mask: number
  word: string
}

/**
 * Find a teaching hint from public state: board letters, length slots and
 * currently accepted paths. Never reads the shipped solution.
 *
 * Rules, in order:
 *   dead-end    — a remaining length slot has zero legal paths given the
 *                 accepted words; the accepted words strand letters.
 *   forced-slot — a remaining length slot has exactly one legal path.
 *   forced-cell — an uncovered cell is covered by exactly one candidate path
 *                 across all remaining slots.
 *   stall       — no rule fires; the caller must not charge a hint.
 *   limit       — the enumeration budget was exhausted; nothing is proved.
 */
export function findWordTeachHint(game: WordGame, maxStates = 50_000): WordTeachHintResult {
  if (!Number.isSafeInteger(maxStates) || maxStates < 0) throw new RangeError('Invalid word search budget')
  const { grid } = game
  const remaining = grid.wordLengths.filter((n) => !game.words.some((path) => path.length === n))
  if (remaining.length === 0) return { kind: 'none' }

  const exhausted = new Error('Word teach search limit')
  let spent = 0
  const step = () => { if (++spent > maxStates) throw exhausted }

  try {
    step()
    const { words, prefixes } = dictionary(grid.vocabularyVersion)
    // Distinct lengths 3–7 allow at most 25 letters, even in a blocked 7×7 grid.
    let bit = 0
    const bits = grid.letters.map((letter) => letter === null ? 0 : 1 << bit++)
    const occupied = game.words.flat().reduce((mask, cell) => mask | bits[cell]!, 0)
    const adjacent = grid.letters.map((letter, cell) => letter === null ? [] : neighbours(grid, cell))
    const longest = Math.max(...remaining)

    // Enumerate every legal path for each remaining length slot, avoiding
    // cells already claimed by accepted words. This is the complete local
    // candidate set; nothing here consults the shipped solution.
    // Multiple traversals of the same (word, cell set) are one choice in a
    // cover, so they are deduplicated — matching the Python engine.
    const byLength = new Map<number, CandidatePath[]>()
    for (const length of remaining) byLength.set(length, [])
    const seen = new Set<string>()
    const walk = (cell: number, prefix: string, cells: readonly number[], mask: number) => {
      step()
      const word = prefix + grid.letters[cell]!
      if (!prefixes.has(word)) return
      const next = [...cells, cell], used = mask | bits[cell]!
      if (byLength.has(next.length) && words.has(word)) {
        const key = `${word}:${used}`
        if (!seen.has(key)) {
          seen.add(key)
          byLength.get(next.length)!.push({ cells: next, mask: used, word })
        }
      }
      if (next.length === longest) return
      for (const other of adjacent[cell]!) {
        if (!((used | occupied) & bits[other]!)) walk(other, word, next, used)
      }
    }
    for (let cell = 0; cell < grid.cellCount; cell++) {
      if (bits[cell] && !(occupied & bits[cell]!)) walk(cell, '', [], 0)
    }

    // Rule: dead-end — a remaining slot has no legal path at all. The
    // accepted words have stranded letters; this is a correction, not a hint.
    for (const length of remaining) {
      const candidates = byLength.get(length)!
      if (candidates.length === 0) {
        const filled = game.words.map((path) => {
          const w = path.map((cell) => grid.letters[cell]).join('')
          return `“${w}” (${path.length} letters)`
        })
        return {
          kind: 'dead-end',
          reasons: [
            `No ${length}-letter word can be traced in the remaining letters.`,
            filled.length > 0
              ? `Your accepted ${filled.join(', ')} ${filled.length === 1 ? 'blocks' : 'block'} every possibility. Remove a word or use Undo to try a different path.`
              : 'This board has no complete set of words in its vocabulary.',
          ],
        }
      }
    }

    // Rule: forced-slot — exactly one legal path for a remaining slot.
    // A player can verify this by tracing every possibility for that length.
    for (const length of [...remaining].sort((a, b) => a - b)) {
      const candidates = byLength.get(length)!
      if (candidates.length === 1) {
        const path = candidates[0]!
        return {
          kind: 'hint',
          hint: {
            rule: 'forced-slot',
            path: path.cells,
            target: path.cells[0]!,
            support: path.cells.slice(1),
            reasons: [
              `Only one ${length}-letter word can be traced through the uncovered letters.`,
              `It starts at ${cellName(grid, path.cells[0]!)} and spells ${path.word}.`,
              'Trace it and submit to confirm.',
            ],
          },
        }
      }
    }

    // Rule: forced-cell — an uncovered cell appears in exactly one candidate
    // path across all remaining slots. Since every letter must be used, that
    // path is forced.
    const cellCoverage = new Map<number, CandidatePath[]>()
    for (const length of remaining) {
      for (const candidate of byLength.get(length)!) {
        for (const cell of candidate.cells) {
          const list = cellCoverage.get(cell) ?? []
          list.push(candidate)
          cellCoverage.set(cell, list)
        }
      }
    }
    // Check cells with the fewest covering candidates first: the most
    // constrained cells give the clearest deduction.
    const uncovered = [...cellCoverage.entries()]
      .filter(([cell]) => !(occupied & bits[cell]!))
      .sort((a, b) => a[1].length - b[1].length)
    for (const [cell, covering] of uncovered) {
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

    return { kind: 'stall' }
  } catch (error) {
    if (error === exhausted) return { kind: 'limit' }
    throw error
  }
}
