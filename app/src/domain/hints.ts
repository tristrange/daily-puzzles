/**
 * Client-side hint engine.
 *
 * A port of the pure-logic half of `engine/src/queens_engine/deduce.py` (M4):
 * the same candidate-state simulation and the same rule order, but it stops at
 * the *first* firing instead of running to a fixpoint. The answer is pinned to
 * the Python engine by `conformance/hint-cases/`, asserted from both languages,
 * so the hint the app gives a player never contradicts the engine that rated
 * the puzzle.
 *
 * Rules, in firing order (matching Python):
 *
 * - `single-region` / `single-row` / `single-column`: a group owing one star
 *   with one cell left must place it there.
 * - `fill`: a group needing exactly as many stars as it has cells left — every
 *   one of those cells is a star. Unreachable at k = 1, where it is already the
 *   single above; this is the rule that makes a many-star board tractable.
 * - `intersection`: if a group's candidates all lie in one group of the other
 *   kind, the two share a star and the other's spare candidates are dead.
 * - `subset`: k groups owing exactly as many stars as their homes have room
 *   for, so nothing else may use those homes.
 * - `arrangement`: enumerate the feasible star placements within one group
 *   (region, row or column) — pairwise non-touching candidate cells — and read
 *   off what every arrangement agrees on: a cell in all of them must hold a
 *   star, a candidate in none of them is dead.
 * - `joint-pair`: enumerate the feasible star placements across two
 *   intersecting groups at once (region×row, region×column, row×column).
 *   Stars in the intersection count for both groups, so the joint enumeration
 *   captures cross-group constraints that single-group rules miss. A cell used
 *   by every joint placement must hold a star; a candidate used by none is
 *   dead. Sound because any valid completion restricts to a valid joint
 *   placement of any two groups.
 * - `triple-joint`: enumerate the feasible star placements across three
 *   groups at once (region×row×column). A star at their common cell counts
 *   for all three; stars at pairwise intersections count for two. Strictly
 *   more constrained than joint-pair, catching deductions that only appear
 *   when all three group quotas are satisfied simultaneously.
 *
 * A hint is either "place a queen here" or "this cell is dead" (mark it X).
 * `null` means the pure rules found nothing: either the board is complete or
 * no move is forced — the caller distinguishes the two. Player conflicts are
 * handled by `game.ts` *before* the rules run, because a contradictory queen
 * set would poison the simulation.
 */

import type { Board } from './board'
import { starsPerRow, type GameState } from './game'
import { PUZZLE_PIECE, PUZZLE_TYPE_HAS_HINTS } from './games'

export const HINT_RULES = [
  'single-region',
  'single-row',
  'single-column',
  'fill',
  'intersection',
  'subset',
  'arrangement',
  'joint-pair',
  'triple-joint',
  'trial',
] as const

export type HintRule = (typeof HINT_RULES)[number]

export interface Hint {
  /** One cell the player is told about. */
  cell: number
  /** What to do with it: place the queen, or mark it out. */
  action: 'queen' | 'x'
  /** The rule that forces it. */
  rule: HintRule | 'cover' | 'pair' | 'triple'
  /** Evidence captured where the rule fires, before changing its candidate state. */
  reason: string
  support: readonly number[]
  sources: readonly Group[]
  homes: readonly Group[]
}

type GroupKind = 'region' | 'row' | 'column'

type Group = readonly [GroupKind, number]

/**
 * Why a candidate state cannot be completed.
 *
 * `sources` are the groups still owing stars and `homes` the groups whose room
 * is too small. Empty `homes` means the sources ran out of cells to put their
 * stars in; otherwise the stars have somewhere to go, but those homes cannot
 * take them all.
 */
interface CapacityShortfall {
  sources: readonly Group[]
  homes: readonly Group[]
  need: number
  room: number
}

type Contradiction = CapacityShortfall | {
  sources: readonly Group[]
  homes: readonly []
  arrangement: true
}

/**
 * Live candidate state, mirroring `_State` in the Python engine.
 *
 * `*Need` counts the stars a group still owes and `free*` the cells it has left
 * to put them in. A group is finished when its need reaches zero, which is the
 * only condition any rule tests — so a one-star group and a two-star group
 * travel through exactly the same code.
 */
interface CandidateState {
  board: Board
  queens: Set<number>
  cand: Uint8Array
  rowNeed: number[]
  colNeed: number[]
  regionNeed: number[]
  freeRows: number[]
  freeCols: number[]
  freeRegions: number[]
  cellsOfRegion: readonly (readonly number[])[]
  contradiction: Contradiction | null
}

function initialState(board: Board, queens: ReadonlySet<number>, marks: ReadonlySet<number>): CandidateState {
  const state: CandidateState = {
    board,
    queens: new Set(queens),
    cand: new Uint8Array(board.cellCount).fill(1),
    rowNeed: new Array<number>(board.size).fill(starsPerRow(board)),
    colNeed: new Array<number>(board.size).fill(starsPerRow(board)),
    regionNeed: [...board.regionCapacity],
    freeRows: new Array<number>(board.size).fill(board.size),
    freeCols: new Array<number>(board.size).fill(board.size),
    freeRegions: Array.from({ length: board.size }, (_, region) =>
      board.cellsOfRegion(region).length,
    ),
    cellsOfRegion: Array.from({ length: board.size }, (_, region) => board.cellsOfRegion(region)),
    contradiction: null,
  }
  for (const cell of marks) {
    if (cell >= 0 && cell < board.cellCount) eliminate(state, cell)
  }
  for (const queen of queens) {
    if (queen >= 0 && queen < board.cellCount) placeStar(state, queen)
  }
  return state
}

function cloneState(state: CandidateState): CandidateState {
  return {
    board: state.board,
    queens: new Set(state.queens),
    cand: new Uint8Array(state.cand),
    rowNeed: [...state.rowNeed],
    colNeed: [...state.colNeed],
    regionNeed: [...state.regionNeed],
    freeRows: [...state.freeRows],
    freeCols: [...state.freeCols],
    freeRegions: [...state.freeRegions],
    cellsOfRegion: state.cellsOfRegion,
    contradiction: state.contradiction,
  }
}

function eliminate(state: CandidateState, cell: number): boolean {
  if (!state.cand[cell]) return false
  state.cand[cell] = 0
  const { row, col } = state.board.coords(cell)
  state.freeRows[row]! -= 1
  state.freeCols[col]! -= 1
  state.freeRegions[state.board.regionAt(cell)]! -= 1
  return true
}

/**
 * Place a star at `cell` and kill everything it rules out.
 *
 * A group only empties when its last star lands, so at k > 1 a row, column and
 * region survive their earlier stars — which is the whole difference between a
 * one-star and a many-star board. The cell itself is consumed last: at k = 1 the
 * sweeps already do it, and at k > 1 a cell left as a candidate could be placed
 * a second time.
 */
function placeStar(state: CandidateState, cell: number): number[] {
  const { row, col } = state.board.coords(cell)
  const region = state.board.regionAt(cell)
  state.queens.add(cell)
  state.rowNeed[row]! -= 1
  state.colNeed[col]! -= 1
  state.regionNeed[region]! -= 1

  const dead: number[] = []
  const rowFull = state.rowNeed[row] === 0
  const colFull = state.colNeed[col] === 0
  if (rowFull || colFull) {
    for (let c = 0; c < state.board.size; c += 1) {
      if (rowFull) {
        const inRow = state.board.index(row, c)
        if (eliminate(state, inRow)) dead.push(inRow)
      }
      if (colFull) {
        const inCol = state.board.index(c, col)
        if (eliminate(state, inCol)) dead.push(inCol)
      }
    }
  }
  if (state.regionNeed[region] === 0) {
    for (const victim of state.cellsOfRegion[region]!) {
      if (eliminate(state, victim)) dead.push(victim)
    }
  }
  for (const victim of touching(state.board, cell)) {
    if (eliminate(state, victim)) dead.push(victim)
  }

  if (state.cand[cell]) {
    state.cand[cell] = 0
    state.freeRows[row]! -= 1
    state.freeCols[col]! -= 1
    state.freeRegions[region]! -= 1
  }
  return dead
}

function touching(board: Board, cell: number): number[] {
  const { row, col } = board.coords(cell)
  const found: number[] = []
  for (let dRow = -1; dRow <= 1; dRow += 1) {
    for (let dCol = -1; dCol <= 1; dCol += 1) {
      if (dRow === 0 && dCol === 0) continue
      const nextRow = row + dRow
      const nextCol = col + dCol
      if (nextRow >= 0 && nextRow < board.size && nextCol >= 0 && nextCol < board.size) {
        found.push(board.index(nextRow, nextCol))
      }
    }
  }
  return found
}

function singleCandidate(state: CandidateState, cells: readonly number[]): number | null {
  let found: number | null = null
  for (const cell of cells) {
    if (state.cand[cell]) {
      if (found !== null) return null
      found = cell
    }
  }
  return found
}

export function hintCellName(board: Board, cell: number): string {
  const { row, col } = board.coords(cell)
  return `row ${row + 1}, column ${col + 1}`
}

function groupNeed(state: CandidateState, [kind, index]: Group): number {
  return (kind === 'region' ? state.regionNeed : kind === 'row' ? state.rowNeed : state.colNeed)[index]!
}

// Read the same public candidates a deduction saw, without rerunning the rule.
export function hintGroupCandidates(game: GameState, groups: Hint['sources']) {
  const state = initialState(game.board, game.queens, game.marks)
  return groups.map(group => ({
    name: groupName(state, group),
    need: groupNeed(state, group),
    cells: groupCells(state, ...group).filter(cell => state.cand[cell]),
  }))
}

function pieceCount(board: Board, n: number): string {
  const piece = PUZZLE_PIECE[board.puzzleType]
  return `${n} ${n === 1 ? piece.noun : piece.plural}`
}

function groupName(state: CandidateState, [kind, index]: Group): string {
  return kind === 'region'
    ? `region containing ${hintCellName(state.board, state.cellsOfRegion[index]![0]!)}`
    : `${kind} ${index + 1}`
}

/**
 * A group that owes more stars than it has cells left.
 *
 * The rules also detect shortfalls that span several groups; this is the check
 * for the one shape that can be read straight off the counters.
 */
function contradictionOf(state: CandidateState): CapacityShortfall | null {
  const groups: Array<[GroupKind, number[], number[]]> = [
    ['region', state.regionNeed, state.freeRegions],
    ['row', state.rowNeed, state.freeRows],
    ['column', state.colNeed, state.freeCols],
  ]
  for (const [kind, needs, frees] of groups) {
    for (let index = 0; index < needs.length; index += 1) {
      const need = needs[index]!
      const free = frees[index]!
      if (need < 0 || (need > 0 && free < need)) {
        return { sources: [[kind, index]], homes: [], need, room: free }
      }
    }
  }
  return null
}

/**
 * A publicly-visible contradiction notice: a human-readable message plus the
 * cells that form the visible evidence. The highlight is the contradicting
 * group's cells together with the placed stars and crossed cells inside it —
 * the set is the evidence; no single cell is blamed.
 */
export interface ContradictionNotice {
  message: string
  highlight: readonly number[]
}

/**
 * Detect a contradictory candidate state using only public rules — no solution
 * data. Returns a notice with a human-readable message and the evidence cells
 * when a group owes more stars than it has candidate cells left (or owes a
 * negative number), or null when the state is consistent. Used by `publicHint`
 * to guard against reasoning over a poisoned candidate state.
 *
 * The cause is distinguished: placed stars eliminate candidates through
 * adjacency and group completion (star-induced), while player crosses
 * eliminate cells directly (cross-induced). A queens-only state is built
 * first — if it already contradicts, the stars alone are responsible; if only
 * the full state contradicts, the crosses are responsible (or the
 * combination). The message names the actual cause and the concrete group.
 *
 * This check runs regardless of whether marks are present: non-touching,
 * non-overcapacity stars can still eliminate every candidate of another
 * group through adjacency, so a no-marks fast path would be unsound.
 */
export function detectContradiction(
  board: Board,
  queens: ReadonlySet<number>,
  marks: ReadonlySet<number>,
): ContradictionNotice | null {
  const piece = PUZZLE_PIECE[board.puzzleType]

  // Build the full state and check for contradiction.
  const state = initialState(board, queens, marks)
  const contradiction = contradictionOf(state)
  if (!contradiction) return null

  const [kind, index] = contradiction.sources[0]!
  const name = groupName(state, [kind, index])

  // Evidence cells: every cell of the contradicting group, plus placed stars
  // and crossed cells inside it. The whole set is highlighted — no arbitrary
  // single cell is singled out as "the" wrong entry.
  const groupCellList = groupCells(state, kind, index)
  const highlight = new Set<number>(groupCellList)
  for (const queen of queens) {
    if (queen >= 0 && queen < board.cellCount) highlight.add(queen)
  }
  for (const mark of marks) {
    if (mark >= 0 && mark < board.cellCount && groupCellList.includes(mark)) highlight.add(mark)
  }

  if (contradiction.need < 0) {
    return {
      message: `The ${name} has more ${piece.plural} placed than its capacity allows. At least one entry is wrong — review your placements. No hint was charged.`,
      highlight: [...highlight],
    }
  }

  // Distinguish star-induced from cross-induced elimination. Build a
  // queens-only state: if it already contradicts, the stars alone eliminated
  // too many candidates (through adjacency or group completion). Otherwise
  // the crosses are responsible.
  const queensOnlyState = initialState(board, queens, new Set())
  const queensOnlyContradiction = contradictionOf(queensOnlyState)
  const cause = queensOnlyContradiction
    ? `Placed ${piece.plural} have eliminated too many candidates through adjacency or group completion`
    : 'Your crosses have ruled out too many cells'

  return {
    message: `The ${name} still needs ${pieceCount(board, contradiction.need)} but only ${contradiction.room} candidate ${contradiction.room === 1 ? 'cell is' : 'cells are'} left. ${cause} — at least one entry is wrong. No hint was charged.`,
    highlight: [...highlight],
  }
}

function explainedHint(state: CandidateState, cell: number, action: Hint['action'], rule: HintRule,
  sources: readonly Group[], homes: readonly Group[] = []): Hint {
  const { board } = state
  const piece = PUZZLE_PIECE[board.puzzleType]
  const count = (n: number) => pieceCount(board, n)
  const sourceCells = sources.flatMap(([kind, index]) => [...groupCells(state, kind, index)])
  const support = new Set([...sourceCells, ...homes.flatMap(([kind, index]) => [...groupCells(state, kind, index)])])
  // A placed piece outside the groups may explain why one of their cells is unavailable.
  for (const queen of state.queens) {
    if (!(queen >= 0 && queen < board.cellCount)) continue
    const q = board.coords(queen)
    if (sourceCells.some((c) => {
      const p = board.coords(c)
      return (p.row === q.row && state.rowNeed[q.row] === 0)
        || (p.col === q.col && state.colNeed[q.col] === 0)
        || (board.regionAt(c) === board.regionAt(queen) && state.regionNeed[board.regionAt(queen)] === 0)
        || (Math.abs(p.row - q.row) <= 1 && Math.abs(p.col - q.col) <= 1)
    })) support.add(queen)
  }
  support.delete(cell)
  const need = sources.reduce((total, group) => total + groupNeed(state, group), 0)
  const subject = `The ${sources.map((group) => groupName(state, group)).join(' and ')}`
  const demand = `${subject} still ${sources.length === 1 ? 'needs' : 'need'} ${count(need)}.`
  let reason: string
  if (homes.length) {
    reason = `${demand} All available cells in ${sources.length === 1 ? 'this group lie' : 'these groups lie'} in ${homes.map((group) => groupName(state, group)).join(' and ')}, with room for exactly ${need} more ${need === 1 ? piece.noun : piece.plural} in total. Those spaces must be reserved for ${sources.length === 1 ? 'this group' : 'these groups'}, so ${hintCellName(board, cell)} outside ${sources.length === 1 ? 'it' : 'them'} cannot hold a ${piece.noun}.`
  } else if (rule === 'fill') {
    reason = `${demand} There are exactly ${need} available cells left, so every one must hold a ${piece.noun}, including ${hintCellName(board, cell)}.`
  } else {
    reason = `${demand} Its only available cell is ${hintCellName(board, cell)}, so place a ${piece.noun} there.`
  }
  return { cell, action, rule, reason, support: [...support], sources, homes }
}

function deadHint(state: CandidateState, rule: HintRule, victims: readonly number[],
  sources: readonly Group[], homes: readonly Group[]): Hint | null {
  for (const cell of victims) {
    if (state.cand[cell]) return explainedHint(state, cell, 'x', rule, sources, homes)
  }
  return null
}

/**
 * Groups with no slack left, and groups down to their last cell.
 *
 * Two shapes, and the first is a special case of the second at k = 1. The three
 * kinds of group are identical in form, so one loop covers them rather than
 * three copies that could drift apart.
 */
function huntSingles(state: CandidateState): Hint | null {
  const size = state.board.size
  const kinds: Array<[GroupKind, number[], number[], HintRule]> = [
    ['region', state.regionNeed, state.freeRegions, 'single-region'],
    ['row', state.rowNeed, state.freeRows, 'single-row'],
    ['column', state.colNeed, state.freeCols, 'single-column'],
  ]
  for (const [kind, needs, frees, rule] of kinds) {
    for (let group = 0; group < size; group += 1) {
      const need = needs[group]!
      if (need === 0) continue
      if (need === 1 && frees[group] === 1) {
        const cell = singleCandidate(state, groupCells(state, kind, group))
        if (cell !== null) {
          return explainedHint(state, cell, 'queen', rule, [[kind, group]])
        }
      } else if (need === frees[group]) {
        for (const cell of groupCells(state, kind, group)) {
          if (state.cand[cell]) {
            return explainedHint(state, cell, 'queen', 'fill', [[kind, group]])
          }
        }
      }
    }
  }
  return null
}

/** Every cell belonging to `group` of the given kind, row-major. */
function groupCells(state: CandidateState, kind: GroupKind, group: number): readonly number[] {
  if (kind === 'region') return state.cellsOfRegion[group]!
  const size = state.board.size
  const start = group * size
  return Array.from({ length: size }, (_, i) => (kind === 'row' ? start + i : group + i * size))
}

/**
 * A group that can only reach a set of homes of exactly the right size consumes
 * them; every other cell in those homes is dead.
 *
 * The count has to *balance*: a region needing n stars whose candidates reach
 * rows with room for fewer than n is a contradiction, and one reaching room for
 * more than n has claimed nothing. At k = 1 that collapses to the familiar "the
 * region's queen is in that row, so the rest of the row is dead". Spreading it
 * the other way — "the region has candidates in exactly one row" — is unsound at
 * k > 1, because a region may put both its stars in one row and none in another.
 *
 * Groups with no slack are skipped: `fill` has already dealt with them.
 */
function huntIntersections(state: CandidateState): Hint | null {
  const size = state.board.size
  const needs = (kind: GroupKind): number[] =>
    kind === 'region' ? state.regionNeed : kind === 'row' ? state.rowNeed : state.colNeed
  const frees = (kind: GroupKind): number[] =>
    kind === 'region' ? state.freeRegions : kind === 'row' ? state.freeRows : state.freeCols
  /** How many stars the given homes can still take between them. */
  const room = (kind: GroupKind, homes: Iterable<number>): number => {
    let total = 0
    for (const home of homes) total += needs(kind)[home]!
    return total
  }

  // Region -> the rows and columns it can still reach.
  for (let region = 0; region < size; region += 1) {
    const need = state.regionNeed[region]!
    if (need === 0 || state.freeRegions[region]! <= need) continue
    const rows = new Set<number>()
    const cols = new Set<number>()
    for (const cell of state.cellsOfRegion[region]!) {
      if (state.cand[cell]) {
        const { row, col } = state.board.coords(cell)
        rows.add(row)
        cols.add(col)
      }
    }
    // Sorted so the victim order is identical to the Python engine's, which
    // iterates a sorted list of homes; the app must pick the same cell.
    for (const [kind, homes] of [
      ['row', [...rows].sort((a, b) => a - b)],
      ['column', [...cols].sort((a, b) => a - b)],
    ] as const) {
      const capacity = room(kind, homes)
      if (capacity < need) {
        state.contradiction ??= {
          sources: [['region', region]],
          homes: homes.map((home): Group => [kind, home]),
          need,
          room: capacity,
        }
        return null
      }
      if (capacity !== need) continue
      const dead = homes.flatMap((line) =>
        groupCells(state, kind, line).filter(
          (cell) => state.board.regionAt(cell) !== region,
        ),
      )
      const hint = deadHint(state, 'intersection', dead, [['region', region]], homes.map((home) => [kind, home]))
      if (hint) return hint
    }
  }

  // Row / column -> the regions it can still reach.
  for (const kind of ['row', 'column'] as const) {
    const axis = kind === 'row' ? 'row' : 'col'
    for (let line = 0; line < size; line += 1) {
      const need = needs(kind)[line]!
      if (need === 0 || frees(kind)[line]! <= need) continue
      const regionSet = new Set<number>()
      for (const cell of groupCells(state, kind, line)) {
        if (state.cand[cell]) regionSet.add(state.board.regionAt(cell))
      }
      const regions = [...regionSet].sort((a, b) => a - b)
      const capacity = room('region', regions)
      if (capacity < need) {
        state.contradiction ??= {
          sources: [[kind, line]],
          homes: regions.map((region): Group => ['region', region]),
          need,
          room: capacity,
        }
        return null
      }
      if (capacity !== need) continue
      const dead = regions.flatMap((region) =>
        state.cellsOfRegion[region]!.filter(
          (cell) => state.board.coords(cell)[axis] !== line,
        ),
      )
      const hint = deadHint(state, 'intersection', dead, [[kind, line]], [...regions].map((region) => ['region', region]))
      if (hint) return hint
    }
  }
  return null
}

/** Pigeonhole across every pair of group kinds, all six directions. */
function huntSubsets(state: CandidateState): Hint | null {
  const size = state.board.size
  const pairs: Array<[GroupKind, GroupKind]> = [
    ['region', 'row'],
    ['region', 'column'],
    ['row', 'column'],
    ['column', 'row'],
    ['row', 'region'],
    ['column', 'region'],
  ]
  const sourceIndex = (cell: number, kind: GroupKind): number => {
    if (kind === 'region') return state.board.regionAt(cell)
    const { row, col } = state.board.coords(cell)
    return kind === 'row' ? row : col
  }
  const needsOf = (kind: GroupKind): number[] =>
    kind === 'region' ? state.regionNeed : kind === 'row' ? state.rowNeed : state.colNeed

  for (const [source, home] of pairs) {
    const sourceNeed = needsOf(source)
    const unplaced: number[] = []
    for (let group = 0; group < size; group += 1) {
      if (sourceNeed[group]! > 0) unplaced.push(group)
    }
    if (unplaced.length < 2) continue

    // A board has at most 16 groups per kind. Reuse each group's reachable
    // homes across subsets, retaining the original size/lexicographic order.
    const reachable = unplaced.map(group => groupCells(state, source, group)
      .filter(cell => state.cand[cell]).map(cell => sourceIndex(cell, home)))
    const homeNeed = needsOf(home)
    const combo: number[] = []
    function visit(start: number, left: number, stars: number, homes: number, room: number): Hint | null {
      if (left === 0) {
        if (room > stars) return null
        const victim = room === stars ? state.cand.findIndex((candidate, cell) =>
          candidate !== 0 && (homes & (1 << sourceIndex(cell, home))) !== 0 && !combo.includes(sourceIndex(cell, source)),
        ) : -1
        if (room === stars && victim < 0) return null
        const sources = combo.map((group): Group => [source, group])
        const ordered = new Set(combo.flatMap(group => reachable[unplaced.indexOf(group)]!))
        const targets = [...ordered].map((group): Group => [home, group])
        if (room < stars) {
          state.contradiction ??= { sources, homes: targets, need: stars, room }
          return null
        }
        return explainedHint(state, victim, 'x', 'subset', sources, targets)
      }
      for (let i = start; i <= unplaced.length - left; i++) {
        const group = unplaced[i]!
        let nextHomes = homes
        let capacity = room
        for (const index of reachable[i]!) {
          const bit = 1 << index
          if (!(nextHomes & bit)) capacity += homeNeed[index]!
          nextHomes |= bit
        }
        combo.push(group)
        const hint = visit(i + 1, left - 1, stars + sourceNeed[group]!, nextHomes, capacity)
        combo.pop()
        if (hint || state.contradiction) return hint
      }
      return null
    }
    for (let k = 2; k <= unplaced.length; k++) {
      const hint = visit(0, k, 0, 0, 0)
      if (hint || state.contradiction) return hint
    }
  }
  return null
}

/** Cap on arrangements enumerated per group; a capped group is skipped, never guessed from. */
const ARRANGEMENT_CAP = 5000

/** Cap on joint placements enumerated per group pair; a capped pair is skipped. */
const JOINT_PAIR_CAP = 5000

/** Maximum combined candidate cells across a pair before the pair is skipped. */
const JOINT_PAIR_CELL_CAP = 24

/** Cap on joint placements enumerated per triple; a capped triple is skipped. */
const TRIPLE_JOINT_CAP = 2000

/** Maximum union candidate cells across a triple before it is skipped. */
const TRIPLE_JOINT_CELL_CAP = 20

/**
 * Enumerate the feasible placements of a group's remaining stars within the
 * group itself: `need` candidate cells that pairwise do not touch. A cell
 * shared by every arrangement must hold a star; a candidate in no arrangement
 * is dead. Sound because any valid completion restricted to the group is one
 * of these arrangements.
 */
function huntArrangements(state: CandidateState): Hint | null {
  const kinds: Array<[GroupKind, number[], number[]]> = [
    ['region', state.regionNeed, state.freeRegions],
    ['row', state.rowNeed, state.freeRows],
    ['column', state.colNeed, state.freeCols],
  ]
  for (const [kind, needs, frees] of kinds) {
    const groups = kind === 'region' ? state.cellsOfRegion.length : state.board.size
    for (let group = 0; group < groups; group += 1) {
      const need = needs[group]!
      // No-slack groups are the singles/fill rules' business, not this one's.
      if (need <= 0 || frees[group]! <= need) continue
      const cells = groupCells(state, kind, group).filter((cell) => state.cand[cell])
      if (cells.length < need) {
        state.contradiction ??= { sources: [[kind, group]], homes: [], need, room: 0 }
        return null
      }
      const combos: number[][] = []
      const combo: number[] = []
      let capped = false
      const visit = (start: number): void => {
        if (combos.length > ARRANGEMENT_CAP) { capped = true; return }
        if (combo.length === need) { combos.push([...combo]); return }
        for (let i = start; i < cells.length; i += 1) {
          const cell = cells[i]!
          if (combo.some((other) => touching(state.board, cell).includes(other))) continue
          combo.push(cell)
          visit(i + 1)
          combo.pop()
          if (capped) return
        }
      }
      visit(0)
      if (capped) continue
      if (!combos.length) {
        state.contradiction ??= { sources: [[kind, group]], homes: [], arrangement: true }
        return null
      }
      const union = new Set(combos.flat())
      const shared = combos[0]!.filter((cell) => combos.every((other) => other.includes(cell)))
      const forced = cells.find((cell) => shared.includes(cell))
      if (forced !== undefined) return arrangementHint(state, forced, 'queen', kind, group, need)
      const dead = cells.find((cell) => !union.has(cell))
      if (dead !== undefined) return arrangementHint(state, dead, 'x', kind, group, need)
    }
  }
  return null
}

function arrangementHint(state: CandidateState, cell: number, action: Hint['action'],
  kind: GroupKind, group: number, need: number): Hint {
  const { board } = state
  const piece = PUZZLE_PIECE[board.puzzleType]
  const name = groupName(state, [kind, group])
  const demand = `The ${name} still needs ${pieceCount(board, need)}`
  const reason = action === 'queen'
    ? `${demand}. Every way to place ${need === 1 ? 'it' : 'them'} within it uses ${hintCellName(board, cell)}, so it must hold a ${piece.noun}.`
    : `${demand}, and no way to place ${need === 1 ? 'it' : 'them'} within it uses ${hintCellName(board, cell)}, so it cannot hold a ${piece.noun}.`
  const support = groupCells(state, kind, group).filter((other) => other !== cell)
  return { cell, action, rule: 'arrangement', reason, support, sources: [[kind, group]], homes: [] }
}

/**
 * Enumerate only the candidates of two or three overlapping groups. Their
 * caps (24 and 20 cells) fit in one bit mask. Keep the union and intersection
 * of placements instead of allocating a Set for every placement. A partial
 * enumeration can rule out a useful hint, but can never prove one.
 */
function jointPlacement(
  state: CandidateState, sources: readonly Group[], cells: number[], cap: number,
): { cell: number, action: Hint['action'], count: number } | null {
  const { board } = state
  const all = (1 << cells.length) - 1
  const masks = sources.map(([kind, group]) => cells.reduce((mask, cell, i) => {
    const { row, col } = board.coords(cell)
    const index = kind === 'region' ? board.regionAt(cell) : kind === 'row' ? row : col
    return index === group ? mask | (1 << i) : mask
  }, 0))
  const needs = sources.map(group => groupNeed(state, group))
  const blocked = cells.map(cell => {
    const { row, col } = board.coords(cell)
    let mask = 0
    for (let i = 0; i < cells.length; i++) {
      const other = board.coords(cells[i]!)
      if (Math.abs(row - other.row) <= 1 && Math.abs(col - other.col) <= 1) mask |= 1 << i
    }
    return mask
  })
  let count = 0
  let common = all
  let used = 0
  function visit(available: number, chosen: number): void {
    if (count > cap || (common === 0 && used === all)) return
    // A filled group forbids every remaining cell in it, including shared cells.
    for (let g = 0; g < masks.length; g++) {
      if (needs[g] === 0) available &= ~masks[g]!
      else if (!(available & masks[g]!)) return
    }
    if (!available) {
      if (needs.some(need => need !== 0)) return
      count++
      common &= chosen
      used |= chosen
      return
    }
    const bit = available & -available
    visit(available ^ bit, chosen)
    for (let g = 0; g < masks.length; g++) if (bit & masks[g]!) needs[g]! -= 1
    visit(available & ~blocked[31 - Math.clz32(bit)]!, chosen | bit)
    for (let g = 0; g < masks.length; g++) if (bit & masks[g]!) needs[g]! += 1
  }
  visit(all, 0)
  if (count > cap) return null
  if (count === 0) {
    state.contradiction ??= { sources, homes: [], arrangement: true }
    return null
  }
  const targets = common || (all & ~used)
  if (!targets) return null
  const cell = cells[31 - Math.clz32(targets & -targets)]!
  return { cell, action: common ? 'queen' : 'x', count }
}

function huntJointPairs(state: CandidateState): Hint | null {
  const { board } = state
  // Joint-pair reasoning is a many-star technique: at k = 1 (Queens) the
  // single-group rules already capture everything pairwise enumeration adds,
  // and enabling it would change rated Queens boards. Restrict to k > 1.
  if (starsPerRow(board) <= 1) return null
  const size = board.size
  const needsOf = (kind: GroupKind): number[] =>
    kind === 'region' ? state.regionNeed : kind === 'row' ? state.rowNeed : state.colNeed
  const freesOf = (kind: GroupKind): number[] =>
    kind === 'region' ? state.freeRegions : kind === 'row' ? state.freeRows : state.freeCols
  const groupCount = (kind: GroupKind): number =>
    kind === 'region' ? state.cellsOfRegion.length : size

  // All ordered pairs of distinct group kinds, matching the Python port's
  // _GROUP_PAIRS order exactly: (region,row), (region,column), (row,column),
  // (column,row), (row,region), (column,region).
  const pairs: Array<[GroupKind, GroupKind]> = [
    ['region', 'row'],
    ['region', 'column'],
    ['row', 'column'],
    ['column', 'row'],
    ['row', 'region'],
    ['column', 'region'],
  ]

  for (const [kindA, kindB] of pairs) {
    const needsA = needsOf(kindA)
    const freesA = freesOf(kindA)
    const needsB = needsOf(kindB)
    const freesB = freesOf(kindB)

    for (let groupA = 0; groupA < groupCount(kindA); groupA += 1) {
      const needA = needsA[groupA]!
      if (needA <= 0 || freesA[groupA]! <= needA) continue
      const cellsA = groupCells(state, kindA, groupA).filter((cell) => state.cand[cell])
      if (cellsA.length < needA) continue

      for (let groupB = 0; groupB < groupCount(kindB); groupB += 1) {
        const needB = needsB[groupB]!
        if (needB <= 0 || freesB[groupB]! <= needB) continue
        const cellsB = groupCells(state, kindB, groupB).filter((cell) => state.cand[cell])
        if (cellsB.length < needB) continue

        if (!cellsA.some(cell => cellsB.includes(cell))) continue
        const cells = [...new Set([...cellsA, ...cellsB])].sort((a, b) => a - b)
        if (cells.length > JOINT_PAIR_CELL_CAP) continue
        const sources: [Group, Group] = [[kindA, groupA], [kindB, groupB]]
        const move = jointPlacement(state, sources, cells, JOINT_PAIR_CAP)
        if (state.contradiction) return null
        if (move) return jointPairHint(state, move.cell, move.action, sources, needA, needB, move.count)
      }
    }
  }
  return null
}

function jointPairHint(
  state: CandidateState, cell: number, action: Hint['action'],
  sources: readonly [Group, Group], needA: number, needB: number, placementCount: number,
): Hint {
  const { board } = state
  const piece = PUZZLE_PIECE[board.puzzleType]
  const [groupA, groupB] = sources
  const nameA = groupName(state, groupA)
  const nameB = groupName(state, groupB)
  const demand = `The ${nameA} still needs ${pieceCount(board, needA)} and the ${nameB} still needs ${pieceCount(board, needB)}`
  const reason = action === 'queen'
    ? `${demand}. They share cells, and across all ${placementCount} valid ways to place their stars together (shared cells count for both, none may touch), every one uses ${hintCellName(board, cell)}. So it must hold a ${piece.noun}.`
    : `${demand}. They share cells, and across all ${placementCount} valid ways to place their stars together (shared cells count for both, none may touch), none uses ${hintCellName(board, cell)}. So it cannot hold a ${piece.noun}.`
  const support = new Set<number>()
  for (const [kind, index] of sources) {
    for (const groupCell of groupCells(state, kind, index)) support.add(groupCell)
  }
  support.delete(cell)
  return { cell, action, rule: 'joint-pair', reason, support: [...support], sources, homes: [] }
}

/**
 * Triple-group joint arrangement: enumerate every way a region, a row, and a
 * column can place their remaining stars simultaneously. A star at the cell
 * common to all three counts for all three quotas; a star at a pairwise
 * intersection counts for two. All placed stars are pairwise non-touching.
 *
 * Strictly more constrained than joint-pair: any valid board completion
 * restricts to one of these triple placements, so a cell used by every
 * placement must hold a star and a candidate used by none is dead.
 *
 * Iteration order (region asc, row asc, column asc) and cell selection
 * (sorted) match the Python port exactly.
 */
function huntTripleJoint(state: CandidateState): Hint | null {
  const { board } = state
  // Same k > 1 guard as joint-pair: preserves Queens behavior.
  if (starsPerRow(board) <= 1) return null
  const size = board.size

  for (let region = 0; region < state.cellsOfRegion.length; region += 1) {
    const regNeed = state.regionNeed[region]!
    if (regNeed <= 0 || regNeed > 2 || state.freeRegions[region]! <= regNeed) continue
    const regCells = state.cellsOfRegion[region]!.filter((cell) => state.cand[cell])
    if (regCells.length < regNeed) continue
    const regSet = new Set(regCells)

    for (let row = 0; row < size; row += 1) {
      const rowNeedVal = state.rowNeed[row]!
      if (rowNeedVal <= 0 || rowNeedVal > 2 || state.freeRows[row]! <= rowNeedVal) continue
      const rowCells = groupCells(state, 'row', row).filter((cell) => state.cand[cell])
      if (rowCells.length < rowNeedVal) continue
      const rowSet = new Set(rowCells)
      // Region and row must share at least one candidate.
      if (!regCells.some((cell) => rowSet.has(cell))) continue

      for (let col = 0; col < size; col += 1) {
        const colNeedVal = state.colNeed[col]!
        if (colNeedVal <= 0 || colNeedVal > 2 || state.freeCols[col]! <= colNeedVal) continue
        const colCells = groupCells(state, 'column', col).filter((cell) => state.cand[cell])
        if (colCells.length < colNeedVal) continue
        // Column must share candidates with region or row.
        if (!colCells.some((cell) => regSet.has(cell) || rowSet.has(cell))) continue

        // Bound the union size.
        const unionCells = [...new Set([...regCells, ...rowCells, ...colCells])].sort((a, b) => a - b)
        if (unionCells.length > TRIPLE_JOINT_CELL_CAP) continue

        const sources: [Group, Group, Group] = [['region', region], ['row', row], ['column', col]]
        const move = jointPlacement(state, sources, unionCells, TRIPLE_JOINT_CAP)
        if (state.contradiction) return null
        if (move) {
          return tripleJointHint(state, move.cell, move.action, sources, regNeed, rowNeedVal, colNeedVal, move.count)
        }
      }
    }
  }
  return null
}

function tripleJointHint(
  state: CandidateState, cell: number, action: Hint['action'],
  sources: readonly [Group, Group, Group], regNeed: number, rowNeed: number, colNeed: number,
  placementCount: number,
): Hint {
  const { board } = state
  const piece = PUZZLE_PIECE[board.puzzleType]
  const [regGroup, rowGroup, colGroup] = sources
  const regName = groupName(state, regGroup)
  const rowName = groupName(state, rowGroup)
  const colName = groupName(state, colGroup)
  const demand = `The ${regName} still needs ${pieceCount(board, regNeed)}, the ${rowName} still needs ${pieceCount(board, rowNeed)}, and the ${colName} still needs ${pieceCount(board, colNeed)}`
  const reason = action === 'queen'
    ? `${demand}. Across all ${placementCount} valid ways to place their stars together (a star at a shared cell counts for every group it belongs to, none may touch), every one uses ${hintCellName(board, cell)}. So it must hold a ${piece.noun}.`
    : `${demand}. Across all ${placementCount} valid ways to place their stars together (a star at a shared cell counts for every group it belongs to, none may touch), none uses ${hintCellName(board, cell)}. So it cannot hold a ${piece.noun}.`
  const support = new Set<number>()
  for (const [kind, index] of sources) {
    for (const groupCell of groupCells(state, kind, index)) support.add(groupCell)
  }
  support.delete(cell)
  return { cell, action, rule: 'triple-joint', reason, support: [...support], sources, homes: [] }
}

/**
 * The first move the rules force, or `null` when nothing is forced (either the
 * board is complete or the rules have stalled). Player-conflict validation is
 * the caller's job.
 *
 * Mark games with the ported rules only: `PUZZLE_TYPE_HAS_HINTS` says which. The
 * rules account for each group's remaining capacity, including multi-star boards.
 * Reading the same table the UI hides its button from keeps the two aligned.
 */
export function firstHint(
  board: Board,
  queens: ReadonlySet<number> = new Set(),
  marks: ReadonlySet<number> = new Set(),
): Hint | null {
  if (!PUZZLE_TYPE_HAS_HINTS[board.puzzleType]) return null
  const state = initialState(board, queens, marks)
  const singles = huntSingles(state)
  if (singles) return singles
  const intersections = huntIntersections(state)
  if (intersections) return intersections
  return huntSubsets(state) ?? huntArrangements(state) ?? huntJointPairs(state) ?? huntTripleJoint(state)
}

/**
 * One named deduction applied during proof replay: the rule that fired, the
 * cell it acted on, and whether it placed a star or eliminated a candidate.
 * Recorded by `runRules` so a contradiction proof can present the actual
 * chain of named moves a player could follow, not a summary.
 */
export interface ProofStep {
  rule: string
  cell: number
  action: 'queen' | 'x'
  /** Human-readable reason from the hint — the named rule's evidence. */
  reason: string
}

/**
 * Apply the pure rules until they stall or the state is contradictory.
 *
 * When `trace` is provided, every rule application is recorded as a
 * `ProofStep` — the rule name, the cell acted on, the action taken, and the
 * human-readable reason. This is the evidence chain presented in contradiction
 * proofs: each step is a named deduction with its evidence, replayable by the
 * player. When `budget` is provided, each rule application decrements it; at
 * zero the loop stops (cumulative bounded work).
 */
function runRules(state: CandidateState, trace?: ProofStep[], budget?: { left: number }): void {
  while (!state.contradiction && !contradictionOf(state)) {
    if (budget && budget.left <= 0) return
    if (budget) budget.left -= 1
    const hint = huntSingles(state) ?? huntIntersections(state) ?? huntSubsets(state) ?? huntArrangements(state) ?? huntJointPairs(state) ?? huntTripleJoint(state)
    if (!hint || state.contradiction) return
    trace?.push({ rule: hint.rule, cell: hint.cell, action: hint.action, reason: hint.reason })
    if (hint.action === 'queen') placeStar(state, hint.cell)
    else eliminate(state, hint.cell)
  }
}

function describeContradiction(state: CandidateState, contradiction: Contradiction): string {
  const { board } = state
  const sources = contradiction.sources.map((group) => groupName(state, group))
  if ('arrangement' in contradiction) {
    return `No non-touching placement can meet the remaining quotas for ${sources.join(' and ')}.`
  }
  if (!contradiction.homes.length) {
    const left = contradiction.room === 0 ? 'no cells are' : contradiction.room === 1 ? 'one cell is' : `${contradiction.room} cells are`
    return `The ${sources[0]} would still need ${pieceCount(board, contradiction.need)} but ${left} left.`
  }
  const homes = contradiction.homes.map((group) => groupName(state, group))
  const subject = `The ${sources.join(' and ')}`
  return `${subject} would still need ${pieceCount(board, contradiction.need)}${sources.length === 1 ? '' : ' together'}, but all ${sources.length === 1 ? 'its' : 'their'} remaining cells lie in ${homes.join(' and ')}, which ${homes.length === 1 ? 'has' : 'have'} room for only ${pieceCount(board, contradiction.room)}.`
}

/**
 * Format the recorded proof chain as a human-readable sequence of named
 * deductions. Each step presents the rule's own reason — the evidence a player
 * can verify independently — rather than a raw rule identifier.
 */
function formatProofChain(trace: readonly ProofStep[]): string {
  if (trace.length === 0) return ''
  const steps = trace.map((step, index) => {
    // The hint's reason is already a human-readable explanation of why the
    // rule fired. Present it directly — no raw rule IDs.
    return `${index + 1}. ${step.reason}`
  })
  return steps.join(' ')
}

function trialHintFor(state: CandidateState, cell: number, action: Hint['action'],
  contradiction: Contradiction, trace: readonly ProofStep[]): Hint {
  const { board } = state
  const piece = PUZZLE_PIECE[board.puzzleType]
  const name = hintCellName(board, cell)
  const detail = describeContradiction(state, contradiction)
  const chain = formatProofChain(trace)
  const chainText = chain.length > 0 ? ` The forced moves are: ${chain}` : ''
  const reason = action === 'x'
    ? `If a ${piece.noun} were at ${name}, the named rules force a contradiction.${chainText} ${detail} So ${name} must be marked X.`
    : `If ${name} were empty, the named rules force a contradiction.${chainText} ${detail} So it must hold a ${piece.noun}.`
  const support = new Set<number>()
  for (const [kind, index] of [...contradiction.sources, ...contradiction.homes]) {
    for (const groupCell of groupCells(state, kind, index)) support.add(groupCell)
  }
  // Also include every cell referenced in the proof chain as support evidence.
  for (const step of trace) support.add(step.cell)
  support.delete(cell)
  return {
    cell, action, rule: 'trial', reason, support: [...support],
    sources: contradiction.sources, homes: contradiction.homes,
  }
}

/**
 * A hint that proves a cell's value by contradiction, using only public rules.
 *
 * Pure rules stall on many Star Battle boards. Rather than consulting the
 * verified solution, this tries BOTH assumptions for each candidate cell in
 * deterministic order (cell index ascending, star-first then dead-first):
 *
 *   1. Assume a star at the cell. If the named rules then reach a contradiction,
 *      the cell is proven dead — mark it X.
 *   2. Assume the cell is dead. If the named rules then reach a contradiction,
 *      the cell is proven to hold a star.
 *
 * The contradiction is derived exclusively by `runRules` — the same named
 * deduction rules (singles, fill, intersection, subset, arrangement, joint-pair,
 * triple-joint) that power direct hints. Every rule application is recorded as
 * a `ProofStep` and presented in the hint's reason as an explicit, replayable
 * chain of named moves. No recursive search, solution data, exact solver, or
 * correctness oracle is consulted.
 *
 * If no single assumption refutes itself under the named rules, the function
 * returns null — an honest, uncharged stall. The rules simply cannot prove
 * anything from this position; that is reported as-is, not papered over with
 * a deeper search whose result cannot be presented as a replayable proof.
 *
 * The proof is answer-independent: any valid completion of the board must
 * agree with a proven cell, because the opposite assumption was refuted by
 * the rules alone.
 */
export function trialHint(
  board: Board,
  queens: ReadonlySet<number>,
  marks: ReadonlySet<number>,
): Hint | null {
  const state = initialState(board, queens, marks)
  if (contradictionOf(state)) return null

  // Cumulative bounded work: every rule application across every candidate
  // branch draws from one shared budget. When exhausted, return null — an
  // honest, uncharged stall. The budget bounds total work across all branches
  // (both assumptions × every candidate cell) to keep hint latency interactive.
  const budget = { left: 1_000 }

  // Single-assumption refutation: try both assumptions for each candidate
  // cell. Deterministic order: cell index ascending; within a cell, star-first.
  // Each branch records the named deduction chain as evidence.
  for (let cell = 0; cell < board.cellCount; cell += 1) {
    if (!state.cand[cell]) continue
    if (budget.left <= 0) return null

    // Assumption 1: place a star. If this contradicts, the cell is dead.
    const starTrace: ProofStep[] = []
    const starBranch = cloneState(state)
    placeStar(starBranch, cell)
    runRules(starBranch, starTrace, budget)
    const starContradiction = starBranch.contradiction ?? contradictionOf(starBranch)
    if (starContradiction) {
      return trialHintFor(state, cell, 'x', starContradiction, starTrace)
    }
    if (budget.left <= 0) return null

    // Assumption 2: mark the cell dead. If this contradicts, the cell must hold a star.
    const deadTrace: ProofStep[] = []
    const deadBranch = cloneState(state)
    eliminate(deadBranch, cell)
    runRules(deadBranch, deadTrace, budget)
    const deadContradiction = deadBranch.contradiction ?? contradictionOf(deadBranch)
    if (deadContradiction) {
      return trialHintFor(state, cell, 'queen', deadContradiction, deadTrace)
    }
  }

  // No single assumption refutes itself under the named rules, or the
  // cumulative budget was exhausted. Honest stall: return null rather than
  // falling back to a recursive search whose result cannot be presented as a
  // replayable proof chain.
  return null
}
