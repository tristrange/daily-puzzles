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
 * Rules, in order of preference (simpler direct moves first):
 *   dead-end              — a remaining slot has zero candidates, an
 *                           uncovered letter cell has zero covering candidate
 *                           paths, or disjoint propagation empties a slot.
 *   forced-slot           — a slot has exactly one candidate in the original
 *                           enumerated domain (no propagation needed).
 *   forced-cell           — an uncovered cell is covered by exactly one
 *                           candidate path in the original domain.
 *   disjoint-elimination  — propagation eliminates rivals across slots; the
 *                           surviving candidate is forced. Reasons use
 *                           surviving-candidate language with ordered,
 *                           bounded elimination provenance.
 *   stall                 — no rule fires, or the proof chain is too complex
 *                           to explain honestly; the caller must not charge.
 *   limit                 — the enumeration budget was exhausted; nothing is
 *                           proved and no conflict is reported.
 *
 * Propagation safety:
 *   - Domains are only ever shrunk (monotonic deletion). Each pair comparison
 *     re-reads the current domain from the map — never a stale snapshot.
 *   - Every inner (p, q) compatibility check is budget-metered.
 *   - Elimination provenance tracks prerequisite chains: when a blocking
 *     domain was itself reduced, the reduction is shown as a prerequisite.
 *   - Post-propagation conclusions use surviving-candidate language, never
 *     asserting things about the original domain that pruning changed.
 *   - Zero-coverage is re-checked after pruning with correct wording.
 *   - If the proof chain exceeds readable bounds, the result is an honest
 *     stall rather than fake certainty.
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

/** A single domain reduction event, for prerequisite chain reporting. */
interface DomainReduction {
  /** The slot length whose domain was reduced. */
  length: number
  /** The slot length whose domain caused the reduction. */
  causedByLength: number
  /** Actual candidate paths in the domain before this reduction. */
  beforePaths: readonly CandidatePath[]
  /** The rival domain's actual paths at this event, all overlapping each removed path. */
  blockingPaths: readonly CandidatePath[]
  /** Actual candidate paths in the domain after this reduction. */
  afterPaths: readonly CandidatePath[]
  /** Chronological order — when this reduction occurred during propagation. */
  timestamp: number
}

/** Maximum reason lines for a propagated conclusion; beyond this, stall. */
const MAX_PROOF_LINES = 6
/** Maximum prerequisite chain depth shown; beyond this, stall. */
const MAX_CHAIN_DEPTH = 3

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

    const originalSizes = new Map(remaining.map(length => [length, byLength.get(length)!.length]))
    const reductions: DomainReduction[] = []

    const keyOf = (path: CandidatePath) => `${path.word}:${path.mask}`
    const removedPaths = (event: DomainReduction) => {
      const after = new Set(event.afterPaths.map(keyOf))
      return event.beforePaths.filter(path => !after.has(keyOf(path)))
    }
    // Roots are the actual events removing alternatives to the conclusion,
    // not merely prior changes to the blockers. Include prior events for
    // both domains recursively, with strict chronological cutoffs.
    const buildProof = (roots: DomainReduction[]): string[] | null => {
      const chosen = new Map<number, DomainReduction>()
      const visit = (event: DomainReduction, depth: number): boolean => {
        step()
        if (chosen.has(event.timestamp)) return true
        if (depth > MAX_CHAIN_DEPTH) return false
        chosen.set(event.timestamp, event)
        if (chosen.size + 2 > MAX_PROOF_LINES) return false
        return reductions.every(previous => {
          step()
          return previous.timestamp >= event.timestamp ||
            (previous.length !== event.length && previous.length !== event.causedByLength) ||
            visit(previous, depth + 1)
        })
      }
      if (!roots.length || !roots.every(event => visit(event, 0))) return null
      const describe = (paths: readonly CandidatePath[]) => paths.map(path => {
        // Name the actual trace, not just the word: identical words may
        // cover different cell sets in the visible grid.
        step()
        const trace = path.cells.map(c => `r${Math.floor(c / grid.width)+1}c${c%grid.width+1}`).join('→')
        return `“${path.word}” (${trace})`
      }).join(', ')
      const lines = [...chosen.values()].sort((a,b) => a.timestamp-b.timestamp).map(event => {
        const removed = removedPaths(event)
        return `The ${event.length}-letter domain was reduced from ${event.beforePaths.length} to ${event.afterPaths.length} paths: ${describe(removed)} cannot work because each overlaps every remaining ${event.causedByLength}-letter path (${describe(event.blockingPaths)}). Words cannot share a cell.`
      })
      // Never truncate the evidence; if it is too large to teach, stall.
      return lines.some(line => line.length > 650) ? null : lines
    }
    const proofForSlot = (length: number) => buildProof(reductions.filter(event => event.length === length))
    const proofForCell = (cell: number) => buildProof(reductions.filter(event => removedPaths(event).some(path => path.cells.includes(cell))))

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

    // Build cell coverage from the current domains.
    const buildCellCoverage = (): Map<number, CandidatePath[]> => {
      const coverage = new Map<number, CandidatePath[]>()
      for (const length of remaining) {
        for (const candidate of byLength.get(length)!) {
          step()
          for (const cell of candidate.cells) {
            const list = coverage.get(cell) ?? []
            list.push(candidate)
            coverage.set(cell, list)
          }
        }
      }
      return coverage
    }

    // Check for dead-ends: empty slot or zero-coverage cell.
    // When `propagated` is true, wording reflects that domains were pruned —
    // it never asserts things about the original domain that pruning changed.
    const checkDeadEnds = (propagated: boolean): WordTeachHintResult | null => {
      for (const length of remaining) {
        step()
        if (byLength.get(length)!.length === 0) {
          if (propagated) {
            const original = originalSizes.get(length) ?? 0
            const proof = proofForSlot(length)
            if (!proof) return { kind: 'stall' }
            const result = deadEndReasons(
              `All ${length}-letter paths were eliminated during constraint propagation (${original} originally possible, none survive).`,
            )
            return { kind: 'dead-end', reasons: [result.reasons[0]!, ...proof, result.reasons[1]!] }
          }
          return deadEndReasons(`No ${length}-letter word can be traced in the remaining letters.`)
        }
      }
      const coverage = buildCellCoverage()
      for (let cell = 0; cell < grid.cellCount; cell++) {
        step()
        if (!bits[cell] || (occupied & bits[cell]!)) continue
        if (!coverage.has(cell)) {
          if (propagated) {
            const proof = proofForCell(cell)
            if (!proof) return { kind: 'stall' }
            const result = deadEndReasons(
              `The letter at ${cellName(grid, cell)} (${grid.letters[cell]}) can no longer be covered. All paths that could reach it were eliminated during constraint propagation.`,
            )
            return { kind: 'dead-end', reasons: [result.reasons[0]!, ...proof, result.reasons[1]!] }
          }
          return deadEndReasons(
            `The letter at ${cellName(grid, cell)} (${grid.letters[cell]}) cannot be reached by any remaining word path.`,
          )
        }
      }
      return null
    }

    // Check for a forced slot (exactly one candidate) in the current domains.
    // When propagated, the slot became singleton after pruning —
    // reasons use surviving-candidate language with recursive, chronological
    // prerequisite chains. All reductions of each blocking domain are shown
    // in order, and causal chains are followed recursively. If the complete
    // explanation exceeds readability bounds, returns null (honest stall).
    const checkForcedSlot = (
      propagated = false,
    ): WordTeachHintResult | null => {
      for (const length of [...remaining].sort((a, b) => a - b)) {
        step()
        const candidates = byLength.get(length)!
        if (candidates.length === 1) {
          const path = candidates[0]!
          if (propagated) {
            // Build the complete prerequisite event DAG for this slot's
            // eliminations. Returns null if the proof exceeds bounds.
            const chain = proofForSlot(length)
            if (chain === null) continue // seek another readable proof

            const reasons: string[] = [
              `Of the still possible ${length}-letter paths, only one survives.`,
              ...chain,
            ]

            reasons.push(`The surviving word is “${path.word}”, starting at ${cellName(grid, path.cells[0]!)}.`)

            // Bound check: if the proof is too long to read honestly, stall.
            if (reasons.length > MAX_PROOF_LINES) return null

            reasons.push('Trace it and submit to confirm.')
            return {
              kind: 'hint',
              hint: {
                rule: 'disjoint-elimination',
                path: path.cells,
                target: path.cells[0]!,
                support: path.cells.slice(1),
                reasons,
              },
            }
          }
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
      return null
    }

    // Check for a forced cell (exactly one covering path) in the current domains.
    // When `propagated` is true, the proof must include actual elimination
    // events for paths that originally covered the cell — not a generic
    // 'other paths eliminated' sentence. If the complete proof exceeds
    // readability bounds, returns null (honest stall).
    const checkForcedCell = (
      propagated: boolean,

    ): WordTeachHintResult | null => {
      const coverage = buildCellCoverage()
      const uncovered = [...coverage.entries()]
        .filter(([cell]) => !(occupied & bits[cell]!))
        .sort((a, b) => a[1].length - b[1].length)
      for (const [cell, covering] of uncovered) {
        step()
        if (covering.length === 1) {
          const path = covering[0]!
          if (propagated) {
            // Build the event DAG for paths that originally covered this cell
            // but were eliminated during propagation.
            const cellProof = proofForCell(cell)
            if (cellProof === null) continue // seek another readable proof
            const reasons = [
              `Of the still possible word paths, only one covers the letter at ${cellName(grid, cell)}.`,
              ...cellProof,
              `The surviving word spells ${path.word}, starting at ${cellName(grid, path.cells[0]!)}.`,
            ]
            if (reasons.length > MAX_PROOF_LINES) return null
            reasons.push('Trace it and submit to confirm.')
            return {
              kind: 'hint',
              hint: {
                rule: 'forced-cell',
                path: path.cells,
                target: cell,
                support: path.cells.filter((c) => c !== cell),
                reasons,
              },
            }
          }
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
      return null
    }

    // --- Rule order: simpler direct moves before advanced propagation. ---

    // 1. Dead-end check on the original enumerated domains.
    const initialDeadEnd = checkDeadEnds(false)
    if (initialDeadEnd !== null) return initialDeadEnd

    // 2. Forced-slot on the original domains (no propagation needed).
    const directForcedSlot = checkForcedSlot()
    if (directForcedSlot !== null) return directForcedSlot

    // 3. Forced-cell on the original domains (no propagation needed).
    const directForcedCell = checkForcedCell(false)
    if (directForcedCell !== null) return directForcedCell

    // 4. Disjoint candidate propagation (arc consistency on disjointness).
    //    Monotonic deletion only: domains shrink, never grow. Each pair
    //    comparison re-reads the current domain from the map. Every inner
    //    (p, q) compatibility check is budget-metered. Elimination
    //    reduction history is tracked with
    //    chronological timestamps and actual domain contents for honest,
    //    recursive prerequisite chain reporting.
    let timestamp = 0
    let changed = true
    while (changed) {
      changed = false
      for (const lengthA of remaining) {
        step()
        for (const lengthB of remaining) {
          if (lengthB === lengthA) continue
          step()
          // Re-read BOTH domains fresh on every pair comparison.
          // Never use a snapshot captured before the inner loop.
          const currentA = byLength.get(lengthA)!
          const currentB = byLength.get(lengthB)!
          if (currentA.length === 0 || currentB.length === 0) continue

          const survivors: CandidatePath[] = []
          for (const p of currentA) {
            // Meter EVERY inner (p, q) compatibility check.
            let hasDisjointPartner = false
            for (const q of currentB) {
              step()
              if ((p.mask & q.mask) === 0) { hasDisjointPartner = true; break }
            }
            if (hasDisjointPartner) {
              survivors.push(p)
            } else {
              // Every current B path overlaps p. The reduction records that actual domain.
              changed = true
            }
          }
          if (survivors.length < currentA.length) {
            // Monotonic deletion: only ever shrink the domain.
            // Record actual candidate paths for prerequisite chain reporting.
            reductions.push({
              length: lengthA,
              causedByLength: lengthB,
              beforePaths: currentA,
              blockingPaths: currentB,
              afterPaths: survivors,
              timestamp: timestamp++,
            })
            byLength.set(lengthA, survivors)
          }
        }
      }
    }

    // 5. After propagation: re-check dead-ends with propagated wording.
    const postDeadEnd = checkDeadEnds(true)
    if (postDeadEnd !== null) return postDeadEnd

    // 6. After propagation: check for forced slot with bounded proof.
    //    If the proof chain exceeds readable bounds, checkForcedSlot returns
    //    null and we fall through to an honest stall.
    const propagatedForcedSlot = checkForcedSlot(true)
    if (propagatedForcedSlot !== null) return propagatedForcedSlot

    // 7. After propagation: re-check forced cell with actual event DAG proof.
    //    If the proof exceeds bounds, returns null — honest stall, no generic
    //    fallback.
    const propagatedForcedCell = checkForcedCell(true)
    if (propagatedForcedCell !== null) return propagatedForcedCell

    return { kind: 'stall' }
  } catch (error) {
    if (error === exhausted) return { kind: 'limit' }
    throw error
  }
}
