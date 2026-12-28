/**
 * Region colours, assigned so that regions which touch can never be confused.
 *
 * The original palette is hand-picked, but which region gets which
 * colour is no longer `regionId % palette.length`. That expression had no idea
 * where the regions were, so two near-identical swatches could end up sharing
 * an edge: `#219ebc` and `#2a9d8f` are 0.068 apart in OKLab, `#f4a261` and
 * `#eaac8b` 0.046, and against a shared border those pairs read as one shape.
 *
 * Instead the board is coloured as a small optimisation. Distance is Euclidean
 * in OKLab, which is close enough to uniform human judgement that "further
 * apart" reliably means "more distinguishable"; RGB distance is not, because it
 * rates a dark blue and a mid blue as wildly different when they are not.
 * Neighbours include diagonals: two regions meeting at a corner point are just
 * as easy to misread as two sharing an edge.
 *
 * A single greedy pass is not enough. How many colours a region must avoid is
 * set by how many *distinct* colours its neighbours hold, not by how many
 * neighbours it has — three neighbours on three different swatches can rule out
 * nearly the whole palette, and first-fit then has to settle for a pair that
 * fails the floor. So the assignment is climbed rather than guessed: a handful
 * of deterministic starting points (the old `regionId % palette` mapping, plus
 * one greedy pass per rotation of the palette) are each improved by trying every
 * colour for every region until nothing helps, and the best result wins. Ties go
 * to the earlier seed, so the output is stable.
 *
 * "Best" is three things in order, and the order matters. Clearing the floor
 * comes first, because that is the whole point. Then *more distinct colours*:
 * the mapping this replaces gave every region its own colour, and a puzzle that
 * drops to three swatches asks the player to do work the colours were there to
 * do. Only then does it prefer a wider worst-case border, which is what decides
 * between two candidates that already clear the floor and use the same number
 * of colours.
 *
 * Reusing a colour for regions that do *not* touch is deliberate and free: a
 * player identifies a region by the cells around them, and reuse keeps the
 * colours in play few enough to hold in the head.
 *
 * The floor is a target rather than a hard guarantee. A bounded fallback can
 * use an additional swatch when the original palette cannot separate a board
 * or distinguish all its regions. If the search cannot do so within its budget,
 * the best assignment found so far is returned. `colours.test.ts` checks every
 * shipped board, so an unsuitable assignment is caught before deployment.
 */

import type { Board } from '../domain/board'

/**
 * Keep the original palette as the first choice so already-distinct, readable
 * boards do not change when a new fallback colour is added.
 */
const ORIGINAL_COLOURS = [
  '#e76f51',
  '#f4a261',
  '#e9c46a',
  '#2a9d8f',
  '#264653',
  '#8ecae6',
  '#219ebc',
  '#023047',
  '#ffb703',
  '#fb8500',
  '#6d597a',
  '#b56576',
  '#eaac8b',
  '#a4c3b2',
  '#cc8b86',
  '#7f9cf5',
] as const

/** An extra colour for boards the original palette cannot distinguish. */
export const REGION_COLOURS = [...ORIGINAL_COLOURS, '#d7aeea'] as const

/**
 * The smallest OKLab distance two colours may have and still be told apart when
 * they share a border. Chosen against the palette above: the closest pair in it
 * is 0.046, so 0.2 is more than four times the worst pair the old mapping could
 * put next to each other, and every board this app ships clears it — see
 * `colours.test.ts`, which checks all of them.
 */
export const MIN_NEIGHBOUR_DISTANCE = 0.2

/**
 * How many times `climb` sweeps before giving up. Two is enough in practice; the
 * cap only exists so a pathological board cannot spin.
 */
const SWEEPS = 8

type Lab = readonly [lightness: number, a: number, b: number]

/** sRGB hex to OKLab, following Björn Ottosson's matrices. */
function toOklab(hex: string): Lab {
  const channels = [1, 3, 5].map((offset) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  const [red, green, blue] = channels as [number, number, number]
  const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue)
  const medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue)
  const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue)
  return [
    0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short,
    1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short,
    0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short,
  ]
}

const LABS: ReadonlyMap<string, Lab> = new Map(
  REGION_COLOURS.map((hex) => [hex, toOklab(hex)] as const),
)

/** Perceptual distance between two palette hexes (0 = identical). */
export function colourDistance(hexA: string, hexB: string): number {
  const a = LABS.get(hexA)
  const b = LABS.get(hexB)
  if (a === undefined || b === undefined) return Number.POSITIVE_INFINITY
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

/** Every region id that shares an edge or a corner with `regionId`. */
function touchingRegions(board: Board, regionId: number): Set<number> {
  const found = new Set<number>()
  for (const cell of board.cellsOfRegion(regionId)) {
    const { row, col } = board.coords(cell)
    for (let rowStep = -1; rowStep <= 1; rowStep += 1) {
      for (let colStep = -1; colStep <= 1; colStep += 1) {
        if (rowStep === 0 && colStep === 0) continue
        const nextRow = row + rowStep
        const nextCol = col + colStep
        if (nextRow < 0 || nextCol < 0 || nextRow >= board.size || nextCol >= board.size) {
          continue
        }
        const neighbour = board.regionAt(board.index(nextRow, nextCol))
        if (neighbour !== regionId) found.add(neighbour)
      }
    }
  }
  return found
}

/** Each unordered pair of touching regions, once, as `[low, high]` region ids. */
function touchingPairs(board: Board): [number, number][] {
  const pairs: [number, number][] = []
  for (let regionId = 0; regionId < board.regionCount; regionId += 1) {
    for (const neighbour of touchingRegions(board, regionId)) {
      if (neighbour > regionId) pairs.push([regionId, neighbour])
    }
  }
  return pairs
}

/** The narrowest border anywhere on the board; `Infinity` if none touch. */
function narrowestBorder(pairs: readonly [number, number][], colours: readonly string[]): number {
  let narrowest = Number.POSITIVE_INFINITY
  for (const [low, high] of pairs) {
    narrowest = Math.min(narrowest, colourDistance(colours[low] as string, colours[high] as string))
  }
  return narrowest
}

/** A greedy pass: regions in id order, taking the first colour that clears the floor. */
function greedyPass(board: Board, offset: number): string[] {
  const rotated = ORIGINAL_COLOURS.map(
    (_, index) => ORIGINAL_COLOURS[(index + offset) % ORIGINAL_COLOURS.length] as string,
  )
  const assigned: string[] = []
  for (let regionId = 0; regionId < board.regionCount; regionId += 1) {
    const taken = [...touchingRegions(board, regionId)]
      .map((neighbour) => assigned[neighbour])
      .filter((hex): hex is string => hex !== undefined)
    const acceptable = rotated.find((candidate) =>
      taken.every((other) => colourDistance(candidate, other) >= MIN_NEIGHBOUR_DISTANCE),
    )
    if (acceptable !== undefined) {
      assigned.push(acceptable)
      continue
    }
    // Nothing clears the floor from here: take whatever is furthest from the
    // nearest neighbour, which at least maximises the damage limitation.
    assigned.push(
      rotated.reduce((best, candidate) => {
        const score = (hex: string): number =>
          taken.length === 0
            ? Number.POSITIVE_INFINITY
            : Math.min(...taken.map((other) => colourDistance(hex, other)))
        return score(candidate) > score(best) ? candidate : best
      }, rotated[0] as string),
    )
  }
  return assigned
}

/**
 * A comparable score for an assignment, highest wins: clearing the floor, then
 * using more distinct colours, then the narrowest border. See the note at the
 * top of the file for why that order.
 */
function score(pairs: readonly [number, number][], colours: readonly string[]): number[] {
  const border = narrowestBorder(pairs, colours)
  return border < MIN_NEIGHBOUR_DISTANCE
    ? [0, 0, border]
    : [1, new Set(colours).size, border]
}

function beats(candidate: readonly number[], best: readonly number[]): boolean {
  for (let index = 0; index < candidate.length; index += 1) {
    const left = candidate[index] as number
    const right = best[index] as number
    if (left !== right) return left > right
  }
  return false
}

/**
 * Repeatedly try every colour in every region and keep anything that scores
 * better, until a whole sweep changes nothing. Single-region moves only, which
 * is all it takes here: the seeds are different enough from each other that the
 * result does not depend on which one wins.
 */
function climb(pairs: readonly [number, number][], seed: readonly string[]): string[] {
  let best = [...seed]
  let bestScore = score(pairs, best)
  for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
    let improved = false
    for (let regionId = 0; regionId < best.length; regionId += 1) {
      for (const candidate of ORIGINAL_COLOURS) {
        if (candidate === best[regionId]) continue
        const trial = [...best]
        trial[regionId] = candidate
        const trialScore = score(pairs, trial)
        if (beats(trialScore, bestScore)) {
          best = trial
          bestScore = trialScore
          improved = true
        }
      }
    }
    if (!improved) return best
  }
  return best
}

/**
 * A ceiling on search steps, so that a board pathological enough to exhaust it
 * costs a bounded amount of time rather than hanging the page. The search is
 * only reached for boards the climb has already failed on, and those are rare
 * and shallow; this is here so "rare" is not load-bearing.
 */
const SEARCH_BUDGET = 20_000

/**
 * An exact search for an assignment that clears the floor on every touching
 * pair, or `null` if it exhausts its budget or no such assignment exists.
 *
 * This exists because `climb` is a local search: it recolours one region at a
 * time and keeps only changes that improve the score, so it cannot step past a
 * configuration where every single-region change makes something else worse. The
 * first board that proved it — 2026-10-04, published by the nightly pipeline —
 * settled on a touching pair 0.19988 apart when a valid assignment was a
 * handful of steps away. That is a promise this module makes and did not keep.
 *
 * Regions are placed most-constrained-first, and each takes a colour it is not
 * already using where it can, so the answer also tends to use more distinct
 * swatches — the second thing `score` rewards.
 */
function searchAssignment(
  pairs: readonly [number, number][],
  regionCount: number,
): string[] | null {
  const neighbours: number[][] = Array.from({ length: regionCount }, () => [])
  for (const [low, high] of pairs) {
    neighbours[low]?.push(high)
    neighbours[high]?.push(low)
  }
  // Ties broken by id so the order, and so the answer, is deterministic.
  const order = Array.from({ length: regionCount }, (_, id) => id).sort(
    (a, b) => (neighbours[b]?.length ?? 0) - (neighbours[a]?.length ?? 0) || a - b,
  )
  const assigned: (string | null)[] = Array.from({ length: regionCount }, () => null)
  // A count per colour, not a set. Two regions that do not touch may share one,
  // and a set would then drop it on the inner region's backtrack while the outer
  // one still held it — which does not produce an invalid answer, since the hard
  // constraint is checked against the neighbours directly, but it does reorder the
  // remaining branches and so can spend the budget on a search that would
  // otherwise have succeeded, and it undercounts distinct colours.
  const usage = new Map<string, number>()
  let budget = SEARCH_BUDGET

  const place = (depth: number): boolean => {
    if (depth === order.length) return true
    const region = order[depth] as number
    const taken = (neighbours[region] ?? [])
      .map((neighbour) => assigned[neighbour])
      .filter((hex): hex is string => hex !== null)
    const palette = [
      ...ORIGINAL_COLOURS.filter((hex) => !usage.has(hex)),
      ...ORIGINAL_COLOURS.filter((hex) => usage.has(hex)),
    ]
    for (const colour of palette) {
      if (budget <= 0) return false
      budget -= 1
      if (taken.some((other) => colourDistance(colour, other) < MIN_NEIGHBOUR_DISTANCE)) continue
      assigned[region] = colour
      usage.set(colour, (usage.get(colour) ?? 0) + 1)
      if (place(depth + 1)) return true
      const remaining = (usage.get(colour) ?? 1) - 1
      if (remaining === 0) usage.delete(colour)
      else usage.set(colour, remaining)
      assigned[region] = null
    }
    return false
  }

  return place(0) ? (assigned as string[]) : null
}

/** Find distinct, well-separated colours when earlier attempts fall short. */
function searchDistinct(pairs: readonly [number, number][], regionCount: number): string[] | null {
  const neighbours: number[][] = Array.from({ length: regionCount }, () => [])
  for (const [low, high] of pairs) {
    neighbours[low]?.push(high)
    neighbours[high]?.push(low)
  }
  const assigned: (string | null)[] = Array.from({ length: regionCount }, () => null)
  const used = new Set<string>()
  let budget = SEARCH_BUDGET

  const place = (remaining: number): boolean => {
    if (remaining === 0) return true
    let next = -1
    let choices: readonly string[] = []
    for (let region = 0; region < regionCount; region += 1) {
      if (assigned[region] !== null) continue
      const possible = REGION_COLOURS.filter(colour => !used.has(colour)
        && (neighbours[region] ?? []).every(neighbour => {
          const other = assigned[neighbour]
          return other == null || colourDistance(colour, other) >= MIN_NEIGHBOUR_DISTANCE
        }))
      if (possible.length === 0) return false
      if (next === -1 || possible.length < choices.length
        || (possible.length === choices.length && (neighbours[region]?.length ?? 0) > (neighbours[next]?.length ?? 0))) {
        next = region
        choices = possible
      }
    }
    for (const colour of choices) {
      if (budget <= 0) return false
      budget -= 1
      assigned[next] = colour
      used.add(colour)
      if (place(remaining - 1)) return true
      used.delete(colour)
      assigned[next] = null
    }
    return false
  }

  return place(regionCount) ? assigned.filter((colour): colour is string => colour !== null) : null
}

/**
 * The colour for every region id on `board`, in region order. Pure and
 * deterministic: the same board always paints the same regions the same way.
 */
export function regionColours(board: Board): readonly string[] {
  const pairs = touchingPairs(board)
  // The old mapping is the first seed so that a board which already looked fine
  // keeps its colours if nothing better turns up.
  const seeds = [
    Array.from({ length: board.regionCount }, (_, regionId) => {
      return ORIGINAL_COLOURS[regionId % ORIGINAL_COLOURS.length] as string
    }),
    ...Array.from({ length: ORIGINAL_COLOURS.length }, (_, offset) => greedyPass(board, offset)),
  ]
  let best: string[] = []
  let bestScore: number[] = []
  for (const seed of seeds) {
    const candidate = climb(pairs, seed)
    const candidateScore = score(pairs, candidate)
    if (best.length === 0 || beats(candidateScore, bestScore)) {
      best = candidate
      bestScore = candidateScore
    }
  }
  // Only when the climb could not clear the floor. Handing the search a board
  // the climb already handles would repaint days that have been played, for no
  // gain: the colours exist only to tell touching regions apart, and on a board
  // that already does, there is nothing to improve.
  if (bestScore[0] === 0) {
    const exact = searchAssignment(pairs, board.regionCount)
    if (exact !== null) {
      const exactScore = score(pairs, exact)
      if (beats(exactScore, bestScore)) { best = exact; bestScore = exactScore }
    }
  }
  // The larger fallback is for genuinely problematic boards. In particular,
  // don't spend time permuting the full palette on very large boards where
  // non-touching regions can safely share a colour.
  if (bestScore[0] === 0 || ((bestScore[1] ?? 0) < board.regionCount && board.regionCount < ORIGINAL_COLOURS.length)) {
    const distinct = searchDistinct(pairs, board.regionCount)
    if (distinct !== null && beats(score(pairs, distinct), bestScore)) best = distinct
  }
  return best
}

/** Parses `#rgb`, `#rrggbb` or `#rrggbbaa`, ignoring any alpha. */
function parseHex(hex: string): [number, number, number] {
  const full =
    hex.length === 4
      ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
      : hex.slice(0, 7)
  return [1, 3, 5].map((offset) => Number.parseInt(full.slice(offset, offset + 2), 16)) as [
    number,
    number,
    number,
  ]
}

/** WCAG 2.1 relative luminance, 0 for black and 1 for white. */
function relativeLuminance(hex: string): number {
  const channels = parseHex(hex).map((channel) => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  const [red, green, blue] = channels as [number, number, number]
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** WCAG 2.1 contrast ratio, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const first = relativeLuminance(a)
  const second = relativeLuminance(b)
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)
}

/**
 * The two inks a cross-out mark is drawn in: a near-black red and a pale one.
 *
 * Far apart, and deliberately so — see `markInk` for why a comfortable red
 * cannot clear the bar on a mid-tone region.
 */
const MARK_INKS = ['#3d0a0a', '#ffd6d6'] as const

/**
 * Ink for a cross-out mark on a given background.
 *
 * These two are further apart than looks comfortable, and that is the point. A
 * mid-red cannot clear 3:1 against a mid-tone region no matter how it is picked:
 * against `#b56576` (luminance 0.204) a red has to be at or below 0.033 or at
 * or above 0.7, and every pleasant red sits between. Choosing by a luminance
 * threshold therefore failed on 8 of the 16 regions, as low as 1.58:1 — the two
 * inks were right for the ends of the palette and wrong for the middle, which is
 * most of it.
 *
 * So the choice is made by measuring rather than by guessing: take whichever of
 * the two contrasts higher against this background. That is a decision per
 * colour, and it is why the guarantee can simply be "the better of these two
 * clears 3:1", which `colours.test.ts` asserts for every region in the palette.
 * Worst case is 4.08:1, on `#b56576`.
 *
 * The mark is the one thing on the board still coloured per region, because it
 * genuinely has to be: unlike the piece it has no outline to fall back on.
 */
export function markInk(hex: string): string {
  return contrastRatio(MARK_INKS[0] as string, hex) >= contrastRatio(MARK_INKS[1] as string, hex)
    ? (MARK_INKS[0] as string)
    : (MARK_INKS[1] as string)
}

/**
 * The two inks a region outline is drawn in: the same near-black and white the
 * placed piece uses (`--piece-outline` / `--piece` in `index.css`), so an
 * outline never introduces a colour the board does not already speak.
 */
const EDGE_INKS = ['#101014', '#fff'] as const

/**
 * Ink for a region outline on a given region fill.
 *
 * Same measured-choice pattern as `markInk`: no single ink clears a contrast
 * floor on every region colour, but for any fill at least one of near-black or
 * white does — the two curves cross at a mid-luminance fill where both still
 * clear 4:1, so the better of the two is always well above the 3:1 non-text
 * floor. Each cell draws its own boundary edges in its own region's ink, which
 * is why both sides of an internal boundary are outlined (see
 * `lib/regionEdges.ts`): the line on each side only has to answer for the fill
 * it sits on. `colours.test.ts` asserts the floor for every colour in the
 * palette.
 */
export function regionEdgeInk(hex: string): string {
  return contrastRatio(EDGE_INKS[0] as string, hex) >= contrastRatio(EDGE_INKS[1] as string, hex)
    ? (EDGE_INKS[0] as string)
    : (EDGE_INKS[1] as string)
}
