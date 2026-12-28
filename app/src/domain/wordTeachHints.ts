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

    // Track original domain sizes and paths for honest post-propagation wording
    // and for building propagated forced-cell proofs.
    const originalSizes = new Map<number, number>()
    const originalPaths = new Map<number, CandidatePath[]>()
    for (const length of remaining) {
      originalSizes.set(length, byLength.get(length)!.length)
      originalPaths.set(length, [...byLength.get(length)!])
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
            // Build the complete prerequisite event DAG for this slot's
            // eliminations. Returns null if the proof exceeds bounds.
            const chain = buildEventDAG(length, provenance, reductions)
            if (chain === null) return null // exceeds readability bounds — stall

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

    // Build the complete prerequisite event DAG for a slot's eliminations.
    // Uses timestamp cutoffs: for each elimination, only PRIOR reduction
    // events (strictly earlier timestamp) of the blocking domain that
    // justify its exact before state are included, recursively. Events are
    // sorted globally chronological — every dependency precedes its
    // dependent, no future data. Individual eliminations are implied by
    // the reductions and not listed separately (avoids redundant lines).
    // Returns null if the proof exceeds readability bounds (honest stall).
    const buildEventDAG = (
      slotLength: number,
      provenance: Map<string, EliminationRecord>,
      reductions: DomainReduction[],
    ): string[] | null => {
      const events: { timestamp: number; line: string }[] = []
      const visited = new Set<string>()

      // Collect prerequisite reduction events for a domain, considering only
      // reductions with timestamp strictly before cutoffTimestamp.
      const collectReductions = (
        domainLength: number,
        cutoffTimestamp: number,
        depth: number,
      ): boolean => {
        if (depth > MAX_CHAIN_DEPTH) return false
        const relevant = reductions
          .filter((r) => r.length === domainLength && r.timestamp < cutoffTimestamp)
          .sort((a, b) => a.timestamp - b.timestamp)
        for (const reduction of relevant) {
          const key = `r:${reduction.timestamp}:${reduction.length}`
          if (visited.has(key)) continue
          visited.add(key)
          // Recurse into the causing domain, cutoff at THIS reduction's timestamp.
          if (!collectReductions(reduction.causedByLength, reduction.timestamp, depth + 1)) return false
          // Format this reduction with actual removed paths.
          const afterKeys = new Set(reduction.afterPaths.map((p) => `${p.word}:${p.mask}`))
          const removed = reduction.beforePaths.filter((p) => !afterKeys.has(`${p.word}:${p.mask}`))
          const removedWords = [...new Set(removed.map((p) => p.word))]
          const removedText = removedWords.length === 0
            ? 'no unique words'
            : removedWords.length <= MAX_BLOCKING_WORDS
              ? removedWords.map((w) => `“${w}”`).join(', ')
              : `${removedWords.slice(0, MAX_BLOCKING_WORDS).map((w) => `“${w}”`).join(', ')} and ${removedWords.length - MAX_BLOCKING_WORDS} more`
          events.push({
            timestamp: reduction.timestamp,
            line: `The ${domainLength}-letter domain was reduced from ${reduction.beforePaths.length} to ${reduction.afterPaths.length} paths (${removedText} removed, eliminated by ${reduction.causedByLength}-letter constraints).`,
          })
          if (events.length > MAX_PROOF_LINES) return false
        }
        return true
      }

      // Find the LATEST elimination timestamp for this slot — the cutoff
      // beyond which no data is needed (no future data).
      const slotEliminations = [...provenance.entries()]
        .filter(([key]) => key.startsWith(`${slotLength}:`))
        .map(([, record]) => record)
      if (slotEliminations.length === 0) return []
      const maxTimestamp = Math.max(...slotEliminations.map((r) => r.timestamp))

      // Collect prerequisite reductions for each blocking domain, cutoff at
      // the latest elimination timestamp. The reductions imply the
      // eliminations — individual elimination events are not listed.
      const blockingLengths = new Set(slotEliminations.map((r) => r.blockedByLength))
      for (const blockerLen of [...blockingLengths].sort((a, b) => a - b)) {
        if (!collectReductions(blockerLen, maxTimestamp + 1, 0)) return null
      }

      // Sort globally chronological — every dependency precedes its dependent.
      events.sort((a, b) => a.timestamp - b.timestamp)
      return events.map((e) => e.line)
    }

    // Check for a forced cell (exactly one covering path) in the current domains.
    // When `propagated` is true, the proof must include actual elimination
    // events for paths that originally covered the cell — not a generic
    // 'other paths eliminated' sentence. If the complete proof exceeds
    // readability bounds, returns null (honest stall).
    const checkForcedCell = (
      propagated: boolean,
      provenance?: Map<string, EliminationRecord>,
      reductions?: DomainReduction[],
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
            if (!provenance || !reductions) return null
            const cellProof = buildCellEventDAG(cell, provenance, reductions)
            if (cellProof === null) return null // exceeds bounds — honest stall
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

    // Build the event DAG for a propagated forced-cell proof. Finds all
    // paths that originally covered the cell but were eliminated during
    // propagation, and collects their prerequisite reduction events using
    // timestamp cutoffs. Individual eliminations are implied by the
    // reductions. Returns null if the proof exceeds bounds.
    const buildCellEventDAG = (
      cell: number,
      provenance: Map<string, EliminationRecord>,
      reductions: DomainReduction[],
    ): string[] | null => {
      const events: { timestamp: number; line: string }[] = []
      const visited = new Set<string>()

      const collectReductions = (
        domainLength: number,
        cutoffTimestamp: number,
        depth: number,
      ): boolean => {
        if (depth > MAX_CHAIN_DEPTH) return false
        const relevant = reductions
          .filter((r) => r.length === domainLength && r.timestamp < cutoffTimestamp)
          .sort((a, b) => a.timestamp - b.timestamp)
        for (const reduction of relevant) {
          const key = `r:${reduction.timestamp}:${reduction.length}`
          if (visited.has(key)) continue
          visited.add(key)
          if (!collectReductions(reduction.causedByLength, reduction.timestamp, depth + 1)) return false
          const afterKeys = new Set(reduction.afterPaths.map((p) => `${p.word}:${p.mask}`))
          const removed = reduction.beforePaths.filter((p) => !afterKeys.has(`${p.word}:${p.mask}`))
          const removedWords = [...new Set(removed.map((p) => p.word))]
          const removedText = removedWords.length === 0
            ? 'no unique words'
            : removedWords.length <= MAX_BLOCKING_WORDS
              ? removedWords.map((w) => `“${w}”`).join(', ')
              : `${removedWords.slice(0, MAX_BLOCKING_WORDS).map((w) => `“${w}”`).join(', ')} and ${removedWords.length - MAX_BLOCKING_WORDS} more`
          events.push({
            timestamp: reduction.timestamp,
            line: `The ${domainLength}-letter domain was reduced from ${reduction.beforePaths.length} to ${reduction.afterPaths.length} paths (${removedText} removed, eliminated by ${reduction.causedByLength}-letter constraints).`,
          })
          if (events.length > MAX_PROOF_LINES) return false
        }
        return true
      }

      // Find all original paths that covered this cell but were eliminated.
      const eliminatedCovering: EliminationRecord[] = []
      for (const length of remaining) {
        for (const origPath of originalPaths.get(length) ?? []) {
          if (!origPath.cells.includes(cell)) continue
          const current = byLength.get(length) ?? []
          const stillPresent = current.some(
            (p) => p.word === origPath.word && p.mask === origPath.mask,
          )
          if (stillPresent) continue
          const key = `${length}:${origPath.word}:${origPath.mask}`
          const record = provenance.get(key)
          if (record) eliminatedCovering.push(record)
        }
      }

      if (eliminatedCovering.length === 0) return []
      const maxTimestamp = Math.max(...eliminatedCovering.map((r) => r.timestamp))

      // Collect prerequisite reductions for each blocking domain, cutoff at
      // the latest elimination timestamp. Reductions imply the eliminations.
      const blockingLengths = new Set(eliminatedCovering.map((r) => r.blockedByLength))
      for (const blockerLen of [...blockingLengths].sort((a, b) => a - b)) {
        if (!collectReductions(blockerLen, maxTimestamp + 1, 0)) return null
      }

      events.sort((a, b) => a.timestamp - b.timestamp)
      return events.map((e) => e.line)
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

    // 7. After propagation: re-check forced cell with actual event DAG proof.
    //    If the proof exceeds bounds, returns null — honest stall, no generic
    //    fallback.
    const propagatedForcedCell = checkForcedCell(true, provenance, reductions)
    if (propagatedForcedCell !== null) return propagatedForcedCell

    return { kind: 'stall' }
  } catch (error) {
    if (error === exhausted) return { kind: 'limit' }
    throw error
  }
}
