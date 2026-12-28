import { CheckResult, GameplayToolbar, GameTools } from './GameplayToolbar'
import { SolvedPanel } from './SolvedPanel'
import { usePublishedSolve } from '../lib/usePublishedSolve'
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { formatPuzzleLabel } from '../domain/dates'
import {
  clearCell,
  conflicts,
  createGame,
  cycleCell,
  formatTime,
  isEmpty,
  isSolved,
  markStarBattleGroup,
  nextCellState,
  paintStroke,
  placeQueenAutoMark,
  resetGame,
  piecesNeeded,
  regionAnchorLabel,
  starBattleGroupPlaced,
  starBattleGroupQuota,
  toggleMark,
  toggleQueen,
  type GameState,
  type StarBattleGroupRef,
} from '../domain/game'
import { DIFFICULTY_LABEL, PUZZLE_PIECE, PUZZLE_TYPE_HAS_DIFFICULTY, PUZZLE_TYPE_HAS_HINTS, PUZZLE_TYPE_LABEL } from '../domain/games'
import { hintCellName } from '../domain/hints'
import { marksHintFor, publicMarksHintFor } from '../domain/queensPressure'
import { checkedHint, checkMarksEntries, publicHint, type CheckedHint, type MarksEntryCheck } from '../domain/checkedHints'
import { marksHintLesson } from '../domain/hintLessons'
import type { Board } from '../domain/board'
import { isGalaxyPuzzle, isMarksPuzzle, isTracksPuzzle, isTrioPuzzle, isTentsPuzzle, isSudokuPuzzle, isNurikabePuzzle, isEnclosurePuzzle, type Puzzle } from '../domain/puzzle'
import { sudokuVariantOf, killerVariantOf } from '../domain/sudokuLevels'
import { trackVariantOf } from '../domain/trackSizes'
import { TracksStage } from './TracksStage'
import { TrioStage } from './TrioStage'
import { TentsStage } from './TentsStage'
import { WordGrid } from '../domain/wordPaths'
import { OnboardingOverlay } from './OnboardingOverlay'
import { markIntroduced, shouldShowOnboarding } from '../lib/onboarding'
import { PlayClockPausedContext } from '../lib/usePlayClock'
import { PUZZLE_LESSON_PATHS } from '../lib/lessonPaths'
import { PuzzleCorruptError, PuzzleNotFoundError, PuzzleUnavailableError, loadPuzzle } from '../lib/puzzles'
import type { SolveRecord } from '../lib/stats'
import { readStoredAutoMark, storeAutoMark } from '../lib/autoMark'
import { clearMarksProgress, readMarksProgress, storeMarksProgress, storeMarksTime } from '../lib/marksProgress'
import { buildShareText, buildSolutionShareText, copyText, puzzleShareLink } from '../lib/share'
import { cameFromToday } from '../lib/puzzleNavigation'
import { InteractiveBoard } from './InteractiveBoard'
import { MarkLinesControl, type MarkLineOption } from './MarkLinesControl'
import { HintPanel } from './HintPanel'
import { regionColours } from '../lib/colours'
import { historyCommand, useMoveHistory } from '../lib/useMoveHistory'
import { usePlayClock } from '../lib/usePlayClock'
import { hintSignature, useReturnedHint } from '../lib/hintReturn'

const GalaxyStage = lazy(() => import('./GalaxyStage'))

const EnclosureStage = lazy(() => import('./EnclosureStage').then(module => ({ default: module.EnclosureStage })))

const NurikabeStage = lazy(() => import('./NurikabeStage').then(module => ({ default: module.NurikabeStage })))

const SudokuStage = lazy(() => import('./SudokuStage').then(module => ({ default: module.SudokuStage })))

const WordPathsStage = lazy(() => import('./WordPathsStage').then((module) => ({ default: module.WordPathsStage })))

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; puzzle: Puzzle }
  | { status: 'error'; message: string }

/**
 * The one place a family mounts its stage, keyed by `puzzleType` so a family
 * added to `PUZZLE_TYPES` without a case here fails to compile in `default`,
 * the same way the `Record<PuzzleType, …>` tables in `domain/games.ts` do —
 * an unhandled family must not render an empty page at runtime. The board
 * guard inside each case narrows the board for the stage; `parsePuzzle` ties
 * the type to the board class, so the guard never fails in practice.
 */
function renderStage(puzzle: Puzzle, timeZone: string): ReactNode {
  switch (puzzle.puzzleType) {
    case 'galaxies':
      if (!isGalaxyPuzzle(puzzle)) return null
      return <Suspense fallback={<p className="status">Loading Galaxies…</p>}>
        <GalaxyStage board={puzzle.board} puzzle={puzzle} timeZone={timeZone} />
      </Suspense>
    case 'enclosure':
      if (!isEnclosurePuzzle(puzzle)) return null
      return <Suspense fallback={<p className="status">Loading Horse Enclosure…</p>}>
        <EnclosureStage grid={puzzle.board} puzzle={puzzle} timeZone={timeZone} />
      </Suspense>
    case 'nurikabe':
      if (!isNurikabePuzzle(puzzle)) return null
      return <Suspense fallback={<p className="status">Loading Nurikabe…</p>}>
        <NurikabeStage board={puzzle.board} puzzle={puzzle} timeZone={timeZone} />
      </Suspense>
    case 'sudoku':
    case 'killer-sudoku':
      if (!isSudokuPuzzle(puzzle)) return null
      return <Suspense fallback={<p className="status">Loading Sudoku…</p>}>
        <SudokuStage board={puzzle.board} puzzle={puzzle} timeZone={timeZone} />
      </Suspense>
    case 'tents':
      if (!isTentsPuzzle(puzzle)) return null
      return <TentsStage board={puzzle.board} puzzle={puzzle} timeZone={timeZone} />
    case 'trio':
      if (!isTrioPuzzle(puzzle)) return null
      return <TrioStage board={puzzle.board} puzzle={puzzle} timeZone={timeZone} />
    case 'train-tracks':
      if (!isTracksPuzzle(puzzle)) return null
      return <TracksStage puzzle={puzzle} grid={puzzle.board} timeZone={timeZone} />
    case 'queens':
    case 'star-battle':
      if (!isMarksPuzzle(puzzle)) return null
      return <PuzzleStage puzzle={puzzle} board={puzzle.board} timeZone={timeZone}
        getHint={marksHintFor(puzzle)} getPublicHint={publicMarksHintFor(puzzle)} />
    case 'word-paths':
      if (!(puzzle.board instanceof WordGrid)) return null
      return <Suspense fallback={<p className="status">Loading word board…</p>}>
        <WordPathsStage puzzle={puzzle} grid={puzzle.board} timeZone={timeZone} />
      </Suspense>
    default: {
      const unhandled: never = puzzle.puzzleType
      throw new Error(`No stage mounted for puzzle type ${unhandled}`)
    }
  }
}

/** Whether two states hold exactly the same pieces and marks. */
function sameState(a: GameState, b: GameState): boolean {
  if (a.queens.size !== b.queens.size || a.marks.size !== b.marks.size) return false
  for (const cell of a.queens) if (!b.queens.has(cell)) return false
  for (const cell of a.marks) if (!b.marks.has(cell)) return false
  return true
}

/**
 * The playing area for one loaded puzzle. Keyed by puzzle id so a different
 * puzzle starts a fresh attempt rather than inheriting the previous board.
 * An unfinished attempt is restored from local storage, without undo history.
 */
export function PuzzleStage({
  puzzle,
  board,
  timeZone,
  preview = false,
  getHint = checkedHint,
  getPublicHint = publicHint,
}: {
  preview?: boolean
  getHint?: typeof checkedHint
  getPublicHint?: typeof publicHint
  puzzle: Pick<Puzzle, 'id' | 'puzzleType'>
  /** The marks board, narrowed once by the caller that chose this stage. */
  board: Board
  timeZone: string
}) {
  const [initialProgress] = useState(() => preview ? null : readMarksProgress(puzzle.id, board))
  const [game, setGame] = useState<GameState>(() => initialProgress?.game ?? createGame(board))
  const currentGame = useRef(game)
  const completed = useRef(false)
  const history = useMoveHistory<GameState>()
  const stage = useRef<HTMLDivElement>(null)
  const hintButton = useRef<HTMLButtonElement>(null)
  const checkButton = useRef<HTMLButtonElement>(null)
  const hintId = useId()
  const hintState = JSON.stringify([board.size, board.regions, board.regionCapacity,
    [...game.queens].sort((a, b) => a - b), [...game.marks].sort((a, b) => a - b)])
  const returnedHint = useReturnedHint(puzzle.id, hintState, () => {
    const result = getHint(game)
    return result.kind === 'hint' ? result.hint : null
  })
  const [hint, setHint] = useState<CheckedHint | null>(returnedHint)
  const [progressCheck, setProgressCheck] = useState<MarksEntryCheck | { kind: 'empty' } | null>(null)
  const [hintSource, setHintSource] = useState<'hint' | 'check'>('hint')
  const hintReasons = useMemo(() => hint ? [hint.reason] : [], [hint])
  const [announcement, setAnnouncement] = useState('')
  // Visible conflict/stall notice from the Hint action. The sr-only
  // `announcement` above is for screen readers; sighted players need the same
  // explanation rendered visibly. Cleared on any edit, undo, dismiss, or Check.
  const [conflictNotice, setConflictNotice] = useState<{ message: string; highlight: readonly number[] } | null>(null)
  const [autoMark, setAutoMark] = useState(readStoredAutoMark)
  const [savingAvailable, setSavingAvailable] = useState(true)
  // Hints actually shown, not hints asked for: a request that had nothing forced
  // to say is not help, and counting it would make the stat a measure of nerves.
  const [shownHints, setShownHints] = useState(initialProgress?.hints ?? 0)
  const hintsUsed = useRef(initialProgress?.hints ?? 0)
  const { save, saved, retry, streak } = usePublishedSolve(timeZone, { clearProgress: () => clearMarksProgress(puzzle.id) })
  const firstSolve = saved?.firstSolve ?? null
  const [copied, setCopied] = useState<'idle' | 'result' | 'solution' | 'failed'>('idle')
  // Set only when copying failed, so the text can be selected by hand.
  const [shareText, setShareText] = useState<string | null>(null)
  // The state a click-drag started from, so the whole stroke lands in history
  // as one step instead of one step per cell painted.
  const strokeStart = useRef<GameState | null>(null)

  const { time, settle, stop, restartAttempt } = usePlayClock(initialProgress ?? { elapsedMs: 0 }, time => {
    if (!preview) setSavingAvailable(storeMarksTime(puzzle.id, currentGame.current, time))
  })
  const elapsed = time.elapsedMs

  const conflictList = useMemo(() => conflicts(game), [game])
  const conflictCells = useMemo(() => {
    const cellSet = new Set<number>()
    for (const conflict of conflictList) {
      cellSet.add(conflict.cells[0])
      cellSet.add(conflict.cells[1])
    }
    // Merge the visible notice's evidence highlight (group cells, placed
    // stars, crossed cells) so the board shows the full evidence set.
    if (conflictNotice) {
      for (const cell of conflictNotice.highlight) cellSet.add(cell)
    }
    return cellSet
  }, [conflictList, conflictNotice])

  // Whether this family has a hint engine, and what its pieces are called, both read
  // from the registry rather than branched on: the hint engine is a Queens port, and a
  // family without one plays without hints rather than with wrong ones (see `firstHint`).
  const hintsAvailable = PUZZLE_TYPE_HAS_HINTS[puzzle.puzzleType]
  const piece = PUZZLE_PIECE[puzzle.puzzleType].noun
  const piecePlural = PUZZLE_PIECE[puzzle.puzzleType].plural

  const solved = isSolved(game)
  const shownTime = elapsed

  const announce = (message: string) => {
    setAnnouncement(message)
    resetHint()
  }

  const resetHint = () => {
    setHint(null)
    setProgressCheck(null)
    setConflictNotice(null)
  }

  const recordSolve = (when: number, before: GameState) => {
    const stoppedTime = stop()
    completed.current = true
    setAnnouncement(`Solved in ${formatTime(stoppedTime.elapsedMs)}!`)
    if (preview) return
    const record: SolveRecord = { id: puzzle.id, puzzleType: puzzle.puzzleType, size: board.size,
      ...stoppedTime, hints: hintsUsed.current, solvedAt: when }
    void save(record).then((persisted) => {
      if (!persisted) {
        setSavingAvailable(storeMarksProgress(puzzle.id, before, stoppedTime, record.hints))
      }
    })
  }

  const saveAttempt = (state: GameState) => {
    const currentTime = settle()
    if (!preview) setSavingAvailable(storeMarksProgress(puzzle.id, state, currentTime, hintsUsed.current))
  }

  const applyGame = (next: GameState, before: GameState = game) => {
    if (completed.current || sameState(next, before)) return
    history.remember(before)
    currentGame.current = next
    setGame(next)
    resetHint()
    if (isSolved(next)) {
      recordSolve(Date.now(), before)
      return
    }
    saveAttempt(next)
  }

  const beginStroke = () => {
    resetHint()
    strokeStart.current = game
  }

  /** Live feedback while dragging: no history, the stroke is not over yet. */
  const paintCell = (cell: number, target: 'mark' | 'empty') => {
    const next = paintStroke(currentGame.current, cell, target)
    currentGame.current = next
    setGame(next)
  }

  /**
   * A press that never became a drag is a click, and the board has already
   * painted its first cell, so the cycle is applied from the pre-press snapshot
   * instead of from the live state. A real drag is already on screen and just
   * needs committing.
   */
  const endStroke = (clickedCell: number | null) => {
    const before = strokeStart.current
    strokeStart.current = null
    if (before === null) return
    if (clickedCell === null) {
      // A stroke that painted cells already in the target state changed nothing,
      // and an undo step that appears to do nothing is worse than no step.
      if (sameState(before, currentGame.current)) {
        // The committed object carries the revision used by the attempt clock.
        currentGame.current = before
        setGame(before)
      } else {
        applyGame(currentGame.current, before)
      }
      return
    }
    const placing = nextCellState(before, clickedCell) === 'queen'
    const next =
      placing && autoMark ? placeQueenAutoMark(before, clickedCell) : cycleCell(before, clickedCell)
    applyGame(next, before)
  }

  /**
   * Stored on the way out rather than inside the state updater: updaters must be
   * pure, and React is free to run one twice in development.
   */
  const toggleAutoMark = () => {
    const next = !autoMark
    setAutoMark(next)
    if (!preview) storeAutoMark(next)
  }

  const undo = () => {
    if (solved || strokeStart.current !== null) return
    const previous = history.undo(game)
    if (previous === undefined) return
    currentGame.current = previous
    setGame(previous)
    resetHint()
    setAnnouncement('Undid the last move.')
    saveAttempt(previous)
  }

  const redo = () => {
    if (solved || strokeStart.current !== null) return
    const next = history.redo(game)
    if (next === undefined) return
    currentGame.current = next
    setGame(next)
    resetHint()
    setAnnouncement('Redid the last move.')
    saveAttempt(next)
  }

  /**
   * Every piece and mark off the board at once.
   *
   * Routed through `applyGame`, so the state on screen becomes one step of history
   * and a single Undo brings the whole board back after confirmation. It also
   * clears the hint panel so it cannot describe a board that no longer exists.
   *
   */
  const reset = () => {
    if (solved || strokeStart.current !== null || isEmpty(game)) return
    restartAttempt()
    applyGame(resetGame(game))
    setAnnouncement('Board cleared. Undo brings it back.')
  }

  /**
   * A met Star Battle group was activated from the mark-lines chooser. The
   * whole group is one move through `applyGame`: the domain transition refuses
   * below/over-quota groups and returns the same state when there is nothing
   * to mark, and that no-op returns before any history entry or write.
   */
  const markGroup = (group: StarBattleGroupRef) => {
    if (solved || strokeStart.current !== null) return
    const next = markStarBattleGroup(game, group)
    if (next === game) return
    applyGame(next)
    const name = group.kind === 'row' ? `Row ${group.index + 1}`
      : group.kind === 'col' ? `Column ${group.index + 1}`
      : `Region ${group.index + 1}`
    setAnnouncement(`${name}: remaining empty cells marked. Undo brings them back.`)
  }

  /**
   * The Star Battle groups the mark-lines chooser offers: exactly those whose
   * marking would change something, so a chosen option is never a no-op.
   * Eligibility is decided by the transition itself — the same function the
   * stage runs — so the chooser can never drift from the board. Star Battle
   * only; Queens never computes these. Region options carry a colour swatch
   * matching the region's board colour and the compact coordinate of the
   * region's quota anchor cell (e.g. "R1C1"), giving an exact non-colour
   * mapping between the option and the board cell where the region's count is
   * drawn — the same anchor the InteractiveBoard uses.
   */
  const starBattleMarkOptions = useMemo<MarkLineOption<StarBattleGroupRef>[]>(() => {
    if (puzzle.puzzleType !== 'star-battle' || solved) return []
    const colours = regionColours(board)
    const options: MarkLineOption<StarBattleGroupRef>[] = []
    const consider = (group: StarBattleGroupRef) => {
      if (markStarBattleGroup(game, group) === game) return
      const quota = starBattleGroupQuota(board, group)
      if (quota === null) return
      const placed = starBattleGroupPlaced(board, game, group)
      const isRegion = group.kind === 'region'
      const anchor = isRegion ? regionAnchorLabel(board, group.index) : null
      const name = group.kind === 'row' ? `Row ${group.index + 1}`
        : group.kind === 'col' ? `Column ${group.index + 1}`
        : `Region ${group.index + 1}`
      const displayName = anchor !== null ? `${name} · ${anchor}` : name
      options.push({
        key: `${group.kind}:${group.index}`,
        value: group,
        text: `${displayName} · ${placed}/${quota}`,
        label: `${displayName}, ${placed} of ${quota} stars, mark remaining empty cells`,
        ...(isRegion ? { swatch: colours[group.index] } : {}),
      })
    }
    for (let row = 0; row < board.size; row += 1) consider({ kind: 'row', index: row })
    for (let col = 0; col < board.size; col += 1) consider({ kind: 'col', index: col })
    for (let region = 0; region < board.regionCount; region += 1) consider({ kind: 'region', index: region })
    return options
  }, [puzzle.puzzleType, solved, game, board])

  /**
   * History keys on the marks-board wrapper, so Ctrl/Command+Z and redo work
   * while the Star Battle chooser toggle or an option holds focus — focus that
   * sits outside the InteractiveBoard grid, whose own key handler never sees
   * it. Star Battle only: Queens never renders the chooser and keeps its exact
   * previous keyboard behaviour.
   *
   * The grid's own handler calls `preventDefault()` when it acts on a history
   * key, so `defaultPrevented` is true by the time the event bubbles up from a
   * cell — this wrapper then stays out of the way and nothing is handled
   * twice. When focus is on the chooser, the grid handler never ran and this
   * wrapper is the only handler that acts.
   */
  const marksBoardKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (puzzle.puzzleType !== 'star-battle') return
    if (event.defaultPrevented) return
    if (solved || strokeStart.current !== null) return
    const command = historyCommand(event)
    if (!command) return
    event.preventDefault()
    if (command === 'undo') undo()
    else redo()
  }

  const showHint = (next: CheckedHint) => {
    setProgressCheck(null)
    setHint(next)
    hintsUsed.current += 1; setShownHints(hintsUsed.current)
    saveAttempt(currentGame.current)
    const position = hintCellName(board, next.cell)
    setAnnouncement(
      next.action === 'clear'
        ? `Hint: clear ${position}. ${next.reason}`
        : next.action === 'queen'
        ? `Hint: place a ${piece} at ${position}.`
        : `Hint: ${position} is dead — mark it.`,
    )
  }

  const checkProgress = () => {
    if (!hintsAvailable || solved || strokeStart.current !== null) return
    resetHint()
    setHintSource('check')
    setAnnouncement('')
    setProgressCheck(isEmpty(currentGame.current) ? { kind: 'empty' } : checkMarksEntries(currentGame.current))
  }

  const requestHint = () => {
    if (!hintsAvailable || solved || strokeStart.current !== null) return
    resetHint()
    setHintSource('hint')
    // The Hint action is solution-free: direct named rules, then answer-independent
    // proof by contradiction. No solution data is consulted. Mistake detection is
    // the Check action's job (checkMarksEntries), explicitly separate.
    const result = getPublicHint(game)
    if (result.kind === 'conflict') {
      // Uncharged, evidence-only: a publicly-visible rule violation was
      // detected, but the rules cannot say WHICH entry is wrong. No hint is
      // charged, no cell is singled out, no Apply action is offered.
      // announce() clears the notice via resetHint(), so set it after.
      announce(result.message)
      setConflictNotice({ message: result.message, highlight: result.highlight })
      return
    }
    if (result.kind === 'none') {
      // The same count the win check uses; anything less is a stalled position.
      const message = game.queens.size === piecesNeeded(board)
        ? `All ${piecePlural} are placed.`
        : 'These rules found no further deduction. This does not prove that guessing is necessary.'
      announce(message)
      setConflictNotice({ message, highlight: [] })
      return
    }
    if (result.kind === 'unverified') {
      const message = 'Could not verify a unique solution within the hint check. No correction or deduction was made.'
      announce(message)
      setConflictNotice({ message, highlight: [] })
      return
    }
    showHint(result.hint)
  }

  const revealMistake = () => {
    if (solved || strokeStart.current !== null) return
    const result = getHint(currentGame.current)
    if (result.kind !== 'hint' || result.hint.action !== 'clear') { resetHint(); return }
    showHint(result.hint)
  }

  const revealCheckedMistake = () => {
    setHintSource('check')
    revealMistake()
  }
  const focusHintSource = () => (hintSource === 'check' ? checkButton : hintButton).current?.focus({ preventScroll: true })
  const dismissHint = () => { resetHint(); focusHintSource() }
  const showHintCell = () => {
    const cell = stage.current?.querySelector<HTMLElement>('[data-hint="target"]')
    cell?.focus({ preventScroll: true })
    cell?.scrollIntoView({ block: 'center' })
  }
  const acceptHint = () => {
    if (!hint || solved || strokeStart.current !== null) return
    const result = getHint(game)
    const latest = result.kind === 'hint' ? result.hint : null
    if (!latest || latest.cell !== hint.cell || latest.action !== hint.action || latest.rule !== hint.rule) {
      dismissHint()
      return
    }
    const next = hint.action === 'clear' ? clearCell(game, hint.cell) : hint.action === 'queen'
      ? autoMark ? placeQueenAutoMark(game, hint.cell) : toggleQueen(game, hint.cell)
      : toggleMark(game, hint.cell)
    applyGame(next)
    if (isSolved(next)) {
      stage.current?.querySelector<HTMLElement>(`[data-cell="${hint.cell}"]`)?.focus({ preventScroll: true })
    } else {
      setAnnouncement('Hint applied. Undo brings back the previous board.')
      focusHintSource()
    }
  }

  /**
   * Copy a share, optionally with the solution on it.
   *
   * The plain one is the default because a share is a challenge: it reports how
   * the solve went, and the board is the one thing that would do the
   * recipient's work for them. The board version is a separate, named choice
   * rather than a flag, for showing a solution to someone who has already
   * finished it.
   *
   * The time and hints come from the record that was just written, not from the
   * live clock, so sharing a replay reports the solve that actually counts. If
   * both copy paths fail the text is shown instead, selected and ready: a copy
   * that silently fails is the worst kind, because the player walks away
   * believing they have something to paste.
   */
  const share = async (variant: 'result' | 'solution') => {
    const counted = firstSolve ?? { elapsedMs: shownTime, hints: hintsUsed.current }
    const result = {
      puzzleId: puzzle.id,
      width: board.width,
      height: board.height,
      puzzleType: puzzle.puzzleType,
      elapsedMs: counted.elapsedMs,
      hints: counted.hints,
      streak,
      link: puzzleShareLink(puzzle.id),
    }
    const text =
      variant === 'solution'
        ? buildSolutionShareText(result, board, game.queens)
        : buildShareText(result)
    const ok = await copyText(text)
    setCopied(ok ? variant : 'failed')
    if (ok) {
      setShareText(null)
      setAnnouncement(
        variant === 'solution'
          ? 'Share text with the solution copied — that one gives the puzzle away.'
          : 'Share text copied to the clipboard.',
      )
      return
    }
    setShareText(text)
    setAnnouncement('Could not reach the clipboard — the share text is shown below, ready to copy.')
  }

  const progressMessage = progressCheck === null ? ''
    : progressCheck.kind === 'empty' ? `Add a ${piece} or cross before checking your progress.`
      : progressCheck.kind === 'unverified' ? 'We could not verify a unique solution for this puzzle, so progress cannot be checked.'
        : progressCheck.kind === 'correct' ? `Your ${piecePlural} and crosses agree with the verified unique solution.`
          : `At least one ${piece} or cross disagrees with the verified unique solution.`
  const statusText = solved
    ? `Solved in ${formatTime(shownTime)}`
    : conflictList.length > 0
      ? `Two ${piece}s are in conflict — fix them.`
      : ' '

  return (
    <div className="marks-game" ref={stage}>
      <div className="marks-workspace">
        <div className="marks-controls">
          <GameplayToolbar time={time} hints={hintsAvailable ? shownHints : undefined}
            undo={undo} undoDisabled={!history.canUndo || solved} redo={redo} redoDisabled={!history.canRedo || solved}
            reset={reset} resetDisabled={isEmpty(game) || solved}>
            {hintsAvailable && <>
              <button ref={hintButton} type="button" className="tool-button" onClick={requestHint} disabled={solved}
                aria-label="Get an explained hint" aria-expanded={hint !== null && hintSource === 'hint'}
                aria-controls={hint !== null && hintSource === 'hint' ? hintId : undefined}>Hint</button>
              <button ref={checkButton} type="button" className="tool-button" onClick={checkProgress}
                disabled={solved} aria-label="Check progress">Check</button>
            </>}
          </GameplayToolbar>
          {hintsAvailable && <CheckResult visible={!!progressCheck} message={progressMessage}
            onReveal={progressCheck?.kind === 'mistake' ? revealCheckedMistake : undefined} />}
          <GameTools>
            <button type="button" className="tool-button auto-mark" aria-pressed={autoMark} onClick={toggleAutoMark}>
              Auto-mark {autoMark ? 'on' : 'off'}
            </button>
          </GameTools>
          {!savingAvailable && (!solved || retry) && (
            <p className="status error" role="status">
              Progress can&rsquo;t be saved in this browser. Keep this page open to retain it.
            </p>
          )}
        </div>
        <div className="marks-board" onKeyDown={marksBoardKeyDown}>
          <InteractiveBoard
            board={board}
            game={game}
            hint={hint}
            hintId={hint ? hintId : undefined}
            conflictCells={conflictCells}
            locked={solved}
            quotas={puzzle.puzzleType === 'star-battle'}
            onToggleQueen={(cell) => {
              applyGame(autoMark ? placeQueenAutoMark(game, cell) : toggleQueen(game, cell))
            }}
            onToggleMark={(cell) => applyGame(toggleMark(game, cell))}
            onClear={(cell) => applyGame(clearCell(game, cell))}
            onRequestHint={requestHint}
            onUndo={undo}
            onRedo={redo}
            onGestureStart={beginStroke}
            onPaintCell={paintCell}
            onGestureEnd={endStroke}
          />
          <p className="hint-text">{statusText}</p>
          {conflictNotice && (
            <p className="hint-text conflict-notice" role="status">{conflictNotice.message}</p>
          )}
          {puzzle.puzzleType === 'star-battle' && !solved && (
            <MarkLinesControl
              options={starBattleMarkOptions}
              onSelect={markGroup}
              groupLabel="Completed groups with empty cells left to mark"
            />
          )}
        </div>
      </div>
      {hint && <HintPanel id={hintId} location={hintCellName(board, hint.cell)}
        lesson={!preview && savingAvailable && (puzzle.puzzleType === 'queens' || puzzle.puzzleType === 'star-battle') ? marksHintLesson(puzzle.puzzleType, hint) : undefined} puzzleId={puzzle.id}
        resume={{ id: puzzle.id, state: hintState, signature: hintSignature(hint) }}
        title={hint.action === 'clear'
          ? hint.rule === 'wrong-piece' ? `Remove this ${piece}` : 'Clear this cross'
          : hint.action === 'queen' ? `Place a ${piece}` : `Rule out a ${piece}`}
        reasons={hintReasons} effect={hint.action === 'clear'
          ? 'Checked against the unique solution, independently of your other entries. Clears only this cell.'
          : hint.rule === 'trial'
            ? 'Proven by contradiction from the public rules alone — no solution check.'
            : 'Deduced from the public rules alone — no solution check.'}
        onApply={acceptHint} onDismiss={dismissHint} onShowCell={showHintCell} />}
      {preview ? (solved && <p className="status">Preview solved in {formatTime(elapsed)} · {shownHints} hints</p>) : <SolvedPanel solved={solved} firstSolve={firstSolve} streak={streak} retrySave={retry}
        copied={copied} shareText={shareText} onShare={share} puzzleId={puzzle.id} candidate={saved?.candidate ?? null} />}
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </div>
  )
}

export function PuzzleView({
  id,
  notFoundMessage,
}: {
  id: string
  /** Shown instead of the raw miss when this puzzle may simply not be out yet. */
  notFoundMessage?: string
}) {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const location = useLocation()
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  const [linkCopied, setLinkCopied] = useState<boolean | null>(null)
  const [linkFallback, setLinkFallback] = useState<string | null>(null)
  const [linkAnnouncement, setLinkAnnouncement] = useState('')
  // The first-run introduction is dismissed per mount; the persisted record is
  // what keeps it from returning on the next visit.
  const [introDismissed, setIntroDismissed] = useState(false)
  const showOnboarding = useMemo(
    () => state.status === 'ready' && !introDismissed && shouldShowOnboarding(state.puzzle.puzzleType),
    [state, introDismissed],
  )

  useEffect(() => {
    let cancelled = false
    loadPuzzle(id).then(
      (puzzle) => {
        if (!cancelled) setState({ status: 'ready', puzzle })
      },
      (error: unknown) => {
        if (cancelled) return
        const message =
          error instanceof PuzzleUnavailableError
            ? error.message
            : error instanceof PuzzleCorruptError
            ? 'This puzzle file looks corrupted. Reload to retry, or pick another puzzle from the archive.'
            : error instanceof PuzzleNotFoundError
            ? (notFoundMessage ?? error.message)
            : 'Something went wrong loading that puzzle.'
        setState({ status: 'error', message })
      },
    )
    return () => {
      cancelled = true
    }
  }, [id, notFoundMessage])

  if (state.status === 'loading') {
    return <p className="status">Loading puzzle…</p>
  }
  if (state.status === 'error') {
    return <p className="status error">{state.message}</p>
  }
  const lessonPath = PUZZLE_LESSON_PATHS[state.puzzle.puzzleType]
  const puzzlePath = `/archive/${state.puzzle.id}${location.pathname.startsWith('/archive/') ? location.search : ''}`
  /** Share the puzzle itself, never this player's board. */
  const copyPuzzleLink = async () => {
    const link = puzzleShareLink(state.puzzle.id)
    if (await copyText(link)) {
      setLinkCopied(true)
      setLinkFallback(null)
      setLinkAnnouncement('Puzzle link copied to the clipboard.')
      return
    }
    setLinkCopied(false)
    setLinkFallback(link)
    setLinkAnnouncement('Could not reach the clipboard — the puzzle link is shown below, ready to copy.')
  }
  return (
    <article className={isEnclosurePuzzle(state.puzzle) ? 'puzzle enclosure-puzzle'
      : state.puzzle.puzzleType === 'queens' && state.puzzle.generatorVersion === 4 ? 'puzzle queens-challenge' : 'puzzle'}>
      {/* While the introduction owns the screen, everything behind it is inert:
          no clicks, keys or assistive-tech focus reach the board or the page
          controls; the overlay keeps its own focus trap and restore. */}
      <div className="puzzle-heading published-heading" inert={showOnboarding}>
        <p className="eyebrow puzzle-meta">
          {formatPuzzleLabel(id, timeZone)} · {' '}
          {isSudokuPuzzle(state.puzzle) && <>{(killerVariantOf(id) ?? sudokuVariantOf(id))!.label} · </>}
          {isTracksPuzzle(state.puzzle) && trackVariantOf(id) && <>{trackVariantOf(id)!.label} · </>}
          {state.puzzle.board.width}&times;{state.puzzle.board.height}<span className="sr-only"> grid</span>
          {PUZZLE_TYPE_HAS_DIFFICULTY[state.puzzle.puzzleType] && state.puzzle.difficulty != null && <> · {DIFFICULTY_LABEL[state.puzzle.difficulty]}</>}
        </p>
        <h1>{PUZZLE_TYPE_LABEL[state.puzzle.puzzleType]}</h1>
      </div>
      <PlayClockPausedContext.Provider value={showOnboarding}>
        <div key={state.puzzle.id} inert={showOnboarding}>
          {renderStage(state.puzzle, timeZone)}
          <div className="puzzle-actions">
            <Link
              className="puzzle-rules"
              to={{ pathname: '/how-to-play', hash: `#${state.puzzle.puzzleType}` }}
              target="_blank"
              rel="noopener"
              aria-label={`${PUZZLE_TYPE_LABEL[state.puzzle.puzzleType]} rules (opens in a new tab)`}
            ><span className="rules-badge" aria-hidden="true">?</span>Rules <span aria-hidden="true">↗</span></Link>
            {lessonPath && <Link className="puzzle-learn" to={lessonPath} state={{ returnTo: puzzlePath, fromToday: cameFromToday(location.state) }}
              aria-label={`Learn ${PUZZLE_TYPE_LABEL[state.puzzle.puzzleType]} techniques`}>Learn <span aria-hidden="true">→</span></Link>}
            <button type="button" className="tool-button puzzle-link-copy" onClick={copyPuzzleLink}>
              {linkCopied === true ? 'Link copied' : 'Copy puzzle link'}
            </button>
          </div>
          <div className="puzzle-link-share">
            <p className={linkFallback === null ? 'sr-only' : 'puzzle-link-message'} role="status" aria-live="polite">{linkAnnouncement}</p>
            {linkFallback !== null && (
              <input
                className="puzzle-link-field"
                type="text"
                readOnly
                aria-label="Puzzle link"
                value={linkFallback}
                ref={(node) => { node?.select() }}
                onFocus={(event) => event.currentTarget.select()}
              />
            )}
          </div>
        </div>
        {showOnboarding && (
          <OnboardingOverlay
            puzzleType={state.puzzle.puzzleType}
            returnTo={puzzlePath}
            fromToday={cameFromToday(location.state)}
            onDismiss={() => {
              markIntroduced(state.puzzle.puzzleType)
              setIntroDismissed(true)
            }}
          />
        )}
      </PlayClockPausedContext.Provider>
    </article>
  )
}
