import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import {
  checkGalaxies,
  copyGalaxySnapshot,
  editableEdges,
  emptyGalaxyNotes,
  galaxyCompleteRegions,
  galaxySolutionWalls,
  galaxySymmetryBounds,
  mirroredCell,
  reflectedEdge,
  sameGalaxySnapshot,
  type Edge,
  type GalaxyGrid,
  type GalaxySnapshot,
} from '../domain/galaxies'
import { formatTime } from '../domain/game'
import { findGalaxyLogicHint, type GalaxyLogicHint } from '../domain/galaxyLogicHints'
import { presentGalaxyLogicHint } from '../domain/galaxyHintPresentation'
import type { Puzzle } from '../domain/puzzle'
import { REGION_COLOURS } from '../lib/colours'
import type { GalaxyPreview } from '../lib/galaxyPreview'
import { openGalaxySession, type GalaxySession } from '../lib/galaxySession'
import { loadGalaxySolution, type GalaxySolution } from '../lib/galaxySolution'
import { buildGalaxySolutionShareText, buildShareText, copyText, puzzleShareLink } from '../lib/share'
import { useMoveHistory, historyCommand } from '../lib/useMoveHistory'
import { useGalaxySymmetryPreview } from '../lib/useGalaxySymmetryPreview'
import { usePlayClock } from '../lib/usePlayClock'
import { useGalaxyPersistence } from './useGalaxyPersistence'
import type { SolveRecord } from '../lib/stats'
import { CheckResult, GameplayToolbar, GameTools } from './GameplayToolbar'
import { GalaxyHintPanel, type GalaxyHintSelection } from './GalaxyHintPanel'
import { HintPanel } from './HintPanel'
import { SolvedPanel } from './SolvedPanel'
import { ToolPicker } from './ToolPicker'
import './Galaxy.css'
import './GalaxyStage.css'

const GALAXY_RULE = 'The circle is the center of its rotational symmetry. In other words, if you rotate the region around the circle by 180°, you should get the same shape, position and orientation.'

type Mode = 'walls' | 'ownership' | 'cross' | 'erase'

const MODES: readonly Mode[] = ['walls', 'ownership', 'cross', 'erase'] as const

const MODE_NAMES: Record<Mode, string> = {
  walls: 'Walls',
  ownership: 'Ownership',
  cross: 'Cross out',
  erase: 'Erase notes',
}

/** A mutable working copy of a snapshot, used inside gestures and edits. */
type MutableSnapshot = {
  walls: Set<string>
  notes: { cells: Map<number, number>; edges: Set<string> }
}

function mutableSnapshot(snapshot: GalaxySnapshot): MutableSnapshot {
  return {
    walls: new Set(snapshot.walls),
    notes: { cells: new Map(snapshot.notes.cells), edges: new Set(snapshot.notes.edges) },
  }
}

/**
 * Freeze a mutable draft into an immutable snapshot. Every collection is
 * copied so each draft is a fresh reference: React's useMemo on the walls
 * Set recomputes complete-region shading on every pointermove, and committed
 * snapshots can never be mutated through a shared reference.
 */
function freezeSnapshot(mutable: MutableSnapshot): GalaxySnapshot {
  return {
    walls: new Set(mutable.walls),
    notes: { cells: new Map(mutable.notes.cells), edges: new Set(mutable.notes.edges) },
  }
}

type Gesture = {
  pointer: number
  draft: MutableSnapshot
  add: boolean
  seen: Set<string>
  before: GalaxySnapshot
}

type AnswerReview = {
  target: string
  action: 'add' | 'erase'
  title: string
  location: string
  reasons: readonly string[]
  effect: string
  status: string
  redCentre: number | null
  source: 'check'
}

type LogicReview = {
  source: 'hint'
  logic: GalaxyLogicHint
  target: string | null
  action: 'add' | 'erase' | null
  redCentre: null
}

type Review = AnswerReview | LogicReview

function logicReview(logic: GalaxyLogicHint): LogicReview {
  return {
    source: 'hint',
    logic,
    target: (logic.kind === 'draw' || logic.kind === 'erase') && logic.proof.length > 0 ? logic.edge : null,
    action: logic.kind === 'draw' && logic.proof.length > 0 ? 'add'
      : logic.kind === 'erase' && logic.proof.length > 0 ? 'erase' : null,
    redCentre: null,
  }
}

type CheckState =
  | { kind: 'empty' }
  | { kind: 'unavailable' }
  | { kind: 'correct' }
  | { kind: 'mistake'; wall: string; redCentre: number }

type CheckSolution = Pick<GalaxySolution, 'solution'>
type LoadedSolution = { solution: CheckSolution; walls: ReadonlySet<string> }

function wallLocation(edge: Edge): string {
  return `Boundary between cells ${edge.a + 1} and ${edge.b + 1}`
}

function reviewFor(edge: Edge, solution: CheckSolution, action: 'add' | 'erase'): AnswerReview {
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
      source: 'check',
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
    source: 'check',
  }
}

/**
 * Shared Galaxies board. Finishing and teaching hints need only public clues;
 * Check and its paid mistake reveal lazily load a validated, board-bound
 * daily solution file or use the preview's local proof.
 * Working notes (cell ownership marks and edge crosses) are optional visual
 * annotations: they never affect the solver, rules, shading, hints or
 * completion, and never consult the hidden solution.
 */
export default function GalaxyStage(props: Props) {
  return props.puzzle ? <PublishedGalaxy key={props.board.id} {...props} /> : <GalaxyGame {...props} />
}

type Props = { board: GalaxyGrid; timeZone?: string } & (
  | { puzzle?: Puzzle; preview?: never }
  | { puzzle?: never; preview: GalaxyPreview }
)

function PublishedGalaxy(props: Props) {
  const [session, setSession] = useState<GalaxySession | null>()
  useEffect(() => {
    let mounted = true
    void openGalaxySession(props.board).then(
      opened => { if (mounted) setSession(opened) },
      () => { if (mounted) setSession(null) },
    )
    return () => { mounted = false }
  }, [props.board])
  if (session === undefined) return <p role="status">Opening your saved board…</p>
  if (!session) return <div role="alert">Your saved board couldn’t be opened. Check browser storage access or restore a backup from Stats.
    <button className="tool-button" type="button" onClick={() => window.location.reload()}>Reload saved board</button>
  </div>
  return <GalaxyGame {...props} session={session} />
}

function GalaxyGame({ board, puzzle, preview, session, timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone }: Props & { session?: GalaxySession }) {
  const initial = session?.initial ?? preview?.initial
  const [snapshot, setSnapshot] = useState<GalaxySnapshot>(() => initial
    ? { walls: initial.walls, notes: initial.notes }
    : { walls: new Set(), notes: emptyGalaxyNotes() })
  const currentSnapshot = useRef(snapshot)
  const [draft, setDraft] = useState<GalaxySnapshot | null>(null)
  const gesture = useRef<Gesture | null>(null)
  const [mode, setMode] = useState<Mode>('walls')
  // Symmetric-area preview: hovering or focusing a circle previews its guide,
  // clicking pins it, and board edits release the pin without touching the
  // functional selection (mirroring, ownership notes).
  const {
    selected, guideCentre, toggleCentre, clearPin, clearSelection, dismissPinOnClick,
    hoverCentre, unhoverCentre, focusCentre, blurCentre,
  } = useGalaxySymmetryPreview()
  const [review, setReview] = useState<Review | null>(null)
  const [hintSequence, setHintSequence] = useState(0)
  const [hintSelection, setHintSelection] = useState<GalaxyHintSelection | null>(null)
  const [checkResult, setCheckResult] = useState<CheckState | null>(null)
  const [busy, setBusy] = useState<'check' | null>(null)
  const [message, setMessage] = useState('')
  const [result, setResult] = useState<{ hints: number } | null>(null)
  const completed = useRef(false)
  const solved = result !== null
  const [shownHints, setShownHints] = useState(initial?.hints ?? 0)
  const hintsUsed = useRef(initial?.hints ?? 0)
  const [copied, setCopied] = useState<'idle' | 'result' | 'solution' | 'failed'>('idle')
  const [shareText, setShareText] = useState<string | null>(null)
  const history = useMoveHistory<GalaxySnapshot>()
  const stage = useRef<HTMLDivElement>(null)
  const hintButton = useRef<HTMLButtonElement>(null)
  const checkButton = useRef<HTMLButtonElement>(null)
  const hintId = useId()
  const reviewSeq = useRef(0)
  const solutionCache = useRef<LoadedSolution | null>(null)
  const solutionLoad = useRef<Promise<LoadedSolution> | null>(null)
  const edges = useMemo(() => editableEdges(board), [board])
  const effective = draft ?? snapshot
  const walls = effective.walls
  const notes = effective.notes
  // Locally complete regions from the walls on screen (including the live
  // drag draft), so the shading follows every edit and clears on backtracking.
  // Notes never affect this: it derives from walls and public centres only.
  const complete = useMemo(() => galaxyCompleteRegions(board, walls), [board, walls])
  const hasContent = snapshot.walls.size > 0 || snapshot.notes.cells.size > 0 || snapshot.notes.edges.size > 0
  const { persist: persistDaily, finish, recovery, failure, retry, firstSolve, candidate, streak } = useGalaxyPersistence(session, timeZone)
  const persist: typeof persistDaily = preview
    ? (value, hints, next) => preview.persist(value, hints, next ?? currentSnapshot.current)
    : persistDaily

  useEffect(() => () => { reviewSeq.current += 1 }, [])

  const { time, settle, stop, restartAttempt } = usePlayClock(initial ?? { elapsedMs: 0 }, (value) => {
    if (!completed.current) persist(value, hintsUsed.current)
  })
  useEffect(() => {
    if (failure) {
      completed.current = true
      stop()
    }
  }, [failure, stop])
  const elapsed = time.elapsedMs

  const clearFeedback = () => {
    reviewSeq.current += 1
    setReview(null)
    setHintSelection(null)
    setCheckResult(null)
    setBusy(null)
    setMessage('')
  }

  const saveSnapshot = (next: GalaxySnapshot) => persist(settle(), hintsUsed.current, next)
  const saveHints = () => persist(settle(), hintsUsed.current)

  const finishSolve = (before: GalaxySnapshot) => {
    const stoppedTime = stop()
    completed.current = true
    setResult({ hints: hintsUsed.current })
    clearFeedback()
    if (!puzzle) {
      preview?.finish()
      return
    }
    const when = Date.now()
    const record: SolveRecord = {
      id: puzzle.id,
      puzzleType: 'galaxies',
      size: board.size,
      ...stoppedTime,
      hints: hintsUsed.current,
      solvedAt: when,
    }
    finish(record, before, currentSnapshot.current.walls)
  }

  const commitSnapshot = (next: GalaxySnapshot, before: GalaxySnapshot = currentSnapshot.current): boolean => {
    if (completed.current || sameGalaxySnapshot(next, before)) return false
    history.remember(copyGalaxySnapshot(before))
    currentSnapshot.current = next
    setSnapshot(next)
    clearFeedback()
    if (checkGalaxies(board, next.walls).startsWith('Solved!')) {
      finishSolve(before)
    } else {
      saveSnapshot(next)
    }
    return true
  }

  /**
   * Apply a wall edit to a mutable draft. Drawing a wall also clears any
   * contradictory cross on the same edge, in the same undoable action; a
   * cross never removes a wall. Mirroring follows the selected centre.
   */
  const applyWallEdge = (draft: MutableSnapshot, id: string, add: boolean) => {
    const edge = edges.find(item => item.id === id)
    if (!edge) return
    const mirror = selected !== null ? reflectedEdge(edges, edge, board.centres[selected]!) : undefined
    for (const key of mirror && mirror.id !== id ? [id, mirror.id] : [id]) {
      if (add) {
        draft.walls.add(key)
        draft.notes.edges.delete(key)
      } else {
        draft.walls.delete(key)
      }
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
      applyWallEdge(active.draft, id, active.add)
      setDraft(freezeSnapshot(active.draft))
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
    commitSnapshot(freezeSnapshot(active.draft), active.before)
  }

  /** Toggle an edge cross (known non-wall). A cross never removes a wall. */
  const toggleEdgeCross = (id: string) => {
    const before = currentSnapshot.current
    if (before.walls.has(id)) {
      setMessage('Erase the wall first — a cross marks a known non-wall and never removes a wall.')
      return
    }
    const next = mutableSnapshot(before)
    if (next.notes.edges.has(id)) next.notes.edges.delete(id)
    else next.notes.edges.add(id)
    commitSnapshot(freezeSnapshot(next), before)
  }

  /**
   * Toggle a cell ownership mark for the selected centre, mirrored to its
   * half-turn partner. Marking explicitly (re)assigns both cells to the
   * selected centre. Unmarking removes the cell only when it belongs to the
   * selected centre, and removes the partner only when the partner's stored
   * owner also matches — a partner reassigned to a different circle is
   * preserved.
   */
  const toggleCellOwnership = (cell: number) => {
    const before = currentSnapshot.current
    if (selected === null) {
      setMessage('Select a circle first, then tap cells to mark them as part of its galaxy.')
      return
    }
    const centre = selected
    const next = mutableSnapshot(before)
    const partner = mirroredCell(board.size, cell, board.centres[centre]!)
    if (next.notes.cells.get(cell) === centre) {
      next.notes.cells.delete(cell)
      if (partner !== undefined && partner !== cell && next.notes.cells.get(partner) === centre) {
        next.notes.cells.delete(partner)
      }
    } else {
      next.notes.cells.set(cell, centre)
      if (partner !== undefined && partner !== cell) next.notes.cells.set(partner, centre)
    }
    commitSnapshot(freezeSnapshot(next), before)
  }

  /** Erase a note: cell ownership or edge cross. Walls are never affected. */
  const eraseNote = (target: { cell: number } | { edge: string }) => {
    const before = currentSnapshot.current
    const next = mutableSnapshot(before)
    if ('cell' in target) {
      if (!next.notes.cells.has(target.cell)) return
      next.notes.cells.delete(target.cell)
    } else {
      if (!next.notes.edges.has(target.edge)) return
      next.notes.edges.delete(target.edge)
    }
    commitSnapshot(freezeSnapshot(next), before)
  }

  const undo = () => {
    if (completed.current || draft !== null || gesture.current) return
    const previous = history.undo(currentSnapshot.current)
    if (!previous) return
    currentSnapshot.current = previous
    setSnapshot(previous)
    clearFeedback()
    setMessage('Undid the last move.')
    saveSnapshot(previous)
  }

  const redo = () => {
    if (completed.current || draft !== null || gesture.current) return
    const next = history.redo(currentSnapshot.current)
    if (!next) return
    currentSnapshot.current = next
    setSnapshot(next)
    clearFeedback()
    setMessage('Redid the last move.')
    saveSnapshot(next)
  }

  const reset = () => {
    if (completed.current || draft !== null || gesture.current || !hasContent) return
    const before = currentSnapshot.current
    restartAttempt()
    clearFeedback()
    history.remember(copyGalaxySnapshot(before))
    const empty: GalaxySnapshot = { walls: new Set(), notes: emptyGalaxyNotes() }
    currentSnapshot.current = empty
    setSnapshot(empty)
    setMessage('Board cleared. Undo brings it back. Total time and hints are kept.')
    saveSnapshot(empty)
  }

  const getSolution = (): Promise<LoadedSolution> => {
    if (solutionCache.current) return Promise.resolve(solutionCache.current)
    if (!solutionLoad.current) {
      const request = preview ? preview.check() : loadGalaxySolution(board.id, board, puzzle?.generatorVersion ?? 1)
      solutionLoad.current = request.then(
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

  const requestHint = () => {
    if (completed.current || draft !== null || gesture.current) return
    clearFeedback()
    clearSelection()
    let hint: GalaxyLogicHint
    try {
      // Only the public geometry enters the deduction API. In particular, do
      // not pass a solution-bearing object or consult the Check cache here.
      hint = findGalaxyLogicHint({ size: board.size, centres: board.centres }, currentSnapshot.current.walls)
    } catch {
      setMessage('Could not derive a hint from the public clues. No hint was counted.')
      return
    }
    const nextReview = logicReview(hint)
    setHintSequence(value => value + 1)
    setReview(nextReview)
    if (nextReview.action) {
      hintsUsed.current += 1
      setShownHints(hintsUsed.current)
      saveHints()
    }
  }

  const checkProgress = async () => {
    if (completed.current || draft !== null || gesture.current) return
    clearFeedback()
    if (currentSnapshot.current.walls.size === 0) {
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
    const shown = currentSnapshot.current.walls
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
    if (!edge || !currentSnapshot.current.walls.has(edge.id) || !solutionCache.current) {
      clearFeedback()
      return
    }
    const seq = ++reviewSeq.current
    setCheckResult(null)
    setBusy(null)
    setReview(reviewFor(edge, solutionCache.current.solution, 'erase'))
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
    if (!review?.target || !review.action || completed.current || draft !== null || gesture.current) return
    const source = review.source
    const next = mutableSnapshot(currentSnapshot.current)
    if (review.action === 'add') {
      next.walls.add(review.target)
      next.notes.edges.delete(review.target)
    } else {
      next.walls.delete(review.target)
    }
    if (!commitSnapshot(freezeSnapshot(next))) {
      clearFeedback()
      return
    }
    if (!completed.current) {
      setMessage('Hint applied. Undo restores the previous board.')
      focusHintSource(source)
    }
  }

  const showHintTarget = () => {
    const scope = stage.current
    const target = scope?.querySelector<HTMLElement>(
      '[data-galaxy-edge][data-hint="target"], [data-galaxy-edge][data-hint="conflict"]',
    ) ?? scope?.querySelector<HTMLElement>(
      '[data-galaxy-cell][data-hint="target-cell"], [data-galaxy-cell][data-hint="support"]',
    )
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
      ? buildGalaxySolutionShareText(result, board, currentSnapshot.current.walls)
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
  const hintPresentation = useMemo(() => review && 'logic' in review
    ? presentGalaxyLogicHint(board, review.logic)
    : null, [board, review])
  const highlightedCells = hintSelection?.cells ?? hintPresentation?.cells ?? []
  const highlightedCentres = hintSelection?.centres ?? hintPresentation?.centres ?? []
  const hintTargetCells = new Set(hintPresentation?.targetCells ?? [])
  const hintSupportCells = new Set(highlightedCells)
  const hintCentres = new Set(highlightedCentres)
  const conflictWalls = new Set(hintPresentation?.conflictWalls ?? [])
  const redCentres = review && !('logic' in review) && review.redCentre != null ? new Set([review.redCentre]) : null
  // Ownership mode offers every cell as a target; erase mode only offers
  // cells that actually carry a note, so each rendered control is distinct
  // and actionable. Erase-mode hit geometry (CSS clip-path) keeps cell note
  // centres and edge cross midpoints independently reachable.
  const cellTargetList = mode === 'ownership'
    ? Array.from({ length: board.cellCount }, (_, i) => i)
    : mode === 'erase' ? [...notes.cells.keys()] : []
  // Centres that own at least one cell note get a persistent number badge so
  // the dot-to-circle mapping stays unambiguous even when palette colours
  // repeat on larger boards.
  const centresWithNotes = useMemo(() => {
    const set = new Set<number>()
    for (const centre of notes.cells.values()) set.add(centre)
    return set
  }, [notes.cells])
  const statusText = solved ? message || `Solved in ${formatTime(elapsed)} with ${shownHints} hint${shownHints === 1 ? '' : 's'}!`
    : review ? ('logic' in review ? 'Hint open. Review the lesson panel.' : review.status)
      : busy === 'check' ? 'Checking your progress against the verified solution…'
        : message || (mode === 'cross'
            ? 'Tap an edge to mark it as a known non-wall. Crosses are not mirrored and never affect the puzzle.'
            : mode === 'erase'
              ? 'Tap a cell or edge to erase its note. Walls are not affected.'
              : mode === 'ownership'
                ? selected !== null
                  ? 'Tap cells to mark them as part of the selected circle’s galaxy. Tap again to unmark.'
                  : 'Select a circle, then tap cells to mark ownership. Notes never affect the puzzle.'
                : selected !== null
                  ? 'Mirroring around the selected circle.'
                  : 'Tap or drag along edges to draw or erase walls.')

  return (
    <div className="galaxies-game" ref={stage} onKeyDown={onKeyDown} onClick={dismissPinOnClick}>
      {recovery(snapshot, time, shownHints)}
      <div className="galaxies-workspace" inert={!!failure}>
        <div className="galaxies-controls">
          <GameplayToolbar time={time} hints={shownHints}
            undo={undo} undoDisabled={solved || draft !== null || !history.canUndo}
            redo={redo} redoDisabled={solved || draft !== null || !history.canRedo}
            reset={reset} resetDisabled={solved || draft !== null || !hasContent}>
            <button ref={hintButton} type="button" className="tool-button" onClick={requestHint}
              disabled={solved || draft !== null}
              aria-label="Get an explained hint" aria-expanded={review?.source === 'hint'}
              aria-controls={review?.source === 'hint' ? hintId : undefined}>Hint</button>
            <button ref={checkButton} type="button" className="tool-button" onClick={checkProgress}
              disabled={solved || draft !== null}
              aria-label="Check progress">Check</button>
          </GameplayToolbar>
          <CheckResult visible={checkResult !== null} message={checkMessage}
            onReveal={checkResult?.kind === 'mistake' ? revealCheckedMistake : undefined} />
          <GameTools>
            <ToolPicker className="galaxy-mode-picker" label="Board mode"
              tools={MODES} selected={mode} disabled={solved || draft !== null} onPick={setMode}
              name={value => MODE_NAMES[value]}>
              {value => <span>{MODE_NAMES[value]}</span>}
            </ToolPicker>
          </GameTools>
        </div>
        <div className="galaxy-viewport">
          <div className="galaxy-board" data-mode={mode} style={{ '--size': board.size } as CSSProperties}
            onPointerMove={extend}
            onPointerUp={finishGesture}
            onLostPointerCapture={event => cancelGesture(event.pointerId)}
            onPointerCancel={event => cancelGesture(event.pointerId)}>
            {guideCentre !== null && !solved && (() => {
              const [x0, y0, x1, y1] = galaxySymmetryBounds(board.size, board.centres[guideCentre]!)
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
            {hintPresentation && [...new Set([...hintTargetCells, ...hintSupportCells])].map(cell => (
              <div key={`hint-cell-${cell}`} className="galaxy-hint-cell" data-galaxy-hint-cell={cell} data-cell={cell}
                data-hint={hintSupportCells.has(cell) ? 'support' : 'target-cell'} aria-hidden="true" style={{
                  left: `calc(${cell % board.size} * var(--cell))`,
                  top: `calc(${Math.floor(cell / board.size)} * var(--cell))`,
                  width: 'var(--cell)',
                  height: 'var(--cell)',
                }} />
            ))}
            {/* Cell ownership marks: a numbered dot coloured by centre index.
                The number matches the badge on the owning circle, so the
                mapping stays unambiguous even when palette colours repeat.
                Purely visual notes — never a correctness signal. */}
            {[...notes.cells.entries()].map(([cell, centre]) => (
              <div key={`note-${cell}`} className="galaxy-cell-note" data-cell={cell}
                data-centre-number={centre + 1} aria-hidden="true" style={{
                  left: `calc(${cell % board.size} * var(--cell))`,
                  top: `calc(${Math.floor(cell / board.size)} * var(--cell))`,
                  width: 'var(--cell)',
                  height: 'var(--cell)',
                  '--note-colour': REGION_COLOURS[centre % REGION_COLOURS.length],
                } as CSSProperties} />
            ))}
            {/* Edge crosses: known non-wall marks, distinct from walls and the guide. */}
            {[...notes.edges].map(id => {
              const edge = edges.find(item => item.id === id)
              if (!edge) return null
              return <div key={`x-${id}`} className={`galaxy-edge-cross ${edge.vertical ? 'vertical' : 'horizontal'}`}
                data-edge={id} aria-hidden="true"
                style={{ left: `calc(${edge.x} * var(--half))`, top: `calc(${edge.y} * var(--half))` }} />
            })}
            <div inert={solved}>
              {cellTargetList.map(cell => (
                <button key={`cell-${cell}`} type="button" data-galaxy-cell={cell}
                  data-hint={hintSupportCells.has(cell) ? 'support' : hintTargetCells.has(cell) ? 'target-cell' : undefined}
                  className="galaxy-cell"
                  style={{
                    left: `calc(${cell % board.size} * var(--cell))`,
                    top: `calc(${Math.floor(cell / board.size)} * var(--cell))`,
                    width: 'var(--cell)',
                    height: 'var(--cell)',
                  }}
                  aria-label={`Cell ${cell + 1}${notes.cells.has(cell) ? `, marked for circle ${(notes.cells.get(cell) ?? 0) + 1}` : ''}`}
                  aria-pressed={notes.cells.has(cell)}
                  onClick={() => {
                    if (gesture.current || completed.current || draft !== null) return
                    clearFeedback()
                    // A cell activation outside the circles releases the
                    // pinned guide; the selection itself survives so
                    // ownership marking keeps working across cell taps.
                    clearPin()
                    if (mode === 'ownership') toggleCellOwnership(cell)
                    else eraseNote({ cell })
                  }} />
              ))}
              {edges.map(edge => (
                <button key={edge.id} type="button" data-galaxy-edge={edge.id}
                  data-hint={review?.target === edge.id ? 'target' : conflictWalls.has(edge.id) ? 'conflict' : undefined}
                  className={`galaxy-edge ${edge.vertical ? 'vertical' : 'horizontal'}${walls.has(edge.id) ? ' drawn' : ''}${notes.edges.has(edge.id) ? ' crossed' : ''}${review?.target === edge.id ? ' hinted' : ''}${conflictWalls.has(edge.id) ? ' conflict-hint' : ''}`}
                  style={{ left: `calc(${edge.x} * var(--half))`, top: `calc(${edge.y} * var(--half))` }}
                  aria-label={`Boundary between cells ${edge.a + 1} and ${edge.b + 1}${notes.edges.has(edge.id) ? ', marked as non-wall' : ''}`}
                  aria-pressed={mode === 'cross' ? notes.edges.has(edge.id) : walls.has(edge.id)}
                  onPointerDown={event => {
                    if (mode !== 'walls') return
                    if (event.button !== 0 || gesture.current || completed.current || draft !== null) return
                    event.preventDefault()
                    try { event.currentTarget.setPointerCapture(event.pointerId) } catch { /* Capture is optional in tests. */ }
                    clearFeedback()
                    clearPin()
                    const before = currentSnapshot.current
                    const next = mutableSnapshot(before)
                    const add = !next.walls.has(edge.id)
                    applyWallEdge(next, edge.id, add)
                    gesture.current = { pointer: event.pointerId, draft: next, add, seen: new Set([edge.id]), before }
                    setDraft(freezeSnapshot(next))
                  }}
                  onClick={event => {
                    if (gesture.current || completed.current || draft !== null) return
                    clearPin()
                    if (mode === 'walls') {
                      if (event.detail !== 0) return
                      clearFeedback()
                      const before = currentSnapshot.current
                      const next = mutableSnapshot(before)
                      applyWallEdge(next, edge.id, !next.walls.has(edge.id))
                      commitSnapshot(freezeSnapshot(next), before)
                    } else if (mode === 'cross') {
                      clearFeedback()
                      toggleEdgeCross(edge.id)
                    } else if (mode === 'erase') {
                      clearFeedback()
                      eraseNote({ edge: edge.id })
                    }
                  }} />
              ))}
              {board.centres.map(([x, y], i) => {
                const showNumber = mode === 'ownership' || centresWithNotes.has(i) || hintCentres.has(i)
                return (
                <button key={i} type="button"
                  className={`galaxy-centre${showNumber ? ' numbered' : ''}${hintCentres.has(i) ? ' hint-centre' : ''}`}
                  data-centre-number={i + 1}
                  data-hint={hintCentres.has(i) ? 'support' : undefined}
                  style={{ left: `calc(${x} * var(--half))`, top: `calc(${y} * var(--half))` }}
                  aria-label={`Select centre ${i + 1}${redCentres?.has(i) ? ', wall inside galaxy' : ''}${hintCentres.has(i) ? ', circle in hint proof' : ''}`}
                  aria-pressed={selected === i} aria-invalid={redCentres?.has(i) ?? false}
                  onPointerEnter={event => { if (!gesture.current) hoverCentre(i, event.pointerType) }}
                  onPointerLeave={() => unhoverCentre(i)}
                  onFocus={event => focusCentre(i, event.currentTarget)} onBlur={() => blurCentre(i)}
                  onClick={() => {
                    if (gesture.current || completed.current || draft !== null) return
                    toggleCentre(i)
                    clearFeedback()
                  }} />
                )
              })}
            </div>
          </div>
        </div>
      </div>
      <p className={`galaxies-feedback${solved ? ' solved' : ''}`} role="status">{statusText}</p>
      {puzzle !== undefined && !failure && (
        <SolvedPanel puzzleId={puzzle.id} candidate={candidate} solved={solved} firstSolve={firstSolve} streak={streak}
          retrySave={retry} copied={copied} shareText={shareText} onShare={share} />
      )}
      {!failure && review !== null && ('logic' in review ? (
        <GalaxyHintPanel key={hintSequence} id={hintId} board={board} hint={review.logic}
          onApply={review.action ? acceptHint : undefined} onDismiss={dismissHint} onShowTarget={showHintTarget}
          onHighlight={setHintSelection} activeKey={hintSelection?.key ?? null} counted={review.action !== null} />
      ) : (
        <HintPanel id={hintId} title={review.title} location={review.location}
          reasons={review.reasons} effect={review.effect}
          onApply={acceptHint} onDismiss={dismissHint} onShowCell={showHintTarget} />
      ))}
      <details className="game-help">
        <summary>How to play and keyboard shortcuts</summary>
        <p className="word-note">{GALAXY_RULE} Draw walls to split the grid into connected galaxies, each with one circle. Cells touching a circle belong together, and walls cannot end inside a galaxy.</p>
        <p className="word-note">Tap or drag along an edge to draw or erase walls. Hover over a circle, or reach it with Tab, to preview the tinted rectangle — the largest area with in-board half-turn counterparts around that circle; click or tap a circle to pin the rectangle until the circle is activated again or anything else is clicked. After an outside click dismissed the rectangle, clicking the still-selected circle re-pins it; activating the pinned circle again stops mirroring and note selection. The rectangle is a geometric guide, not a correctness signal. A subtle green shading marks a locally complete galaxy: one wholly contained circle, half-turn symmetry and no wall ending inside it, derived only from your drawn walls — it is not checked against the answer and clears when you edit. Tab reaches every edge and circle; Space or Enter activates the focused control. Ctrl/Cmd+Z undoes a whole stroke; Ctrl/Cmd+Shift+Z redoes. Check verifies your walls against the verified solution; Hint spends one hint only when public clues prove a wall to draw or erase, and explains the deduction with expandable proof steps.</p>
        <p className="word-note">The board mode picker adds optional working notes that never affect the puzzle, the shading, hints or completion. Ownership marks a cell as part of the selected circle’s galaxy with a numbered dot matching the circle’s badge, mirrored to its half-turn partner; Cross out marks an edge as a known non-wall with a neutral × (crosses are not mirrored, a cross never removes a wall, and drawing a wall clears a contradictory cross in the same undo); Erase notes removes a note without touching walls. Notes are saved with your progress and clear on Reset.</p>
      </details>
    </div>
  )
}
