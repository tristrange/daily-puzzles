/**
 * The strip of things a click can put in a cell, plus the Draw route toggle.
 *
 * It replaced a click that cycled through seven states, which was honest to the
 * model — the piece *is* the orientation, so there is no separate rotate step —
 * and unusable in practice, because laying twenty pieces one that meant several
 * clicks each is most of the work of solving a board that has already been solved
 * in your head. A picker turns "advance one step" into "put this one", which is
 * the same gesture either way and arrives at the same cell.
 *
 * Above the board in one or two rows. The Draw route toggle occupies the tenth
 * slot of the same grid: it is a mode, not a brush, so it is a separate
 * `aria-pressed` button rendered through `ToolPicker`'s opt-in `adjacent` slot
 * rather than a tenth radio — a radio would imply it is one of the things a
 * click puts in a cell, which it is not. Visually it is identical to the brush
 * faces: same size, same square face, same checked styling when active.
 *
 * Real radio inputs rather than buttons with `aria-pressed` for the brushes. A
 * single-select set that is not a radio group is a set the screen reader will
 * not announce as one, and that gives every entry its own tab stop where the
 * group is meant to be one. The inputs are visually hidden and the face beside
 * each is the button, which is the standard pairing and needs no script for its
 * keyboard behaviour.
 */

import { ToolPicker } from './ToolPicker'
import { MAYBE, TRACK_BRUSHES, TRACK_CELL_NAME, type TrackBrush } from '../domain/tracksGame'
import { EraseIcon } from './EraseIcon'
import { PencilIcon } from './PencilIcon'
import { TrackPiece, UndecidedTrackPiece } from './TrackPiece'

/** What the picker draws for each entry, in `TRACK_BRUSHES` order. */
function face(brush: TrackBrush): { glyph: string; label: string } {
  if (brush === 0) return { glyph: '', label: 'eraser' }
  if (brush > 6) return { glyph: brush === 7 ? '×' : '', label: TRACK_CELL_NAME[brush] ?? '' }
  return { glyph: '', label: TRACK_CELL_NAME[brush] ?? '' }
}

const title = (label: string): string => label[0]?.toUpperCase() + label.slice(1)

export function TrackPicker({
  brush,
  drawMode = false,
  disabled = false,
  onPick,
  onToggleDraw,
}: {
  brush: TrackBrush
  drawMode?: boolean
  disabled?: boolean
  onPick: (brush: TrackBrush) => void
  onToggleDraw?: () => void
}) {
  const drawToggle = onToggleDraw === undefined ? undefined : (
    <button
      type="button"
      className="tool-option draw-mode-toggle"
      aria-pressed={drawMode}
      aria-label="Draw route"
      title="Draw route"
      disabled={disabled}
      onClick={onToggleDraw}
    >
      <span className="tool-face"><PencilIcon /></span>
    </button>
  )
  return (
    <ToolPicker className="track-picker" label="What to put in a cell"
      tools={TRACK_BRUSHES} selected={brush} disabled={disabled} onPick={onPick}
      name={entry => title(face(entry).label)} adjacent={drawToggle}>
      {entry => {
        const { glyph } = face(entry)
        if (entry === 0) return <EraseIcon />
        if (entry === MAYBE) return <UndecidedTrackPiece className="undecided-track pick" />
        return glyph !== '' ? <span className="track-pick-glyph">{glyph}</span> : <TrackPiece piece={entry} />
      }}
    </ToolPicker>
  )
}
