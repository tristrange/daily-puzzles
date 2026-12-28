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
 * stored, so old records keep working.
 *
 * A record whose id names no known variant of a variant-bearing family is not
 * a known mode at all: it is excluded from comparisons rather than bucketed
 * beside the known ones, so an unrecognized or hand-edited suffix can never
 * merge into (or inflate the sample of) a real level or size. Storage parsing
 * already drops such ids; the guard here is for hand-built records and for
 * future variant renames.
 *
 * Horse Enclosure is the one family left out. Its score is the enclosed area,
 * ranked by first submission, not the clock — a median of its times would
 * compare a different quantity than every other family's median, which is
 * exactly the unlike-with-unlike comparison this module exists to avoid.
 */

import type { PuzzleType } from '../domain/board'
import { PUZZLE_TYPE_SUFFIX } from '../domain/games'
import { killerVariantOf, sudokuVariantOf } from '../domain/sudokuLevels'
import { trackVariantOf } from '../domain/trackSizes'
import type { SolveRecord } from './stats'

/** Below this many solves in a group, no median is shown: too few to be robust. */
export const COMPARISON_MIN_SAMPLE = 3

/** How many of a group's most recent solves the median is taken over. */
export const COMPARISON_WINDOW = 10

/** Families whose puzzle ids carry a rules variant (level or size). */
const VARIANT_FAMILIES: readonly PuzzleType[] = ['sudoku', 'killer-sudoku', 'train-tracks']

/** The rules variant a puzzle id carries, with the label the player sees. */
type Variant = { readonly name: string; readonly label: string }

/**
 * The variant named by an id, or `null` when the family has no variants or the
 * id names none of them.
 *
 * Read from the id rather than stored on the record, because the suffix is part
 * of the puzzle's identity: the same derivation the router and the stats filter
 * use, so a group can never disagree with the page about which level a solve
 * belonged to. Only the bare legacy Train Tracks suffix reads as `original` —
 * the stats page's own name for those boards — so an unrecognized Tracks
 * suffix cannot disguise itself as that known mode.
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
    if (variant !== null) return { name: variant.name, label: variant.label }
    return id.endsWith(PUZZLE_TYPE_SUFFIX[type]) ? { name: 'original', label: 'Original' } : null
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
 * The group a record belongs to, or `null` when it is not compared: Horse
 * Enclosure (area score, not time) or a variant-bearing family whose id names
 * no known variant.
 *
 * The size stays in the key even where the variant already implies it (a Small
 * Tracks board is always 8×8): a legacy or hand-edited record whose size
 * disagrees with its suffix then forms its own group instead of quietly
 * averaging into a bucket it does not belong to.
 */
export function comparisonGroupOf(record: SolveRecord): ComparisonGroup | null {
  if (record.puzzleType === 'enclosure') return null
  const variant = variantOfId(record.puzzleType, record.id)
  if (variant === null && VARIANT_FAMILIES.includes(record.puzzleType)) return null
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
