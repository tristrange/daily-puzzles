/**
 * Region boundary geometry for the marks board: for every cell, which of its
 * four edges separate it from a different region or from the outside of the
 * board.
 *
 * The region fills already guarantee that touching regions get distinguishable
 * colours (`lib/colours.ts`), but colour is the only thing marking a boundary
 * today. The opt-in region-outlines customization draws a contrasting line on
 * every edge flagged here, so a player who cannot tell two fills apart can
 * still see where one region ends and the next begins — the distinction stops
 * depending on colour alone.
 *
 * Both sides of an internal boundary are flagged (the lower cell's top edge and
 * the upper cell's bottom edge, say), because each cell draws its own edges in
 * an ink chosen against its own fill: a line that contrasts with one region's
 * colour cannot be guaranteed to contrast with its neighbour's. Drawing both
 * sides also closes every region into a complete outlined shape, outer board
 * edge included.
 *
 * Pure and derived only from the board, so it is computed once per board and
 * never changes during play.
 */

import type { Board } from '../domain/board'

export interface RegionEdges {
  readonly top: boolean
  readonly right: boolean
  readonly bottom: boolean
  readonly left: boolean
}

/** Per cell, in cell-index order, the edges that border another region or the outside. */
export function regionBoundaryEdges(board: Board): RegionEdges[] {
  const edges: RegionEdges[] = []
  for (let cell = 0; cell < board.cellCount; cell += 1) {
    const { row, col } = board.coords(cell)
    const region = board.regionAt(cell)
    edges.push({
      top: row === 0 || board.regionAt(board.index(row - 1, col)) !== region,
      right: col === board.size - 1 || board.regionAt(board.index(row, col + 1)) !== region,
      bottom: row === board.size - 1 || board.regionAt(board.index(row + 1, col)) !== region,
      left: col === 0 || board.regionAt(board.index(row, col - 1)) !== region,
    })
  }
  return edges
}
