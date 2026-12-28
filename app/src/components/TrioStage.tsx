import { ToolPicker } from './ToolPicker'
import { CheckResult, GameplayToolbar, GameTools } from './GameplayToolbar'
import { usePublishedSolve } from '../lib/usePublishedSolve'
import { useEffect, useEffectEvent, useId, useMemo, useRef, useState } from 'react'
import { createTrioGame, editTrio, isTrioSolved, TRIO_NAMES, trioConflicts, trioLineCells, type TrioAction, type TrioBoard as Board, type TrioGame, type TrioLineRef, type TrioValue } from '../domain/trio'
import { usePlayClock } from '../lib/usePlayClock'
import { hintSignature, useReturnedHint } from '../lib/hintReturn'
import { formatTime } from '../domain/game'
import { clearTrioProgress, readTrioProgress, storeTrioProgress } from '../lib/trioProgress'
import { applyTrioHint, findTrioHint, trioCellName, type TrioConflictEvidence, type TrioHint } from '../domain/trioHints'
import { checkTrioEntries, type TrioEntryCheck } from '../domain/trioCheck'
import { TRIO_NOTE_TAP_MS, TrioBoard, type TrioNoteGesture, type TrioNoteTap } from './TrioBoard'
import { TrioLineCounts } from './TrioLineCounts'
import { TrioSymbol } from './TrioSymbol'
import { EraseIcon } from './EraseIcon'
import { TrioHintPanel } from './TrioHintPanel'
import { HintPanel } from './HintPanel'
import type { Puzzle } from '../domain/puzzle'
import type { SolveRecord } from '../lib/stats'
import { buildShareText, buildTrioSolutionShareText, copyText, puzzleShareLink } from '../lib/share'
import { SolvedPanel } from './SolvedPanel'
import { useMoveHistory } from '../lib/useMoveHistory'
import type { PlayTime } from '../lib/playTime'

type PendingWin = { before: TrioGame; winning: TrioGame; time: PlayTime; solvedAt: number; timer: ReturnType<typeof setTimeout> | null }

export function TrioStage({ board, puzzle, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone }: { board: Board; puzzle?: Puzzle; timeZone?: string }) {
  const daily = puzzle !== undefined
  const [initial] = useState(() => readTrioProgress(board, daily))
  const [shownHints, setShownHints] = useState(initial?.hints ?? 0)
  const hintsUsed = useRef(initial?.hints ?? 0)
  const { save: saveSolve, retry, firstSolve, candidate, streak } = usePublishedSolve(timeZone, { clearProgress: () => clearTrioProgress(board, daily) })
  const [copied, setCopied] = useState<'idle' | 'result' | 'solution' | 'failed'>('idle')
  const [shareText, setShareText] = useState<string | null>(null)
  const [game, setGame] = useState(() => initial?.game ?? createTrioGame(board))
  const current = useRef(game)
  const before = useRef<TrioGame | null>(null)
  const pendingWin = useRef<PendingWin | null>(null)
  const history = useMoveHistory<TrioGame>()
  const [brush, setBrush] = useState<TrioValue>(1)
  const [pencil, setPencil] = useState(false)
  const [solved, setSolved] = useState(false)
  const [solvedTime, setSolvedTime] = useState<PlayTime | null>(null)
  const completed = useRef(false)
  const [saving, setSaving] = useState(true)
  const [message, setMessage] = useState('')
  const hintState = JSON.stringify([board.givens, board.relations, game.cells, game.notes])
  const returnedHint = useReturnedHint(board.id, hintState, () => {
    const result = findTrioHint(board, game)
    return result.kind === 'hint' ? result.hint : null
  })
  const [hint, setHint] = useState<TrioHint | null>(returnedHint)
  const [progressCheck, setProgressCheck] = useState<TrioEntryCheck | { kind: 'empty' } | null>(null)
  const [correction, setCorrection] = useState<{ cell: number; reasons: readonly string[] } | null>(null)
  const [conflictEvidence, setConflictEvidence] = useState<TrioConflictEvidence | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const hintButton = useRef<HTMLButtonElement>(null)
  const checkButton = useRef<HTMLButtonElement>(null)
  const instructionsId = useId(), hintId = useId()
  const conflicts = useMemo(() => {
    const base = trioConflicts(board, game.cells)
    if (!conflictEvidence) return base
    return new Set([...base, ...conflictEvidence.cells])
  }, [board, game.cells, conflictEvidence])
  // Read-only line inspection: which row or column's symbol counts are shown.
  // Purely informational — selecting a line never edits the board, moves the
  // brush, toggles notes or writes history.
  const [inspectedLine, setInspectedLine] = useState<TrioLineRef | null>(null)
  const inspectedCells = useMemo(() => {
    if (inspectedLine === null) return null
    return new Set(trioLineCells(inspectedLine))
  }, [inspectedLine])

  // A held stroke can still be cancelled; a pending win may be replaced by a second tap.
  const { time, settle, stop, restartAttempt } = usePlayClock(initial ?? { elapsedMs: 0 }, time => {
    setSaving(storeTrioProgress(board, pendingWin.current?.before ?? before.current ?? current.current, time, daily, hintsUsed.current))
  })
  const elapsed = (solvedTime ?? time).elapsedMs
  // After a solve the hook owns the stored snapshot: it clears progress when the
  // record lands and this stage puts the pre-solve board back when it does not.
  const save = () => { if (completed.current && daily) return; setSaving(storeTrioProgress(board, pendingWin.current?.before ?? before.current ?? current.current, settle(), daily, hintsUsed.current)) }
  const change = (next: TrioGame) => { current.current = next; setGame(next) }
  const finishSolve = (timeAtMove?: PlayTime, solvedAt?: number, beforeState?: TrioGame) => {
    if (completed.current) return
    const stoppedTime = stop(), resultTime = timeAtMove ?? stoppedTime
    setSolvedTime(resultTime)
    if (puzzle) {
      // oxlint-disable-next-line react/purity -- Called by player events or the pending-tap timer.
      const when = solvedAt ?? Date.now()
      const record: SolveRecord = { id: puzzle.id, puzzleType: 'trio', size: 9,
        ...resultTime, hints: hintsUsed.current, solvedAt: when }
      void saveSolve(record).then((persisted) => {
        if (!persisted && beforeState) setSaving(storeTrioProgress(board, beforeState, resultTime, daily, hintsUsed.current))
      })
    }
    completed.current = true; setSolved(true)
  }
  const finishPending = () => {
    const pending = pendingWin.current
    if (!pending) return
    pendingWin.current = null
    if (pending.timer !== null) clearTimeout(pending.timer)
    change(pending.winning); finishSolve(pending.time, pending.solvedAt, pending.before); save()
  }
  const finishOnExit = useEffectEvent(() => finishPending())
  useEffect(() => {
    const hidden = () => { if (document.hidden) finishOnExit() }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', finishOnExit); window.addEventListener('blur', finishOnExit)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', finishOnExit); window.removeEventListener('blur', finishOnExit)
      finishOnExit()
    }
  }, [])
  const clearReview = () => { setHint(null); setProgressCheck(null); setCorrection(null); setConflictEvidence(null) }
  const begin = (repeat?: TrioNoteTap) => {
    const pending = pendingWin.current
    if (pending) {
      if (repeat && repeat.before === pending.before && repeat.after === pending.winning) {
        if (pending.timer !== null) clearTimeout(pending.timer)
        pending.timer = null
      } else finishPending()
    }
    if (completed.current) return false
    before.current = current.current; clearReview()
    return true
  }
  const apply = (cell: number, action: TrioAction) => {
    if (!completed.current) { change(editTrio(board, current.current, cell, action)); setMessage('') }
  }
  const end = (cancel: boolean, gesture?: TrioNoteGesture): TrioGame => {
    const previous = before.current
    before.current = null
    if (!previous || completed.current) return current.current
    if (cancel) {
      change(previous)
      if (pendingWin.current) finishPending()
      else save()
      return current.current
    }
    if (gesture?.kind === 'double' && previous === gesture.first.after) {
      // The first tap already saved the original board in Undo history.
      const pending = pendingWin.current
      if (pending?.timer !== null && pending?.timer !== undefined) clearTimeout(pending.timer)
      pendingWin.current = null
      change(editTrio(board, gesture.first.before, gesture.first.cell, { value: gesture.first.symbol }))
      setMessage(`Placed ${TRIO_NAMES[gesture.first.symbol].toLowerCase()} from the note. Undo restores the note.`)
    } else if (pendingWin.current) {
      finishPending()
      return current.current
    } else if (previous !== current.current) history.remember(previous)
    if (isTrioSolved(board, current.current.cells)) {
      if (gesture?.kind === 'single' && current.current.cells[gesture.cell] !== gesture.symbol) {
        // A winning first tap can still be replaced by a different lone note on the second tap.
        // oxlint-disable-next-line react/purity -- This records the time of the player's finishing tap.
        const pending: PendingWin = { before: previous, winning: current.current, time: settle(), solvedAt: Date.now(), timer: null }
        pendingWin.current = pending
        pending.timer = setTimeout(finishPending, TRIO_NOTE_TAP_MS)
      } else { setMessage(''); finishSolve(undefined, undefined, previous) }
    }
    save()
    return current.current
  }
  const undo = () => {
    if (completed.current || before.current) return
    const previous = history.undo(current.current)
    if (!previous) return
    clearReview()
    change(previous)
    setMessage('Undid the last move.')
    save()
  }
  const redo = () => {
    if (completed.current || before.current) return
    const next = history.redo(current.current)
    if (!next) return
    clearReview()
    change(next)
    setMessage('Redid the last move.')
    save()
  }
  const reset = () => {
    if (completed.current || before.current) return
    clearReview()
    history.remember(current.current)
    restartAttempt()
    change(createTrioGame(board))
    setMessage('Board cleared. Undo brings it back; total time and hints are kept.')
    save()
  }
  const clearNotes = () => {
    if (completed.current || before.current || !current.current.notes.some(Boolean)) return
    clearReview()
    history.remember(current.current)
    change({ ...current.current, notes: current.current.notes.map(() => 0) })
    setMessage('All notes cleared. Undo brings them back.')
    save()
  }
  const requestHint = () => {
    if (completed.current || before.current) return
    setProgressCheck(null); setCorrection(null); setConflictEvidence(null)
    const result = findTrioHint(board, current.current)
    setHint(result.kind === 'hint' ? result.hint : null)
    if (result.kind === 'hint') { hintsUsed.current += 1; setShownHints(hintsUsed.current); save() }
    if (result.kind === 'contradiction') setConflictEvidence(result.evidence)
    setMessage(result.kind === 'contradiction' ? result.evidence.reason
      : result.kind === 'none' ? 'These rules found no further deduction. This does not prove that guessing is necessary.' : '')
  }
  const checkProgress = () => {
    if (completed.current || before.current) return
    clearReview(); setMessage('')
    const entries = current.current.cells.some((value, cell) => value !== 0 && board.givens[cell] === 0)
    setProgressCheck(entries ? checkTrioEntries(board, current.current) : { kind: 'empty' })
  }
  const revealCheckedMistake = () => {
    if (completed.current || before.current || progressCheck?.kind !== 'mistake') return
    const check = checkTrioEntries(board, current.current)
    if (check.kind !== 'mistake' || check.cell !== progressCheck.cell) { setProgressCheck(null); return }
    setProgressCheck(null)
    setCorrection({ cell: check.cell, reasons: [`The symbol at ${trioCellName(check.cell)} disagrees with the verified unique solution. Clear it before continuing.`] })
    hintsUsed.current += 1; setShownHints(hintsUsed.current); save()
  }
  const dismissHint = () => {
    const source = correction !== null ? checkButton : hintButton
    clearReview(); source.current?.focus({ preventScroll: true })
  }
  const acceptCorrection = () => {
    if (correction === null || completed.current || before.current) return
    const check = checkTrioEntries(board, current.current)
    if (check.kind !== 'mistake' || check.cell !== correction.cell) { dismissHint(); return }
    const next = editTrio(board, current.current, correction.cell, { value: 0 })
    if (!begin()) return
    change(next); end(false)
    setMessage('Symbol cleared. Undo brings it back.')
    checkButton.current?.focus({ preventScroll: true })
  }
  const showHintCell = () => {
    const cell = stage.current?.querySelector<HTMLButtonElement>('[data-hint="target"]')
    cell?.focus({ preventScroll: true })
    cell?.scrollIntoView({ block: 'center' })
  }
  const acceptHint = () => {
    if (!hint || completed.current || before.current) return
    const next = applyTrioHint(board, current.current, hint)
    if (next === current.current) { dismissHint(); return }
    begin()
    change(next)
    end(false)
    setMessage(completed.current ? '' : 'Hint applied. Undo brings back your previous symbols and notes.')
    hintButton.current?.focus({ preventScroll: true })
  }

  const share = async (variant: 'result' | 'solution') => {
    if (!puzzle) return
    const counted = firstSolve ?? { elapsedMs: elapsed, hints: hintsUsed.current }
    const result = { puzzleId: puzzle.id, puzzleType: 'trio' as const, width: 9, height: 9,
      elapsedMs: counted.elapsedMs, hints: counted.hints, streak,
      link: puzzleShareLink(puzzle.id) }
    const text = variant === 'solution' ? buildTrioSolutionShareText(result, game.cells) : buildShareText(result)
    const ok = await copyText(text)
    setCopied(ok ? variant : 'failed')
    setShareText(ok ? null : text)
    setMessage(ok ? (variant === 'solution' ? 'Share text with the solution copied — that one gives the puzzle away.' : 'Share text copied to the clipboard.')
      : 'Could not reach the clipboard — the share text is shown below, ready to copy.')
  }

  const progressMessage = progressCheck === null ? ''
    : progressCheck.kind === 'empty' ? 'Place a symbol before checking your progress. Notes are not checked.'
      : progressCheck.kind === 'unverified' ? 'We could not verify a unique solution for this puzzle, so progress cannot be checked.'
        : progressCheck.kind === 'correct' ? 'Your placed symbols are correct so far. Notes are not checked.'
          : 'At least one placed symbol is incorrect. Notes are not checked.'

  return <div className="trio-game" ref={stage}>
    <div className="trio-workspace">
      <div className="trio-controls">
        <GameplayToolbar time={solvedTime ?? time} hints={shownHints}
          undo={undo} undoDisabled={solved || !history.canUndo} redo={redo} redoDisabled={solved || !history.canRedo}
          reset={reset} resetDisabled={solved || game.cells.every((v, i) => v === board.givens[i] && game.notes[i] === 0)}>
          <button ref={hintButton} className="tool-button" type="button" aria-label="Get an explained hint" aria-expanded={hint !== null}
            aria-controls={hint ? hintId : undefined} disabled={solved} onClick={requestHint}>Hint</button>
          <button ref={checkButton} className="tool-button" type="button" aria-label="Check progress" disabled={solved} onClick={checkProgress}>Check</button>
        </GameplayToolbar>
        <CheckResult visible={!!progressCheck} message={progressMessage}
          onReveal={progressCheck?.kind === 'mistake' ? revealCheckedMistake : undefined} />
        <GameTools>
          <button className="tool-button notes-toggle" type="button" aria-pressed={pencil} disabled={solved} onClick={() => setPencil(!pencil)}>Notes</button>
          <button className="tool-button" type="button" onClick={clearNotes} disabled={solved || !game.notes.some(Boolean)}>Clear notes</button>
        </GameTools>
        <ToolPicker className="trio-picker" label="Symbol to place"
          tools={[1, 2, 3, 0] as const} selected={brush} disabled={solved} onPick={setBrush}
          name={value => value ? TRIO_NAMES[value] : 'Eraser'}>
          {value => <>{value ? <TrioSymbol value={value} /> : <EraseIcon className="trio-symbol" />}<span>{value ? TRIO_NAMES[value] : 'Erase'}</span></>}
        </ToolPicker>
      </div>
      <TrioBoard board={board} game={game} brush={brush} pencil={pencil} locked={solved} conflicts={conflicts} instructionsId={hint || correction ? `${instructionsId} ${hintId}` : instructionsId} hint={hint} correctionCell={correction?.cell ?? null}
        inspectedCells={inspectedCells}
        noteShortcut onInterrupt={finishPending} onApply={apply} onBegin={begin} onEnd={end} onUndo={undo} onRedo={redo} onPencil={() => setPencil(!pencil)} />
      <TrioLineCounts cells={game.cells} selected={inspectedLine} onSelect={setInspectedLine} disabled={solved} />
    </div>
    <p className={`trio-feedback${conflicts.size ? ' error' : ''}`} role="status">
      {solved ? message || `Solved in ${formatTime(elapsed)}!${daily ? '' : ' Choose another board to keep playing.'}` : conflictEvidence ? message : conflicts.size ? `${conflicts.size} cells conflict with the rules. You can keep editing or Undo.` : message || '\u00a0'}
    </p>
    {daily && <SolvedPanel puzzleId={puzzle?.id} candidate={candidate} solved={solved} firstSolve={firstSolve} streak={streak} retrySave={retry} copied={copied} shareText={shareText} onShare={share} />}
    {hint && <TrioHintPanel hint={hint} id={hintId} onApply={acceptHint} onDismiss={dismissHint} onShowCell={showHintCell} puzzleId={puzzle?.id} saving={saving}
      resume={{ id: board.id, state: hintState, signature: hintSignature(hint) }} />}
    {correction && <HintPanel id={hintId} location={trioCellName(correction.cell)} title="Clear this symbol"
      reasons={correction.reasons}
      effect="Apply clears only this symbol. The cell stays empty." onApply={acceptCorrection} onDismiss={dismissHint} onShowCell={showHintCell} />}
    {!saving && (!solved || retry) && <p className="status error" role="status">Progress can&rsquo;t be saved. Keep this page open to retain your attempt.</p>}
    <details className="game-help">
      <summary>How to play and keyboard shortcuts</summary>
      <p className="word-note" id={instructionsId}>Three of each symbol in every row and column. No three identical symbols consecutively.
        = means same; × means different. Cells with a corner dot are fixed.</p>
      <p className="word-note">Pick a symbol, then tap or drag. Notes marks possible symbols in empty cells. Double-tap or double-click a cell with one note to place it. Placing a symbol removes notes ruled out by counts, consecutive symbols and linked clues. Undo restores them. Clear notes removes all pencil marks.
        Arrows move; 1–3 place symbols; N toggles notes; Delete erases; Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z redoes.</p>
    </details>
  </div>
}
