import { useId, useRef, useState } from 'react'
import { TRIO_NAMES, trioLineSymbolCounts, TRIO_LINE_QUOTA, type TrioLineRef, type TrioValue } from '../domain/trio'
import { TrioSymbol } from './TrioSymbol'

interface TrioLineCountsProps {
  cells: readonly TrioValue[]
  /** The currently inspected line, or null when none is selected. */
  selected: TrioLineRef | null
  onSelect: (line: TrioLineRef | null) => void
  disabled?: boolean
}

/**
 * Tap-to-inspect line counts for Trio: pick a row or column to see how many
 * suns, moons and stars are placed against the quota of three each.
 *
 * The panel is purely informational — it never edits the board, moves the
 * brush, toggles notes or touches history. Counts derive from placed symbols
 * and fixed givens only; notes are candidates and never count. "Met" means
 * exactly three of a symbol are placed and "over" means more, both read from
 * the public rule rather than the answer.
 *
 * A legend row above the buttons names which count belongs to which symbol,
 * and the Rows and Columns groups carry visible headings, so the three numbers
 * on each button are never bare. Met chips gain a heavy outline and over chips
 * a strikethrough — state reads by shape and typography, not colour alone.
 *
 * Every line button is a full ≥44×44 CSS pixel touch target. Selecting a line
 * highlights its cells on the board; selecting the same line again, or pressing
 * Escape, clears the inspection. Opening or closing the panel writes no
 * progress. When the board becomes solved the panel reads as closed and the
 * toggle disables, so an open panel never lingers over a finished board.
 */
export function TrioLineCounts({ cells, selected, onSelect, disabled = false }: TrioLineCountsProps) {
  const [open, setOpen] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  // A solved board reads as closed regardless of the stored open state, so the
  // panel never lingers over a finished puzzle. The stored state is left
  // untouched — no setState-in-effect — and the toggle is disabled anyway.
  const effectiveOpen = open && !disabled
  // The same derivation clears any stale selection display on a solved board.
  const effectiveSelected = disabled ? null : selected

  const close = (refocus: boolean) => {
    setOpen(false)
    onSelect(null)
    if (refocus) toggleRef.current?.focus({ preventScroll: true })
  }

  const toggleLine = (line: TrioLineRef) => {
    if (effectiveSelected !== null && effectiveSelected.kind === line.kind && effectiveSelected.index === line.index) {
      onSelect(null)
    } else {
      onSelect(line)
    }
  }

  const lineName = (line: TrioLineRef) => line.kind === 'row' ? `Row ${line.index + 1}` : `Column ${line.index + 1}`

  const countState = (count: number) => count > TRIO_LINE_QUOTA ? 'over' : count === TRIO_LINE_QUOTA ? 'met' : 'open'

  const renderLineButton = (line: TrioLineRef) => {
    const counts = trioLineSymbolCounts(cells, line)
    const isSelected = effectiveSelected !== null && effectiveSelected.kind === line.kind && effectiveSelected.index === line.index
    const name = lineName(line)
    if (counts === null) return null
    const parts = [
      { key: 'sun', symbol: 1 as const, label: TRIO_NAMES[1], count: counts.sun },
      { key: 'moon', symbol: 2 as const, label: TRIO_NAMES[2], count: counts.moon },
      { key: 'star', symbol: 3 as const, label: TRIO_NAMES[3], count: counts.star },
    ]
    const label = `${name}: ${parts.map((p) => `${p.count} of ${TRIO_LINE_QUOTA} ${p.label.toLowerCase()}s`).join(', ')}${isSelected ? ', selected — activate to clear' : ''}`
    return (
      <button
        key={`${line.kind}:${line.index}`}
        type="button"
        className="trio-line-count-button"
        data-state={isSelected ? 'selected' : undefined}
        aria-pressed={isSelected}
        aria-label={label}
        onClick={() => toggleLine(line)}
      >
        <span className="trio-line-count-name" aria-hidden="true">{line.kind === 'row' ? 'R' : 'C'}{line.index + 1}</span>
        <span className="trio-line-count-values" aria-hidden="true">
          {parts.map((p) => (
            <span key={p.key} className="trio-line-count-value" data-state={countState(p.count)} data-symbol={p.key}>
              <TrioSymbol value={p.symbol} />
              <span className="trio-line-count-number">{p.count}</span>
            </span>
          ))}
        </span>
      </button>
    )
  }

  const selectedCounts = effectiveSelected !== null ? trioLineSymbolCounts(cells, effectiveSelected) : null

  return (
    <div
      className="trio-line-counts"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && effectiveOpen) {
          event.preventDefault()
          close(true)
        }
      }}
    >
      <button
        ref={toggleRef}
        type="button"
        className="tool-button trio-line-counts-toggle"
        aria-expanded={effectiveOpen}
        aria-controls={panelId}
        disabled={disabled}
        onClick={() => { setOpen((value) => !value); if (effectiveOpen) onSelect(null) }}
      >
        Line counts{effectiveSelected !== null ? ` · ${lineName(effectiveSelected)}` : ''}
      </button>
      <div
        id={panelId}
        role="group"
        aria-label="Row and column symbol counts"
        className="trio-line-counts-panel"
        hidden={!effectiveOpen}
      >
        {/* Legend: which count belongs to which symbol, visible before any
            selection so the numbers on each button are never bare. */}
        <div className="trio-line-counts-legend" aria-hidden="true">
          {([1, 2, 3] as const).map((value) => (
            <span key={value} className="trio-line-counts-legend-item">
              <TrioSymbol value={value} />
              <span>{TRIO_NAMES[value]}</span>
            </span>
          ))}
        </div>
        <div className="trio-line-counts-section" role="group" aria-label="Rows">
          <span className="trio-line-counts-heading" aria-hidden="true">Rows</span>
          <div className="trio-line-counts-grid">
            {Array.from({ length: 9 }, (_, index) => renderLineButton({ kind: 'row', index }))}
          </div>
        </div>
        <div className="trio-line-counts-section" role="group" aria-label="Columns">
          <span className="trio-line-counts-heading" aria-hidden="true">Columns</span>
          <div className="trio-line-counts-grid">
            {Array.from({ length: 9 }, (_, index) => renderLineButton({ kind: 'col', index }))}
          </div>
        </div>
        {effectiveSelected !== null && selectedCounts !== null && (
          <p className="trio-line-counts-detail" role="status">
            {lineName(effectiveSelected)}: {TRIO_NAMES[1]} {selectedCounts.sun}/{TRIO_LINE_QUOTA}
            {selectedCounts.sun === TRIO_LINE_QUOTA ? ' (met)' : selectedCounts.sun > TRIO_LINE_QUOTA ? ' (over)' : ''}
            {' · '}{TRIO_NAMES[2]} {selectedCounts.moon}/{TRIO_LINE_QUOTA}
            {selectedCounts.moon === TRIO_LINE_QUOTA ? ' (met)' : selectedCounts.moon > TRIO_LINE_QUOTA ? ' (over)' : ''}
            {' · '}{TRIO_NAMES[3]} {selectedCounts.star}/{TRIO_LINE_QUOTA}
            {selectedCounts.star === TRIO_LINE_QUOTA ? ' (met)' : selectedCounts.star > TRIO_LINE_QUOTA ? ' (over)' : ''}
          </p>
        )}
      </div>
    </div>
  )
}
