/**
 * What the board actually puts on the screen.
 *
 * Rendered to static markup rather than driven: there is no DOM test library in
 * this project and adding one to assert what a component emits would be a large
 * dependency for a small claim. What matters here is that the *puzzle* reaches
 * the player — the clues, the pieces and the per-cell words a screen reader says —
 * and every one of those is a string that either appears or does not.
 */

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TrackGrid } from './tracks'
import type { TrackConflict } from './tracksGame'
import { applyBrush, createTracksGame, CROSS, MAYBE, type TracksGame } from './tracksGame'
import { TrackPicker } from '../components/TrackPicker'
import { TracksBoard } from '../components/TracksBoard'

const GRID = new TrackGrid(3, 3, [0, 3, 0], [1, 1, 1], [0, 0, 0, 1, 0, 1, 0, 0, 0])

const NOOP = () => {}

function render(game: TracksGame): string {
  return renderToStaticMarkup(
    <TracksBoard
      grid={GRID}
      game={game}
      conflicts={[]}
      tool={1}
      onBrush={NOOP}
      onClear={NOOP}
      onUndo={NOOP}
      onRedo={NOOP}
      onRequestHint={NOOP}
      onGestureStart={NOOP}
      onPaint={NOOP}
      onGestureEnd={NOOP}
    />,
  )
}

describe('TracksBoard', () => {
  it('draws every clue, so a player can read the puzzle off the screen', () => {
    const markup = render(createTracksGame(GRID))
    // Column clues 1,1,1 above and the row clue 3 beside the middle row. The two
    // zeros either side of it are the point: an empty row still has a clue.
    for (const clue of ['>0<', '>3<', '>1<']) expect(markup).toContain(clue)
  })

  it('names the board and its counts for a screen reader', () => {
    const markup = render(createTracksGame(GRID))
    expect(markup).toContain('3 by 3 train tracks puzzle')
    expect(markup).toContain('Rows need 0, 3, 0 cells')
    expect(markup).toContain('columns need 1, 1, 1')
  })

  it('draws the placed pieces without exposing decorative artwork to screen readers', () => {
    const solved: TracksGame = { grid: GRID, pieces: [0, 0, 0, 1, 1, 1, 0, 0, 0] }
    const markup = render(solved)
    expect(markup.match(/gridcell/g)).toHaveLength(9)
    expect(markup.match(/track-piece/g)).toHaveLength(3)
    expect(markup).toContain('aria-hidden="true"')
  })

  it('names the direction of a turn', () => {
    expect(render({ grid: GRID, pieces: [5, 0, 0, 1, 0, 1, 0, 0, 0] })).toContain('a track turning south to west')
    expect(render({ grid: GRID, pieces: [3, 0, 0, 1, 0, 1, 0, 0, 0] })).toContain('a track turning north to east')
  })

  it('says what each cell holds, in words', () => {
    const markup = render(createTracksGame(GRID))
    // Cell 3 is a given; cell 4 is empty.
    expect(markup).toContain('Row 2, column 1, given a horizontal track')
    expect(markup).toContain('Row 2, column 2, empty')
    // The counts belong in the label too, or a screen-reader user has to hold the
    // whole grid in their head to use them. Cell 4 sits in row 1 (two givens
    // placed, clue 3) and column 1 (none placed, clue 1).
    expect(markup).toContain('row 2 of 3, column 0 of 1')
  })

  it('names the fault a cell has, rather than one word for every fault', () => {
    // A fully connected route that is simply over a row clue is not "not
    // connected". One sentence for all four rules names a fault the player does
    // not have and hides the one they do, which is worse than saying nothing.
    const words = (conflicts: TrackConflict[]) =>
      renderToStaticMarkup(
        <TracksBoard
          grid={GRID}
          game={createTracksGame(GRID)}
          conflicts={conflicts}
          tool={1}
          onBrush={NOOP}
          onClear={NOOP}
          onUndo={NOOP}
          onRedo={NOOP}
      onRequestHint={NOOP}
          onGestureStart={NOOP}
          onPaint={NOOP}
          onGestureEnd={NOOP}
        />,
      )

    expect(words([{ rule: 'mismatched-end', cell: 4, other: 7 }])).toContain(
      'does not meet row 3, column 2',
    )
    expect(words([{ rule: 'row-count', cell: 4, other: 1 }])).toContain(
      'row 2 already holds its full count',
    )
    expect(words([{ rule: 'col-count', cell: 4, other: 1 }])).toContain(
      'column 2 already holds its full count',
    )
    expect(words([{ rule: 'off-grid-end', cell: 4 }])).toContain('runs off the grid')
    // Several rules on one cell, rather than only the last one.
    const both = words([
      { rule: 'mismatched-end', cell: 4, other: 7 },
      { rule: 'row-count', cell: 4, other: 1 },
    ])
    expect(both).toContain('does not meet row 3, column 2')
    expect(both).toContain('row 2 already holds its full count')
  })

  it('marks a given apart from a piece the player placed', () => {
    // Nothing else says so: clicking a given does nothing, which without a
    // visible treatment reads as a broken board rather than a fixed cell.
    const markup = render({ grid: GRID, pieces: [1, 0, 0, 1, 0, 1, 0, 0, 0] })
    expect(markup).toContain('cell given')
    // Cells 3 and 5 are givens; cell 0 is the player's and must not be marked.
    expect(markup.match(/cell given/g)).toHaveLength(2)
  })

  it('draws a cross and a maybe, and tells a screen reader which is which', () => {
    // The two notes are opposites and must not read as the same cell, so they get
    // their own glyphs and their own words. Neither is a piece, and a screen
    // reader told "a horizontal track" about a crossed-out cell has been told a
    // lie that would then be counted towards the win check.
    const marked = applyBrush(applyBrush(createTracksGame(GRID), 0, CROSS), 1, MAYBE)
    const markup = render(marked)
    expect(markup).toContain('marker mark')
    expect(markup).toContain('marker maybe')
    expect(markup).toContain('undecided-track')
    expect(markup).toContain('Row 1, column 1, marked out')
    expect(markup).toContain('Row 1, column 2, a track, direction not decided')
    // Neither draws an oriented track piece, so the arms count is unchanged
    // from the givens alone.
    expect(markup.match(/track-piece/g)).toHaveLength(2)
  })

  it('offers all ten tools as exclusive radios in a single group, and marks the picked one', () => {
    // Ten entries: two notes, six tracks, an eraser, and the pencil. A picker
    // that was missing one would silently remove the only route to that state
    // once cycling is gone. The pencil is a radio like every other entry — one
    // group, one tab stop, exactly one checked.
    const markup = renderToStaticMarkup(<TrackPicker tool={4} onPick={NOOP} />)
    expect(markup).toContain('radiogroup')
    // Named, because a piece face is drawn rather than typed and carries no text:
    // a radio announced only as "radio button, 4 of 10" is a ten-way choice
    // nobody can take.
    for (const label of ['Marked out', 'Eraser', 'A horizontal track', 'A vertical track', 'Draw route']) {
      expect(markup).toContain(`aria-label="${label}"`)
    }
    expect(markup.match(/type="radio"/g)).toHaveLength(10)
    // One checked, and it is the one that was passed in.
    expect(markup.match(/checked=""/g)).toHaveLength(1)
    expect(markup).toMatch(/aria-label="A track turning east to south"[^>]*checked=""/)
    // No aria-pressed toggle anywhere — the pencil is a radio, not a button.
    expect(markup).not.toContain('aria-pressed')
  })

  it('renders the undecided note as the track stub glyph, not a bare ?', () => {
    const markup = renderToStaticMarkup(<TrackPicker tool={MAYBE} onPick={NOOP} />)
    // The picker face for the undecided brush uses the same SVG as the board.
    expect(markup).toContain('undecided-track')
    expect(markup).toContain('undecided-stubs')
    expect(markup).toContain('undecided-question')
  })

  it('checks the pencil radio when the pencil tool is selected', () => {
    const markup = renderToStaticMarkup(<TrackPicker tool="draw" onPick={NOOP} />)
    // The pencil is the tenth radio, checked when selected.
    expect(markup.match(/type="radio"/g)).toHaveLength(10)
    expect(markup.match(/checked=""/g)).toHaveLength(1)
    expect(markup).toMatch(/aria-label="Draw route"[^>]*checked=""/)
    // No brush radio is checked at the same time.
    expect(markup).not.toMatch(/aria-label="A horizontal track"[^>]*checked=""/)
  })

  it('shows exactly one checked radio when switching pencil -> brush -> pencil', () => {
    // Exclusive selection: selecting the pencil unchecks the brush, and
    // selecting a brush unchecks the pencil. Rendered output reflects whichever
    // single tool is passed in.
    const pencil = renderToStaticMarkup(<TrackPicker tool="draw" onPick={NOOP} />)
    expect(pencil).toMatch(/aria-label="Draw route"[^>]*checked=""/)
    expect(pencil.match(/checked=""/g)).toHaveLength(1)

    const cross = renderToStaticMarkup(<TrackPicker tool={CROSS} onPick={NOOP} />)
    expect(cross).toMatch(/aria-label="Marked out"[^>]*checked=""/)
    expect(cross).not.toMatch(/aria-label="Draw route"[^>]*checked=""/)
    expect(cross.match(/checked=""/g)).toHaveLength(1)

    const pencilAgain = renderToStaticMarkup(<TrackPicker tool="draw" onPick={NOOP} />)
    expect(pencilAgain).toMatch(/aria-label="Draw route"[^>]*checked=""/)
    expect(pencilAgain.match(/checked=""/g)).toHaveLength(1)
  })

  it('disables all ten radios on a solved board', () => {
    const disabled = renderToStaticMarkup(
      <TrackPicker tool={1} disabled onPick={NOOP} />,
    )
    expect(disabled.match(/disabled=""/g)).toHaveLength(10)
  })

  it('renders no Mark completed lines chooser even when line marking is available', () => {
    // The met-clue gutter buttons are the only path; the below-board chooser
    // was removed. The board still renders actionable met clues.
    const markup = renderToStaticMarkup(
      <TracksBoard
        grid={GRID}
        game={createTracksGame(GRID)}
        conflicts={[]}
        tool={1}
        onBrush={NOOP}
        onClear={NOOP}
        onUndo={NOOP}
        onRedo={NOOP}
        onRequestHint={NOOP}
        onGestureStart={NOOP}
        onPaint={NOOP}
        onGestureEnd={NOOP}
        onCrossLine={NOOP}
      />,
    )
    expect(markup).not.toContain('Mark completed lines')
    expect(markup).not.toContain('mark-lines')
    // The met-clue buttons themselves are still there.
    expect(markup).toContain('tracks-clue-action')
  })
})
