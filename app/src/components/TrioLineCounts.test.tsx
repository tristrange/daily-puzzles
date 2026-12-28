/**
 * Static markup for the Trio line-counts inspection panel.
 *
 * The project has no DOM test library, so what matters here is the strings
 * and attributes the component emits — the toggle's label, each line button's
 * accessible name with live counts, met/over states, and the panel staying
 * mounted but hidden so aria-controls always resolves. Interaction (opening,
 * selecting, deselecting, Escape, focus return) is covered in e2e tests.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TrioLineCounts } from './TrioLineCounts'
import type { TrioValue } from '../domain/trio'

const NOOP = () => {}

/** Empty board: every line shows 0/3 for all three symbols. */
const EMPTY = Array<TrioValue>(81).fill(0)

/** Row 0 has three suns (met), column 0 has four moons (over). */
function boardWith(): TrioValue[] {
  const cells = Array<TrioValue>(81).fill(0)
  cells[0] = 1; cells[1] = 1; cells[2] = 1 // Row 0: 3 suns — met
  cells[9] = 2; cells[18] = 2; cells[27] = 2; cells[36] = 2 // Column 0: 4 moons — over
  return cells
}

describe('TrioLineCounts markup', () => {
  it('labels the toggle and keeps the panel mounted but hidden', () => {
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={EMPTY} selected={null} onSelect={NOOP} />,
    )
    expect(html).toContain('Line counts')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('aria-controls="')
    expect(html).toContain('hidden=""')
    expect(html).toContain('role="group"')
    expect(html).toContain('aria-label="Row and column symbol counts"')
  })

  it('renders a visible symbol legend and Rows/Columns headings', () => {
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={EMPTY} selected={null} onSelect={NOOP} />,
    )
    // Legend names each symbol so the counts are never bare numbers.
    expect(html).toContain('trio-line-counts-legend')
    expect(html).toContain('Sun')
    expect(html).toContain('Moon')
    expect(html).toContain('Star')
    // Group headings label the two sections.
    expect(html).toContain('trio-line-counts-heading')
    expect(html).toContain('Rows')
    expect(html).toContain('Columns')
  })

  it('names every line button with its live counts', () => {
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={EMPTY} selected={null} onSelect={NOOP} />,
    )
    // All 18 line buttons are present (9 rows + 9 columns).
    expect(html).toContain('aria-label="Row 1: 0 of 3 suns, 0 of 3 moons, 0 of 3 stars"')
    expect(html).toContain('aria-label="Row 9: 0 of 3 suns, 0 of 3 moons, 0 of 3 stars"')
    expect(html).toContain('aria-label="Column 1: 0 of 3 suns, 0 of 3 moons, 0 of 3 stars"')
    expect(html).toContain('aria-label="Column 9: 0 of 3 suns, 0 of 3 moons, 0 of 3 stars"')
    // Compact visible labels.
    expect(html).toContain('R1')
    expect(html).toContain('C9')
    // Each count value carries its symbol icon for sighted users.
    expect(html).toContain('data-symbol="sun"')
    expect(html).toContain('data-symbol="moon"')
    expect(html).toContain('data-symbol="star"')
  })

  it('shows met and over states in the accessible labels and data attributes', () => {
    const cells = boardWith()
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={cells} selected={null} onSelect={NOOP} />,
    )
    // Row 1 has 3 suns — met.
    expect(html).toContain('aria-label="Row 1: 3 of 3 suns, 0 of 3 moons, 0 of 3 stars"')
    // Column 1 has 1 sun (cell 0) and 4 moons — over on moons.
    expect(html).toContain('aria-label="Column 1: 1 of 3 suns, 4 of 3 moons, 0 of 3 stars"')
    // The over state is carried by data-state, not colour alone.
    expect(html).toContain('data-state="over"')
    expect(html).toContain('data-state="met"')
  })

  it('marks the selected line with aria-pressed and shows a detail summary', () => {
    const cells = boardWith()
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={cells} selected={{ kind: 'row', index: 0 }} onSelect={NOOP} />,
    )
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('data-state="selected"')
    expect(html).toContain('Line counts · Row 1')
    expect(html).toContain('role="status"')
    // The detail line spells out the counts with met/over annotations.
    expect(html).toContain('Sun 3/3 (met)')
  })

  it('disables the toggle when the board is locked', () => {
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={EMPTY} selected={null} onSelect={NOOP} disabled />,
    )
    expect(html).toContain('disabled=""')
  })
})
