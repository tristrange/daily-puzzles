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
 * The panel is deliberately restrained. A Row/Column segmented selector choos-
 * es which set of nine lines to show; a compact responsive grid of bare line numbers
 * (R1–R9 or C1–C9) picks one. The three symbol/count chips appear only in a
 * single status strip for the selected line — never duplicated on every
 * button — so the panel stays quiet next to the board.
 *
 * The panel is purely informational — it never edits the board, moves the
 * brush, toggles notes or touches history. Counts derive from placed symbols
 * and fixed givens only; notes are candidates and never count. "Met" means
 * exactly three of a symbol are placed and "over" means more, both read from
 * the public rule rather than the answer. Met chips gain a heavy outline and
 * over chips a dashed outline with a strikethrough count — state reads by
 * shape and typography, not colour alone.
 *
 * Every control is a full ≥44×44 CSS pixel touch target. Selecting a line
 * highlights its cells on the board; selecting the same line again, or pressing
 * Escape, clears the inspection. Opening or closing the panel writes no
 * progress. When the board becomes solved the panel reads as closed and the
 * toggle disables, so an open panel never lingers over a finished board.
 */
export function TrioLineCounts({ cells, selected, onSelect, disabled = false }: TrioLineCountsProps) {
  const [open, setOpen] = useState(false)
  // Which set of nine lines the grid shows. Follows the selection when one is
  // made from the other set, so the selected line's button is always visible.
  const [kind, setKind] = useState<'row' | 'col'>('row')
  const toggleRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  // A solved board reads as closed regardless of the stored open state, so the
  // panel never lingers over a finished puzzle. The stored state is left
  // untouched — no setState-in-effect — and the toggle is disabled anyway.
  const effectiveOpen = open && !disabled
  const effectiveSelected = disabled ? null : selected
  // The grid follows the selection's kind so the selected button is visible.
  const effectiveKind = effectiveSelected?.kind ?? kind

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

  /**
   * A compact summary of a line's worst state, shown as a small dot on the
   * line-number button: 'over' if any symbol exceeds quota, 'met' if any is
   * exactly met, otherwise nothing. This hints at which lines need attention
   * without putting three chips on every button.
   */
  const lineBadge = (line: TrioLineRef): 'over' | 'met' | null => {
    const counts = trioLineSymbolCounts(cells, line)
    if (counts === null) return null
    if (counts.sun > TRIO_LINE_QUOTA || counts.moon > TRIO_LINE_QUOTA || counts.star > TRIO_LINE_QUOTA) return 'over'
    if (counts.sun === TRIO_LINE_QUOTA || counts.moon === TRIO_LINE_QUOTA || counts.star === TRIO_LINE_QUOTA) return 'met'
    return null
  }

  const renderLineButton = (index: number) => {
    const line: TrioLineRef = { kind: effectiveKind, index }
    const isSelected = effectiveSelected !== null && effectiveSelected.kind === line.kind && effectiveSelected.index === line.index
    const name = lineName(line)
    const counts = trioLineSymbolCounts(cells, line)
    const badge = lineBadge(line)
    const countLabel = counts === null ? ''
      : `, ${counts.sun} of ${TRIO_LINE_QUOTA} suns, ${counts.moon} of ${TRIO_LINE_QUOTA} moons, ${counts.star} of ${TRIO_LINE_QUOTA} stars`
    const label = `${name}${countLabel}${isSelected ? ', selected — activate to clear' : ''}`
    return (
      <button
        key={`${line.kind}:${line.index}`}
        type="button"
        className="trio-line-count-button"
        data-state={isSelected ? 'selected' : undefined}
        data-badge={badge ?? undefined}
        aria-pressed={isSelected}
        aria-label={label}
        onClick={() => toggleLine(line)}
      >
        <span aria-hidden="true">{effectiveKind === 'row' ? 'R' : 'C'}{index + 1}</span>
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
        {/* Row/Column segmented selector: which set of nine lines to show. */}
        <div className="trio-line-counts-kind" role="group" aria-label="Line orientation">
          {(['row', 'col'] as const).map((k) => (
            <button
              key={k}
              type="button"
              className="tool-button trio-line-counts-kind-button"
              aria-pressed={effectiveKind === k}
              onClick={() => { setKind(k); if (effectiveSelected?.kind !== k) onSelect(null) }}
            >
              {k === 'row' ? 'Rows' : 'Columns'}
            </button>
          ))}
        </div>
        {/* Compact responsive grid of bare line numbers. Chips live only in the
            status strip below, never on these buttons. */}
        <div className="trio-line-counts-grid" role="group" aria-label={effectiveKind === 'row' ? 'Rows' : 'Columns'}>
          {Array.from({ length: 9 }, (_, index) => renderLineButton(index))}
        </div>
        {/* Single status strip: the three symbol/count chips for the selected
            line only. Large enough to read at a glance, absent when no line
            is selected so the panel stays quiet. */}
        {effectiveSelected !== null && selectedCounts !== null && (
          <div className="trio-line-counts-status" role="status">
            <span className="trio-line-counts-status-name">{lineName(effectiveSelected)}</span>
            <span className="trio-line-counts-status-chips">
              {([
                { symbol: 1 as const, label: TRIO_NAMES[1], count: selectedCounts.sun },
                { symbol: 2 as const, label: TRIO_NAMES[2], count: selectedCounts.moon },
                { symbol: 3 as const, label: TRIO_NAMES[3], count: selectedCounts.star },
              ]).map((p) => (
                <span
                  key={p.symbol}
                  className="trio-line-counts-status-chip"
                  data-state={countState(p.count)}
                  aria-label={`${p.count} of ${TRIO_LINE_QUOTA} ${p.label.toLowerCase()}s${p.count === TRIO_LINE_QUOTA ? ', met' : p.count > TRIO_LINE_QUOTA ? ', over' : ''}`}
                >
                  <TrioSymbol value={p.symbol} />
                  <span className="trio-line-counts-status-count" aria-hidden="true">{p.count}/{TRIO_LINE_QUOTA}</span>
                </span>
              ))}
            </span>
          </div>
        )}
      </div>
    </div>
  )
}
