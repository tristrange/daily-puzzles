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

/** Provenance for an eliminated candidate: which domain and paths blocked it. */
interface EliminationRecord {
  /** The slot length whose domain caused the elimination. */
  blockedByLength: number
  /** The specific rival paths (in the pruned domain) that all overlap the eliminated candidate. */
  blockingPaths: readonly CandidatePath[]
  /** Size of the blocking domain at the time of elimination. */
  blockingDomainSize: number
  /** Original size of the blocking domain before any pruning. */
  blockingOriginalSize: number
  /** Chronological order — when this elimination occurred during propagation. */
  timestamp: number
}

/** A single domain reduction event, for prerequisite chain reporting. */
interface DomainReduction {
  /** The slot length whose domain was reduced. */
  length: number
  /** The slot length whose domain caused the reduction. */
  causedByLength: number
  /** Actual candidate paths in the domain before this reduction. */
  beforePaths: readonly CandidatePath[]
  /** Actual candidate paths in the domain after this reduction. */
  afterPaths: readonly CandidatePath[]
  /** Chronological order — when this reduction occurred during propagation. */
  timestamp: number
}

/** Maximum reason lines for a propagated conclusion; beyond this, stall. */
const MAX_PROOF_LINES = 6
/** Maximum blocking words named per provenance entry. */
const MAX_BLOCKING_WORDS = 3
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

    // Track original domain sizes for honest post-propagation wording.
    const originalSizes = new Map<number, number>()
    for (const length of remaining) originalSizes.set(length, byLength.get(length)!.length)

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
    const checkDeadEnds = (propagated: boolean): { kind: 'dead-end'; reasons: readonly string[] } | null => {
      for (const length of remaining) {
        step()
        if (byLength.get(length)!.length === 0) {
          if (propagated) {
            const original = originalSizes.get(length) ?? 0
            return deadEndReasons(
              `All ${length}-letter paths were eliminated during constraint propagation (${original} originally possible, none survive).`,
            )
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
            return deadEndReasons(
              `The letter at ${cellName(grid, cell)} (${grid.letters[cell]}) can no longer be covered. All paths that could reach it were eliminated during constraint propagation.`,
            )
          }
          return deadEndReasons(
            `The letter at ${cellName(grid, cell)} (${grid.letters[cell]}) cannot be reached by any remaining word path.`,
          )
        }
      }
      return null
    }

    // Check for a forced slot (exactly one candidate) in the current domains.
    // When provenance is provided, the slot became singleton after pruning —
    // reasons use surviving-candidate language with recursive, chronological
    // prerequisite chains. All reductions of each blocking domain are shown
    // in order, and causal chains are followed recursively. If the complete
    // explanation exceeds readability bounds, returns null (honest stall).
    const checkForcedSlot = (
      provenance?: Map<string, EliminationRecord>,
      reductions?: DomainReduction[],
    ): WordTeachHintResult | null => {
      for (const length of [...remaining].sort((a, b) => a - b)) {
        step()
        const candidates = byLength.get(length)!
        if (candidates.length === 1) {
          const path = candidates[0]!
          if (provenance && provenance.size > 0 && reductions) {
            // Build the complete prerequisite chain for this slot's
            // eliminations. Returns null if the chain exceeds bounds.
            const chain = buildPrerequisiteChain(length, provenance, reductions)
            if (chain === null) return null // exceeds readability bounds — stall

            const reasons: string[] = [
              `Of the still possible ${length}-letter paths, only one survives.`,
              ...chain,
            ]

            // Add elimination summary per blocking domain.
            const slotRecords = [...provenance.entries()]
              .filter(([key]) => key.startsWith(`${length}:`))
              .map(([, record]) => record)
            const byBlockingLength = new Map<number, { count: number; blockingWords: Set<string>; wasPruned: boolean }>()
            for (const record of slotRecords) {
              const entry = byBlockingLength.get(record.blockedByLength) ?? {
                count: 0, blockingWords: new Set<string>(),
                wasPruned: record.blockingDomainSize < record.blockingOriginalSize,
              }
              entry.count++
              for (const bp of record.blockingPaths) entry.blockingWords.add(bp.word)
              byBlockingLength.set(record.blockedByLength, entry)
            }
            for (const [blockedLength, info] of [...byBlockingLength.entries()].sort((a, b) => a[0] - b[0])) {
              const words = [...info.blockingWords].slice(0, MAX_BLOCKING_WORDS).map((w) => `“${w}”`).join(', ')
              const more = info.blockingWords.size > MAX_BLOCKING_WORDS ? ` and ${info.blockingWords.size - MAX_BLOCKING_WORDS} more` : ''
              const stillPossible = info.wasPruned ? 'still possible ' : ''
              reasons.push(
                `${info.count} rival ${info.count === 1 ? 'path was' : 'paths were'} eliminated: all ${stillPossible}${blockedLength}-letter paths overlap ${info.count === 1 ? 'it' : 'them'} (${words}${more}).`,
              )
            }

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

    // Build the complete prerequisite chain for a slot's eliminations.
    // Follows causal reductions recursively: if domain B was reduced by C,
    // and C was reduced by D, the chain shows B←C←D in chronological order.
    // Returns null if the chain exceeds readability bounds (honest stall).
    const buildPrerequisiteChain = (
      slotLength: number,
      provenance: Map<string, EliminationRecord>,
      reductions: DomainReduction[],
    ): string[] | null => {
      // Collect all blocking domains for this slot's eliminations.
      const blockingLengths = new Set<number>()
      for (const [key, record] of provenance) {
        if (key.startsWith(`${slotLength}:`)) blockingLengths.add(record.blockedByLength)
      }

      const lines: string[] = []
      const visited = new Set<number>()

      // Recursively collect all prerequisite reductions in chronological order.
      const collectChain = (domainLength: number, depth: number): boolean => {
        if (depth > MAX_CHAIN_DEPTH) return false // exceeds depth bound
        if (visited.has(domainLength)) return true // already covered
        visited.add(domainLength)

        // Find ALL reductions of this domain, in chronological order.
        const domainReductions = reductions
          .filter((r) => r.length === domainLength)
          .sort((a, b) => a.timestamp - b.timestamp)

        for (const reduction of domainReductions) {
          // First, recursively collect prerequisites of the causing domain.
          if (!collectChain(reduction.causedByLength, depth + 1)) return false

          // Then add this reduction, showing actual paths removed.
          // Compare by (word, mask) to handle same-word different-cell-set cases.
          const afterKeys = new Set(reduction.afterPaths.map((p) => `${p.word}:${p.mask}`))
          const removed = reduction.beforePaths.filter((p) => !afterKeys.has(`${p.word}:${p.mask}`))
          const removedWords = [...new Set(removed.map((p) => p.word))]
          const removedText = removedWords.length === 0
            ? 'no unique words'
            : removedWords.length <= MAX_BLOCKING_WORDS
              ? removedWords.map((w) => `“${w}”`).join(', ')
              : `${removedWords.slice(0, MAX_BLOCKING_WORDS).map((w) => `“${w}”`).join(', ')} and ${removedWords.length - MAX_BLOCKING_WORDS} more`
          lines.push(
            `The ${domainLength}-letter domain was reduced from ${reduction.beforePaths.length} to ${reduction.afterPaths.length} paths (${removedText} removed, eliminated by ${reduction.causedByLength}-letter constraints).`,
          )
          if (lines.length > MAX_PROOF_LINES) return false // exceeds line bound
        }
        return true
      }

      // Collect chains for all blocking domains.
      for (const blockerLen of [...blockingLengths].sort((a, b) => a - b)) {
        if (!collectChain(blockerLen, 0)) return null
      }

      return lines
    }

    // Check for a forced cell (exactly one covering path) in the current domains.
    // When `propagated` is true, wording reflects surviving candidates only.
    const checkForcedCell = (propagated: boolean): WordTeachHintResult | null => {
      const coverage = buildCellCoverage()
      const uncovered = [...coverage.entries()]
        .filter(([cell]) => !(occupied & bits[cell]!))
        .sort((a, b) => a[1].length - b[1].length)
      for (const [cell, covering] of uncovered) {
        step()
        if (covering.length === 1) {
          const path = covering[0]!
          if (propagated) {
            return {
              kind: 'hint',
              hint: {
                rule: 'forced-cell',
                path: path.cells,
                target: cell,
                support: path.cells.filter((c) => c !== cell),
                reasons: [
                  `Of the still possible word paths, only one covers the letter at ${cellName(grid, cell)}.`,
                  'Other paths that could cover it were eliminated because they conflict with still-possible paths of other lengths.',
                  `The surviving word spells ${path.word}, starting at ${cellName(grid, path.cells[0]!)}.`,
                ],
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
    //    provenance and domain reduction history are tracked with
    //    chronological timestamps and actual domain contents for honest,
    //    recursive prerequisite chain reporting.
    const provenance = new Map<string, EliminationRecord>()
    const reductions: DomainReduction[] = []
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
              // p is eliminated: every current B path overlaps it.
              // Record provenance with domain size context and timestamp.
              provenance.set(`${lengthA}:${p.word}:${p.mask}`, {
                blockedByLength: lengthB,
                blockingPaths: currentB,
                blockingDomainSize: currentB.length,
                blockingOriginalSize: originalSizes.get(lengthB) ?? currentB.length,
                timestamp: timestamp++,
              })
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

    // 6. After propagation: check for forced slot with bounded provenance.
    //    If the proof chain exceeds readable bounds, checkForcedSlot returns
    //    null and we fall through to an honest stall.
    const propagatedForcedSlot = checkForcedSlot(provenance, reductions)
    if (propagatedForcedSlot !== null) return propagatedForcedSlot

    // 7. After propagation: re-check forced cell with propagated wording.
    const propagatedForcedCell = checkForcedCell(true)
    if (propagatedForcedCell !== null) return propagatedForcedCell

    return { kind: 'stall' }
  } catch (error) {
    if (error === exhausted) return { kind: 'limit' }
    throw error
  }
}
