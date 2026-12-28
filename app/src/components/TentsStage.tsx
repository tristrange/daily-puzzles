import { ToolPicker } from './ToolPicker'
import { CheckResult, GameplayToolbar } from './GameplayToolbar'
import { usePublishedSolve } from '../lib/usePublishedSolve'
import type { Puzzle } from '../domain/puzzle'
import type { SolveRecord } from '../lib/stats'
import { buildShareText, buildTentsSolutionShareText, copyText, puzzleShareLink } from '../lib/share'
import { SolvedPanel } from './SolvedPanel'
import { useId, useMemo, useRef, useState } from 'react'
import { createTentsGame, editTent, grassEmptyInLine, isTentsSolved, tentsConflicts, type TentsBoard as Board, type TentsGame, type TentsLineRef, type TentsMark } from '../domain/tents'
import { findTentsHint, tentsCellName, type TentsConflictEvidence, type TentsHint } from '../domain/tentsHints'
import { checkTentsEntries, type TentsEntryCheck } from '../domain/tentsCheck'
import { tentsHintLesson } from '../domain/hintLessons'
import { usePlayClock } from '../lib/usePlayClock'
import { hintSignature, useReturnedHint } from '../lib/hintReturn'
import { formatTime } from '../domain/game'
import { clearTentsProgress, readTentsProgress, storeTentsProgress } from '../lib/tentsProgress'
import { useMoveHistory } from '../lib/useMoveHistory'
import { HintPanel } from './HintPanel'
import { TentsBoard } from './TentsBoard'
import { TentsSymbol } from './TentsSymbol'

export function TentsStage({ board, puzzle, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone }: { board: Board; puzzle?: Puzzle; timeZone?: string }) {
  const daily = puzzle !== undefined
  const { save: saveSolve, retry, firstSolve, candidate, streak } = usePublishedSolve(timeZone, { clearProgress: () => clearTentsProgress(board, daily) })
  const [copied, setCopied] = useState<'idle' | 'result' | 'solution' | 'failed'>('idle')
  const [shareText, setShareText] = useState<string | null>(null)
  const [initial] = useState(() => readTentsProgress(board, daily))
  const [game, setGame] = useState(() => initial?.game ?? createTentsGame(board))
  const current = useRef(game), before = useRef<TentsGame | null>(null)
  const history = useMoveHistory<TentsGame>()
  const [brush, setBrush] = useState<TentsMark | 'highlight'>(1)
  const [selection, setSelection] = useState<readonly number[]>([])
  const [result, setResult] = useState<{ hints: number } | null>(null), completed = useRef(false)
  const solved = result !== null
  const [shownHints, setShownHints] = useState(initial?.hints ?? 0)
  const hintsUsed = useRef(initial?.hints ?? 0)
  const [saving, setSaving] = useState(true), [message, setMessage] = useState('')
  const hintState = JSON.stringify([board.size, board.trees, board.rowClues, board.colClues, game])
  const returnedHint = useReturnedHint(board.id, hintState, () => {
    const result = findTentsHint(board, game)
    return result.kind === 'hint' ? result.hint : null
  })
  const [hint, setHint] = useState<TentsHint | null>(returnedHint)
  const [progressCheck, setProgressCheck] = useState<TentsEntryCheck | { kind: 'empty' } | null>(null)
  const [correction, setCorrection] = useState<{ cell: number; reasons: readonly string[] } | null>(null)
  const [conflictEvidence, setConflictEvidence] = useState<TentsConflictEvidence | null>(null)
  const stage = useRef<HTMLDivElement>(null), hintButton = useRef<HTMLButtonElement>(null)
  const checkButton = useRef<HTMLButtonElement>(null)
  const instructionsId = useId(), hintId = useId()
  const conflicts = useMemo(() => {
    const base = tentsConflicts(board, game)
    if (!conflictEvidence) return base
    return new Set([...base, ...conflictEvidence.cells])
  }, [board, game, conflictEvidence])
  const reasons = useMemo(() => hint ? hint.reason.split('\n') : [], [hint])

  const { time, settle, stop, restartAttempt } = usePlayClock(initial ?? { elapsedMs: 0 }, time => {
    setSaving(storeTentsProgress(board, before.current ?? current.current, time, hintsUsed.current, daily))
  })
  const elapsed = time.elapsedMs
  // After a solve the hook owns the stored snapshot: it clears progress when the
  // record lands and the solve path puts the pre-solve board back when it does not.
  const save = () => { if (completed.current && daily) return; setSaving(storeTentsProgress(board, current.current, settle(), hintsUsed.current, daily)) }
  const change = (next: TentsGame) => { current.current = next; setGame(next) }
  const clearReview = () => { setHint(null); setProgressCheck(null); setCorrection(null); setConflictEvidence(null) }
  const begin = () => { if (!completed.current) { before.current = current.current; clearReview() } }
  const apply = (cell: number, value: TentsMark) => {
    if (!completed.current) { change(editTent(board, current.current, cell, value)); setMessage('') }
  }
  const end = (cancel: boolean) => {
    const previous = before.current; before.current = null
    if (!previous || completed.current) return
    if (cancel) change(previous)
    else if (previous !== current.current) {
      history.remember(previous)
      if (isTentsSolved(board, current.current)) {
        const stoppedTime = stop()
        completed.current = true; setResult({ hints: hintsUsed.current })
        if (puzzle) {
          // oxlint-disable-next-line react/purity -- Called by player events, never during render.
          const when = Date.now()
          const record: SolveRecord = { id: puzzle.id, puzzleType: 'tents', size: board.size,
            ...stoppedTime, hints: hintsUsed.current, solvedAt: when }
          void saveSolve(record).then((persisted) => {
            if (!persisted) setSaving(storeTentsProgress(board, previous, stoppedTime, hintsUsed.current, daily))
          })
        }
      }
    }
    save()
  }
  const undo = () => {
    if (completed.current || before.current) return
    const previous = history.undo(current.current)
    if (!previous) return
    clearReview(); change(previous); setMessage('Undid the last move.'); save()
  }
  const redo = () => {
    if (completed.current || before.current) return
    const next = history.redo(current.current)
    if (!next) return
    clearReview(); change(next); setMessage('Redid the last move.'); save()
  }
  const reset = () => {
    if (completed.current || before.current || !current.current.some(Boolean)) return
    restartAttempt()
    setSelection([])
    clearReview(); history.remember(current.current); change(createTentsGame(board))
    setMessage('Board cleared. Undo brings it back; total time and hints are kept.'); save()
  }
  /**
   * A met clue was activated. The whole line is one move through the same
   * begin/apply/end transaction as a stroke: the domain transition refuses
   * below/over-quota lines and returns the same array when there is nothing to
   * grass, and that no-op returns here before any snapshot, history entry or
   * write. The click never reaches the board's painting gestures, and the
   * brush, selection and highlight state are left untouched.
   */
  const grassLine = (line: TentsLineRef) => {
    if (completed.current || before.current) return
    const previous = current.current
    const next = grassEmptyInLine(board, previous, line)
    if (next === previous) return
    begin(); change(next); end(false)
    if (!completed.current) {
      const name = line.kind === 'row' ? `Row ${line.index + 1}` : `Column ${line.index + 1}`
      setMessage(`${name}: remaining unknown cells marked as grass. Undo brings them back.`)
    }
  }
  const requestHint = () => {
    if (completed.current || before.current) return
    setProgressCheck(null); setCorrection(null); setConflictEvidence(null)
    const result = findTentsHint(board, current.current)
    setHint(result.kind === 'hint' ? result.hint : null)
    if (result.kind === 'hint') { hintsUsed.current += 1; setShownHints(hintsUsed.current); save() }
    if (result.kind === 'contradiction') setConflictEvidence(result.evidence)
    setMessage(result.kind === 'contradiction' ? result.evidence.reason
      : result.kind === 'none' ? 'These rules found no further deduction. This does not prove guessing is necessary.' : '')
  }
  const checkProgress = () => {
    if (completed.current || before.current) return
    clearReview(); setMessage('')
    setProgressCheck(current.current.some(Boolean) ? checkTentsEntries(board, current.current) : { kind: 'empty' })
  }
  const revealCheckedMistake = () => {
    if (completed.current || before.current || progressCheck?.kind !== 'mistake') return
    const check = checkTentsEntries(board, current.current)
    if (check.kind !== 'mistake' || check.cell !== progressCheck.cell) { setProgressCheck(null); return }
    setProgressCheck(null)
    setCorrection({ cell: check.cell, reasons: [`The mark at ${tentsCellName(board, check.cell).toLowerCase()} disagrees with the verified unique solution. Clear it before continuing.`] })
    hintsUsed.current += 1; setShownHints(hintsUsed.current); save()
  }
  const dismissHint = () => {
    const source = correction ? checkButton : hintButton
    clearReview(); source.current?.focus({ preventScroll: true })
  }
  const acceptCorrection = () => {
    if (!correction || completed.current || before.current) return
    const check = checkTentsEntries(board, current.current)
    if (check.kind !== 'mistake' || check.cell !== correction.cell) { dismissHint(); return }
    begin(); apply(correction.cell, 0); end(false)
    if (!completed.current) setMessage('Mark cleared. Undo brings it back.')
    checkButton.current?.focus({ preventScroll: true })
  }
  const showHintCell = () => {
    const cell = stage.current?.querySelector<HTMLButtonElement>('[data-hint="target"]')
    cell?.focus({ preventScroll: true }); cell?.scrollIntoView({ block: 'center' })
  }
  const acceptHint = () => {
    if (!hint || completed.current || before.current) return
    begin(); apply(hint.cell, hint.value); end(false)
    if (!completed.current) setMessage('Hint applied. Undo restores the previous board.')
    hintButton.current?.focus({ preventScroll: true })
  }

  const share = async (variant: 'result' | 'solution') => {
    if (!puzzle) return
    const counted = firstSolve ?? { elapsedMs: elapsed, hints: hintsUsed.current }
    const result = { puzzleId: puzzle.id, puzzleType: 'tents' as const, width: board.size, height: board.size,
      elapsedMs: counted.elapsedMs, hints: counted.hints, streak,
      link: puzzleShareLink(puzzle.id) }
    const text = variant === 'solution' ? buildTentsSolutionShareText(result, board, game) : buildShareText(result)
    const ok = await copyText(text)
    setCopied(ok ? variant : 'failed')
    setShareText(ok ? null : text)
    setMessage(ok ? (variant === 'solution' ? 'Share text with the solution copied — that one gives the puzzle away.' : 'Share text copied to the clipboard.')
      : 'Could not reach the clipboard — the share text is shown below, ready to copy.')
  }

  const progressMessage = progressCheck === null ? ''
    : progressCheck.kind === 'empty' ? 'Place a tent or mark grass before checking your progress.'
      : progressCheck.kind === 'unverified' ? 'We could not verify a unique solution for this puzzle, so progress cannot be checked.'
        : progressCheck.kind === 'correct' ? 'Your tents and grass are correct so far.'
          : 'At least one tent or grass mark is incorrect.'

  return <div className="tents-game" ref={stage}>
    <div className="tents-workspace">
      <div className="tents-controls">
        <GameplayToolbar time={time} hints={shownHints}
          undo={undo} undoDisabled={solved || !history.canUndo} redo={redo} redoDisabled={solved || !history.canRedo}
          reset={reset} resetDisabled={solved || !game.some(Boolean)}>
          <button ref={hintButton} className="tool-button" type="button" onClick={requestHint} disabled={solved}
            aria-label="Get an explained hint" aria-expanded={hint !== null} aria-controls={hint ? hintId : undefined}>Hint</button>
          <button ref={checkButton} className="tool-button" type="button" aria-label="Check progress" disabled={solved} onClick={checkProgress}>Check</button>
        </GameplayToolbar>
        <CheckResult visible={!!progressCheck} message={progressMessage}
          onReveal={progressCheck?.kind === 'mistake' ? revealCheckedMistake : undefined} />
        <ToolPicker className="tents-picker" label="Board tool"
          tools={[1, 2, 0, 'highlight'] as const} selected={brush} disabled={solved} onPick={setBrush}
          name={value => value === 1 ? 'Tent' : value === 2 ? 'Grass' : value === 0 ? 'Eraser' : 'Highlight'}>
          {value => <><TentsSymbol kind={value === 1 ? 'tent' : value === 2 ? 'grass' : value === 0 ? 'erase' : 'highlight'} /><span>{value === 1 ? 'Tent' : value === 2 ? 'Grass' : value === 0 ? 'Erase' : 'Highlight'}</span></>}
        </ToolPicker>
        {solved && <p className="trio-mode">{'All trees have a tent.'}</p>}
        {selection.length > 0 && <button className="tool-button tents-clear-selection" type="button" onClick={() => setSelection([])}>Clear highlights</button>}
      </div>
      <TentsBoard board={board} game={game} brush={brush} locked={solved} conflicts={conflicts} hint={hint} correctionCell={correction?.cell ?? null}
        selection={{ cells: selection, onSelect: (cell, mode) => setSelection(previous => mode === 'add'
          ? previous.includes(cell) ? previous : [...previous, cell]
          : previous.includes(cell) ? previous.filter(selected => selected !== cell) : [...previous, cell]) }}
        instructionsId={hint || correction ? `${instructionsId} ${hintId}` : instructionsId} onBegin={begin} onApply={apply} onEnd={end} onUndo={undo} onRedo={redo} onHint={requestHint} onGrassLine={grassLine} />
    </div>
    <p className={`trio-feedback${conflicts.size ? ' error' : ''}`} role="status">{solved
      ? message || `Solved in ${formatTime(elapsed)} with ${result.hints} hint${result.hints === 1 ? '' : 's'}!${daily ? '' : ' Choose another board to keep playing.'}`
      : conflictEvidence ? message : conflicts.size ? 'Check the highlighted tents: some touch, exceed a line count or cannot each be paired with a different tree.' : message || '\u00a0'}</p>
    {daily && <SolvedPanel puzzleId={puzzle?.id} candidate={candidate} solved={solved} firstSolve={firstSolve} streak={streak} retrySave={retry} copied={copied} shareText={shareText} onShare={share} />}
    {hint && <HintPanel id={hintId} title={hint.value === 1 ? 'Place a tent' : 'Mark grass'} location={tentsCellName(board, hint.cell)}
      lesson={saving ? tentsHintLesson(hint) : undefined} puzzleId={puzzle?.id}
      resume={{ id: board.id, state: hintState, signature: hintSignature(hint) }}
      reasons={reasons} effect="Uses your tents and grass as assumptions. A mistaken grass mark can mislead hints."
      onApply={acceptHint} onDismiss={dismissHint} onShowCell={showHintCell} />}
    {correction && <HintPanel id={hintId} title="Clear this mark" location={tentsCellName(board, correction.cell)}
      reasons={correction.reasons} effect="Apply clears only this mark. The cell stays empty."
      onApply={acceptCorrection} onDismiss={dismissHint} onShowCell={showHintCell} />}
    {!saving && (!solved || retry) && <p className="status error" role="status">Progress can&rsquo;t be saved. Keep this page open to retain your attempt.</p>}
    <details className="game-help">
      <summary>How to play and keyboard shortcuts</summary>
      <p className="word-note" id={instructionsId}>Pair every tree with one tent directly above, below, left or right. Match the line counts. Tents cannot touch, even diagonally. Grass marks are optional.</p>
      <p className="word-note">Pick a mark, then tap or drag. Choose Highlight to select cells without changing marks; drag, Shift-click or Shift-arrow to highlight multiple cells, and Space or Enter to toggle the focused cell. Arrows move; 1 or T places a tent; 2 or G marks grass; Delete erases; H explains a hint. When a row or column holds exactly its count its clue is highlighted — tap it, or focus it and press Enter, to grass the rest of the line. Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z redoes.</p>
    </details>
  </div>
}
