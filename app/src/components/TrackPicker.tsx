/**
 * The strip of things a click can put in a cell.
 *
 * It replaced a click that cycled through seven states, which was honest to the
 * model — the piece *is* the orientation, so there is no separate rotate step —
 * and unusable in practice, because laying twenty pieces one that meant several
 * clicks each is most of the work of solving a board that has already been solved
 * in your head. A picker turns "advance one step" into "put this one", which is
 * the same gesture either way and arrives at the same cell.
 *
 * Above the board in one or two rows.
 *
 * Real radio inputs rather than buttons with `aria-pressed`. A single-select set
 * that is not a radio group is a set the screen reader will not announce as one,
 * and that gives every entry its own tab stop where the group is meant to be one.
 * The inputs are visually hidden and the face beside each is the button, which is
 * the standard pairing and needs no script for its keyboard behaviour.
 */

import { ToolPicker } from './ToolPicker'
import { TRACK_BRUSHES, TRACK_CELL_NAME, type TrackBrush } from '../domain/tracksGame'
import { EraseIcon } from './EraseIcon'
import { TrackPiece } from './TrackPiece'

/** What the picker draws for each entry, in `TRACK_BRUSHES` order. */
function face(brush: TrackBrush): { glyph: string; label: string } {
  if (brush === 0) return { glyph: '', label: 'eraser' }
  if (brush > 6) return { glyph: brush === 7 ? '×' : '?', label: TRACK_CELL_NAME[brush] ?? '' }
  return { glyph: '', label: TRACK_CELL_NAME[brush] ?? '' }
}

const title = (label: string): string => label[0]?.toUpperCase() + label.slice(1)

export function TrackPicker({
  brush,
  disabled = false,
  onPick,
}: {
  brush: TrackBrush
  disabled?: boolean
  onPick: (brush: TrackBrush) => void
}) {
  return (
    <ToolPicker className="track-picker" label="What to put in a cell"
      tools={TRACK_BRUSHES} selected={brush} disabled={disabled} onPick={onPick}
      name={entry => title(face(entry).label)}>
      {entry => {
        const { glyph } = face(entry)
        return entry === 0 ? <EraseIcon /> : glyph !== '' ? <span className="track-pick-glyph">{glyph}</span> : <TrackPiece piece={entry} />
      }}
    </ToolPicker>
  )
}
