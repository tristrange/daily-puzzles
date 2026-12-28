import { ToolPicker } from './ToolPicker'
import { CheckResult, GameplayToolbar } from './GameplayToolbar'
import type { Puzzle } from '../domain/puzzle'
import type { SolveRecord } from '../lib/stats'
import { buildShareText, buildNurikabeSolutionShareText, copyText, puzzleShareLink } from '../lib/share'
import { SolvedPanel } from './SolvedPanel'
import { usePublishedSolve } from '../lib/usePublishedSolve'
import { useId, useMemo, useRef, useState } from 'react'
import { createNurikabeGame, editNurikabeCell, inspectNurikabeIsland, isNurikabeSolved, nurikabeConflicts, type NurikabeBoard as Board, type NurikabeGame, type NurikabeMark } from '../domain/nurikabe'
import { formatTime } from '../domain/game'
import { clearNurikabeProgress, readNurikabeProgress, storeNurikabeProgress } from '../lib/nurikabeProgress'
import { useMoveHistory } from '../lib/useMoveHistory'
import { usePlayClock } from '../lib/usePlayClock'
import { hintSignature, useReturnedHint } from '../lib/hintReturn'
import { NurikabeBoard } from './NurikabeBoard'
import { EraseIcon } from './EraseIcon'
import { applyNurikabeHint, checkNurikabeEntries, findNurikabeHint, nurikabeCellName, revealNurikabeMistake, type NurikabeConflict, type NurikabeConflictKind, type NurikabeEntryCheck, type NurikabeHint } from '../domain/nurikabeHints'
import { HintPanel } from './HintPanel'
import { nurikabeHintLesson } from '../domain/hintLessons'
import './Nurikabe.css'

type HintState = { kind: 'closed' } | { kind: 'conflict'; conflict: NurikabeConflict } | { kind: 'explanation'; hint: NurikabeHint }

/** Human-readable label for each exact contradiction kind. */
function conflictKindLabel(kind: NurikabeConflictKind): string {
  switch (kind) {
    case 'sea-pool': return '2×2 sea pool'
    case 'merged-clues': return 'merged clues'
    case 'island-too-large': return 'island too large'
    case 'land-area-exceeded': return 'too much land'
    case 'sea-area-exceeded': return 'too much sea'
    case 'island-sealed': return 'island sealed too small'
    case 'sea-disconnected': return 'sea disconnected'
    case 'clueless-land-sealed': return 'land sealed without a clue'
    case 'clueless-land-unreachable': return 'land cannot reach any clue'
  }
}

export function NurikabeStage({ board, puzzle, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone }: { board: Board; puzzle?: Puzzle; timeZone?: string }) {
  const daily = puzzle !== undefined
  const { save: saveSolve, retry, firstSolve, candidate, streak } = usePublishedSolve(timeZone, { clearProgress: () => clearNurikabeProgress(board, daily) })
  const [copied, setCopied] = useState<'idle' | 'result' | 'solution' | 'failed'>('idle')
  const [shareText, setShareText] = useState<string | null>(null)
  const [initial] = useState(() => readNurikabeProgress(board, daily))
  const hints = useRef(initial?.hints ?? 0), [shownHints, setShownHints] = useState(initial?.hints ?? 0)
  const [game, setGame] = useState(() => initial?.game ?? createNurikabeGame(board))
  const hintState = JSON.stringify([board.size, board.clues, game])
  const returnedHint = useReturnedHint(board.id, hintState, () => {
    const result = findNurikabeHint(board, game)
    return result.kind === 'hint' ? result.hint : null
  })
  const [panel, setPanel] = useState<HintState>(returnedHint ? { kind: 'explanation', hint: returnedHint } : { kind: 'closed' })
  const [progressCheck, setProgressCheck] = useState<NurikabeEntryCheck | { kind: 'empty' } | null>(null)
  const [hintSource, setHintSource] = useState<'hint' | 'check'>('hint')
  const hint = panel.kind === 'explanation' ? panel.hint : null
  const reasons = useMemo(() => {
    if (!hint) return { main: [] as string[], supporting: [] as string[] }
    if (hint.kind === 'trial') {
      const main = [hint.reason]
      const supporting = [
        ...hint.chain.map(step =>
          `${nurikabeCellName(board, step.cell)} = ${step.value === 1 ? 'sea' : 'land'} — ${step.reason}`),
        `Contradiction: ${hint.contradiction}`,
      ]
      return { main, supporting }
    }
    return { main: [hint.reason], supporting: [] as string[] }
  }, [hint, board])
  const stage = useRef<HTMLDivElement>(null), hintButton = useRef<HTMLButtonElement>(null), checkButton = useRef<HTMLButtonElement>(null)
  const current = useRef(game), before = useRef<NurikabeGame | null>(null), completed = useRef(false)
  const [solved, setSolved] = useState(false), [saving, setSaving] = useState(true), [message, setMessage] = useState('')
  const [brush, setBrush] = useState<NurikabeMark>(1)
  // Inspecting a clue's island is a read-only aid over the player's own marks:
  // local state only, so it never touches moves, time, hints, history or saves.
  const [inspected, setInspected] = useState<number | null>(null)
  const island = useMemo(() => inspected === null ? null : inspectNurikabeIsland(board, game, inspected), [board, game, inspected])
  const toggleInspected = (cell: number) => setInspected(current => current === cell ? null : cell)
  const history = useMoveHistory<NurikabeGame>(), instructionsId = useId(), hintId = useId()
  const baseConflicts = nurikabeConflicts(board, game)
  // While a conflict panel is open, merge its specific evidence cells into
  // the displayed conflict set so the board highlights exactly the cells
  // named in the contradiction reason.
  const conflicts = useMemo(() => {
    if (panel.kind !== 'conflict') return baseConflicts
    return new Set([...baseConflicts, ...panel.conflict.support])
  }, [baseConflicts, panel])
  const { time, settle, stop, restartAttempt } = usePlayClock(initial ?? { elapsedMs: 0 }, time => {
    setSaving(storeNurikabeProgress(board, before.current ?? current.current, time, hints.current, daily))
  })
  const elapsed = time.elapsedMs
  // After a solve the hook owns the stored snapshot: it clears progress when the
  // record lands and the solve path puts the pre-solve board back when it does not.
  const save = () => { if (completed.current && daily) return; setSaving(storeNurikabeProgress(board, current.current, settle(), hints.current, daily)) }
  const clearReview = () => { setPanel({ kind: 'closed' }); setProgressCheck(null) }
  const change = (next: NurikabeGame) => { current.current = next; setGame(next); clearReview() }
  const begin = () => { if (!completed.current) { before.current = current.current; clearReview() } }
  const apply = (cell: number, value: NurikabeMark) => {
    if (!completed.current) { change(editNurikabeCell(board, current.current, cell, value)); setMessage('') }
  }
  const end = (cancel: boolean) => {
    const previous = before.current; before.current = null
    if (!previous || completed.current) return
    if (cancel) change(previous)
    else if (previous !== current.current) {
      history.remember(previous)
      if (isNurikabeSolved(board, current.current)) {
        const stoppedTime = stop()
        completed.current = true; setSolved(true)
        if (puzzle) {
          // oxlint-disable-next-line react/purity -- Called by player events, never during render.
          const when = Date.now()
          const record: SolveRecord = { id: puzzle.id, puzzleType: 'nurikabe', size: board.size,
            ...stoppedTime, hints: hints.current, solvedAt: when }
          void saveSolve(record).then((persisted) => {
            if (!persisted) setSaving(storeNurikabeProgress(board, previous, stoppedTime, hints.current, daily))
          })
        }
      }
    }
    save()
  }
  const cancel = () => { if (before.current) { change(before.current); before.current = null } }
  const undo = () => {
    if (completed.current) return
    cancel()
    const previous = history.undo(current.current)
    if (previous) { change(previous); setMessage('Undid the last move.'); save() }
  }
  const redo = () => {
    if (completed.current) return
    cancel()
    const next = history.redo(current.current)
    if (next) { change(next); setMessage('Redid the last move.'); save() }
  }
  const dirty = game.some((mark, cell) => board.clues[cell] === 0 && mark !== 0)
  const reset = () => {
    if (completed.current) return
    cancel()
    if (!current.current.some((mark, cell) => board.clues[cell] === 0 && mark !== 0)) return
    restartAttempt()
    history.remember(current.current); change(createNurikabeGame(board))
    setInspected(null)
    setMessage('Board cleared. Undo brings it back; total time and hints are kept.'); save()
  }
  const show = (next: NurikabeHint) => {
    setPanel({ kind: 'explanation', hint: next }); hints.current++; setShownHints(hints.current); setMessage(''); save()
  }
  const checkProgress = () => {
    if (completed.current || before.current) return
    clearReview(); setHintSource('check'); setMessage('')
    const marked = current.current.some((mark, cell) => board.clues[cell] === 0 && mark !== 0)
    setProgressCheck(marked ? checkNurikabeEntries(board, current.current) : { kind: 'empty' })
  }
  const requestHint = () => {
    if (completed.current || before.current) return
    setProgressCheck(null); setHintSource('hint')
    const result = findNurikabeHint(board, current.current)
    if (result.kind === 'hint') show(result.hint)
    else if (result.kind === 'conflict') { setPanel({ kind: 'conflict', conflict: result }); setMessage('') }
    else {
      setPanel({ kind: 'closed' })
      setMessage('These techniques found no further deduction. This does not prove that guessing is necessary.')
    }
  }
  const revealCheckedMistake = () => {
    if (completed.current || before.current || progressCheck?.kind !== 'mistake') return
    const correction = revealNurikabeMistake(board, current.current, progressCheck)
    if (!correction) { setProgressCheck(null); return }
    setHintSource('check'); setProgressCheck(null); show(correction)
  }
  const focusHintSource = () => (hintSource === 'check' ? checkButton : hintButton).current?.focus({ preventScroll: true })
  const dismissHint = () => { setPanel({ kind: 'closed' }); focusHintSource() }
  const showHintCell = () => {
    const target = stage.current?.querySelector<HTMLElement>('[data-hint="target"]')
    target?.focus({ preventScroll: true }); target?.scrollIntoView({ block: 'center' })
  }
  const acceptHint = () => {
    if (!hint || completed.current || before.current) return
    const next = applyNurikabeHint(board, current.current, hint)
    if (next === current.current) return
    begin(); change(next); end(false)
    if (!completed.current) setMessage('Hint applied. Undo restores your previous mark.')
    focusHintSource()
  }
  const share = async (variant: 'result' | 'solution') => {
    if (!puzzle) return
    const counted = firstSolve ?? { elapsedMs: elapsed, hints: hints.current }
    const result = { puzzleId: puzzle.id, puzzleType: 'nurikabe' as const, width: board.size, height: board.size,
      elapsedMs: counted.elapsedMs, hints: counted.hints, streak,
      link: puzzleShareLink(puzzle.id) }
    const text = variant === 'solution' ? buildNurikabeSolutionShareText(result, board, game) : buildShareText(result)
    const ok = await copyText(text)
    setCopied(ok ? variant : 'failed')
    setShareText(ok ? null : text)
    setMessage(ok ? (variant === 'solution' ? 'Solution share copied. It includes the finished board.' : 'Share text copied to the clipboard.')
      : 'Could not reach the clipboard. The share text is shown below, ready to copy.')
  }
  const progressMessage = progressCheck === null ? ''
    : progressCheck.kind === 'empty' ? 'Add a sea or land mark before checking your progress.'
      : progressCheck.kind === 'unverified' ? 'We could not verify a unique solution for this puzzle, so progress cannot be checked.'
        : progressCheck.kind === 'correct' ? 'Your sea and land marks agree with the verified unique solution.'
          : 'At least one sea or land mark disagrees with the verified unique solution.'
  return <div className="nurikabe-game" ref={stage} onKeyDown={event => {
    if (event.key === 'Escape' && panel.kind !== 'closed') { event.preventDefault(); dismissHint() }
  }}>
    <div className="nurikabe-workspace">
      <div className="nurikabe-controls">
        <GameplayToolbar time={time} hints={shownHints}
          undo={undo} undoDisabled={solved || !history.canUndo} redo={redo} redoDisabled={solved || !history.canRedo}
          reset={reset} resetDisabled={solved || !dirty}>
          <button type="button" className="tool-button" ref={hintButton} disabled={solved} onClick={requestHint}
            aria-label="Get an explained hint" aria-expanded={panel.kind !== 'closed' && hintSource === 'hint'}
            aria-controls={panel.kind !== 'closed' && hintSource === 'hint' ? hintId : undefined}>Hint</button>
          <button type="button" className="tool-button" ref={checkButton} disabled={solved} onClick={checkProgress} aria-label="Check progress">Check</button>
        </GameplayToolbar>
        <CheckResult visible={!!progressCheck} message={progressMessage}
          onReveal={progressCheck?.kind === 'mistake' ? revealCheckedMistake : undefined} />
        <ToolPicker className="nurikabe-picker" label="Mark to place"
          tools={[1, 2, 0] satisfies NurikabeMark[]} selected={brush} disabled={solved} onPick={setBrush}
          name={value => value === 1 ? 'Sea' : value === 2 ? 'Land' : 'Erase'}>
          {value => <><span className="nurikabe-swatch" data-mark={value} aria-hidden="true">{value === 2 ? '•' : value === 0 ? <EraseIcon size={16} /> : ''}</span>{value === 1 ? 'Sea' : value === 2 ? 'Land' : 'Erase'}</>}
        </ToolPicker>
        {solved && <p className="nurikabe-mode">{'Islands complete.'}</p>}
      </div>
      <NurikabeBoard board={board} game={game} brush={brush} locked={solved} conflicts={conflicts} hint={hint}
        instructionsId={panel.kind !== 'closed' ? `${instructionsId} ${hintId}` : instructionsId}
        island={island ? { clueCell: inspected!, cells: new Set(island.cells), state: island.state, count: island.count, target: island.target } : null}
        onInspectClue={toggleInspected}
        onBegin={begin} onApply={apply} onEnd={end} onUndo={undo} onRedo={redo} onHint={requestHint} />
      {island && <p className="nurikabe-island-status" role="status" data-state={island.state}>
        <span className="nurikabe-island-count" aria-hidden="true">{island.count}/{island.target}</span>{' '}
        {island.state === 'conflict' ? `Islands cannot merge: this land connects ${island.clues.length} fixed clues.`
          : island.state === 'over' ? `Over target: ${island.count} land cells marked for a clue of ${island.target}.`
            : island.state === 'complete' ? 'Island complete: at the target size and sealed in by sea.'
              : island.state === 'at-size' ? 'At the target size but not sealed yet — neighbouring cells are still undecided.'
                : island.state === 'sealed' ? `Sealed too small: ${island.count} of ${island.target} marked and every neighbour is decided, so this island cannot grow.`
                  : `Island clue ${island.target}: ${island.count} of ${island.target} land cells marked. Tap the clue again to stop inspecting.`}
      </p>}
    </div>
    <p className={`nurikabe-feedback${conflicts.size ? ' error' : ''}`} role="status">{solved ? message || `Solved in ${formatTime(elapsed)} with ${shownHints} hint${shownHints === 1 ? '' : 's'}!${daily ? '' : ' Choose another board to keep playing.'}`
      : conflicts.size ? 'Check the highlighted cells. Islands cannot merge or exceed their number, and the sea cannot contain a 2×2 square.' : message || '\u00a0'}</p>
    {daily && <SolvedPanel puzzleId={puzzle?.id} candidate={candidate} solved={solved} firstSolve={firstSolve} streak={streak} retrySave={retry} copied={copied} shareText={shareText} onShare={share} />}
    {panel.kind === 'conflict' && <section className="hint-panel" id={hintId} role="alert">
      <div className="hint-heading">
        <div><p className="eyebrow">Visible contradiction · {conflictKindLabel(panel.conflict.conflictKind)}</p><h2>Check your marks</h2></div>
        <button type="button" className="tool-button" onClick={dismissHint} aria-label="Dismiss hint">×</button>
      </div>
      <p>{panel.conflict.reason.charAt(0).toUpperCase() + panel.conflict.reason.slice(1)}.</p>
      <p className="hint-undo">This follows from your visible marks and the puzzle clues alone. Undo or clear the highlighted cells to continue.</p>
    </section>}
    {hint && <HintPanel id={hintId} title={hint.kind === 'correction' ? 'Clear this mark' : hint.value === 1 ? 'Shade sea' : 'Mark land'}
      location={nurikabeCellName(board, hint.cell)} reasons={reasons.main} supportingReasons={reasons.supporting} onApply={acceptHint} onDismiss={dismissHint} onShowCell={showHintCell}
      lesson={saving ? nurikabeHintLesson(hint) : undefined} puzzleId={puzzle?.id}
      resume={{ id: board.id, state: hintState, signature: hintSignature(hint) }}
      effect={hint.kind === 'correction' ? 'Apply clears only this mark. It leaves the cell undecided.' : hint.value === 2 ? 'Apply adds a land dot. Land dots are optional working marks.' : 'Apply shades this cell as sea.'} />}
    {!saving && (!solved || retry) && <p className="status error" role="status">Progress can&rsquo;t be saved. Keep this page open to retain your attempt.</p>}
    <details className="game-help">
      <summary>How to play and keyboard shortcuts</summary>
      <p className="word-note" id={instructionsId}>Shade the connected sea. Unshaded cells form islands, each with one number matching its area. No 2×2 sea squares. Land dots are optional.</p>
      <p className="word-note">Pick a mark, then tap or drag. Arrows move; 1 or S shades sea; 2 or L marks land; Delete, Backspace or 0 erases. Enter or Space uses the picker. Tap a fixed number to inspect its island — its marked land is outlined and the count below the board shows marked cells against the target; tap the number again to stop. H explains a hint. Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z redoes.</p>
    </details>
  </div>
}
