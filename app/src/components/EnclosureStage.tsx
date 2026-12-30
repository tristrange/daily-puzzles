import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createEnclosureGame, enclosureFingerprint, enclosureScoreBreakdown, escapeWitness, evaluate, resetEnclosure, toggleWall, type EnclosureGame, type EnclosureGrid } from '../domain/enclosure'
import type { Puzzle } from '../domain/puzzle'
import { readEnclosureProgress, storeEnclosureProgress } from '../lib/enclosureProgress'
import { validatedEnclosureBest, validatedEnclosureFirst, type EnclosureBest } from '../lib/enclosureResults'
import type { EnclosureSolution } from '../lib/enclosureSolution'
import { usePublishedSolve, type SolveStore } from '../lib/usePublishedSolve'
import { readStoredStats, storeEnclosureResultCoordinated, type SolveRecord } from '../lib/stats'
import { historyCommand, useMoveHistory } from '../lib/useMoveHistory'
import type { PlayTime } from '../lib/playTime'
import { usePlayClock } from '../lib/usePlayClock'
import { EnclosureBoard } from './EnclosureBoard'
import { GameplayToolbar } from './GameplayToolbar'
import { useEnclosureSolution } from '../lib/useEnclosureSolution'
import { LeaderboardPanel } from './LeaderboardPanel'

type Submission = { status: 'unsubmitted' } | { status: 'preview' } | { status: 'daily'; record: SolveRecord }

type StageProps = { grid: EnclosureGrid; timeZone?: string } & (
  | { puzzle?: Puzzle; previewId?: string; previewSolution?: EnclosureSolution; playtest?: false }
  | { puzzle?: never; previewId: string; previewSolution: EnclosureSolution; playtest: true }
)

export function EnclosureStage({
  grid, puzzle, previewId = '2000-01-01-enclosure', previewSolution, playtest = false,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
}: StageProps) {
  const id = puzzle?.id ?? previewId
  const [initial] = useState(() => readEnclosureProgress(id, grid))
  const [first] = useState(() => puzzle ? readStoredStats().find(record => record.id === id && record.puzzleType === 'enclosure') : undefined)
  const [game, setGame] = useState(() => initial?.game ?? createEnclosureGame(grid))
  const current = useRef(game)
  const [best, setBest] = useState<EnclosureBest | null>(() => puzzle ? validatedEnclosureBest(first, grid) : initial?.previewBest ?? null)
  const bestRef = useRef(best)
  const [submission, setSubmission] = useState<Submission>(() => first ? { status: 'daily', record: first }
    : !puzzle && initial?.previewBest ? { status: 'preview' } : { status: 'unsubmitted' })
  const completed = submission.status !== 'unsubmitted'
  const firstRecord = submission.status === 'daily' ? submission.record : undefined
  const history = useMoveHistory<EnclosureGame>()
  const [saving, setSaving] = useState(true), [message, setMessage] = useState('')
  const instructionsId = useId()
  const [zoom, setZoom] = useState(false)
  const [showEscape, setShowEscape] = useState(false)
  const boardSlot = useRef<HTMLDivElement>(null)
  const [boardLimit, setBoardLimit] = useState<number>()
  useLayoutEffect(() => {
    const measure = () => {
      if (!boardSlot.current) return
      const top = boardSlot.current.getBoundingClientRect().top + window.scrollY
      // Keep a usable minimum when zoom or a very short window requires scrolling.
      setBoardLimit(Math.max(grid.mechanics ? 320 : 224, window.innerHeight - top - 8))
    }
    let frame = 0
    const schedule = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(measure) }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule)
    observer?.observe(document.body)
    window.addEventListener('resize', schedule)
    measure()
    return () => { observer?.disconnect(); window.removeEventListener('resize', schedule); cancelAnimationFrame(frame) }
  }, [grid.mechanics])
  const optimal = useEnclosureSolution({ id, grid, canReveal: completed, ...(previewSolution ? { provided: previewSolution } : {}) })
  const overlay = completed && optimal.view.status === 'open' ? optimal.view.solution : null
  // The enclosure shape of solve recording: a submit keeps a best score per
  // board instead of a first solve, so it merges through its own store and is
  // verified by reading the write back. The hook still owns the persisted flag,
  // the retry and the leaderboard offer, and the unfinished board is kept, since
  // the player keeps editing after submitting.
  const store: SolveStore = (record) => storeEnclosureResultCoordinated(record, grid).then((all) => {
    const merged = all.find(entry => entry.id === id)
    const saved = readStoredStats().find(entry => entry.id === id)
    const mergedBest = validatedEnclosureBest(merged, grid)
    const savedBest = validatedEnclosureBest(saved, grid)
    const candidateBest = validatedEnclosureBest(record, grid)
    const verified = !!candidateBest && !!savedBest && savedBest.score >= candidateBest.score && saved?.solvedAt === merged?.solvedAt && saved?.elapsedMs === merged?.elapsedMs && saved?.attemptElapsedMs === merged?.attemptElapsedMs
    bestRef.current = mergedBest; setBest(mergedBest)
    setSubmission({ status: 'daily', record: merged ?? record })
    return { records: all, firstSolve: firstRecord ?? null, persisted: verified }
  })
  const { save: saveSolve, retry: retrySolve } = usePublishedSolve(timeZone, { store })
  const saveProgress = (value: PlayTime) => storeEnclosureProgress(id, current.current, value, puzzle ? undefined : bestRef.current ?? undefined)
  const initialTime = first ? { elapsedMs: first.elapsedMs, ...(first.attemptElapsedMs === undefined ? {} : { attemptElapsedMs: first.attemptElapsedMs }) } : initial ?? { elapsedMs: 0 }
  const { time, settle, stop, restartAttempt } = usePlayClock(initialTime, value => {
    setSaving(saveProgress(value))
  })
  useEffect(() => { if (completed) stop() }, [completed, stop])
  const save = () => setSaving(saveProgress(settle()))
  const change = (next: EnclosureGame) => { current.current = next; setGame(next); save() }
  const toggle = (cell: number) => {
    const next = toggleWall(current.current, cell)
    if (next === current.current) { setMessage('No walls remaining. Remove a wall before placing another.'); return }
    history.remember(current.current); change(next); setMessage('')
  }
  const undo = () => { const next = history.undo(current.current); if (next) { change(next); setMessage('Undid the last move.') } }
  const redo = () => { const next = history.redo(current.current); if (next) { change(next); setMessage('Redid the last move.') } }
  const reset = () => {
    const next = resetEnclosure(current.current)
    if (next === current.current) return
    restartAttempt(); history.remember(current.current); change(next); setMessage('Board cleared. Undo restores it.')
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (overlay) return
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-readonly="true"]')) return
    const command = historyCommand(event.nativeEvent)
    if (command) { event.preventDefault(); if (command === 'undo') undo(); else redo() }
  }
  const result = evaluate(grid, game.walls)
  // Escape path aid: one shortest deterministic witness, shown only on
  // explicit opt-in while the horse is escaping. Recomputes on wall edits;
  // hides when enclosed or when the read-only optimal overlay is open.
  // The opt-in is cleared during render (React's adjust-state-on-change
  // pattern) so the path never reappears without a fresh opt-in.
  const [escapeContext, setEscapeContext] = useState({ escaped: result.escaped, overlay: !!overlay })
  if (escapeContext.escaped !== result.escaped || escapeContext.overlay !== !!overlay) {
    setEscapeContext({ escaped: result.escaped, overlay: !!overlay })
    if (!result.escaped || overlay) setShowEscape(false)
  }
  const escapeActive = showEscape && !overlay && result.escaped
  const witness = escapeActive ? escapeWitness(grid, game.walls) : null
  const submit = () => {
    if (overlay || result.escaped || (best && result.score <= best.score)) return
    const when = Date.now()
    const firstSubmission = !completed
    const stoppedTime = firstSubmission ? stop() : settle()
    const candidate: EnclosureBest = { score: result.score, walls: [...game.walls], board: enclosureFingerprint(grid), achievedAt: when }
    if (puzzle) {
      const record: SolveRecord = { ...(firstRecord ?? { id, puzzleType: 'enclosure', size: grid.size, ...stoppedTime, hints: 0, solvedAt: when, enclosureFirst: candidate }), enclosureBest: candidate }
      void saveSolve(record)
    } else { bestRef.current = candidate; setBest(candidate); setSubmission({ status: 'preview' }) }
    const saved = saveProgress(stoppedTime)
    setSaving(saved)
    if (playtest) setMessage(saved ? 'Practice score saved locally.' : '')
    else setMessage('Enclosure submitted. You can keep editing to improve your score.')
  }
  const ranked = validatedEnclosureFirst(firstRecord, grid)
  const shown = overlay ? evaluate(grid, overlay.walls) : result
  const shownWalls = overlay?.walls ?? game.walls
  const solutionLabel = optimal.view.status === 'loading' ? 'Loading optimal solution…' : overlay ? 'Hide optimal solution' : optimal.view.status === 'error' ? 'Retry optimal solution' : 'Show optimal solution'
  // Score breakdown for weighted boards: area points + bonus adjustments + penalty adjustments.
  const { area: areaPoints, bonus: bonusPoints, penalty: penaltyPoints } = enclosureScoreBreakdown(grid, shown.reachable)
  const hasMechanics = grid.mechanics !== null && (grid.mechanics.tiles.length > 0 || grid.mechanics.portal.length > 0)
  const scoreUnit = hasMechanics ? 'points' : 'cells'
  return <div className="enclosure-stage" onKeyDown={onKeyDown}>
    <div className="enclosure-workspace" style={{ maxWidth: boardLimit }}>
      <GameplayToolbar time={time}
        undo={undo} undoDisabled={!!overlay || !history.canUndo} redo={redo} redoDisabled={!!overlay || !history.canRedo}
        reset={reset} resetDisabled={!!overlay || game.walls.length === 0} />
      <div className="enclosure-scores">
        <span>Score: <strong>{shown.score}</strong></span><span>Best score: <strong>{best?.score ?? '—'}</strong></span>
        <span>Optimal score: <strong>{grid.optimalScore ?? '—'}</strong></span>
        <span aria-label={`${shownWalls.length} of ${grid.wallBudget} walls used; ${grid.wallBudget - shownWalls.length} remaining`}>Walls left: <strong>{grid.wallBudget - shownWalls.length}<small>/{grid.wallBudget}</small></strong></span>
      </div>
      {hasMechanics && <div className="enclosure-breakdown" aria-label="Score breakdown">
        {shown.escaped ? <span>Close every route to the edge</span> : <>
        <span>Area <strong>{areaPoints}</strong></span>
        {bonusPoints !== 0 && <span>Bonus <strong>+{bonusPoints}</strong></span>}
        {penaltyPoints !== 0 && <span>Penalty <strong>{penaltyPoints}</strong></span>}
        </>}
      </div>}
      <div className="enclosure-actions" role="group" aria-label="Enclosure actions">
        <button type="button" className="tool-button primary" aria-label={best || playtest ? 'Save best score' : 'Submit enclosure'} disabled={!!overlay || result.escaped || (best !== null && result.score <= best.score)} onClick={submit}>{best || playtest ? 'Save best' : 'Submit'}</button>
        {completed && grid.optimalScore !== null && <button type="button" className="tool-button" aria-label={solutionLabel} aria-disabled={optimal.view.status === 'loading'} aria-busy={optimal.view.status === 'loading'} aria-expanded={!!overlay} onClick={optimal.toggle}>
          {optimal.view.status === 'loading' ? 'Loading…' : overlay ? 'Hide optimal' : optimal.view.status === 'error' ? 'Retry optimal' : 'Show optimal'}
        </button>}
        {hasMechanics && <button type="button" className="tool-button" aria-pressed={zoom} onClick={() => setZoom(value => !value)}>{zoom ? 'Fit board' : 'Zoom'}</button>}
        {result.escaped && !overlay && <button type="button" className="tool-button" aria-pressed={escapeActive} aria-label={escapeActive ? 'Hide escape path' : 'Show escape path'} onClick={() => setShowEscape(value => !value)}>{escapeActive ? 'Hide path' : 'Show path'}</button>}
        {puzzle && !completed && <small className="enclosure-first-note">First score ranks</small>}
      </div>
      <p id={instructionsId} className="enclosure-instructions">{overlay ? 'Optimal solution · Read-only' : result.escaped ? 'Escaping' : 'Enclosed'}<span className="sr-only">{overlay ? ' Arrow keys explore the cells.' : ' Tap grass to toggle walls. Arrow keys move; Enter or Space toggles.'}</span></p>
      <div ref={boardSlot} className="enclosure-board-slot" style={zoom ? { '--zoom-width': `${grid.size * 46 + 6}px` } as React.CSSProperties : undefined} data-zoom={zoom} data-weighted={hasMechanics}>
        {overlay ? <EnclosureBoard grid={grid} walls={overlay.walls} reachable={shown.reachable} enclosed instructionsId={instructionsId} readOnly label="Optimal enclosure solution" />
          : <EnclosureBoard grid={grid} walls={game.walls} reachable={result.reachable} enclosed={!result.escaped} instructionsId={instructionsId} onToggle={toggle} escapePath={witness} />}
      </div>
    </div>
    {hasMechanics && <p className="enclosure-status">
      {grid.mechanics?.tiles.some(([, d]) => d > 0) && 'Cherries add their bonus. '}
      {grid.mechanics?.tiles.some(([, d]) => d < 0) && 'Bees subtract their penalty. '}
      {!!grid.mechanics?.portal.length && 'A ↔ B connects both ways. Neither can be walled.'}
    </p>}
    {escapeActive && witness && <p className="enclosure-status" role="status">One possible escape route ({witness.length} {witness.length === 1 ? 'cell' : 'cells'}), not a solution. Wall edits recompute it.</p>}
    <p className="enclosure-status" aria-live="polite">{overlay ? `Optimal solution: ${shown.score} ${scoreUnit}. Read-only; hide it to return to your attempt.` : result.escaped ? `The horse can escape. Reachable area: ${result.reachable.length} cells.` : `Enclosed! Score: ${result.score} ${scoreUnit} (area: ${result.reachable.length} cells).`}</p>
    {puzzle && <p className="enclosure-status">{ranked
      ? best && best.score !== ranked.score
        ? `Ranked: first ${ranked.score} · Best: ${best.score}. Only your first score and time count for the leaderboard; equal scores and times share rank.`
        : `Ranked: first ${ranked.score}. Only your first score and time count for the leaderboard; equal scores and times share rank.`
      : completed
        ? 'Your original score was not recorded for ranking. You can keep improving your personal best.'
        : 'Your first submitted score and time become your ranked result. Later improvements are personal best only; equal scores and times share rank.'}</p>}
    {message && <p className="enclosure-status" role="status">{message}</p>}
    {!saving && <p className="enclosure-status" role="alert">Could not save the current board on this device.</p>}
    {retrySolve && <p className="enclosure-status" role="alert">Could not save your submitted score on this device.</p>}
    {retrySolve && <button type="button" className="tool-button" onClick={retrySolve}>Retry saving score</button>}
    {playtest && !completed && <p className="enclosure-status">Save your first enclosure to compare it with an optimal layout.</p>}
    {!playtest && grid.optimalScore !== null && <p className="enclosure-status" role="status">{optimal.saved ? completed ? 'Optimal solution available offline.' : 'Optimal solution available offline after submitting.' : overlay ? 'This solution is available for this visit, but could not be saved for offline viewing.' : 'Optimal solution not saved for offline viewing yet.'}</p>}
    {optimal.view.status === 'error' && <p className="enclosure-status" role="alert">Could not load a verified optimal solution. Connect to the internet and try again.</p>}
    {puzzle && <LeaderboardPanel puzzleId={id} candidate={ranked ? firstRecord : null} />}
  </div>
}
