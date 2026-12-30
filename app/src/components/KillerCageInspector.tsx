import { sudokuCellName, sudokuDigits } from '../domain/sudoku'
import type { KillerCageInspection } from '../domain/killerSudoku'
import { KillerCombinations } from './KillerCombinations'

/**
 * Read-only cage inspection for the shared Sudoku stage's Killer boards.
 *
 * Selecting a cell inside a cage shows one compact, board-width summary of
 * the cage's remaining sum, empty-cell count and actually feasible digit
 * combinations — derived only from visible placed digits and the shared
 * row/column/box and cage rules. Notes are optional hypotheses and never
 * constrain the result; the hidden solution is never consulted.
 *
 * The summary is always visible; the feasible combination list and per-cell
 * candidates sit behind a native `<details>` disclosure so the readout stays
 * compact on phones. A nested Full sets disclosure opens the complete
 * published combination list, where combinations can be crossed out and
 * reset; those marks always use full-set masks and stay available even when
 * the selected cage is contradictory or complete. Inspection itself is purely
 * derived state: it records no history, spends no hint and writes no progress.
 */
export function KillerCageInspector({ inspection, excluded, onToggle, onReset, disabled = false }: {
  inspection: KillerCageInspection
  excluded: readonly number[]
  onToggle: (mask: number) => void
  onReset: () => void
  disabled?: boolean
}) {
  const { cage, remainingSum, emptyCells, combinations, cellMasks, contradiction } = inspection
  const complete = contradiction === null && emptyCells.length === 0
  return <section className="killer-cage-inspector" aria-label="Cage inspection"
    data-contradiction={contradiction ? 'true' : undefined} data-complete={complete ? 'true' : undefined}>
    <details className="killer-cage-inspector-details">
      <summary className="killer-cage-inspector-summary">
        <strong>{cage.sum} cage</strong>
        {contradiction
          ? <> · <span role="status">{contradiction}</span></>
          : complete
            ? ' · complete'
            : ` · ${remainingSum} left · ${emptyCells.length} empty · ${combinations.length} ${combinations.length === 1 ? 'combo' : 'combos'}`}
      </summary>
      <div className="killer-cage-inspector-body">
        {contradiction
          ? <p className="killer-cage-inspector-state">{contradiction}</p>
          : complete
            ? <p className="killer-cage-inspector-state">Every cell in this cage is filled and the total matches.</p>
            : <>
              <p className="killer-cage-inspector-label">Feasible combinations</p>
              <div className="killer-cage-inspector-combinations" role="group" aria-label="Feasible combinations">
                {combinations.map(mask => <span key={mask} className="killer-cage-inspector-combination">{sudokuDigits(mask).join(' + ')}</span>)}
              </div>
              <p className="killer-cage-inspector-label">Cell candidates</p>
              <ul className="killer-cage-inspector-cells">
                {emptyCells.map(cell => <li key={cell}>{sudokuCellName(cell)}: {sudokuDigits(cellMasks.get(cell) ?? 0).join(', ')}</li>)}
              </ul>
              <p className="killer-cage-inspector-note">From visible digits and cage totals only. Notes are not counted.</p>
            </>}
        <details className="killer-cage-inspector-sets">
          <summary className="killer-cage-inspector-sets-summary">
            Full sets · {cage.cells.length} {cage.cells.length === 1 ? 'cell' : 'cells'}
          </summary>
          <KillerCombinations cage={cage} excluded={excluded} onToggle={onToggle} onReset={onReset} disabled={disabled} />
        </details>
      </div>
    </details>
  </section>
}
