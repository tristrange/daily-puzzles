/**
 * Personal progress comparisons derived from the local solve history.
 *
 * Everything here reads the records `stats.ts` already keeps and touches no
 * globals, so the arithmetic is testable without a browser and works offline.
 * Nothing is sent anywhere: the history never leaves the device, and optional
 * leaderboard publishing is a separate store this module never reads.
 *
 * The one rule that matters is *like with like*. A time only means something
 * next to times from the same game, played under the same rules, on the same
 * size of board — a Sudoku Easy solve says nothing about a Sudoku Hard one, and
 * a 9×9 Queens board says nothing about a 12×12 one. Each record therefore
 * falls into exactly one comparison group, keyed by family, rules variant and
 * size, all of which the existing record already carries: the family and size
 * are fields, and the variant is part of the puzzle id. No new metadata is
 * stored, so old records and records with unknown variants keep working.
 *
 * Horse Enclosure is the one family left out. Its score is the enclosed area,
 * ranked by first submission, not the clock — a median of its times would
 * compare a different quantity than every other family's median, which is
 * exactly the unlike-with-unlike comparison this module exists to avoid.
 */

import type { PuzzleType } from '../domain/board'
import { puzzleIdsForDay, puzzleTypeOf } from '../domain/dates'
import { PUZZLE_TYPE_LABEL } from '../domain/games'
import { killerVariantOf, sudokuVariantOf } from '../domain/sudokuLevels'
import { trackVariantOf } from '../domain/trackSizes'
import { mostRecentSolves, type SolveRecord } from './stats'

/** Below this many solves in a group, no median is shown: too few to be robust. */
export const COMPARISON_MIN_SAMPLE = 3

/** How many of a group's most recent solves the median is taken over. */
export const COMPARISON_WINDOW = 10

/** The rules variant a puzzle id carries, with the label the player sees. */
type Variant = { readonly name: string; readonly label: string }

/**
 * The variant named by an id, or `null` for a family with no variants.
 *
 * Read from the id rather than stored on the record, because the suffix is part
 * of the puzzle's identity: the same derivation the router and the stats filter
 * use, so a group can never disagree with the page about which level a solve
 * belonged to. Legacy Train Tracks ids carry no size suffix and read as
 * `original`, matching the stats page's own name for them.
 */
function variantOfId(type: PuzzleType, id: string): Variant | null {
  if (type === 'sudoku') {
    const variant = sudokuVariantOf(id)
    return variant === null ? null : { name: variant.name, label: variant.label }
  }
  if (type === 'killer-sudoku') {
    const variant = killerVariantOf(id)
    return variant === null ? null : { name: variant.name, label: variant.label }
  }
  if (type === 'train-tracks') {
    const variant = trackVariantOf(id)
    return variant === null ? { name: 'original', label: 'Original' } : { name: variant.name, label: variant.label }
  }
  return null
}

/** One like-with-like bucket: same family, same rules variant, same board size. */
export type ComparisonGroup = {
  readonly key: string
  readonly type: PuzzleType
  readonly variant: string | null
  readonly size: number
  /** The player-facing name, e.g. `Easy 9×9`, `Small 8×8` or `9×9`. */
  readonly label: string
}

/**
 * The group a record belongs to, or `null` when its family is not compared.
 *
 * The size stays in the key even where the variant already implies it (a Small
 * Tracks board is always 8×8): a legacy or hand-edited record whose size
 * disagrees with its suffix then forms its own group instead of quietly
 * averaging into a bucket it does not belong to.
 */
export function comparisonGroupOf(record: SolveRecord): ComparisonGroup | null {
  if (record.puzzleType === 'enclosure') return null
  const variant = variantOfId(record.puzzleType, record.id)
  const key = `${record.puzzleType}|${variant?.name ?? ''}|${record.size}`
  const label = [variant?.label, `${record.size}×${record.size}`].filter(part => part !== undefined).join(' ')
  return { key, type: record.puzzleType, variant: variant?.name ?? null, size: record.size, label }
}

/** A recent median for one group, with the sample it was taken over. */
export type GroupMedian = {
  readonly key: string
  readonly label: string
  readonly medianMs: number
  /** How many solves the median covers — always shown next to it. */
  readonly sample: number
  readonly latestSolvedAt: number
}

/**
 * The median solve time of each group with enough history, most recently played
 * group first.
 *
 * The median is taken over the group's `COMPARISON_WINDOW` most recent solves by
 * completion time, not by puzzle date: a player working through the archive
 * finishes old boards today, and those are the solves their current form is
 * made of. A median rather than a mean, because one lucky or interrupted board
 * should not move the number a player compares themselves against, and boards
 * genuinely vary in difficulty. Groups below `COMPARISON_MIN_SAMPLE` are left
 * out entirely — a median of two solves is a rumour, not a baseline.
 */
export function recentMedians(records: readonly SolveRecord[]): readonly GroupMedian[] {
  const groups = new Map<string, { group: ComparisonGroup; records: SolveRecord[] }>()
  for (const record of records) {
    const group = comparisonGroupOf(record)
    if (group === null) continue
    const held = groups.get(group.key)
    if (held === undefined) groups.set(group.key, { group, records: [record] })
    else held.records.push(record)
  }
  const medians: GroupMedian[] = []
  for (const { group, records: held } of groups.values()) {
    const recent = [...held].sort((a, b) => b.solvedAt - a.solvedAt).slice(0, COMPARISON_WINDOW)
    if (recent.length < COMPARISON_MIN_SAMPLE) continue
    const times = recent.map((record) => record.elapsedMs).sort((a, b) => a - b)
    const middle = Math.floor(times.length / 2)
    const medianMs = times.length % 2 === 1
      ? times[middle] as number
      : Math.round(((times[middle - 1] as number) + (times[middle] as number)) / 2)
    medians.push({
      key: group.key,
      label: group.label,
      medianMs,
      sample: recent.length,
      latestSolvedAt: (recent[0] as SolveRecord).solvedAt,
    })
  }
  return medians.sort((a, b) => b.latestSolvedAt - a.latestSolvedAt || (a.key < b.key ? -1 : 1))
}

/** A next-puzzle suggestion: one id from today's catalog, and its label. */
export type NextPuzzleSuggestion = {
  readonly id: string
  readonly label: string
}

/**
 * One unsolved puzzle from today's published catalog, or `null` when there is
 * nothing to suggest.
 *
 * Based only on what this browser already knows: the local history says what is
 * solved, and `puzzleIdsForDay` says what is published today. No network probe,
 * no account, nothing leaving the device. The pick continues where the player
 * last played — the same family and variant as their most recent solve when one
 * is still unsolved, then the same family, then the catalog's own order — which
 * is a convenience, not a prompt: no streak, points or urgency attach to it, and
 * a player who has solved everything today simply sees nothing.
 */
export function suggestNextPuzzle(
  records: readonly SolveRecord[],
  todayId: string,
): NextPuzzleSuggestion | null {
  if (records.length === 0) return null
  const solved = new Set(records.map((record) => record.id))
  const candidates = puzzleIdsForDay(todayId).flatMap((id) => {
    const type = puzzleTypeOf(id)
    return type === null || solved.has(id) ? [] : [{ id, type, variant: variantOfId(type, id) }]
  })
  if (candidates.length === 0) return null
  const latest = mostRecentSolves(records, 1)[0]
  const latestVariant = latest === undefined ? null : variantOfId(latest.puzzleType, latest.id)?.name ?? null
  const pick =
    (latest !== undefined
      ? candidates.find((candidate) =>
          candidate.type === latest.puzzleType && (candidate.variant?.name ?? null) === latestVariant)
      : undefined) ??
    (latest !== undefined
      ? candidates.find((candidate) => candidate.type === latest.puzzleType)
      : undefined) ??
    candidates[0]
  if (pick === undefined) return null
  const label = `${PUZZLE_TYPE_LABEL[pick.type]}${pick.variant === null ? '' : ` ${pick.variant.label}`}`
  return { id: pick.id, label }
}
