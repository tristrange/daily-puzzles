import { CheckResult, GameplayToolbar, GameTools } from './GameplayToolbar'
import type { Puzzle } from '../domain/puzzle'
import type { SolveRecord } from '../lib/stats'
import { buildShareText, buildSudokuSolutionShareText, copyText, puzzleShareLink } from '../lib/share'
import { usePublishedSolve } from '../lib/usePublishedSolve'
import { SolvedPanel } from './SolvedPanel'
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { createSudokuGame, editSudoku, isSudokuSolved, sudokuCellName, sudokuConflicts, sudokuDigits, sudokuSingle, type SudokuBoard as Board, type SudokuGame } from '../domain/sudoku'
import { applySudokuHint, checkSudokuEntries, findSudokuHint, type SudokuEntryCheck, type SudokuHint } from '../domain/sudokuHints'
import { sudokuHintLesson } from '../domain/hintLessons'
import { usePlayClock } from '../lib/usePlayClock'
import { hintSignature, useReturnedHint } from '../lib/hintReturn'
import { formatTime } from '../domain/game'
import { historyCommand, useMoveHistory } from '../lib/useMoveHistory'
import { clearSudokuProgress, readSudokuProgress, storeSudokuProgress } from '../lib/sudokuProgress'
import { HintPanel, MistakeWarning } from './HintPanel'
import { SudokuBoard } from './SudokuBoard'
import { KillerCombinations } from './KillerCombinations'
import { KillerCageInspector } from './KillerCageInspector'
import { editKillerSudoku, inspectKillerCage, isKillerSolved, isKillerSudokuBoard, killerConflicts } from '../domain/killerSudoku'
import { applyKillerSudokuHint, checkKillerSudokuEntries, findKillerSudokuHint } from '../domain/killerSudokuHints'
import { fillSudokuCandidates } from '../domain/sudokuFill'
import { readSudokuPreferences, storeSudokuPreferences } from '../lib/sudokuPreferences'

export function SudokuStage({ board, puzzle, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone }: { board: Board; puzzle?: Puzzle; timeZone?: string }) {
  const daily = puzzle !== undefined
  const killer = isKillerSudokuBoard(board) ? board : null
  const edit = (game: SudokuGame, cell: number, value: number, pencil = false) => killer ? editKillerSudoku(killer, game, cell, value, pencil) : editSudoku(board, game, cell, value, pencil)
  const { save: saveSolve, retry, firstSolve, candidate, streak } = usePublishedSolve(timeZone, { clearProgress: () => clearSudokuProgress(board, daily) })
  const [copied, setCopied] = useState<'idle' | 'result' | 'solution' | 'failed'>('idle')
  const [shareText, setShareText] = useState<string | null>(null)
  const [initial] = useState(() => readSudokuProgress(board, daily))
  const [game, setGame] = useState(() => initial?.game ?? createSudokuGame(board)), current = useRef(game)
  const history = useMoveHistory<SudokuGame>(), completed = useRef(false), hints = useRef(initial?.hints ?? 0)
  const [shownHints, setShownHints] = useState(initial?.hints ?? 0)
  const [selected, setSelected] = useState(() => Math.max(0, board.givens.indexOf(0)))
  const [selection, setSelection] = useState<readonly number[]>([selected])
  const [showCombinations, setShowCombinations] = useState(false)
  const [pencil, setPencil] = useState(false), [solved, setSolved] = useState(false), [saving, setSaving] = useState(true)
  // Digit-first entry is an explicit, persistent opt-in; the armed digit itself
  // is transient and always starts disarmed.
  const [digitFirst, setDigitFirst] = useState(() => readSudokuPreferences().digitFirst)
  const [activeDigit, setActiveDigit] = useState<number | null>(null)
  const hintState = JSON.stringify([board.level, board.givens, killer?.cages ?? null, game.cells, game.notes, game.excludedCageCombinations ?? null])
  const returnedHint = useReturnedHint(board.id, hintState, () => {
    const result = killer ? findKillerSudokuHint(killer, game) : findSudokuHint(board, game)
    return result.kind === 'hint' ? result.hint : null
  })
  const [message, setMessage] = useState(''), [hint, setHint] = useState<SudokuHint | null>(returnedHint)
  const [contradiction, setContradiction] = useState<{ reason: string; support: readonly number[]; supportingReasons?: readonly string[] } | null>(null)
  const [progressCheck, setProgressCheck] = useState<SudokuEntryCheck | { kind: 'empty' } | null>(null)
  const [hintSource, setHintSource] = useState<'hint' | 'check'>('hint')
  const stage = useRef<HTMLDivElement>(null), hintButton = useRef<HTMLButtonElement>(null), checkButton = useRef<HTMLButtonElement>(null), combinationsButton = useRef<HTMLButtonElement>(null)
  const closeCombinations = () => { setShowCombinations(false); combinationsButton.current?.focus({ preventScroll: true }) }
  const hintOpen = hint !== null || contradiction !== null
  useEffect(() => {
    // On phones the hint sheet brings the board above the controls.
    if (hintOpen && window.scrollY > 0 && window.matchMedia('(max-width: 47.999rem)').matches) {
      window.scrollTo({ top: 0 })
    }
  }, [hintOpen])
  const instructionsId = useId(), hintId = useId(), combinationsId = useId(), conflicts = killer ? killerConflicts(killer, game.cells) : sudokuConflicts(game.cells)
  const { time, settle, stop, restartAttempt } = usePlayClock(initial ?? { elapsedMs: 0 }, time => {
    setSaving(storeSudokuProgress(board, current.current, time, hints.current, daily))
  })
  const elapsed = time.elapsedMs
  // After a solve the hook owns the stored snapshot: it clears progress when the
  // record lands and the solve path puts the pre-solve board back when it does not.
  const save = () => { if (completed.current && daily) return; setSaving(storeSudokuProgress(board, current.current, settle(), hints.current, daily)) }
  const clearHint = () => { setHint(null); setContradiction(null) }
  const change = (next: SudokuGame) => {
    const before = current.current
    current.current = next; setGame(next); clearHint(); setProgressCheck(null)
    if (killer ? isKillerSolved(killer, next.cells) : isSudokuSolved(board, next.cells)) {
      const stoppedTime = stop()
      completed.current = true; setSolved(true)
      if (puzzle) {
        // oxlint-disable-next-line react/purity -- Called by player events, never during render.
        const when = Date.now()
        const record: SolveRecord = { id: puzzle.id, puzzleType: puzzle.puzzleType, size: 9, ...stoppedTime, hints: hints.current, solvedAt: when }
        void saveSolve(record).then((persisted) => {
          if (!persisted) setSaving(storeSudokuProgress(board, before, stoppedTime, hints.current, daily))
        })
      }
    }
    save()
  }
  const commit = (next: SudokuGame, feedback = '') => {
    if (completed.current || next === current.current) return
    history.remember(current.current); change(next)
    // Killer previews rely on the status line alone to announce completion.
    setMessage(completed.current && killer && !daily ? '' : feedback)
  }
  const select = (cell: number, extend = false) => {
    setSelected(cell)
    setSelection(previous => extend ? previous.includes(cell) ? previous : [...previous, cell] : [cell])
  }
  const enter = (value: number, cell = selected) => {
    if (selection.length === 1) { commit(edit(current.current, cell, value, pencil)); return }
    const empty = selection.filter(i => current.current.cells[i] === 0), bit = 1 << (value - 1)
    const remove = empty.every(i => current.current.notes[i]! & bit)
    let next = current.current
    for (const i of empty) if (!value || Boolean(next.notes[i]! & bit) === remove) next = edit(next, i, value, true)
    commit(next)
  }
  const confirmNote = (cell: number) => {
    const before = current.current, mask = before.notes[cell] ?? 0
    if (completed.current || board.givens[cell] !== 0 || before.cells[cell] !== 0 || !sudokuSingle(mask)) return
    const value = sudokuDigits(mask)[0]!, next = edit(before, cell, value)
    commit(next)
    if (next !== before && !completed.current) setMessage(`Placed ${value} in ${sudokuCellName(cell).toLowerCase()}. Undo restores the note.`)
  }
  // Digit-first activation: the armed digit goes into the tapped cell. Empty
  // cells gain it, a cell already holding it gives it back (erase), and a cell
  // holding a different digit is left untouched — group entry never overwrites
  // an existing entry. With Notes on, taps toggle that digit's note instead.
  const tapCell = (cell: number) => {
    if (!digitFirst || activeDigit === null || completed.current || board.givens[cell] !== 0) return
    const before = current.current
    if (pencil) {
      if (before.cells[cell] !== 0) return
      commit(edit(before, cell, activeDigit, true))
      return
    }
    if (before.cells[cell] !== 0 && before.cells[cell] !== activeDigit) {
      setMessage(`${sudokuCellName(cell)} already holds ${before.cells[cell]}. Erase it first, or undo.`)
      return
    }
    commit(edit(before, cell, before.cells[cell] === activeDigit ? 0 : activeDigit))
  }
  const toggleDigitFirst = () => {
    const next = !digitFirst
    setDigitFirst(next); setActiveDigit(null)
    storeSudokuPreferences({ version: 1, digitFirst: next })
    setMessage(next ? 'Digit-first mode on. Pick a digit, then tap cells to place it; tap a cell holding that digit to erase it.'
      : 'Cell-first mode on. Pick a cell, then tap a digit.')
  }
  // One explicit, undoable bulk action. Only empty, editable, still-unnoted
  // cells gain notes, derived from public peers and (for Killer) cage totals;
  // a no-op records no history and writes no progress.
  const fillCandidates = () => {
    if (completed.current) return
    const before = current.current, next = fillSudokuCandidates(board, before)
    if (next === before) {
      setMessage('Nothing to fill: every empty cell already has notes, or no public candidates remain.')
      return
    }
    const count = next.notes.reduce((total, mask, cell) => total + (mask !== 0 && before.notes[cell] === 0 ? 1 : 0), 0)
    commit(next, `Filled candidates in ${count} empty cell${count === 1 ? '' : 's'} from rows, columns and boxes${killer ? ' and cage totals' : ''}; existing notes were kept. Undo restores the previous notes.`)
  }
  const undo = () => {
    if (completed.current) return
    const next = history.undo(current.current)
    if (next) { change(next); setMessage('Undid the last move.') }
  }
  const redo = () => {
    if (completed.current) return
    const next = history.redo(current.current)
    if (next) { change(next); setMessage('Redid the last move.') }
  }
  const focusHintSource = () => (hintSource === 'check' ? checkButton : hintButton).current?.focus({ preventScroll: true })
  const dismiss = () => { clearHint(); focusHintSource() }
  const checkProgress = () => {
    if (completed.current) return
    clearHint(); setHintSource('check'); setMessage('')
    const entries = current.current.cells.some((value, i) => value !== 0 && board.givens[i] === 0)
    setProgressCheck(!entries ? { kind: 'empty' } : killer ? checkKillerSudokuEntries(killer, current.current) : checkSudokuEntries(board, current.current))
  }
  const requestHint = () => {
    if (completed.current) return
    clearHint(); setProgressCheck(null); setHintSource('hint')
    const result = killer ? findKillerSudokuHint(killer, current.current) : findSudokuHint(board, current.current)
    if (result.kind === 'hint') { setHint(result.hint); hints.current++; setShownHints(hints.current); save(); setMessage('') }
    else if (result.kind === 'contradiction') { setContradiction(result); setMessage('') }
    else setMessage('These techniques found no further deduction. This does not prove that guessing is necessary.')
  }
  const revealMistake = (cell: number, source: 'hint' | 'check') => {
    if (completed.current) return
    setHintSource(source)
    setHint({ cell, candidates: 0, source: current.current, correction: true, support: [cell],
      reasons: [`Check verified this entry at ${sudokuCellName(cell).toLowerCase()} against the puzzle's unique solution and found a mismatch. This is solution verification, not a logical deduction — clear the entry and continue reasoning from the visible clues.`] })
    setContradiction(null); setProgressCheck(null); hints.current++; setShownHints(hints.current); save()
  }
  const acceptHint = () => {
    if (!hint || completed.current) return
    commit(killer ? applyKillerSudokuHint(killer, current.current, hint) : applySudokuHint(board, current.current, hint), 'Hint applied. Undo restores your previous entry and notes.')
    focusHintSource()
  }
  const showCell = () => {
    const target = stage.current?.querySelector<HTMLElement>('[data-hint="target"]')
    target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: 'center' })
  }
  const keyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape' && (hint || contradiction !== null)) { event.preventDefault(); dismiss(); return }
    if (event.key === 'Escape' && digitFirst && activeDigit !== null) { event.preventDefault(); setActiveDigit(null); setMessage('Digit put down.'); return }
    const command = historyCommand(event)
    if (command) { event.preventDefault(); if (command === 'undo') undo(); else redo(); return }
    if (event.ctrlKey || event.metaKey || event.altKey || completed.current) return
    const source = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-cell]') : null
    const cell = source ? Number(source.dataset['cell']) : selected
    if (/^[1-9]$/.test(event.key)) {
      event.preventDefault()
      // Digit-first keys arm the digit; Enter or Space on a cell places it.
      if (digitFirst) { const value = Number(event.key); setActiveDigit(activeDigit === value ? null : value) }
      else enter(Number(event.key), cell)
    }
    else if (['0', 'Backspace', 'Delete'].includes(event.key)) { event.preventDefault(); enter(0, cell) }
    else if (event.key.toLowerCase() === 'n') { event.preventDefault(); setPencil(!pencil) }
    else if (event.key.toLowerCase() === 'h') { event.preventDefault(); requestHint() }
  }
  const share = async (variant: 'result' | 'solution') => {
    if (!puzzle) return
    const counted = firstSolve ?? { elapsedMs: elapsed, hints: hints.current }
    const result = { puzzleId: puzzle.id, puzzleType: puzzle.puzzleType, width: 9, height: 9,
      elapsedMs: counted.elapsedMs, hints: counted.hints, streak, link: puzzleShareLink(puzzle.id) }
    const text = variant === 'solution' ? buildSudokuSolutionShareText(result, game.cells) : buildShareText(result)
    const ok = await copyText(text)
    setCopied(ok ? variant : 'failed'); setShareText(ok ? null : text)
    setMessage(ok ? 'Share text copied to the clipboard.' : 'Could not reach the clipboard — the share text is shown below, ready to copy.')
  }
  const cageIndex = killer?.cages.findIndex(cage => selection.every(cell => cage.cells.includes(cell))) ?? -1
  const cage = cageIndex >= 0 ? killer?.cages[cageIndex] : undefined
  // Read-only cage inspection: derived entirely from visible entries, never
  // recorded in history, never spent as a hint, never written to progress.
  const inspection = cage ? inspectKillerCage(cage, game.cells) : null
  const toggleCombination = (mask: number) => {
    if (!killer || cageIndex < 0 || solved) return
    const excluded = killer.cages.map((_, index) => [...(current.current.excludedCageCombinations?.[index] ?? [])])
    const list = excluded[cageIndex]!
    excluded[cageIndex] = list.includes(mask) ? list.filter(item => item !== mask) : [...list, mask]
    commit({ ...current.current, excludedCageCombinations: excluded })
  }
  const resetCombinations = () => {
    if (!killer || cageIndex < 0 || solved || !current.current.excludedCageCombinations?.[cageIndex]?.length) return
    const excluded = killer.cages.map((_, index) => index === cageIndex ? [] : [...(current.current.excludedCageCombinations?.[index] ?? [])])
    commit({ ...current.current, excludedCageCombinations: excluded }, 'Cage combinations restored. Undo brings back your crossed-out combinations.')
  }
  const editable = !solved && (selection.length > 1 ? selection.some(i => game.cells[i] === 0) : board.givens[selected] === 0)
  const placedCounts = Array<number>(10).fill(0)
  for (const value of game.cells) placedCounts[value]!++
  const progressMessage = progressCheck === null ? '' : progressCheck.kind === 'empty' ? 'Add a number before checking your progress.'
    : progressCheck.kind === 'unverified' ? 'We could not verify this puzzle, so progress cannot be checked.'
      : progressCheck.kind === 'correct' ? 'Your entered numbers are correct so far. Notes are not checked.'
        : 'At least one entered number is incorrect. Notes are not checked.'
  return <div className="sudoku-game" ref={stage} onKeyDown={keyboard}>
    <div className="sudoku-workspace" data-combinations={!!killer && showCombinations} data-hint={hintOpen} data-inspection={!!inspection}>
      <div className="sudoku-toolbar">
        <GameplayToolbar time={time} hints={shownHints}
          undo={undo} undoDisabled={solved || !history.canUndo} redo={redo} redoDisabled={solved || !history.canRedo}
          reset={() => { if (completed.current) return; restartAttempt(); commit(createSudokuGame(board), 'Board cleared. Undo restores the board. Total time and hints are kept.') }} resetDisabled={solved || game.cells.every((v, i) => v === board.givens[i] && !game.notes[i]) && !game.excludedCageCombinations?.some(items => items.length)}>
          <button type="button" className="tool-button" ref={hintButton} disabled={solved} aria-label="Get an explained hint" aria-expanded={(hint !== null || contradiction !== null) && hintSource === 'hint'}
            aria-controls={(hint || contradiction !== null) && hintSource === 'hint' ? hintId : undefined} onClick={requestHint}>Hint</button>
          <button type="button" className="tool-button" ref={checkButton} disabled={solved} aria-label="Check progress" onClick={checkProgress}>Check</button>
        </GameplayToolbar>
        <CheckResult visible={!!progressCheck} message={progressMessage}
          onReveal={progressCheck?.kind === 'mistake' ? () => revealMistake(progressCheck.cell, 'check') : undefined} />
        <GameTools>
          <button type="button" className="tool-button notes-toggle" disabled={solved} aria-pressed={pencil} onClick={() => setPencil(!pencil)}>Notes</button>
          <button type="button" className="tool-button digit-first-toggle" disabled={solved} aria-pressed={digitFirst} onClick={toggleDigitFirst}>Digit first</button>
          <button type="button" className="tool-button" disabled={solved || !game.notes.some(Boolean)} onClick={() => commit({ ...game, notes: Array<number>(81).fill(0) }, 'All notes cleared. Undo brings them back.')}>Clear notes</button>
          <button type="button" className="tool-button" disabled={solved} onClick={fillCandidates}>Fill candidates</button>
          {killer && <button type="button" className="tool-button killer-combinations-toggle" ref={combinationsButton} aria-label="Cage combinations" aria-expanded={showCombinations}
            aria-controls={showCombinations ? combinationsId : undefined} onClick={() => setShowCombinations(!showCombinations)}>Combos</button>}
        </GameTools>
      </div>
      <div className="sudoku-controls">
        {inspection && <KillerCageInspector inspection={inspection} />}
        <div className="sudoku-keypad" role="group" aria-label={digitFirst ? 'Digit-first entry' : pencil || selection.length > 1 ? 'Note digits' : 'Enter a number'}>
          {Array.from({ length: 9 }, (_, i) => i + 1).map(value => digitFirst
            ? <button type="button" className="tool-button" key={value} disabled={solved}
              data-all-placed={placedCounts[value]! >= 9} aria-description={`${placedCounts[value]} of 9 placed`}
              aria-pressed={activeDigit === value} aria-label={`Select digit ${value}`}
              onClick={() => setActiveDigit(activeDigit === value ? null : value)}>{value}</button>
            : <button type="button" className="tool-button" key={value} disabled={!editable}
              data-all-placed={placedCounts[value]! >= 9} aria-description={`${placedCounts[value]} of 9 placed`}
              aria-label={`Enter ${value}`} onClick={() => enter(value)}>{value}</button>)}
          <button type="button" className="tool-button" disabled={!editable} onClick={() => enter(0)}>Erase</button>
        </div>
        <p className="sudoku-mode" role="status">{digitFirst
          ? activeDigit === null ? `Digit-first on · pick a digit${pencil ? ' (notes)' : ''}`
            : `Digit ${activeDigit} armed · tap cells to ${pencil ? 'toggle its note' : 'place it, or tap a cell holding it to erase'}`
          : selection.length > 1 ? `${selection.length} cells selected · digits update notes in empty cells` : pencil ? 'Notes on' : ''}</p>
        <div className="sudoku-side">
          {contradiction !== null && <MistakeWarning id={hintId} message={contradiction.reason} supportingReasons={contradiction.supportingReasons} onDismiss={dismiss} />}
          {hint && <HintPanel id={hintId} location={sudokuCellName(hint.cell)} title={hint.correction ? 'Clear this entry' : sudokuSingle(hint.candidates) ? `Place ${sudokuDigits(hint.candidates)[0]}` : 'Narrow the possibilities'}
            reasons={hint.reasons} supportingReasons={hint.supportingReasons} effect={hint.correction || sudokuSingle(hint.candidates) ? '' : `Apply updates this cell's notes to ${sudokuDigits(hint.candidates).join(', ')}. The cell stays empty.`}
            lesson={saving ? sudokuHintLesson(hint, !!killer) : undefined} puzzleId={puzzle?.id}
            resume={{ id: board.id, state: hintState, signature: hintSignature(hint) }}
            onApply={acceptHint} onDismiss={dismiss} onShowCell={showCell} />}
          {showCombinations && killer && <div id={combinationsId} className="killer-combinations-panel">
            {cage ? <KillerCombinations cage={cage} excluded={game.excludedCageCombinations?.[cageIndex] ?? []} onToggle={toggleCombination} onReset={resetCombinations} disabled={solved} onClose={closeCombinations} />
              : <section className="killer-combinations" aria-label="Cage combinations"><div className="killer-combinations-heading"><h2>Multiple cages selected</h2></div><p role="status">Select cells from one cage to see its combinations.</p><button type="button" className="tool-button" onClick={closeCombinations}>Close combinations</button></section>}
          </div>}
        </div>
      </div>
      <SudokuBoard board={board} game={game} selected={selected} selection={selection} locked={solved} conflicts={conflicts}
        hint={hint ?? (contradiction ? { cell: -1, candidates: 0, source: game, reasons: [contradiction.reason], support: contradiction.support } : null)}
        instructionsId={instructionsId}
        onSelect={select} onConfirmNote={digitFirst ? undefined : confirmNote} onTapCell={digitFirst ? tapCell : undefined} scanDigit={digitFirst ? activeDigit : undefined}
        cageActive={!!cage} />
    </div>
    <p className={`sudoku-feedback${conflicts.size ? ' error' : ''}`} role="status">{solved ? message || `Solved in ${formatTime(elapsed)} with ${shownHints} hint${shownHints === 1 ? '' : 's'}!${daily ? '' : killer ? ' Choose another board to keep playing.' : ' Choose another level to keep playing.'}`
      : message || (conflicts.size ? killer ? 'Check the highlighted cells: a number is repeated or a cage sum is incorrect.' : `${conflicts.size} cells repeat a number in a row, column or box. You can keep editing or Undo.` : '\u00a0')}</p>
    {daily && <SolvedPanel puzzleId={puzzle?.id} candidate={candidate} solved={solved} firstSolve={firstSolve} streak={streak} retrySave={retry} copied={copied} shareText={shareText} onShare={share} />}
    {!saving && (!solved || retry) && <p className="status error" role="status">Progress can&rsquo;t be saved. Keep this page open to retain your attempt.</p>}
    <details className="game-help">
      <summary>How to play and keyboard shortcuts</summary>
      <p className="word-note" id={instructionsId}>Digits 1–9 once in every row, column and 3×3 box. Given numbers are fixed.
        Select a cell, then tap a number. Double-tap or double-click a cell with one note to place it. Drag, Shift-click or Shift-arrow to select multiple cells; digits then update notes in empty cells, and Erase clears their notes.
        Digit-first mode (Game tools) arms a digit instead: tap cells to place it, tap a cell already holding it to erase it, and matching placed digits stay highlighted; with Notes on, taps toggle that digit&rsquo;s note. Fill candidates writes the public row, column, box{killer ? ' and cage' : ''} candidates into empty unnoted cells as one undoable move and never replaces existing notes.
        Arrows move; 1–9 enter (in digit-first mode they arm the digit, and Enter or Space places it in the focused cell); N toggles notes; Delete erases; H explains a hint; Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z redoes.</p>
    </details>
  </div>
}
