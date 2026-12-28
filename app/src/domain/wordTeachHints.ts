/**
 * Evidence-first teaching hints for Word Paths, from public board state only.
 *
 * Unlike findWordHint (which searches for a completion and reveals part of
 * it), these rules enumerate bounded local candidate sets and report a
 * conclusion only when the enumeration is complete within budget and the
 * candidate set forces a single choice. The shipped solution is never
 * consulted. When no rule fires, the result is 'stall' and no hint is
 * charged.
 *
 * Rules, in order:
 *   dead-end              — a remaining slot has zero candidates, or an
 *                           uncovered letter cell has zero covering candidate
 *                           paths, or disjoint propagation empties a slot.
 *   forced-slot           — a slot has exactly one candidate (directly or
 *                           after disjoint propagation eliminates rivals).
 *   forced-cell           — an uncovered cell is covered by exactly one
 *                           candidate path across all remaining slots.
 *   disjoint-elimination  — a candidate is eliminated because every candidate
 *                           of another required slot overlaps it; the surviving
 *                           candidate for that slot is then forced.
 *   stall                 — no rule fires; the caller must not charge a hint.
 *   limit                 — the enumeration budget was exhausted; nothing is
 *                           proved and no conflict is reported.
 */
import type { WordGame } from './wordGame'
import { WORD_PATHS_VOCABULARY, type WordGrid } from './wordPaths'
import { WORD_PATHS_V2_VOCABULARY, WORD_PATHS_V3_VOCABULARY } from './wordVocabulary'

export type WordTeachRule = 'forced-slot' | 'forced-cell' | 'disjoint-elimination' | 'dead-end'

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
 * Budget safety: every conclusion is drawn only after the candidate
 * enumeration completes without exhausting the budget. If the budget runs
 * out at any point — during enumeration or during disjoint propagation —
 * the result is 'limit' and no dead-end or conflict is reported from
 * partial data.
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
    // cells already claimed by accepted words. Multiple traversals of the
    // same (word, cell set) are one choice in a cover, so they are
    // deduplicated — matching the Python engine.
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

    const acceptedWords = game.words.map((path) => {
      const w = path.map((cell) => grid.letters[cell]).join('')
      return `“${w}” (${path.length} letters)`
    })
    const deadEndReasons = (detail: string): { kind: 'dead-end'; reasons: readonly string[] } => ({
      kind: 'dead-end',
      reasons: [
        detail,
        acceptedWords.length > 0
          ? `Your accepted ${acceptedWords.join(', ')} ${acceptedWords.length === 1 ? 'blocks' : 'block'} every possibility. Remove a word or use Undo to try a different path.`
          : 'This board has no complete set of words in its vocabulary.',
      ],
    })

    // Rule: dead-end — a remaining slot has no legal path at all.
    for (const length of remaining) {
      step()
      if (byLength.get(length)!.length === 0) {
        return deadEndReasons(`No ${length}-letter word can be traced in the remaining letters.`)
      }
    }

    // Build cell coverage: which candidate paths cover each letter cell.
    const cellCoverage = new Map<number, CandidatePath[]>()
    for (const length of remaining) {
      for (const candidate of byLength.get(length)!) {
        step()
        for (const cell of candidate.cells) {
          const list = cellCoverage.get(cell) ?? []
          list.push(candidate)
          cellCoverage.set(cell, list)
        }
      }
    }

    // Rule: dead-end — an uncovered letter cell has ZERO covering candidate
    // paths. Every letter must be used, so this cell can never be covered.
    // This catches strandings that slot-level checks miss: each slot may have
    // candidates, but some cell appears in none of them.
    for (let cell = 0; cell < grid.cellCount; cell++) {
      step()
      if (!bits[cell] || (occupied & bits[cell]!)) continue
      if (!cellCoverage.has(cell)) {
        return deadEndReasons(
          `The letter at ${cellName(grid, cell)} (${grid.letters[cell]}) cannot be reached by any remaining word path.`,
        )
      }
    }

    // Disjoint candidate propagation (arc consistency on the disjointness
    // constraint): if every candidate of slot B overlaps a candidate p of
    // slot A, then p cannot appear in any valid cover — using p would leave
    // slot B unfillable. Eliminate p. Repeat to fixpoint. All steps are
    // budget-metered; exhaustion returns 'limit' via the catch below.
    // Returns a hint if propagation forces a slot, or a dead-end if it
    // empties one, or null if no conclusion is reached.
    const propagate = (): WordTeachHintResult | null => {
      let changed = true
      while (changed) {
        changed = false
        for (const lengthA of remaining) {
          step()
          const candidatesA = byLength.get(lengthA)!
          for (const lengthB of remaining) {
            if (lengthB === lengthA) continue
            step()
            const candidatesB = byLength.get(lengthB)!
            if (candidatesB.length === 0) continue // already handled above
            const survivors = candidatesA.filter((p) => {
              step()
              // Keep p only if some B-candidate is disjoint from it.
              return candidatesB.some((q) => (p.mask & q.mask) === 0)
            })
            if (survivors.length < candidatesA.length) {
              byLength.set(lengthA, survivors)
              changed = true
              if (survivors.length === 0) {
                return deadEndReasons(
                  `Every ${lengthA}-letter word path overlaps every ${lengthB}-letter word path. Both lengths must be filled, but no two paths can coexist.`,
                )
              }
              if (survivors.length === 1) {
                const path = survivors[0]!
                return {
                  kind: 'hint',
                  hint: {
                    rule: 'disjoint-elimination',
                    path: path.cells,
                    target: path.cells[0]!,
                    support: path.cells.slice(1),
                    reasons: [
                      `Every other ${lengthA}-letter word path overlaps all ${lengthB}-letter possibilities.`,
                      `Only “${path.word}” leaves room for the ${lengthB}-letter slot.`,
                      `It starts at ${cellName(grid, path.cells[0]!)}. Trace it and submit to confirm.`,
                    ],
                  },
                }
              }
            }
          }
        }
      }
      return null
    }

    const propagated = propagate()
    if (propagated !== null) return propagated

    // Rule: forced-slot — exactly one legal path for a remaining slot.
    for (const length of [...remaining].sort((a, b) => a - b)) {
      step()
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
    // path is forced. Rebuild coverage after propagation eliminated candidates.
    cellCoverage.clear()
    for (const length of remaining) {
      for (const candidate of byLength.get(length)!) {
        step()
        for (const cell of candidate.cells) {
          const list = cellCoverage.get(cell) ?? []
          list.push(candidate)
          cellCoverage.set(cell, list)
        }
      }
    }
    const uncovered = [...cellCoverage.entries()]
      .filter(([cell]) => !(occupied & bits[cell]!))
      .sort((a, b) => a[1].length - b[1].length)
    for (const [cell, covering] of uncovered) {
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

    return { kind: 'stall' }
  } catch (error) {
    if (error === exhausted) return { kind: 'limit' }
    throw error
  }
}
