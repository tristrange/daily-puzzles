/**
 * The strip of things a click can put in a cell, plus the pencil for drawing
 * routes — ten exclusive radio entries in a single group.
 *
 * It replaced a click that cycled through seven states, which was honest to the
 * model — the piece *is* the orientation, so there is no separate rotate step —
 * and unusable in practice, because laying twenty pieces one that meant several
 * clicks each is most of the work of solving a board that has already been solved
 * in your head. A picker turns "advance one step" into "put this one", which is
 * the same gesture either way and arrives at the same cell.
 *
 * The pencil is the tenth radio in the same group, not a separate toggle. It is
 * one of the ten things you can pick, and exactly one is active at a time: picking
 * the pencil unselects the brush, and picking a brush unselects the pencil. A tap
 * with the pencil places the omnidirectional ? (MAYBE); a drag traces a route.
 * Both behaviours derive from the single selected tool — there is no independent
 * draw-mode flag that could leave the pencil and a brush highlighted together.
 *
 * Real radio inputs rather than buttons with `aria-pressed`. A single-select set
 * that is not a radio group is a set the screen reader will not announce as one,
 * and that gives every entry its own tab stop where the group is meant to be one.
 * The inputs are visually hidden and the face beside each is the button, which is
 * the standard pairing and needs no script for its keyboard behaviour. Arrow keys
 * move within the group; the group is one tab stop.
 */

import { ToolPicker } from './ToolPicker'
import {
  MAYBE,
  TRACK_CELL_NAME,
  TRACK_TOOLS,
  type TrackTool,
} from '../domain/tracksGame'
import { EraseIcon } from './EraseIcon'
import { PencilIcon } from './PencilIcon'
import { TrackPiece, UndecidedTrackPiece } from './TrackPiece'

/** What the picker draws for each entry, in `TRACK_TOOLS` order. */
function face(tool: TrackTool): { glyph: string; label: string } {
  if (tool === 'draw') return { glyph: '', label: 'Draw route' }
  if (tool === 0) return { glyph: '', label: 'eraser' }
  if (tool > 6) return { glyph: tool === 7 ? '×' : '', label: TRACK_CELL_NAME[tool] ?? '' }
  return { glyph: '', label: TRACK_CELL_NAME[tool] ?? '' }
}

const title = (label: string): string => label[0]?.toUpperCase() + label.slice(1)

export function TrackPicker({
  tool,
  disabled = false,
  onPick,
}: {
  tool: TrackTool
  disabled?: boolean
  onPick: (tool: TrackTool) => void
}) {
  return (
    <ToolPicker className="track-picker" label="What to put in a cell"
      tools={TRACK_TOOLS} selected={tool} disabled={disabled} onPick={onPick}
      name={entry => title(face(entry).label)}>
      {entry => {
        if (entry === 'draw') return <PencilIcon />
        const { glyph } = face(entry)
        if (entry === 0) return <EraseIcon />
        if (entry === MAYBE) return <UndecidedTrackPiece className="undecided-track pick" />
        return glyph !== '' ? <span className="track-pick-glyph">{glyph}</span> : <TrackPiece piece={entry} />
      }}
    </ToolPicker>
  )
}
