/**
 * Static markup for the mark-lines chooser and its board integration.
 *
 * The project has no DOM test library, so what matters here is the strings
 * and attributes the control emits — the toggle's eligible count, each
 * option's accessible name, and the panel staying mounted but hidden so
 * aria-controls always resolves. Interaction (opening, selecting, Escape,
 * focus return, clue-focused undo) is covered in e2e/clue-actions.spec.ts.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TrackGrid } from '../domain/tracks'
import { createTracksGame } from '../domain/tracksGame'
import { TracksBoard } from './TracksBoard'
import { MarkLinesControl, type MarkLineOption } from './MarkLinesControl'

const NOOP = () => {}

const OPTIONS: MarkLineOption<string>[] = [
  { key: 'row:0', value: 'row:0', text: 'Row 1 · 0/0', label: 'Row 1, 0 of 0 tracks, mark remaining empty cells as no track' },
  { key: 'col:2', value: 'col:2', text: 'Column 3 · 1/1', label: 'Column 3, 1 of 1 tracks, mark remaining empty cells as no track' },
]

describe('MarkLinesControl markup', () => {
  it('labels the toggle with the eligible count and names every option', () => {
    const html = renderToStaticMarkup(<MarkLinesControl options={OPTIONS} onSelect={NOOP} groupLabel="Completed lines" />)
    expect(html).toContain('Mark completed lines (2)')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('aria-label="Row 1, 0 of 0 tracks, mark remaining empty cells as no track"')
    expect(html).toContain('aria-label="Column 3, 1 of 1 tracks, mark remaining empty cells as no track"')
    expect(html).toContain('Row 1 · 0/0')
    expect(html).toContain('Column 3 · 1/1')
  })

  it('keeps the panel mounted but hidden so aria-controls always resolves', () => {
    const html = renderToStaticMarkup(<MarkLinesControl options={OPTIONS} onSelect={NOOP} groupLabel="Completed lines" />)
    expect(html).toContain('aria-controls="')
    expect(html).toContain('hidden=""')
    expect(html).toContain('role="group"')
    expect(html).toContain('aria-label="Completed lines"')
  })

  it('shows an honest empty state when no line is eligible', () => {
    const html = renderToStaticMarkup(<MarkLinesControl options={[]} onSelect={NOOP} groupLabel="Completed lines" />)
    expect(html).toContain('Mark completed lines')
    expect(html).not.toContain('Mark completed lines (')
    expect(html).toContain('No completed lines with cells left to mark.')
  })
})

describe('TracksBoard mark-lines integration', () => {
  // Rows 1 and 3 want no track (genuinely met with empty cells left) and
  // columns 1 and 3 are met by their givens, so a fresh board offers four lines.
  const GRID = new TrackGrid(3, 3, [0, 3, 0], [1, 1, 1], [0, 0, 0, 1, 0, 1, 0, 0, 0])
  const renderBoard = (withAction: boolean) => renderToStaticMarkup(
    <TracksBoard
      grid={GRID}
      game={createTracksGame(GRID)}
      conflicts={[]}
      brush={1}
      onBrush={NOOP}
      onClear={NOOP}
      onUndo={NOOP}
      onRedo={NOOP}
      onRequestHint={NOOP}
      onGestureStart={NOOP}
      onPaint={NOOP}
      onGestureEnd={NOOP}
      {...(withAction ? { onCrossLine: NOOP } : {})}
    />,
  )

  it('renders the chooser with exactly the eligible lines when marking is available', () => {
    const html = renderBoard(true)
    expect(html).toContain('Mark completed lines (4)')
    expect(html).toContain('aria-label="Row 1, 0 of 0 tracks, mark remaining empty cells as no track"')
    expect(html).toContain('aria-label="Row 3, 0 of 0 tracks, mark remaining empty cells as no track"')
    expect(html).toContain('aria-label="Column 1, 1 of 1 tracks, mark remaining empty cells as no track"')
    expect(html).toContain('aria-label="Column 3, 1 of 1 tracks, mark remaining empty cells as no track"')
    // The under-quota row and column are not offered. (Cell labels also start
    // with "Row N," so the negative assertions use the option-label shape.)
    expect(html).not.toContain('Row 2, 2 of 3 tracks, mark remaining empty cells')
    expect(html).not.toContain('Column 2, 0 of 1 tracks, mark remaining empty cells')
  })

  it('renders no chooser where line marking is absent, as in lessons', () => {
    expect(renderBoard(false)).not.toContain('Mark completed lines')
  })
})

describe('MarkLinesControl swatch', () => {
  it('renders a colour swatch before the text when the option carries one', () => {
    const options: MarkLineOption<string>[] = [
      { key: 'region:0', value: 'region:0', text: 'Region 1 · 2/2', label: 'Region 1, 2 of 2 stars, mark remaining empty cells', swatch: '#e76f51' },
      { key: 'row:0', value: 'row:0', text: 'Row 1 · 2/2', label: 'Row 1, 2 of 2 stars, mark remaining empty cells' },
    ]
    const html = renderToStaticMarkup(<MarkLinesControl options={options} onSelect={NOOP} groupLabel="Groups" />)
    // The region option carries a swatch; the row option does not.
    expect(html).toContain('mark-line-swatch')
    expect(html).toContain('background-color:#e76f51')
    // Exactly one swatch (the region option), not two.
    expect(html.match(/mark-line-swatch/g)).toHaveLength(1)
  })

  it('renders no swatch when no option carries one, as for Tracks and Tents', () => {
    const html = renderToStaticMarkup(<MarkLinesControl options={OPTIONS} onSelect={NOOP} groupLabel="Lines" />)
    expect(html).not.toContain('mark-line-swatch')
  })
})
