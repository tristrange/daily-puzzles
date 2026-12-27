/**
 * Route drawing for Train Tracks: infer track pieces from a drag gesture.
 *
 * The player drags through adjacent cells and the app works out which of the
 * six pieces each cell needs from the directions the gesture enters and leaves.
 * No solver and no solution data are involved — only the gesture's local
 * geometry and the pieces already on the board.
 *
 * ## Endpoint policy
 *
 * Interior cells on the path have both an incoming and an outgoing direction,
 * so the piece is fully determined: the unique piece whose two arms face those
 * directions. The two endpoint cells have only one known direction each.
 *
 * - **Start cell.** If it holds a given, the given stands and the stroke must
 *   be compatible with it (validated below). If it holds a player piece with
 *   an arm in the stroke's direction, that piece is kept and the stroke
 *   extends it. If the player piece has a *connected* neighbour arm in a
 *   different direction, the endpoint bends to preserve that existing
 *   connection when a unique piece satisfies both directions. Otherwise a
 *   provisional straight piece is placed in the direction of travel —
 *   horizontal for an east/west move, vertical for north/south. The trailing
 *   arm is a loose end the player can extend later or reshape with the picker.
 * - **End cell.** Same rule with the incoming direction.
 *
 * Provisional endpoints are deliberately simple when no contextual anchor
 * exists. The alternative — guessing a corner because a neighbour happens to
 * be there — would be an answer oracle by another name. The player sees the
 * loose end and decides what connects.
 *
 * ## Given compatibility
 *
 * A path never draws through a given whose fixed arms are incompatible with
 * the gesture directions at that cell. `pathRespectsGivens` validates every
 * given on a candidate path — at interior positions both arms must match, at
 * endpoints the one known direction must match. `extendRoutePath` runs this
 * check on the full candidate before accepting an append, so the gesture
 * stops at the boundary of an incompatible fixed clue and the last valid
 * path is kept (an existing valid preview never disappears). `applyRouteStroke`
 * runs the same check as a safety net before committing. Existing board
 * mistakes elsewhere on the board do not prevent route drawing — only givens
 * on the path itself are validated.
 *
 * ## What the stroke touches
 *
 * Givens are never overwritten. Player-placed pieces and notes on the path are
 * replaced by the inferred piece: drawing over your own work is an explicit
 * edit, and one stroke is one undo entry, so the previous state is always one
 * gesture away. Cells not on the path are untouched.
 *
 * ## Fast moves
 *
 * A quick drag can skip a cell between two pointer events. `interpolatePath`
 * fills the gap when the skip is an unambiguous straight line of exactly one
 * missing cell. Diagonal or longer skips are not guessed — the caller treats
 * them as no movement.
 */

import {
  EAST,
  NORTH,
  OPPOSITE,
  PIECE_ENDS,
  SOUTH,
  WEST,
  endsTowards,
  type TrackGrid,
} from './tracks'
import { type TracksGame } from './tracksGame'

/**
 * The compass direction from `from` to `to`, when they are orthogonally
 * adjacent, or `null` when they are not.
 */
export function directionBetween(grid: TrackGrid, from: number, to: number): number | null {
  const diff = to - from
  if (diff === -grid.width) return NORTH
  if (diff === grid.width) return SOUTH
  if (diff === 1 && from % grid.width !== grid.width - 1) return EAST
  if (diff === -1 && from % grid.width !== 0) return WEST
  return null
}

/**
 * The piece number whose two ends are exactly `a` and `b`, or `null` when no
 * single piece has that pair — which for orthogonal directions means `a` and
 * `b` are the same direction or opposites that no piece covers.
 */
export function pieceForEnds(a: number, b: number): number | null {
  if (a === b) return null
  for (let piece = 1; piece < PIECE_ENDS.length; piece += 1) {
    const ends = PIECE_ENDS[piece]
    if (ends !== undefined && ends.length === 2 && ends.includes(a) && ends.includes(b)) {
      return piece
    }
  }
  return null
}

/**
 * A provisional straight piece for an endpoint cell that has only one known
 * direction. Horizontal for east/west, vertical for north/south. The piece's
 * second arm is a loose end — visible, editable, and not a guess about what
 * should connect there.
 */
export function provisionalPiece(direction: number): number {
  return direction === EAST || direction === WEST ? 1 : 2
}

/**
 * Fill a fast pointer jump with the cells it skipped, when the skip is
 * unambiguous: a straight orthogonal line with exactly one cell in between.
 * Returns the cells to append after `from` (including `to`), or an empty
 * array when the jump is diagonal, longer, or otherwise ambiguous — in which
 * case the caller ignores the movement rather than guessing a turn.
 */
export function interpolatePath(grid: TrackGrid, from: number, to: number): number[] {
  const direct = directionBetween(grid, from, to)
  if (direct !== null) return [to]
  const a = grid.coords(from)
  const b = grid.coords(to)
  const rowDiff = b.row - a.row
  const colDiff = b.col - a.col
  if (rowDiff === 0 && Math.abs(colDiff) === 2) {
    return [grid.index(a.row, (a.col + b.col) / 2), to]
  }
  if (colDiff === 0 && Math.abs(rowDiff) === 2) {
    return [grid.index((a.row + b.row) / 2, a.col), to]
  }
  return []
}

/**
 * Directions in which the piece at `cell` has a *connected* neighbour: the
 * neighbour exists, holds a track piece, and reciprocally reaches back.
 * Used to preserve existing connections when an endpoint bends.
 */
function connectedArmDirections(game: TracksGame, cell: number): number[] {
  const { grid } = game
  const piece = game.pieces[cell] ?? 0
  if (piece < 1 || piece >= PIECE_ENDS.length) return []
  const result: number[] = []
  for (const dir of [NORTH, EAST, SOUTH, WEST]) {
    if (!endsTowards(piece, dir)) continue
    const neighbour = grid.neighbour(cell, dir)
    if (neighbour === null) continue
    const back = (dir + OPPOSITE) % 4
    const neighbourPiece = game.pieces[neighbour] ?? 0
    if (neighbourPiece >= 1 && neighbourPiece < PIECE_ENDS.length && endsTowards(neighbourPiece, back)) {
      result.push(dir)
    }
  }
  return result
}

/**
 * What a route stroke does to one cell on the path.
 *
 * `inArm` is the direction from this cell back toward the previous cell on the
 * path (`null` for the start cell). `outArm` is the direction from this cell
 * toward the next cell (`null` for the end cell). At least one is non-null.
 *
 * Returns `null` when the cell is a given whose fixed arms are incompatible
 * with the gesture directions — the caller treats this as rejecting the
 * stroke.
 */
function pieceAtCell(
  game: TracksGame,
  cell: number,
  inArm: number | null,
  outArm: number | null,
): number | null {
  const { grid } = game
  const given = grid.pieceAt(cell)
  if (given !== 0) {
    // A given's arms are fixed. The gesture must be compatible: every arm the
    // path needs (inArm and/or outArm) must be present on the given, and the
    // given must not have an arm the path doesn't use (which would leave a
    // mismatched adjacency against the route).
    const needed = [inArm, outArm].filter((d): d is number => d !== null)
    for (const dir of needed) {
      if (!endsTowards(given, dir)) return null
    }
    // The given must not have an extra arm pointing along the path that the
    // gesture doesn't use — that would create a mismatched-end against the
    // route. Arms pointing off-path are the given's own business (they may be
    // unfinished ends the player is extending toward).
    return given
  }

  // Both arms known: the interior case, fully determined by the gesture.
  if (inArm !== null && outArm !== null) {
    return pieceForEnds(inArm, outArm) ?? (game.pieces[cell] ?? 0)
  }

  // One arm known: an endpoint. Keep an existing player piece that already
  // reaches in the needed direction — that is what "extend known track" means.
  const needed = inArm ?? outArm
  if (needed === null) return game.pieces[cell] ?? 0
  const current = game.pieces[cell] ?? 0
  if (current >= 1 && current < PIECE_ENDS.length) {
    const ends = PIECE_ENDS[current]
    if (ends !== undefined && ends.includes(needed)) return current

    // The existing piece doesn't reach in the stroke direction. Before
    // replacing it, check whether it has a *connected* neighbour arm in
    // another direction. If exactly one such connection exists and a unique
    // piece satisfies both that direction and the stroke direction, bend to
    // preserve the existing connection rather than silently breaking it.
    const connected = connectedArmDirections(game, cell)
    if (connected.length === 1) {
      const preserveDir = connected[0]
      if (preserveDir !== undefined && preserveDir !== needed) {
        const bent = pieceForEnds(preserveDir, needed)
        if (bent !== null) return bent
      }
    }
  }
  return provisionalPiece(needed)
}

/**
 * Whether every given on `path` has arms compatible with the gesture
 * directions at its position. A given at an interior position needs both its
 * inArm and outArm; at an endpoint it needs the one known direction. Returns
 * false if any given is incompatible, so the caller can reject the stroke
 * atomically rather than drawing through a fixed clue.
 */
function pathRespectsGivens(game: TracksGame, path: readonly number[]): boolean {
  const { grid } = game
  for (let i = 0; i < path.length; i += 1) {
    const cell = path[i]
    if (cell === undefined) continue
    const given = grid.pieceAt(cell)
    if (given === 0) continue

    const prev = i > 0 ? path[i - 1] : undefined
    const nextCell = i < path.length - 1 ? path[i + 1] : undefined
    const inArm = prev !== undefined ? directionBetween(grid, cell, prev) : null
    const outArm = nextCell !== undefined ? directionBetween(grid, cell, nextCell) : null

    // Non-adjacent steps are skipped by the caller; treat them as incompatible
    // here so a malformed path is rejected rather than partially applied.
    if (prev !== undefined && inArm === null) return false
    if (nextCell !== undefined && outArm === null) return false

    if (inArm !== null && !endsTowards(given, inArm)) return false
    if (outArm !== null && !endsTowards(given, outArm)) return false
  }
  return true
}

/**
 * The board state after drawing a route along `path`.
 *
 * `path` is the ordered sequence of cells the pointer visited, oldest first.
 * Consecutive cells must be orthogonally adjacent — the caller interpolates
 * fast moves with `interpolatePath` before calling this. A path of one cell
 * is a tap, not a drag, and changes nothing: route drawing needs a direction,
 * and a single cell has none.
 *
 * The stroke is validated atomically against givens: if any given on the path
 * has fixed arms incompatible with the gesture directions at that cell, the
 * original game is returned unchanged. Existing board mistakes elsewhere do
 * not prevent route drawing.
 *
 * Returns the same object when nothing would change, so the view records no
 * history entry for a no-op stroke.
 */
export function applyRouteStroke(game: TracksGame, path: readonly number[]): TracksGame {
  if (path.length < 2) return game
  if (!pathRespectsGivens(game, path)) return game

  const next = [...game.pieces]
  let changed = false

  for (let i = 0; i < path.length; i += 1) {
    const cell = path[i]
    if (cell === undefined) continue
    const prev = i > 0 ? path[i - 1] : undefined
    const nextCell = i < path.length - 1 ? path[i + 1] : undefined

    const inArm = prev !== undefined ? directionBetween(game.grid, cell, prev) : null
    const outArm = nextCell !== undefined ? directionBetween(game.grid, cell, nextCell) : null

    // A non-adjacent step in the path means the caller passed an
    // un-interpolated jump. Skip the cell rather than guess a direction.
    if (prev !== undefined && inArm === null) continue
    if (nextCell !== undefined && outArm === null) continue

    const piece = pieceAtCell(game, cell, inArm, outArm)
    if (piece === null) return game // given incompatibility; reject atomically
    if (piece !== (next[cell] ?? 0)) {
      next[cell] = piece
      changed = true
    }
  }

  if (!changed) return game
  return { grid: game.grid, pieces: next }
}

/**
 * Update the in-progress stroke path when the pointer moves to `cell`.
 *
 * Returns the new path. The rules:
 *
 * - Moving back to the previous cell retracts the last cell — drawing in
 *   reverse erases just this stroke's most recent segment.
 * - Moving to a cell already in the path (but not the previous one) would
 *   cross the stroke over itself; the move is ignored.
 * - Moving to an adjacent new cell extends the path, but only when the full
 *   candidate path respects every given on it. This single check catches
 *   entering a new given with an incompatible approach, exiting a previous
 *   given (which becomes interior) in an incompatible direction, and
 *   traversing a given inside an interpolated skip. When the candidate is
 *   invalid the last valid path is kept, so an existing valid preview never
 *   disappears.
 * - Moving to a non-adjacent cell tries `interpolatePath`; an ambiguous jump
 *   leaves the path unchanged.
 */
export function extendRoutePath(
  game: TracksGame,
  path: readonly number[],
  cell: number,
): readonly number[] {
  const { grid } = game
  const last = path[path.length - 1]
  if (last === undefined || cell === last) return path

  // Backtrack: the pointer returned to the cell before the current end.
  const previous = path[path.length - 2]
  if (cell === previous) return path.slice(0, -1)

  // Already on the path somewhere else: a self-crossing, which a single
  // unbranched route cannot represent. Ignore the move.
  if (path.includes(cell)) return path

  const steps = interpolatePath(grid, last, cell)
  if (steps.length === 0) return path
  // An interpolated cell that is already on the path would also self-cross.
  if (steps.some((step) => path.includes(step))) return path

  const candidate = [...path, ...steps]

  // Validate the full candidate against every given on it. This replaces the
  // old per-new-cell loop, which only checked entering newly added givens and
  // missed exiting a previous given or traversing one inside an interpolated
  // skip — cases that `applyRouteStroke` would then reject atomically,
  // making a valid preview vanish mid-gesture.
  if (!pathRespectsGivens(game, candidate)) return path

  return candidate
}
