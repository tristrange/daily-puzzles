import { useId, useRef, useState } from 'react'
import { TRIO_NAMES, trioLineSymbolCounts, TRIO_LINE_QUOTA, type TrioLineRef, type TrioValue } from '../domain/trio'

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
 * Every line button is a full ≥44×44 CSS pixel touch target, so the panel is
 * its own accessible alternative rather than a companion to small on-board
 * clues. Selecting a line highlights its cells on the board; selecting the
 * same line again, or pressing Escape, clears the inspection. Opening or
 * closing the panel writes no progress.
 */
export function TrioLineCounts({ cells, selected, onSelect, disabled = false }: TrioLineCountsProps) {
  const [open, setOpen] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  const close = (refocus: boolean) => {
    setOpen(false)
    onSelect(null)
    if (refocus) toggleRef.current?.focus({ preventScroll: true })
  }

  const toggleLine = (line: TrioLineRef) => {
    if (selected !== null && selected.kind === line.kind && selected.index === line.index) {
      onSelect(null)
    } else {
      onSelect(line)
    }
  }

  const lineName = (line: TrioLineRef) => line.kind === 'row' ? `Row ${line.index + 1}` : `Column ${line.index + 1}`

  const countState = (count: number) => count > TRIO_LINE_QUOTA ? 'over' : count === TRIO_LINE_QUOTA ? 'met' : 'open'

  const renderLineButton = (line: TrioLineRef) => {
    const counts = trioLineSymbolCounts(cells, line)
    const isSelected = selected !== null && selected.kind === line.kind && selected.index === line.index
    const name = lineName(line)
    if (counts === null) return null
    const parts = [
      { key: 'sun', label: TRIO_NAMES[1], count: counts.sun },
      { key: 'moon', label: TRIO_NAMES[2], count: counts.moon },
      { key: 'star', label: TRIO_NAMES[3], count: counts.star },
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
            <span key={p.key} className="trio-line-count-value" data-state={countState(p.count)}>
              {p.count}
            </span>
          ))}
        </span>
      </button>
    )
  }

  const selectedCounts = selected !== null ? trioLineSymbolCounts(cells, selected) : null

  return (
    <div
      className="trio-line-counts"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.preventDefault()
          close(true)
        }
      }}
    >
      <button
        ref={toggleRef}
        type="button"
        className="tool-button trio-line-counts-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        disabled={disabled}
        onClick={() => { setOpen((value) => !value); if (open) onSelect(null) }}
      >
        Line counts{selected !== null ? ` · ${lineName(selected)}` : ''}
      </button>
      <div
        id={panelId}
        role="group"
        aria-label="Row and column symbol counts"
        className="trio-line-counts-panel"
        hidden={!open}
      >
        <div className="trio-line-counts-section" role="group" aria-label="Rows">
          {Array.from({ length: 9 }, (_, index) => renderLineButton({ kind: 'row', index }))}
        </div>
        <div className="trio-line-counts-section" role="group" aria-label="Columns">
          {Array.from({ length: 9 }, (_, index) => renderLineButton({ kind: 'col', index }))}
        </div>
        {selected !== null && selectedCounts !== null && (
          <p className="trio-line-counts-detail" role="status">
            {lineName(selected)}: {TRIO_NAMES[1]} {selectedCounts.sun}/{TRIO_LINE_QUOTA}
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
