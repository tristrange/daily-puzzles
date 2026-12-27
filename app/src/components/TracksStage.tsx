import { CheckResult, GameplayToolbar } from './GameplayToolbar'
import { usePublishedSolve } from '../lib/usePublishedSolve'
import { usePlayClock } from '../lib/usePlayClock'
import { hintSignature, useReturnedHint } from '../lib/hintReturn'
/** Track pieces and directional rules need their own stage; controls and hint presentation are shared. */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { formatTime } from '../domain/game'
import type { Puzzle } from '../domain/puzzle'
import type { TrackGrid } from '../domain/tracks'
import {
  applyBrush,
  CROSS,
  MAYBE,
  TRACK_CELL_NAME,
  clearCell,
  createTracksGame,
  crossEmptyInLine,
  isEmpty,
  isTracksSolved,
  paintBrush,
  resetGame,
  isFault,
  type TrackBrush,
  type TrackConflict,
  type TrackLineRef,
  trackConflicts,
  type TracksGame,
} from '../domain/tracksGame'
import type { SolveRecord } from '../lib/stats'
import { clearTrackProgress, readTrackProgress, storeTrackProgress } from '../lib/trackProgress'
import {
  buildShareText,
  buildSolutionShareText,
  copyText,
  puzzleShareLink,
  type ShareResult,
} from '../lib/share'
import { TrackPicker } from './TrackPicker'
import { TracksBoard } from './TracksBoard'
import { SolvedPanel } from './SolvedPanel'
import { HintPanel } from './HintPanel'
import { applyTrackHint, findTrackHint, trackCellName, type TrackHint } from '../domain/trackHints'
import { applyRouteStroke } from '../domain/trackRoute'
import { checkTracksEntries, type TracksEntryCheck } from '../domain/tracksCheck'
import { trackHintLesson } from '../domain/hintLessons'
import { useMoveHistory } from '../lib/useMoveHistory'

export function TracksStage({
  puzzle,
  grid,
  timeZone,
}: {
  puzzle: Puzzle
  grid: TrackGrid
  timeZone: string
}) {
  const [initialProgress] = useState(() => readTrackProgress(puzzle.id, grid))
  const [game, setGame] = useState<TracksGame>(() => initialProgress?.game ?? createTracksGame(grid))
  const [initiallySolved] = useState(() => isTracksSolved(game))
  const stage = useRef<HTMLDivElement>(null)
  const hintButton = useRef<HTMLButtonElement>(null)
  const checkButton = useRef<HTMLButtonElement>(null)
  const hintId = useId()
  const instructionsId = useId()
  const hintState = JSON.stringify([grid.width, grid.height, grid.rowClues, grid.colClues, grid.givens, game.pieces])
  const returnedHint = useReturnedHint(puzzle.id, hintState, () => {
    const result = findTrackHint(game)
    return result.kind === 'hint' ? result.hint : null
  })
  const [hint, setHint] = useState<TrackHint | null>(returnedHint)
  const [hintMessage, setHintMessage] = useState('')
  const [progressCheck, setProgressCheck] = useState<TracksEntryCheck | { kind: 'empty' } | null>(null)
  const [correction, setCorrection] = useState<{ cell: number; reasons: readonly string[] } | null>(null)
  const hintReasons = useMemo(() => ({
    reasons: hint ? [hint.steps.at(-1)!.reason] : [],
    supportingReasons: hint?.steps.slice(0, -1).map((step) => step.reason) ?? [],
  }), [hint])
  const [shownHints, setShownHints] = useState(initialProgress?.hints ?? 0)
  const hintsUsed = useRef(initialProgress?.hints ?? 0)
  const clearHint = () => { setHint(null); setHintMessage('') }
  const clearReview = () => { clearHint(); setProgressCheck(null); setCorrection(null) }
  const history = useMoveHistory<TracksGame>()
  const [announcement, setAnnouncement] = useState('')
  const [finished, setFinished] = useState(false)
  const [savingAvailable, setSavingAvailable] = useState(true)
  const { save, retry, firstSolve, candidate, streak } = usePublishedSolve(timeZone, { clearProgress: () => clearTrackProgress(puzzle.id) })
  const [copied, setCopied] = useState<'idle' | 'result' | 'solution' | 'failed'>('idle')
  const [shareText, setShareText] = useState<string | null>(null)
  // What a click puts in a cell. Kept here rather than inside the board because
  // the picker and the board are two controls over one choice, and neither owns it.
  const [brush, setBrush] = useState<TrackBrush>(1)
  // When on, a drag traces a route and infers pieces from the gesture rather
  // than painting the picked brush. Off by default: the brush drag paints notes
  // across cells, which route drawing does not replace.
  const [drawMode, setDrawMode] = useState(false)
  const strokeStart = useRef<TracksGame | null>(null)
  const currentGame = useRef(game)
  const completed = useRef(false)

  const { time, settle, stop, restartAttempt } = usePlayClock(initialProgress ?? { elapsedMs: 0 }, time => {
    setSavingAvailable(storeTrackProgress(puzzle.id, strokeStart.current ?? currentGame.current, time, hintsUsed.current))
  })
  const elapsed = time.elapsedMs

  // Nothing is flagged until the player has placed something. The givens are
  // pieces, and a given whose far end faces an empty cell is an unfinished board
  // rather than a mistake — but a red cell on load reads as "this puzzle is
  // broken", and the marks board never starts that way. The glyph says which way
  // an end is pointing, so the information is not lost; it is just not an alarm.
  const placed = !isEmpty(game)
  const conflictList = useMemo(
    () => (placed ? trackConflicts(game).filter((c) => isFault(c.rule)) : []),
    [game, placed],
  )
  const solved = initiallySolved || finished
  const shownTime = elapsed

  // The one place a solve is recorded, so a board that arrives already solved and
  // one the player finishes take the same path. Defensive today — the generator
  // never gives away a whole route, checked over 300 boards — but the failure it
  // prevents is silent: the board renders locked, the clock runs on, and nothing
  // is ever stored.
  const recordSolve = useCallback((when: number, before?: TracksGame) => {
    if (completed.current) return
    completed.current = true
    const stoppedTime = stop()
    setFinished(true)
    const record: SolveRecord = { id: puzzle.id, puzzleType: puzzle.puzzleType, size: grid.width,
      ...stoppedTime, hints: hintsUsed.current, solvedAt: when }
    // Stored under the cross-tab lock; firstSolve comes from the same locked
    // read, so a replay can be told why its time was not kept. When the write
    // does not land, the pre-solve board goes back so the attempt survives.
    void save(record).then((persisted) => {
      if (!persisted && before) setSavingAvailable(storeTrackProgress(puzzle.id, before, stoppedTime, hintsUsed.current))
    })
    setAnnouncement(`Solved in ${formatTime(stoppedTime.elapsedMs)}!`)
  }, [grid.width, puzzle.id, puzzle.puzzleType, stop, save])

  // An initially solved board still needs its solve recorded. The ref also
  // prevents Strict Mode from recording it twice before React rerenders.
  useEffect(() => {
    if (!initiallySolved) return
    // Recording an initially solved board synchronizes local stats and the leaderboard.
    // oxlint-disable-next-line react/set-state-in-effect
    recordSolve(Date.now())
  }, [initiallySolved, recordSolve])

  const applyGame = (next: TracksGame, before: TracksGame = game) => {
    // A no-op records nothing. `applyBrush` and `clearCell` both return the state
    // unchanged for a given, and either brush over an already-empty cell does the
    // same, so a click on a given would otherwise enable Undo and displace a real
    // move from the bounded history — and an Undo that appears to do nothing is
    // worse than no Undo at all. The marks board has the same rule in `endStroke`.
    if (completed.current || strokeStart.current !== null || next === before) return
    clearReview()
    history.remember(before)
    currentGame.current = next
    setGame(next)
    if (isTracksSolved(next)) recordSolve(Date.now(), before)
    else setSavingAvailable(storeTrackProgress(puzzle.id, next, settle(), hintsUsed.current))
  }

  /** A press landed. The whole stroke, drag or click, is one move from here. */
  const beginStroke = () => {
    clearReview()
    strokeStart.current = currentGame.current
  }

  /** Live feedback while dragging: no history, the stroke is not over yet. */
  const paint = (cell: number, withBrush: TrackBrush) => {
    const next = paintBrush(currentGame.current, cell, withBrush)
    currentGame.current = next
    setGame(next)
  }

  /** Live preview while drawing a route: infer pieces from the pre-stroke
   *  snapshot, never from the already-mutated live state, so backtracking
   *  cleanly withdraws cells and endpoint shapes never depend on prior
   *  preview frames. No history, no persistence — the stroke is not over. */
  const previewRoute = (path: readonly number[]) => {
    const base = strokeStart.current ?? currentGame.current
    const next = applyRouteStroke(base, path)
    currentGame.current = next
    setGame(next)
  }

  /**
   * A route stroke ended. The whole traced path is one move: compute the result
   * from the pre-stroke snapshot. A no-op or fully retracted path restores the
   * snapshot explicitly — `applyGame`'s early return on `next === before`
   * would otherwise leave phantom preview state on screen and in
   * `currentGame`.
   */
  const commitRoute = (path: readonly number[]) => {
    const before = strokeStart.current
    strokeStart.current = null
    if (before === null) return
    const next = applyRouteStroke(before, path)
    if (next === before) {
      // No-op or fully retracted: restore the snapshot in case a preview left
      // phantom state. No history entry, no persistence write.
      currentGame.current = before
      setGame(before)
      return
    }
    applyGame(next, before)
  }

  /**
   * A route stroke was cancelled (pointercancel). Restore the pre-stroke
   * snapshot with no history entry and no persistence write — the gesture
   * simply never happened.
   */
  const cancelRoute = () => {
    const before = strokeStart.current
    strokeStart.current = null
    if (before === null) return
    currentGame.current = before
    setGame(before)
  }

  /**
   * A press that never became a drag is a click, and the board has already painted
   * its first cell, so the brush is applied from the pre-press snapshot instead of
   * from the live state. A real drag is already on screen and just needs
   * committing.
   */
  const endStroke = (clickedCell: number | null, withBrush: TrackBrush) => {
    const before = strokeStart.current
    strokeStart.current = null
    if (before === null) return
    if (clickedCell === null) {
      // A stroke over cells already holding what the brush puts there changed
      // nothing, and `applyGame` drops the no-op rather than the history.
      applyGame(currentGame.current, before)
      return
    }
    applyGame(applyBrush(before, clickedCell, withBrush), before)
  }

  const undo = () => {
    if (solved || strokeStart.current !== null) return
    const previous = history.undo(game)
    if (previous === undefined) return
    clearReview()
    currentGame.current = previous
    setGame(previous)
    setSavingAvailable(storeTrackProgress(puzzle.id, previous, settle(), hintsUsed.current))
    setAnnouncement('Undid the last move.')
  }

  const redo = () => {
    if (solved || strokeStart.current !== null) return
    const next = history.redo(game)
    if (next === undefined) return
    clearReview()
    currentGame.current = next
    setGame(next)
    setSavingAvailable(storeTrackProgress(puzzle.id, next, settle(), hintsUsed.current))
    setAnnouncement('Redid the last move.')
  }

  const reset = () => {
    if (solved || strokeStart.current !== null || isEmpty(game)) return
    restartAttempt()
    applyGame(resetGame(game))
    setAnnouncement('Board cleared. Undo brings it back.')
  }

  /**
   * A met clue was activated. The whole line is one move: the domain transition
   * refuses below/over-quota lines and returns the same object when there is
   * nothing to cross, and `applyGame` drops that no-op without history, write
   * or clock movement. Drawing mode and any live stroke are left untouched.
   */
  const crossLine = (line: TrackLineRef) => {
    if (completed.current || solved || strokeStart.current !== null) return
    const before = currentGame.current
    const next = crossEmptyInLine(before, line)
    if (next === before) return
    applyGame(next, before)
    const name = line.kind === 'row' ? `Row ${line.index + 1}` : `Column ${line.index + 1}`
    setAnnouncement(`${name}: remaining empty cells marked as no track. Undo brings them back.`)
  }

  const requestHint = () => {
    if (completed.current || solved || strokeStart.current !== null) return
    setProgressCheck(null); setCorrection(null)
    const result = findTrackHint(currentGame.current)
    setHint(result.kind === 'hint' ? result.hint : null)
    const message = result.kind === 'contradiction'
      ? 'Your tracks and crosses lead to a contradiction. Check your entries or Undo before asking for a hint.'
      : result.kind === 'none' ? 'These hint techniques found no further deduction. This does not prove that guessing is necessary.' : ''
    setHintMessage(message)
    setAnnouncement(message)
    if (result.kind === 'hint') {
      hintsUsed.current += 1; setShownHints(hintsUsed.current)
      setSavingAvailable(storeTrackProgress(puzzle.id, currentGame.current, settle(), hintsUsed.current))
    }
  }
  const checkProgress = () => {
    if (completed.current || solved || strokeStart.current !== null) return
    clearReview(); setAnnouncement('')
    setProgressCheck(isEmpty(currentGame.current) ? { kind: 'empty' } : checkTracksEntries(currentGame.current))
  }
  const revealCheckedMistake = () => {
    if (completed.current || solved || strokeStart.current !== null || progressCheck?.kind !== 'mistake') return
    const check = checkTracksEntries(currentGame.current)
    if (check.kind !== 'mistake' || check.cell !== progressCheck.cell) { setProgressCheck(null); return }
    setProgressCheck(null)
    setCorrection({ cell: check.cell, reasons: [`The mark at ${trackCellName(grid, check.cell).toLowerCase()} disagrees with the verified unique solution. Clear it before continuing.`] })
    hintsUsed.current += 1; setShownHints(hintsUsed.current)
    setSavingAvailable(storeTrackProgress(puzzle.id, currentGame.current, settle(), hintsUsed.current))
  }
  const dismissHint = () => {
    const source = correction ? checkButton : hintButton
    clearReview(); source.current?.focus({ preventScroll: true })
  }
  const acceptCorrection = () => {
    if (!correction || completed.current || solved || strokeStart.current !== null) return
    const before = currentGame.current, check = checkTracksEntries(before)
    if (check.kind !== 'mistake' || check.cell !== correction.cell) { dismissHint(); return }
    applyGame(clearCell(before, correction.cell), before)
    setAnnouncement('Mark cleared. Undo brings it back.')
    checkButton.current?.focus({ preventScroll: true })
  }
  const showHintCell = () => {
    const target = stage.current?.querySelector<HTMLElement>('[data-hint="target"]')
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'center' })
  }
  const acceptHint = () => {
    if (!hint || completed.current || solved || strokeStart.current !== null) return
    const before = currentGame.current, next = applyTrackHint(before, hint)
    if (next === before) { dismissHint(); return }
    applyGame(next, before)
    if (isTracksSolved(next)) stage.current?.querySelector<HTMLElement>(`[data-cell="${hint.cell}"]`)?.focus({ preventScroll: true })
    else { setAnnouncement('Hint applied. Undo restores your previous board.'); hintButton.current?.focus({ preventScroll: true }) }
  }

  const share = async (variant: 'result' | 'solution') => {
    const counted = firstSolve ?? { elapsedMs: shownTime, hints: hintsUsed.current }
    const result: ShareResult = {
      puzzleId: puzzle.id,
      width: grid.width,
      height: grid.height,
      puzzleType: puzzle.puzzleType,
      elapsedMs: counted.elapsedMs,
      hints: counted.hints,
      streak,
      link: puzzleShareLink(puzzle.id),
    }
    const text =
      variant === 'solution'
        ? buildSolutionShareText(result, grid, game.pieces)
        : buildShareText(result)
    const ok = await copyText(text)
    setCopied(ok ? variant : 'failed')
    if (!ok) {
      setShareText(text)
      setAnnouncement('Could not reach the clipboard — the share text is shown below, ready to copy.')
      return
    }
    setShareText(null)
    setAnnouncement(
      variant === 'solution'
        ? 'Share text with the solution copied — that one gives the puzzle away.'
        : 'Share text copied to the clipboard.',
    )
  }

  // Said in terms of the rules that actually fired. One message for all of them
  // would send a player to fix joins when the board is joined and a clue is
  // wrong, which is the same fault-naming mistake the per-cell labels had.
  const statusTextFor = (faults: readonly TrackConflict[]): string => {
    const joins = faults.some((f) => f.rule === 'mismatched-end')
    const counts = faults.some((f) => f.rule === 'row-count' || f.rule === 'col-count')
    if (joins && counts) return 'Some track does not meet, and a line is over its count.'
    if (joins) return 'Some track does not meet — fix it.'
    if (counts) return 'A line holds more than its count — clear a track or undecided cell.'
    return 'Too many track ends run off the grid.'
  }

  const progressMessage = progressCheck === null ? ''
    : progressCheck.kind === 'empty' ? 'Add a track or mark before checking your progress.'
      : progressCheck.kind === 'unverified' ? 'We could not verify a unique solution for this puzzle, so progress cannot be checked.'
        : progressCheck.kind === 'correct' ? 'Your tracks and marks are correct so far.'
          : 'At least one track or mark is incorrect.'

  return (
    <div className="tracks-game" ref={stage}>
      <div className="tracks-workspace" style={{ '--track-ratio': grid.width / grid.height } as React.CSSProperties}>
        <div className="tracks-controls">
          <GameplayToolbar time={time} hints={shownHints}
            undo={undo} undoDisabled={!history.canUndo || solved} redo={redo} redoDisabled={!history.canRedo || solved}
            reset={reset} resetDisabled={isEmpty(game) || solved}>
            <button ref={hintButton} type="button" className="tool-button" onClick={requestHint}
              disabled={solved} aria-label="Get an explained hint" aria-expanded={hint !== null}
              aria-controls={hint ? hintId : undefined}>Hint</button>
            <button ref={checkButton} type="button" className="tool-button" onClick={checkProgress}
              disabled={solved} aria-label="Check progress">Check</button>
          </GameplayToolbar>
          <CheckResult visible={!!progressCheck} message={progressMessage}
            onReveal={progressCheck?.kind === 'mistake' ? revealCheckedMistake : undefined} />
          {!savingAvailable && (!solved || retry) && (
            <p className="status error" role="status">
              Progress can&rsquo;t be saved in this browser. Keep this page open to retain it.
            </p>
          )}
          <TrackPicker brush={brush} onPick={setBrush} disabled={solved} />
          <button
            type="button"
            className="tool-button draw-mode-toggle"
            aria-pressed={drawMode}
            onClick={() => setDrawMode((mode) => !mode)}
            disabled={solved}
          >
            Draw route
          </button>
        </div>
        <TracksBoard
          grid={grid}
          game={game}
          hint={hint}
          correctionCell={correction?.cell ?? null}
          hintId={hint || correction ? hintId : undefined}
          instructionsId={instructionsId}
          onRequestHint={requestHint}
          conflicts={conflictList}
          locked={solved}
          brush={brush}
          onBrush={(cell, withBrush) => applyGame(applyBrush(game, cell, withBrush))}
          onClear={(cell) => applyGame(clearCell(game, cell))}
          onUndo={undo}
          onRedo={redo}
          onGestureStart={beginStroke}
          onPaint={paint}
          onGestureEnd={endStroke}
          drawMode={drawMode}
          onRoutePreview={previewRoute}
          onRouteCommit={commitRoute}
          onRouteCancel={cancelRoute}
          onCrossLine={crossLine}
        />
      </div>
      <p className="hint-text">
        {solved
          ? `Solved in ${formatTime(shownTime)}`
          : conflictList.length > 0
            ? statusTextFor(conflictList)
            : hintMessage || ' '}
      </p>
      {hint && <HintPanel id={hintId} location={trackCellName(grid, hint.cell)}
        lesson={savingAvailable ? trackHintLesson(hint) : undefined} puzzleId={puzzle.id}
        resume={{ id: puzzle.id, state: hintState, signature: hintSignature(hint) }}
        title={hint.brush === CROSS ? 'Rule out track' : hint.brush === MAYBE ? 'Mark definite track' : `Place ${TRACK_CELL_NAME[hint.brush]}`}
        reasons={hintReasons.reasons} supportingReasons={hintReasons.supportingReasons} effect={`${hint.brush === MAYBE ? 'Apply puts ? in this cell. It counts as track; choose its direction later. ' : ''}Uses your placed tracks, ? cells and crosses as starting assumptions.`}
        onApply={acceptHint} onDismiss={dismissHint} onShowCell={showHintCell} />}
      {correction && <HintPanel id={hintId} location={trackCellName(grid, correction.cell)}
        title="Clear this mark" reasons={correction.reasons}
        effect="Apply clears only this mark. The cell stays empty."
        onApply={acceptCorrection} onDismiss={dismissHint} onShowCell={showHintCell} />}
      <SolvedPanel
        puzzleId={puzzle.id} candidate={candidate}
        solved={solved}
        firstSolve={firstSolve}
        streak={streak}
        retrySave={retry}
        copied={copied}
        shareText={shareText}
        onShare={share}
      />
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
      <details className="game-help">
        <summary>How to play and keyboard shortcuts</summary>
        <p className="word-note" id={instructionsId}>Build one continuous track between the two fixed ends, meeting every row and column count exactly. Track arms must meet matching arms; given pieces cannot change.</p>
        <p className="word-note">Pick a piece, note or eraser, then tap or drag; turn on Draw route to drag a route instead. Arrows move; 1–6 place pieces; X marks no track; ? marks undecided track; Delete erases; H explains a hint. When a row or column holds exactly its count its clue is highlighted — tap it, or focus it and press Enter, to cross out the rest of the line. Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z redoes.</p>
      </details>
    </div>
  )
}
