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
 *   be compatible with it. If it holds a player piece with an arm in the
 *   stroke's direction, that piece is kept and the stroke extends it.
 *   Otherwise a provisional straight piece is placed in the direction of
 *   travel — horizontal for an east/west move, vertical for north/south. The
 *   trailing arm is a loose end the player can extend later or reshape with
 *   the picker.
 * - **End cell.** Same rule with the incoming direction: keep a compatible
 *   given or player piece, else place a provisional straight piece.
 *
 * Provisional endpoints are deliberately simple. The alternative — guessing a
 * corner because a neighbour happens to be there — would be an answer oracle
 * by another name. The player sees the loose end and decides what connects.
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
  PIECE_ENDS,
  SOUTH,
  WEST,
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
 * What a route stroke does to one cell on the path.
 *
 * `inArm` is the direction from this cell back toward the previous cell on the
 * path (`null` for the start cell). `outArm` is the direction from this cell
 * toward the next cell (`null` for the end cell). At least one is non-null.
 */
function pieceAtCell(
  game: TracksGame,
  cell: number,
  inArm: number | null,
  outArm: number | null,
): number {
  const { grid } = game
  const given = grid.pieceAt(cell)
  if (given !== 0) return given

  // Both arms known: the interior case, fully determined by the gesture.
  if (inArm !== null && outArm !== null) {
    return pieceForEnds(inArm, outArm) ?? (game.pieces[cell] ?? 0)
  }

  // One arm known: an endpoint. Keep an existing player piece that already
  // reaches in the needed direction — that is what "extend known track" means.
  // Otherwise place a provisional straight piece.
  const needed = inArm ?? outArm
  if (needed === null) return game.pieces[cell] ?? 0
  const current = game.pieces[cell] ?? 0
  if (current >= 1 && current < PIECE_ENDS.length) {
    const ends = PIECE_ENDS[current]
    if (ends !== undefined && ends.includes(needed)) return current
  }
  return provisionalPiece(needed)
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
 * Returns the same object when nothing would change, so the view records no
 * history entry for a no-op stroke.
 */
export function applyRouteStroke(game: TracksGame, path: readonly number[]): TracksGame {
  if (path.length < 2) return game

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
 * - Moving to an adjacent new cell extends the path.
 * - Moving to a non-adjacent cell tries `interpolatePath`; an ambiguous jump
 *   leaves the path unchanged.
 */
export function extendRoutePath(
  grid: TrackGrid,
  path: readonly number[],
  cell: number,
): readonly number[] {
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
  return [...path, ...steps]
}
