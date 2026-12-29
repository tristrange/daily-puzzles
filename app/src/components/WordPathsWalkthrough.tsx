import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { clearTrace, isWordSolved, removeWord, spellPath, submitWord, traceCell, undoWord, type WordGame } from '../domain/wordGame'
import {
  WORD_PATHS_WALKTHROUGH_GRID,
  WORD_PATHS_WALKTHROUGH_STEPS,
  WORD_PATHS_WALKTHROUGH_TOOLS,
  wordPathsWalkthroughInitial,
  wordPathsWalkthroughRehearsalComplete,
  wordPathsWalkthroughSnapshot,
} from '../domain/wordPathsWalkthrough'
import { WalkthroughShell, WalkthroughTools } from './WalkthroughShell'
import './WordPathsWalkthrough.css'

/**
 * The interactive Word Paths first-run walkthrough. Steps through a compact
 * certified 4×4 practice board from empty to solved, showing only words the
 * public-clue teaching engine proves forced (see domain/wordPathsWalkthrough.ts
 * and its tests), plus one engine-certified mistake what-if.
 *
 * The board reuses the exact production visual primitives from
 * App.css — the same `.board`, `.word-board`, `.word-row`, `.word-cell`,
 * `.word-slots` and `.word-selection` classes, the same selected/accepted
 * fills and order badges — so the teaching board is visually identical to the
 * live game. It is deliberately not the live `WordPathsBoard`: no persistence,
 * no timer, no hints, no undo history. Practice cells carry `data-wt-cell`
 * rather than the live board's `data-cell`, so test and assistive selectors
 * for the real board never collide with the practice board.
 *
 * Rehearsals apply the real selection rules through the same synchronous
 * domain functions the live board calls: `traceCell` for every tap, drag step
 * and Space press, `submitWord` for Submit, Enter and drag release, `clearTrace`
 * for Clear and Escape, `undoWord` for Undo and `removeWord` for tapping an
 * accepted word's slot. Non-adjoining taps are ignored, re-tapped letters
 * truncate the trace, blocked and accepted cells cannot be selected, and only
 * dictionary words of a listed length are accepted — exactly the live rules.
 * The one deliberate staging difference: drag tracing is clamped to prefixes
 * of the taught path (so a practice drag always commits a correct prefix),
 * and the trace-only step does not submit on release so the selection can be
 * inspected; every submit step submits on release exactly like the live board.
 * Fast gestures match the live board (PR #310): coalesced pointer moves are
 * processed when available, and a release that lands on an unobserved
 * straight-line gap fills the intermediate cells through the same clamped
 * selection; an unobserved diagonal turn stays ambiguous and cancels rather
 * than inventing a bend.
 * All state is in-memory; nothing here writes game progress, stats, hints or
 * scores.
 */

export type WordPathsWalkthroughProps = {
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: (() => void) | undefined
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string | undefined
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean | undefined
}

const grid = WORD_PATHS_WALKTHROUGH_GRID
const steps = WORD_PATHS_WALKTHROUGH_STEPS
const FIRST_LETTER_CELL = grid.letters.findIndex((letter) => letter !== null)

export function WordPathsWalkthrough({ onDone, doneLabel = 'Start playing', showNavigation = true }: WordPathsWalkthroughProps) {
  const [stepIndex, setStepIndex] = useState(0)
  /** Step indices whose rehearsal the learner has completed. */
  const [rehearsed, setRehearsed] = useState<ReadonlySet<number>>(new Set())
  const [confirmed, setConfirmed] = useState(false)
  /** The live practice game; opens on the step's initial state. */
  const [game, setGame] = useState<WordGame>(() => wordPathsWalkthroughInitial(grid, steps[0]!))
  const gameRef = useRef(game)
  /** Real submit/remove feedback, shown like the live board's message line. */
  const [message, setMessage] = useState('')
  /** Roving focus cell for keyboard tracing. */
  const [focus, setFocus] = useState(FIRST_LETTER_CELL)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const boardRef = useRef<HTMLDivElement>(null)
  const stroke = useRef<{
    id: number; first: number; x: number; y: number; dragged: boolean
    before: readonly number[]; path: readonly number[]
  } | null>(null)

  const step = steps[stepIndex]!
  const rehearse = step.rehearse
  const rehearseDone = rehearsed.has(stepIndex)
  const active = rehearse !== undefined && !rehearseDone

  const highlight = useMemo(() => new Set(step.highlightCells ?? []), [step.highlightCells])
  const support = useMemo(() => new Set(step.supportCells ?? []), [step.supportCells])
  const stranded = useMemo(() => new Set(step.strandedCells ?? []), [step.strandedCells])

  // Keep DOM focus on the roving cell while the board holds focus (mirrors
  // the live board's focus effect).
  useEffect(() => {
    if (boardRef.current?.contains(document.activeElement)) {
      boardRef.current.querySelector<HTMLElement>(`[data-wt-cell="${focus}"]`)?.focus()
    }
  }, [focus])

  const completeRehearsal = () => {
    // Move focus before the rehearsal buttons unmount, so keyboard navigation
    // and Escape remain inside the dialog.
    headingRef.current?.focus({ preventScroll: true })
    const snapshot = wordPathsWalkthroughSnapshot(grid, step)
    gameRef.current = snapshot
    setGame(snapshot)
    setRehearsed((prev) => new Set(prev).add(stepIndex))
    setConfirmed(true)
    setMessage('')
    stroke.current = null
  }

  const applyGame = (next: WordGame) => {
    if (active && wordPathsWalkthroughRehearsalComplete(step, next)) {
      completeRehearsal()
      return
    }
    gameRef.current = next
    setGame(next)
  }

  const goTo = (index: number) => {
    const next = steps[index]!
    stroke.current = null
    setStepIndex(index)
    const initial = wordPathsWalkthroughInitial(grid, next)
    gameRef.current = initial
    setGame(initial)
    setConfirmed(false)
    setMessage('')
    setFocus(FIRST_LETTER_CELL)
    // The destination reopens at its initial state, so drop its rehearsal
    // completion (and every later step's): the learner must be able to redo
    // it. Only strictly earlier completed steps stay marked.
    setRehearsed((prev) => new Set([...prev].filter((i) => i < index)))
  }

  /** One selection change through the real `traceCell` rule. */
  const selectCell = (cell: number) => {
    if (!active) return
    const next = traceCell(gameRef.current, cell)
    if (next === gameRef.current) return
    setMessage('')
    applyGame(next)
  }

  /** Submit through the real `submitWord` rule (Submit button, Enter, drag release). */
  const submit = () => {
    if (!active || rehearse?.kind !== 'submit') return
    const result = submitWord(gameRef.current)
    setMessage(result.message)
    if (result.accepted) applyGame(result.game)
  }

  const clear = () => {
    if (!active) return
    applyGame(clearTrace(gameRef.current))
    setMessage('Selection cleared.')
  }

  const undo = () => {
    if (!active) return
    applyGame(undoWord(gameRef.current))
    setMessage('Undid the last move.')
  }

  /** Remove an accepted word by tapping its slot — the real `removeWord` rule. */
  const remove = (length: number) => {
    if (!active) return
    const path = gameRef.current.words.find((word) => word.length === length)
    if (!path) return
    applyGame(removeWord(gameRef.current, path.length))
    setMessage(`Removed ${spellPath(grid, path)}. Undo brings it back.`)
  }

  const cellAtPoint = (x: number, y: number): number | null => {
    const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-wt-cell]')
    if (!element || !boardRef.current?.contains(element)) return null
    const cell = Number(element.dataset['wtCell'])
    return Number.isInteger(cell) ? cell : null
  }

  const cancelStroke = () => {
    const current = stroke.current
    if (!current) return
    stroke.current = null
    // Restore the pre-stroke selection, like the live board's cancel.
    applyGame({ ...gameRef.current, trace: [...current.before] })
    if (boardRef.current?.hasPointerCapture(current.id)) boardRef.current.releasePointerCapture(current.id)
  }

  /**
   * One drag selection change through the real `traceCell` rule, clamped to
   * prefixes of the taught path so every committed practice state is a
   * correct one (tap input stays fully real). Returns null when the step is
   * rejected or would leave the taught prefix.
   */
  const traceDragCell = (cell: number): WordGame | null => {
    const next = traceCell(gameRef.current, cell)
    if (next === gameRef.current) return null
    const path = rehearse?.path
    if (!path) return null
    const clamped = next.trace.length <= path.length && next.trace.every((c, i) => c === path[i])
    return clamped ? next : null
  }

  const onCellPointerDown = (event: ReactPointerEvent<HTMLButtonElement>, cell: number) => {
    if (!active || !event.isPrimary || stroke.current !== null) { cancelStroke(); return }
    if (event.button !== 0 || event.ctrlKey) return
    if (grid.letters[cell] === null || gameRef.current.words.some((path) => path.includes(cell))) return
    event.preventDefault()
    stroke.current = {
      id: event.pointerId, first: cell, x: event.clientX, y: event.clientY,
      dragged: false, before: gameRef.current.trace, path: gameRef.current.trace,
    }
    // Focus the cell first: if the tap completes the rehearsal, the completion
    // handler moves focus to the step heading afterwards and it must win.
    setFocus(cell)
    boardRef.current?.querySelector<HTMLElement>(`[data-wt-cell="${cell}"]`)?.focus({ preventScroll: true })
    selectCell(cell)
    // Sync the stroke's path with the trace the tap actually produced (the
    // live board gets this from onSelect's return value), so pointerup can
    // tell a tap from a cancelled stroke.
    if (stroke.current) stroke.current.path = gameRef.current.trace
    // Capture after the selection is applied, like the live board, so a
    // capture failure can never drop the tap's selection. A tap that completed
    // the rehearsal has already cleared the stroke and needs no capture.
    if (stroke.current) boardRef.current?.setPointerCapture(event.pointerId)
  }

  const onBoardPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = stroke.current
    if (!current || !active || event.pointerId !== current.id) return
    if (Math.hypot(event.clientX - current.x, event.clientY - current.y) >= 8) current.dragged = true
    // Process coalesced pointer moves when the browser provides them, so
    // observed intermediate positions — including actual turns — are traced
    // rather than skipped. Falls back to the event itself when unsupported.
    // This mirrors the live board's fast-gesture handling; the taught-path
    // clamp in traceDragCell keeps every committed practice state correct.
    let points: readonly { clientX: number; clientY: number }[]
    try {
      const coalesced = event.nativeEvent.getCoalescedEvents?.()
      points = coalesced && coalesced.length > 0 ? coalesced : [event.nativeEvent]
    } catch {
      points = [event.nativeEvent]
    }
    for (const point of points) {
      // A rehearsal can complete mid-gesture; stop processing the batch then.
      if (stroke.current !== current) break
      const cell = cellAtPoint(point.clientX, point.clientY)
      if (cell === null) continue
      const next = traceDragCell(cell)
      if (next === null) continue
      if (next.trace.at(-1) !== current.path.at(-1)) current.dragged = true
      current.path = next.trace
      applyGame(next)
    }
  }

  const onBoardPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = stroke.current
    if (!current || event.pointerId !== current.id) return
    // A fast gesture may deliver few or no pointer moves before pointerup:
    // browsers coalesce moves to the display refresh rate. Treat meaningful
    // movement from the gesture start as a drag even when no move was
    // processed — the live board does the same.
    if (Math.hypot(event.clientX - current.x, event.clientY - current.y) >= 8) current.dragged = true
    // Interpolate only unambiguous straight-line gaps, like the live board:
    // when the release cell shares a row or column with the last traced cell,
    // every intermediate cell lies on the unique orthogonal path between them.
    // A diagonal release is ambiguous — two different L-shaped routes could
    // spell different words — so no bend is invented and the mismatched
    // release cancels the gesture exactly as it did before. The taught-path
    // clamp keeps every interpolated state a correct prefix.
    if (current.dragged && active) {
      const releaseCell = cellAtPoint(event.clientX, event.clientY)
      const startCell = current.path.at(-1)
      if (releaseCell !== null && startCell !== undefined && releaseCell !== startCell) {
        const sr = Math.floor(startCell / grid.width), sc = startCell % grid.width
        const rr = Math.floor(releaseCell / grid.width), rc = releaseCell % grid.width
        const step = sr === rr
          ? (rc > sc ? 1 : -1)
          : sc === rc
            ? (rr > sr ? grid.width : -grid.width)
            : 0
        if (step !== 0) {
          let cell = startCell + step
          for (let guard = 0; guard < grid.cellCount; guard++) {
            if (stroke.current !== current) break
            const next = traceDragCell(cell)
            // Stop when the step leaves the taught path or is rejected.
            if (next === null || next.trace.at(-1) !== cell) break
            current.path = next.trace
            applyGame(next)
            if (cell === releaseCell) break
            cell += step
          }
        }
      }
    }
    const cell = cellAtPoint(event.clientX, event.clientY)
    if (cell === null || cell !== current.path.at(-1) || (!current.dragged && cell !== current.first)) {
      cancelStroke()
      return
    }
    stroke.current = null
    if (boardRef.current?.hasPointerCapture(event.pointerId)) boardRef.current.releasePointerCapture(event.pointerId)
    // Release-to-submit is the live board's drag rule; the trace-only step
    // deliberately keeps its selection for inspection.
    if (current.dragged && active && rehearse?.kind === 'submit') submit()
  }

  const onBoardKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!active) return
    const row = Math.floor(focus / grid.width), col = focus % grid.width
    let next = focus
    switch (event.key) {
      case 'ArrowUp': if (row > 0) next -= grid.width; break
      case 'ArrowDown': if (row < grid.height - 1) next += grid.width; break
      case 'ArrowLeft': if (col > 0) next--; break
      case 'ArrowRight': if (col < grid.width - 1) next++; break
      case 'Home': next = row * grid.width; break
      case 'End': next = row * grid.width + grid.width - 1; break
      case ' ': event.preventDefault(); selectCell(focus); return
      case 'Enter':
        event.preventDefault()
        if (rehearse?.kind === 'submit') submit()
        return
      case 'Backspace':
        event.preventDefault()
        if (gameRef.current.trace.length > 0) applyGame({ ...gameRef.current, trace: gameRef.current.trace.slice(0, -1) })
        return
      case 'Escape':
        // Clear a live selection without dismissing the dialog; with nothing
        // to clear, let Escape bubble so the dialog still dismisses.
        if (gameRef.current.trace.length > 0) {
          event.preventDefault()
          event.stopPropagation()
          clear()
        }
        return
      default: return
    }
    event.preventDefault()
    setFocus(next)
  }

  const renderCell = (cell: number) => {
    const row = Math.floor(cell / grid.width), col = cell % grid.width
    const letter = grid.letters[cell]
    const accepted = game.words.find((path) => path.includes(cell))
    const selected = game.trace.indexOf(cell)
    const unavailable = letter === null || accepted !== undefined
    const isTarget = active && rehearse!.path.includes(cell)
    const classes = ['word-cell']
    if (letter === null) classes.push('blocked')
    if (selected >= 0) classes.push('selected')
    if (accepted) classes.push('accepted')
    if (highlight.has(cell)) classes.push('walkthrough-highlight')
    if (support.has(cell)) classes.push('walkthrough-support')
    if (stranded.has(cell)) classes.push('walkthrough-stranded')
    if (isTarget) classes.push('walkthrough-target')
    if (step.showSolved && accepted) classes.push('walkthrough-route')
    const label = `Row ${row + 1}, column ${col + 1}, ${letter ?? 'blocked'}${selected >= 0 ? `, selected letter ${selected + 1}` : ''}${accepted ? `, accepted ${accepted.length}-letter word ${spellPath(grid, accepted)}` : ''}`
    const content = (
      <>
        <span aria-hidden="true">{letter ?? ''}</span>
        {(selected >= 0 || accepted) && <small aria-hidden="true">{accepted?.length ?? selected + 1}</small>}
      </>
    )
    if (active) {
      return (
        <button
          key={cell}
          type="button"
          data-wt-cell={cell}
          data-length={accepted?.length}
          className={classes.join(' ')}
          tabIndex={focus === cell ? 0 : -1}
          aria-label={label}
          aria-selected={selected >= 0 || accepted !== undefined}
          aria-disabled={unavailable}
          onFocus={() => setFocus(cell)}
          onClick={(event) => { if (event.detail === 0 && !unavailable) selectCell(cell) }}
          onPointerDown={(event) => onCellPointerDown(event, cell)}
        >
          {content}
        </button>
      )
    }
    return (
      <span key={cell} data-wt-cell={cell} data-length={accepted?.length} className={classes.join(' ')} aria-hidden="true">
        {content}
      </span>
    )
  }

  const traced = game.trace.map((cell) => grid.letters[cell]).join('')
  const solved = isWordSolved(game)
  const acceptedCount = game.words.length

  return (
    <WalkthroughShell
      className="word-paths-walkthrough"
      steps={steps}
      stepIndex={stepIndex}
      onGoTo={goTo}
      onDone={onDone}
      doneLabel={doneLabel}
      showNavigation={showNavigation}
      headingRef={headingRef}
      tools={<WalkthroughTools heading="Board tools" items={WORD_PATHS_WALKTHROUGH_TOOLS}
        note="Any set of accepted words that covers every letter wins — the walkthrough words are one certified example, not required answers." />}
    >
      <div
        ref={boardRef}
        className={`board word-board walkthrough-board${active ? ' walkthrough-active' : ''}${step.showSolved ? ' walkthrough-solved' : ''}`}
        role="group"
        aria-label={`Practice Word Paths board, step: ${step.title}. ${acceptedCount} ${acceptedCount === 1 ? 'word' : 'words'} accepted, ${game.trace.length} letters selected.`}
        style={{ gridTemplateColumns: `repeat(${grid.width}, 1fr)`, '--word-columns': grid.width } as CSSProperties}
        onPointerMove={onBoardPointerMove}
        onPointerUp={onBoardPointerUp}
        onPointerCancel={cancelStroke}
        onLostPointerCapture={(event) => { if (stroke.current?.id === event.pointerId) cancelStroke() }}
        onKeyDown={onBoardKeyDown}
      >
        {Array.from({ length: grid.height }, (_, row) => (
          <div role="row" className="word-row" key={row}>
            {Array.from({ length: grid.width }, (_, col) => renderCell(row * grid.width + col))}
          </div>
        ))}
      </div>

      <div className="word-selection">
        <output aria-live="polite" aria-label="Selected word">{traced || (solved ? 'All letters used' : 'Select letters')}</output>
        {active && (
          <div className="word-actions">
            <button type="button" className="tool-button" onClick={undo} aria-label="Undo last move">Undo</button>
            <button type="button" className="tool-button" onClick={clear} disabled={!game.trace.length} aria-label="Clear selection">Clear</button>
            {rehearse!.kind === 'submit' && (
              <button type="button" className="tool-button primary" onClick={submit} disabled={!game.trace.length} aria-label="Submit word">Submit</button>
            )}
          </div>
        )}
      </div>

      <ol className="word-slots" aria-label="Words to find" style={{ '--word-slot-columns': grid.wordLengths.length } as CSSProperties}>
        {[...grid.wordLengths].sort((a, b) => a - b).map((length) => {
          const path = game.words.find((word) => word.length === length)
          const word = path ? spellPath(grid, path) : null
          return (
            <li key={length} data-length={path ? length : undefined} className={path ? 'filled' : ''}>
              {word && active ? (
                <button type="button" className="word-slot-remove" onClick={() => remove(length)} aria-label={`Remove ${word}, ${length} letters`}>
                  <span>{length} letters</span>
                  <span className="word-slot-value"><strong>{word}</strong><span aria-hidden="true">×</span></span>
                </button>
              ) : (
                <><span>{length} letters</span><strong>{word ?? '·'.repeat(length)}</strong></>
              )}
            </li>
          )
        })}
      </ol>

      {message && <p className="word-feedback" role="status">{message}</p>}

      <p className="walkthrough-body">{step.body}</p>

      {step.mistakeReasons && (
        <ul className="walkthrough-proof" aria-label="Hint engine proof">
          {step.mistakeReasons.map((reason) => <li key={reason}>{reason}</li>)}
        </ul>
      )}

      {rehearse && !rehearseDone && (
        <p className="walkthrough-rehearse-prompt" role="status">{rehearse.prompt}</p>
      )}
      {rehearse && rehearseDone && confirmed && (
        <p className="walkthrough-rehearse-success" role="status">{rehearse.success}</p>
      )}
    </WalkthroughShell>
  )
}
