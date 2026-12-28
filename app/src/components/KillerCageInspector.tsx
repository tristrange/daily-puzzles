import { sudokuCellName, sudokuDigits } from '../domain/sudoku'
import type { KillerCageInspection } from '../domain/killerSudoku'

/**
 * Read-only cage inspection for the shared Sudoku stage's Killer boards.
 *
 * Selecting a cell inside a cage shows a compact, board-width summary of the
 * cage's remaining sum, empty-cell count and actually feasible digit
 * combinations — derived only from visible placed digits and the shared
 * row/column/box and cage rules. Notes are optional hypotheses and never
 * constrain the result; the hidden solution is never consulted.
 *
 * The summary is always visible; the full combination list and per-cell
 * candidates sit behind a native `<details>` disclosure so the readout stays
 * compact on phones. Contradictory entries are named inline rather than
 * hidden. Inspection is purely derived state: it records no history, spends
 * no hint and writes no progress.
 */
export function KillerCageInspector({ inspection }: { inspection: KillerCageInspection }) {
  const { cage, remainingSum, emptyCells, combinations, cellMasks, contradiction } = inspection
  if (contradiction) {
    return <section className="killer-cage-inspector" aria-label="Cage inspection" data-contradiction="true">
      <p className="killer-cage-inspector-summary" role="status">
        <strong>{cage.sum} cage</strong> · {contradiction}
      </p>
    </section>
  }
  if (emptyCells.length === 0) {
    return <section className="killer-cage-inspector" aria-label="Cage inspection" data-complete="true">
      <p className="killer-cage-inspector-summary"><strong>{cage.sum} cage</strong> · complete</p>
    </section>
  }
  return <section className="killer-cage-inspector" aria-label="Cage inspection">
    <details className="killer-cage-inspector-details">
      <summary className="killer-cage-inspector-summary">
        <strong>{cage.sum} cage</strong> · {remainingSum} left · {emptyCells.length} empty · {combinations.length} {combinations.length === 1 ? 'combo' : 'combos'}
      </summary>
      <div className="killer-cage-inspector-body">
        <p className="killer-cage-inspector-label" id={`${cage.sum}-combos-label`}>Feasible combinations</p>
        <div className="killer-cage-inspector-combinations" role="group" aria-labelledby={`${cage.sum}-combos-label`}>
          {combinations.map(mask => <span key={mask} className="killer-cage-inspector-combination">{sudokuDigits(mask).join(' + ')}</span>)}
        </div>
        <p className="killer-cage-inspector-label">Cell candidates</p>
        <ul className="killer-cage-inspector-cells">
          {emptyCells.map(cell => <li key={cell}>{sudokuCellName(cell)}: {sudokuDigits(cellMasks.get(cell) ?? 0).join(', ')}</li>)}
        </ul>
        <p className="killer-cage-inspector-note">From visible digits and cage totals only. Notes are not counted.</p>
      </div>
    </details>
  </section>
}
