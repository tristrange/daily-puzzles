/**
 * Static markup for the shared mark-lines chooser.
 *
 * The project has no DOM test library, so what matters here is the strings
 * and attributes the control emits — the toggle's eligible count, each
 * option's accessible name, and the panel staying mounted but hidden so
 * aria-controls always resolves. These markup tests are shared: the component
 * is retained for the Star Battle region chooser, and they must not be deleted
 * when a game stops rendering it.
 *
 * Tracks and Tents no longer render this control — their met-clue gutter
 * buttons are the only path — so the old TracksBoard integration tests were
 * removed with the behavior they asserted; the negative assertion (no chooser
 * rendered) lives in src/domain/tracksBoard.test.tsx and the e2e clue-action
 * specs. When the Star Battle region chooser lands, its interaction coverage
 * (opening, selecting, Escape, focus return, clue-focused undo) belongs with
 * that work, not here.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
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

describe('MarkLinesControl swatch', () => {
  it('renders a colour swatch before the text when the option carries one', () => {
    const options: MarkLineOption<string>[] = [
      { key: 'region:0', value: 'region:0', text: 'Region 1 · R1C1 · 2/2', label: 'Region 1 · R1C1, 2 of 2 stars, mark remaining empty cells', swatch: '#e76f51' },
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
