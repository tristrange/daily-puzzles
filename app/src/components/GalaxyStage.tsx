import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { checkGalaxies, editableEdges, galaxyCompleteRegions, galaxySolutionWalls, galaxySymmetryBounds, reflectedEdge, type Edge, type GalaxyGrid } from '../domain/galaxies'
import { formatTime } from '../domain/game'
import type { Puzzle } from '../domain/puzzle'
import { clearGalaxyProgress, readGalaxyAttempt, storeGalaxyHints, storeGalaxyProgress, storeGalaxyTime } from '../lib/galaxyProgress'
import { loadGalaxySolution, type GalaxySolution } from '../lib/galaxySolution'
import { buildGalaxySolutionShareText, buildShareText, copyText, puzzleShareLink } from '../lib/share'
import { useMoveHistory, historyCommand } from '../lib/useMoveHistory'
import { usePlayClock } from '../lib/usePlayClock'
import { usePublishedSolve } from '../lib/usePublishedSolve'
import type { SolveRecord } from '../lib/stats'
import { CheckResult, GameplayToolbar } from './GameplayToolbar'
import { HintPanel } from './HintPanel'
import { SolvedPanel } from './SolvedPanel'
import './Galaxy.css'
import './GalaxyStage.css'

const GALAXY_RULE = 'The circle is the center of its rotational symmetry. In other words, if you rotate the region around the circle by 180°, you should get the same shape, position and orientation.'

type Gesture = {
  pointer: number
  walls: Set<string>
  add: boolean
  seen: Set<string>
  before: Set<string>
}

type Review = {
  target: string
  action: 'add' | 'erase'
  title: string
  location: string
  reasons: readonly string[]
  effect: string
  status: string
  redCentre: number | null
  source: 'hint' | 'check'
}

type CheckState =
  | { kind: 'empty' }
  | { kind: 'unavailable' }
  | { kind: 'correct' }
  | { kind: 'mistake'; wall: string; redCentre: number }

type LoadedSolution = { solution: GalaxySolution; walls: ReadonlySet<string> }

function sameWalls(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false
  for (const id of a) if (!b.has(id)) return false
  return true
}

function wallLocation(edge: Edge): string {
  return `Boundary between cells ${edge.a + 1} and ${edge.b + 1}`
}

function reviewFor(edge: Edge, solution: GalaxySolution, action: 'add' | 'erase', source: 'hint' | 'check'): Review {
  const location = wallLocation(edge)
  if (action === 'erase') {
    return {
      target: edge.id,
      action,
      title: 'Erase this wall',
      location,
      reasons: [
        'The cells on both sides belong to the same galaxy in the verified solution.',
        'A wall between them cuts through that galaxy and breaks its half-turn symmetry.',
      ],
      effect: 'Applying erases only this wall. Undo is available until solved.',
      status: 'Erase the highlighted wall. Both cells belong to the same galaxy.',
      redCentre: solution.solution[edge.a] ?? null,
      source,
    }
  }
  return {
    target: edge.id,
    action,
    title: 'Draw this wall',
    location,
    reasons: [
      'The cells on both sides belong to different galaxies in the verified solution.',
      'Without a wall they join into one region that would contain two circles.',
    ],
    effect: 'Applying draws only this wall. Undo is available until solved.',
    status: 'Draw the highlighted wall. These cells belong to different galaxies.',
    redCentre: null,
    source,
  }
}

/**
 * Daily Galaxies board. Works without solution assets: finishing only needs
 * `checkGalaxies`, while hints and verification lazily load a validated,
 * board-bound solution file and leave the hint count untouched when it cannot.
 */
export default function GalaxyStage({
  board,
  puzzle,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone,
}: {
  board: GalaxyGrid
  puzzle?: Puzzle
  timeZone?: string
}) {
  const daily = puzzle !== undefined
  const [initial] = useState(() => daily ? readGalaxyAttempt(board) : null)
  const [walls, setWalls] = useState<Set<string>>(() => initial?.walls ?? new Set())
  const currentWalls = useRef(walls)
  const [draft, setDraft] = useState<Set<string> | null>(null)
  const gesture = useRef<Gesture | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [showRule, setShowRule] = useState(false)
  const [review, setReview] = useState<Review | null>(null)
  const [checkResult, setCheckResult] = useState<CheckState | null>(null)
  const [busy, setBusy] = useState<'hint' | 'check' | null>(null)
  const [message, setMessage] = useState('')
  const [result, setResult] = useState<{ hints: number } | null>(null)
  const completed = useRef(false)
  const solved = result !== null
  const [shownHints, setShownHints] = useState(initial?.hints ?? 0)
  const hintsUsed = useRef(initial?.hints ?? 0)
  const [saving, setSaving] = useState(true)
  const [copied, setCopied] = useState<'idle' | 'result' | 'solution' | 'failed'>('idle')
  const [shareText, setShareText] = useState<string | null>(null)
  const history = useMoveHistory<Set<string>>()
  const stage = useRef<HTMLDivElement>(null)
  const hintButton = useRef<HTMLButtonElement>(null)
  const checkButton = useRef<HTMLButtonElement>(null)
  const hintId = useId()
  const reviewSeq = useRef(0)
  const solutionCache = useRef<LoadedSolution | null>(null)
  const solutionLoad = useRef<Promise<LoadedSolution> | null>(null)
  const edges = useMemo(() => editableEdges(board), [board])
  const effective = draft ?? walls
  // Locally complete regions from the walls on screen (including the live
  // drag draft), so the shading follows every edit and clears on backtracking.
  const complete = useMemo(() => galaxyCompleteRegions(board, effective), [board, effective])
  const { save: saveSolve, retry, firstSolve, candidate, streak } = usePublishedSolve(timeZone, {
    clearProgress: () => clearGalaxyProgress(board),
  })

  useEffect(() => () => { reviewSeq.current += 1 }, [])

  const { time, settle, stop, restartAttempt } = usePlayClock(initial ?? { elapsedMs: 0 }, (value) => {
    if (!daily || completed.current) return
    setSaving(storeGalaxyTime(board, currentWalls.current, value))
  })
  const elapsed = time.elapsedMs

  const clearFeedback = () => {
    reviewSeq.current += 1
    setReview(null)
    setCheckResult(null)
    setBusy(null)
    setMessage('')
  }

  const saveWalls = (next: Set<string>) => {
    const currentTime = settle()
    if (!daily || completed.current) return
    setSaving(storeGalaxyProgress(board, next, currentTime, hintsUsed.current))
  }

  const saveHints = () => {
    const currentTime = settle()
    if (!daily || completed.current) return
    setSaving(storeGalaxyHints(board, currentWalls.current, currentTime, hintsUsed.current))
  }

  const finishSolve = (before: Set<string>) => {
    const stoppedTime = stop()
    completed.current = true
    setResult({ hints: hintsUsed.current })
    clearFeedback()
    if (!puzzle) return
    const when = Date.now()
    const record: SolveRecord = {
      id: puzzle.id,
      puzzleType: 'galaxies',
      size: board.size,
      ...stoppedTime,
      hints: hintsUsed.current,
      solvedAt: when,
    }
    void saveSolve(record).then((persisted) => {
      if (!persisted) setSaving(storeGalaxyProgress(board, before, stoppedTime, hintsUsed.current))
    })
  }

  const commitWalls = (next: Set<string>, before: Set<string> = currentWalls.current): boolean => {
    if (completed.current || sameWalls(next, before)) return false
    history.remember(new Set(before))
    currentWalls.current = next
    setWalls(next)
    clearFeedback()
    if (checkGalaxies(board, next).startsWith('Solved!')) {
      finishSolve(before)
    } else {
      saveWalls(next)
    }
    return true
  }

  const applyEdge = (next: Set<string>, id: string, add: boolean) => {
    const edge = edges.find(item => item.id === id)
    if (!edge) return
    const mirror = selected !== null ? reflectedEdge(edges, edge, board.centres[selected]!) : undefined
    for (const key of mirror && mirror.id !== id ? [id, mirror.id] : [id]) {
      if (add) next.add(key)
      else next.delete(key)
    }
  }

  const extend = (event: PointerEvent) => {
    const active = gesture.current
    if (!active || active.pointer !== event.pointerId) return
    const target = typeof document.elementFromPoint === 'function'
      ? document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-galaxy-edge]')
      : null
    const id = target?.dataset['galaxyEdge']
    if (target && id && !active.seen.has(id)) {
      // Ignore the ambiguous ends of perpendicular edges when crossing a grid vertex.
      const rect = target.getBoundingClientRect()
      const offset = target.classList.contains('vertical')
        ? event.clientY - rect.top : event.clientX - rect.left
      if (Math.abs(offset - rect.width / 2) > rect.width * .32) return
      active.seen.add(id)
      applyEdge(active.walls, id, active.add)
      setDraft(new Set(active.walls))
    }
  }

  const cancelGesture = (pointerId: number) => {
    if (gesture.current?.pointer !== pointerId) return
    gesture.current = null
    setDraft(null)
  }

  const finishGesture = (event: PointerEvent) => {
    const active = gesture.current
    if (!active || active.pointer !== event.pointerId) return
    extend(event)
    gesture.current = null
    setDraft(null)
    commitWalls(active.walls, active.before)
  }

  const undo = () => {
    if (completed.current || draft !== null || gesture.current) return
    const previous = history.undo(currentWalls.current)
    if (!previous) return
    currentWalls.current = previous
    setWalls(previous)
    clearFeedback()
    setMessage('Undid the last move.')
    saveWalls(previous)
  }

  const redo = () => {
    if (completed.current || draft !== null || gesture.current) return
    const next = history.redo(currentWalls.current)
    if (!next) return
    currentWalls.current = next
    setWalls(next)
    clearFeedback()
    setMessage('Redid the last move.')
    saveWalls(next)
  }

  const reset = () => {
    if (completed.current || draft !== null || gesture.current || currentWalls.current.size === 0) return
    const before = currentWalls.current
    restartAttempt()
    clearFeedback()
    history.remember(before)
    const empty = new Set<string>()
    currentWalls.current = empty
    setWalls(empty)
    setMessage('Board cleared. Undo brings it back. Total time and hints are kept.')
    saveWalls(empty)
  }

  const getSolution = (): Promise<LoadedSolution> => {
    if (solutionCache.current) return Promise.resolve(solutionCache.current)
    if (!solutionLoad.current) {
      solutionLoad.current = loadGalaxySolution(board.id, board, puzzle?.generatorVersion ?? 1).then(
        (solution) => {
          const loaded = { solution, walls: galaxySolutionWalls(board, solution.solution) }
          solutionCache.current = loaded
          return loaded
        },
        (error: unknown) => {
          solutionLoad.current = null
          throw error
        },
      )
    }
    return solutionLoad.current
  }

  const requestHint = async () => {
    if (completed.current || draft !== null || gesture.current) return
    clearFeedback()
    const seq = ++reviewSeq.current
    setBusy('hint')
    let loaded: LoadedSolution
    try {
      loaded = await getSolution()
    } catch {
      if (reviewSeq.current !== seq) return
      setBusy(null)
      setMessage('Could not load a verified Galaxies solution. Connect to the internet and try again. No hint was counted.')
      return
    }
    if (reviewSeq.current !== seq || completed.current || draft !== null || gesture.current) return
    setBusy(null)
    const shown = currentWalls.current
    const incorrect = edges.find(edge => shown.has(edge.id) && !loaded.walls.has(edge.id))
    const missing = edges.find(edge => !shown.has(edge.id) && loaded.walls.has(edge.id))
    if (incorrect) {
      setReview(reviewFor(incorrect, loaded.solution, 'erase', 'hint'))
    } else if (missing) {
      setReview(reviewFor(missing, loaded.solution, 'add', 'hint'))
    } else {
      setMessage('No hint is needed: your walls already match the verified solution. No hint was counted.')
      return
    }
    hintsUsed.current += 1
    setShownHints(hintsUsed.current)
    saveHints()
  }

  const checkProgress = async () => {
    if (completed.current || draft !== null || gesture.current) return
    clearFeedback()
    if (currentWalls.current.size === 0) {
      setCheckResult({ kind: 'empty' })
      return
    }
    const seq = ++reviewSeq.current
    setBusy('check')
    let loaded: LoadedSolution
    try {
      loaded = await getSolution()
    } catch {
      if (reviewSeq.current !== seq) return
      setBusy(null)
      setCheckResult({ kind: 'unavailable' })
      return
    }
    if (reviewSeq.current !== seq || completed.current || draft !== null || gesture.current) return
    setBusy(null)
    const shown = currentWalls.current
    const incorrect = edges.find(edge => shown.has(edge.id) && !loaded.walls.has(edge.id))
    if (incorrect) {
      setCheckResult({ kind: 'mistake', wall: incorrect.id, redCentre: loaded.solution.solution[incorrect.a] ?? 0 })
    } else {
      setCheckResult({ kind: 'correct' })
    }
  }

  const revealCheckedMistake = () => {
    if (checkResult?.kind !== 'mistake' || completed.current || draft !== null || gesture.current) return
    const edge = edges.find(item => item.id === checkResult.wall)
    if (!edge || !currentWalls.current.has(edge.id) || !solutionCache.current) {
      clearFeedback()
      return
    }
    const seq = ++reviewSeq.current
    setCheckResult(null)
    setBusy(null)
    setReview(reviewFor(edge, solutionCache.current.solution, 'erase', 'check'))
    setMessage('')
    hintsUsed.current += 1
    setShownHints(hintsUsed.current)
    if (reviewSeq.current !== seq) return
    saveHints()
  }

  const focusHintSource = (source: 'hint' | 'check') => {
    (source === 'check' ? checkButton : hintButton).current?.focus({ preventScroll: true })
  }

  const dismissHint = () => {
    if (!review) return
    const source = review.source
    clearFeedback()
    focusHintSource(source)
  }

  const acceptHint = () => {
    if (!review || completed.current || draft !== null || gesture.current) return
    const source = review.source
    const next = new Set(currentWalls.current)
    if (review.action === 'add') next.add(review.target)
    else next.delete(review.target)
    if (!commitWalls(next)) {
      clearFeedback()
      return
    }
    if (!completed.current) {
      setMessage('Hint applied. Undo restores the previous board.')
      focusHintSource(source)
    }
  }

  const showHintTarget = () => {
    const target = stage.current?.querySelector<HTMLElement>('[data-hint="target"]')
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: 'center' })
  }

  const share = async (variant: 'result' | 'solution') => {
    if (!puzzle) return
    const counted = firstSolve ?? { elapsedMs: elapsed, hints: shownHints }
    const result: Parameters<typeof buildShareText>[0] = {
      puzzleId: puzzle.id,
      width: board.size,
      height: board.size,
      puzzleType: puzzle.puzzleType,
      elapsedMs: counted.elapsedMs,
      hints: counted.hints,
      streak,
      link: puzzleShareLink(puzzle.id),
    }
    const text = variant === 'solution'
      ? buildGalaxySolutionShareText(result, board, currentWalls.current)
      : buildShareText(result)
    const ok = await copyText(text)
    setCopied(ok ? variant : 'failed')
    setShareText(ok ? null : text)
    setMessage(ok
      ? (variant === 'solution' ? 'Solution share copied. It includes the finished board.' : 'Share text copied to the clipboard.')
      : 'Could not reach the clipboard — the share text is shown below, ready to copy.')
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (completed.current || draft !== null || gesture.current) return
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return
    const command = historyCommand(event.nativeEvent)
    if (!command) return
    event.preventDefault()
    if (command === 'undo') undo()
    else redo()
  }

  const checkMessage = checkResult === null ? ''
    : checkResult.kind === 'empty' ? 'No walls are drawn yet. Add a wall before checking your progress.'
      : checkResult.kind === 'unavailable' ? 'Checking progress needs the verified solution, which could not be loaded. No hint was counted.'
        : checkResult.kind === 'correct' ? 'Correct so far — none of your drawn walls disagrees with the verified solution.'
          : 'At least one drawn wall disagrees with the verified solution. Undo it, or choose Show the mistake.'
  const redCentres = review?.redCentre == null ? null : new Set([review.redCentre])
  const statusText = solved ? message || `Solved in ${formatTime(elapsed)} with ${shownHints} hint${shownHints === 1 ? '' : 's'}!`
    : review ? review.status
      : busy === 'hint' ? 'Loading a verified hint…'
        : busy === 'check' ? 'Checking your progress against the verified solution…'
          : message || (selected !== null
            ? 'Mirroring around the selected circle. Select it again to stop.'
            : 'Tap or drag along edges to draw or erase walls.')

  return (
    <div className="galaxies-game" ref={stage} onKeyDown={onKeyDown}>
      <div className="galaxies-workspace">
        <div className="galaxies-controls">
          <GameplayToolbar time={time} hints={shownHints}
            undo={undo} undoDisabled={solved || draft !== null || !history.canUndo}
            redo={redo} redoDisabled={solved || draft !== null || !history.canRedo}
            reset={reset} resetDisabled={solved || draft !== null || walls.size === 0}>
            <button ref={hintButton} type="button" className="tool-button" onClick={requestHint}
              disabled={solved || draft !== null}
              aria-label="Get an explained hint" aria-expanded={review !== null}
              aria-controls={review !== null ? hintId : undefined}>Hint</button>
            <button ref={checkButton} type="button" className="tool-button" onClick={checkProgress}
              disabled={solved || draft !== null}
              aria-label="Check progress">Check</button>
          </GameplayToolbar>
          <CheckResult visible={checkResult !== null} message={checkMessage}
            onReveal={checkResult?.kind === 'mistake' ? revealCheckedMistake : undefined} />
        </div>
        <div className="galaxy-viewport">
          <div className="galaxy-board" style={{ '--size': board.size } as CSSProperties}
            onPointerMove={extend}
            onPointerUp={finishGesture}
            onLostPointerCapture={event => cancelGesture(event.pointerId)}
            onPointerCancel={event => cancelGesture(event.pointerId)}>
            {selected !== null && !solved && (() => {
              const [x0, y0, x1, y1] = galaxySymmetryBounds(board.size, board.centres[selected]!)
              return <div className="galaxy-symmetry-guide" aria-hidden="true" style={{
                left: `calc(${x0} * var(--half))`,
                top: `calc(${y0} * var(--half))`,
                width: `calc(${x1 - x0} * var(--half))`,
                height: `calc(${y1 - y0} * var(--half))`,
              }} />
            })()}
            {complete.map((cells, region) => cells.map(cell => (
              <div key={`${region}:${cell}`} className="galaxy-complete" data-cell={cell} aria-hidden="true" style={{
                left: `calc(${cell % board.size} * var(--cell))`,
                top: `calc(${Math.floor(cell / board.size)} * var(--cell))`,
                width: 'var(--cell)',
                height: 'var(--cell)',
              }} />
            )))}
            <div inert={solved}>
              {edges.map(edge => (
                <button key={edge.id} type="button" data-galaxy-edge={edge.id}
                  data-hint={review?.target === edge.id ? 'target' : undefined}
                  className={`galaxy-edge ${edge.vertical ? 'vertical' : 'horizontal'}${effective.has(edge.id) ? ' drawn' : ''}${review?.target === edge.id ? ' hinted' : ''}`}
                  style={{ left: `calc(${edge.x} * var(--half))`, top: `calc(${edge.y} * var(--half))` }}
                  aria-label={`Boundary between cells ${edge.a + 1} and ${edge.b + 1}`}
                  aria-pressed={effective.has(edge.id)}
                  onPointerDown={event => {
                    if (event.button !== 0 || gesture.current || completed.current || draft !== null) return
                    setShowRule(false)
                    event.preventDefault()
                    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* Capture is optional in tests. */ }
                    clearFeedback()
                    const before = currentWalls.current
                    const next = new Set(before)
                    const add = !next.has(edge.id)
                    applyEdge(next, edge.id, add)
                    gesture.current = { pointer: event.pointerId, walls: next, add, seen: new Set([edge.id]), before }
                    setDraft(new Set(next))
                  }}
                  onClick={event => {
                    if (event.detail !== 0 || gesture.current || completed.current || draft !== null) return
                    setShowRule(false)
                    const next = new Set(currentWalls.current)
                    applyEdge(next, edge.id, !next.has(edge.id))
                    commitWalls(next)
                  }} />
              ))}
              {board.centres.map(([x, y], i) => (
                <button key={i} type="button" className="galaxy-centre"
                  style={{ left: `calc(${x} * var(--half))`, top: `calc(${y} * var(--half))` }}
                  aria-label={`Select centre ${i + 1}${redCentres?.has(i) ? ', wall inside galaxy' : ''}`}
                  aria-pressed={selected === i} aria-invalid={redCentres?.has(i) ?? false}
                  aria-describedby="galaxy-rule"
                  onPointerEnter={event => { if (!gesture.current && event.pointerType === 'mouse') setShowRule(true) }}
                  onPointerLeave={() => setShowRule(false)}
                  onFocus={() => setShowRule(true)} onBlur={() => setShowRule(false)}
                  onClick={() => {
                    if (gesture.current || completed.current || draft !== null) return
                    setSelected(selected === i ? null : i)
                    setShowRule(true)
                    clearFeedback()
                  }} />
              ))}
            </div>
          </div>
        </div>
      </div>
      <p className={`galaxies-feedback${solved ? ' solved' : ''}`} role="status">{statusText}</p>
      <p id="galaxy-rule" hidden={!showRule || solved}>{GALAXY_RULE}</p>
      {puzzle !== undefined && (
        <SolvedPanel puzzleId={puzzle.id} candidate={candidate} solved={solved} firstSolve={firstSolve} streak={streak}
          retrySave={retry} copied={copied} shareText={shareText} onShare={share} />
      )}
      {review !== null && (
        <HintPanel id={hintId} title={review.title} location={review.location}
          reasons={review.reasons} effect={review.effect}
          onApply={acceptHint} onDismiss={dismissHint} onShowCell={showHintTarget} />
      )}
      {!saving && (!solved || retry) && (
        <p className="status error" role="status">Progress can&rsquo;t be saved in this browser. Keep this page open to retain your attempt.</p>
      )}
      <details className="game-help">
        <summary>How to play and keyboard shortcuts</summary>
        <p className="word-note">{GALAXY_RULE} Draw walls to split the grid into connected galaxies, each with one circle. Cells touching a circle belong together, and walls cannot end inside a galaxy.</p>
        <p className="word-note">Tap or drag along an edge to draw or erase walls. Select a circle to mirror edits around it and select it again to stop. The tinted rectangle shows the largest area with in-board half-turn counterparts around the selected circle — a geometric guide, not a correctness signal. A subtle green shading marks a locally complete galaxy: one wholly contained circle, half-turn symmetry and no wall ending inside it, derived only from your drawn walls — it is not checked against the answer and clears when you edit. Tab reaches every edge and circle; Space or Enter activates the focused control. Ctrl/Cmd+Z undoes a whole stroke; Ctrl/Cmd+Shift+Z redoes. Check verifies your walls; Hint spends one hint to show one wall.</p>
      </details>
    </div>
  )
}
