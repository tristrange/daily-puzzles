/**
 * Static markup for the Trio line-counts inspection panel.
 *
 * The project has no DOM test library, so what matters here is the strings
 * and attributes the component emits — the toggle's label, the Row/Column
 * segmented selector, the 3×3 grid of bare line-number buttons with their
 * accessible names and met/over badges, the single status strip with chips
 * for the selected line only, and the panel staying mounted but hidden so
 * aria-controls always resolves. Interaction (opening, selecting, deselecting,
 * Escape, focus return) is covered in e2e tests.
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

  it('renders a Row/Column segmented selector with aria-pressed', () => {
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={EMPTY} selected={null} onSelect={NOOP} />,
    )
    expect(html).toContain('trio-line-counts-kind')
    expect(html).toContain('aria-label="Line orientation"')
    expect(html).toContain('>Rows</button>')
    expect(html).toContain('>Columns</button>')
    // Rows is the default orientation.
    expect(html).toContain('aria-pressed="true">Rows')
    expect(html).toContain('aria-pressed="false">Columns')
  })

  it('renders a 3×3 grid of bare line-number buttons, not chips', () => {
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={EMPTY} selected={null} onSelect={NOOP} />,
    )
    // Exactly 9 line buttons in the default Rows orientation.
    const buttonCount = (html.match(/trio-line-count-button/g) ?? []).length
    expect(buttonCount).toBe(9)
    // Buttons show bare numbers (R1–R9), no count chips inside them.
    expect(html).toContain('>R1</span>')
    expect(html).toContain('>R9</span>')
    expect(html).not.toContain('trio-line-count-value')
    expect(html).not.toContain('trio-line-counts-status-chip')
  })

  it('names every line button with its live counts in the accessible label', () => {
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={EMPTY} selected={null} onSelect={NOOP} />,
    )
    expect(html).toContain('aria-label="Row 1, 0 of 3 suns, 0 of 3 moons, 0 of 3 stars"')
    expect(html).toContain('aria-label="Row 9, 0 of 3 suns, 0 of 3 moons, 0 of 3 stars"')
  })

  it('shows met and over as badge dots on line buttons, not colour alone', () => {
    const cells = boardWith()
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={cells} selected={null} onSelect={NOOP} />,
    )
    // Row 1 has 3 suns — met badge (filled dot via CSS ::after).
    expect(html).toContain('data-badge="met"')
    // The accessible label still carries the full counts.
    expect(html).toContain('aria-label="Row 1, 3 of 3 suns, 0 of 3 moons, 0 of 3 stars"')
  })

  it('shows the status strip with three chips only for the selected line', () => {
    const cells = boardWith()
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={cells} selected={{ kind: 'row', index: 0 }} onSelect={NOOP} />,
    )
    // The selected button is marked.
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('data-state="selected"')
    expect(html).toContain('Line counts · Row 1')
    // The status strip appears with the line name and three chips.
    expect(html).toContain('trio-line-counts-status')
    expect(html).toContain('role="status"')
    expect(html).toContain('trio-line-counts-status-name">Row 1')
    // Exactly three chips, each with its symbol icon and count.
    const chipCount = (html.match(/trio-line-counts-status-chip"/g) ?? []).length
    expect(chipCount).toBe(3)
    // Met chip carries its state and accessible label.
    expect(html).toContain('data-state="met"')
    expect(html).toContain('aria-label="3 of 3 suns, met"')
    // Count text is visible.
    expect(html).toContain('3/3')
    expect(html).toContain('0/3')
  })

  it('shows no status strip when no line is selected', () => {
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={EMPTY} selected={null} onSelect={NOOP} />,
    )
    expect(html).not.toContain('trio-line-counts-status')
  })

  it('switches the grid to Columns when a column is selected', () => {
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={EMPTY} selected={{ kind: 'col', index: 0 }} onSelect={NOOP} />,
    )
    // The grid follows the selection's kind.
    expect(html).toContain('aria-label="Columns"')
    expect(html).toContain('>C1</span>')
    expect(html).toContain('aria-pressed="true">Columns')
  })

  it('disables the toggle when the board is locked', () => {
    const html = renderToStaticMarkup(
      <TrioLineCounts cells={EMPTY} selected={null} onSelect={NOOP} disabled />,
    )
    expect(html).toContain('disabled=""')
    // A solved board reads as closed even if state says open.
    expect(html).toContain('aria-expanded="false"')
  })
})
