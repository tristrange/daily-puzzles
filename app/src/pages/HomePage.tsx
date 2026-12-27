import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { PuzzleType } from '../domain/board'
import { formatPuzzleLabel, puzzleIdsForDay, puzzleTypeOf } from '../domain/dates'
import { DEFAULT_PUZZLE_TYPE, DIFFICULTY_LABEL, PUZZLE_TYPE_HAS_DIFFICULTY, PUZZLE_TYPE_LABEL } from '../domain/games'
import { probePuzzles, type ProbedPuzzle } from '../lib/puzzles'
import { sudokuVariantOf, killerVariantOf } from '../domain/sudokuLevels'
import { trackVariantOf } from '../domain/trackSizes'
import { formatTime } from '../domain/game'
import { isGalaxyPuzzle, isMarksPuzzle, isTracksPuzzle, isTrioPuzzle, isTentsPuzzle, isSudokuPuzzle, isNurikabePuzzle, isEnclosurePuzzle, type Puzzle } from '../domain/puzzle'
import { WordGrid } from '../domain/wordPaths'
import { currentStreak, readStoredStats, type SolveRecord } from '../lib/stats'
import { useToday } from '../lib/useToday'
import { Challenges } from '../components/Challenges'
import { GamePlate } from '../components/GameArtwork'
import { readCustomization } from '../lib/customization'
import './HomePage.css'

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; day: string; probes: readonly TodayPuzzle[]; solved: ReadonlySet<string>; records: readonly SolveRecord[] }

type TodayPuzzle = ProbedPuzzle & { readonly elapsedMs?: number | null }

const DESCRIPTION: Record<PuzzleType, string> = {
  queens: 'One queen in each row, column and region. No touching.',
  'star-battle': 'Place stars to satisfy each row, column and region. Keep them apart.',
  'train-tracks': 'Connect the ends with one track.',
  'word-paths': 'Find words along adjoining letters. Use every letter once.',
  trio: 'Balance sun, moon and star. Three of each in every row and column.',
  tents: 'Pair every tree with a tent. Match the counts and keep tents apart.',
  sudoku: 'Digits 1–9 once in every row, column and box.',
  'killer-sudoku': 'Complete the Sudoku and match each cage total.',
  enclosure: 'Enclose the horse with limited walls. Maximize your score.',
  galaxies: 'Draw a boundary around each circle. Make each galaxy match itself after a half-turn.',
  nurikabe: 'Shade a connected sea around islands. Match each island’s number.',
}

// Keep full save validation, including the Word Paths vocabulary, out of the initial bundle.
async function savedTime(puzzle: Puzzle): Promise<number | null> {
  if (isEnclosurePuzzle(puzzle)) return (await import('../lib/enclosureProgress')).readEnclosureProgress(puzzle.id, puzzle.board)?.elapsedMs ?? null
  if (isMarksPuzzle(puzzle)) return (await import('../lib/marksProgress')).readMarksProgress(puzzle.id, puzzle.board)?.elapsedMs ?? null
  if (isTracksPuzzle(puzzle)) return (await import('../lib/trackProgress')).readTrackProgress(puzzle.id, puzzle.board)?.elapsedMs ?? null
  if (isTrioPuzzle(puzzle)) return (await import('../lib/trioProgress')).readTrioProgress(puzzle.board, true)?.elapsedMs ?? null
  if (isSudokuPuzzle(puzzle)) return (await import('../lib/sudokuProgress')).readSudokuProgress(puzzle.board, true)?.elapsedMs ?? null
  if (isGalaxyPuzzle(puzzle)) return (await import('../lib/galaxyProgress')).readGalaxyProgress(puzzle.board)?.elapsedMs ?? null
  if (isNurikabePuzzle(puzzle)) return (await import('../lib/nurikabeProgress')).readNurikabeProgress(puzzle.board, true)?.elapsedMs ?? null
  if (isTentsPuzzle(puzzle)) return (await import('../lib/tentsProgress')).readTentsProgress(puzzle.board, true)?.elapsedMs ?? null
  return puzzle.board instanceof WordGrid ? (await import('../lib/wordProgress')).readWordProgress(puzzle.id, puzzle.board)?.elapsedMs ?? null : null
}

export function HomePage() {
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const todayId = useToday(timeZone)
  const [gameOrder, setGameOrder] = useState(() => readCustomization().games)
  const [state, setState] = useState<LoadState>({ status: 'loading' })
  useEffect(() => {
    let cancelled = false
    let request = 0
    let load = 0
    let available: readonly ProbedPuzzle[] | null = null
    const refresh = async () => {
      if (available === null) return
      const current = ++request
      const records = readStoredStats()
      const solved = new Set(records.map(record => record.id))
      const probes = available
      const attempts = await Promise.all(probes.map(async probe => {
        try { return { ...probe, elapsedMs: probe.puzzle && !solved.has(probe.id) ? await savedTime(probe.puzzle) : null } }
        catch { return { ...probe, elapsedMs: null } }
      }))
      if (!cancelled && current === request) setState({ status: 'ready', day: todayId, probes: attempts, solved, records })
    }
    // Returning to the page needs fresh saves, not another round of downloads.
    // Connectivity changes do need a probe, so offline availability stays honest.
    const loadPuzzles = () => {
      const current = ++load
      void probePuzzles(puzzleIdsForDay(todayId)).then(probes => {
        if (cancelled || current !== load) return
        available = probes
        void refresh()
      })
    }
    loadPuzzles()
    const onRefresh = () => { setGameOrder(readCustomization().games); void refresh() }
    const onVisibility = () => { if (!document.hidden) onRefresh() }
    window.addEventListener('focus', onRefresh)
    window.addEventListener('pageshow', onRefresh)
    window.addEventListener('storage', onRefresh)
    window.addEventListener('online', loadPuzzles)
    window.addEventListener('offline', loadPuzzles)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      window.removeEventListener('focus', onRefresh)
      window.removeEventListener('pageshow', onRefresh)
      window.removeEventListener('storage', onRefresh)
      window.removeEventListener('online', loadPuzzles)
      window.removeEventListener('offline', loadPuzzles)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [todayId])

  // A result for a previous day is not today's answer. Keeping the day beside
  // the probes lets a rollover show the loading state until the new day lands,
  // without an effect writing loading and triggering a second render.
  const ready = state.status === 'ready' && state.day === todayId ? state : null

  return (
    <section className="today">
      <div className="today-heading">
        <div>
          <p className="eyebrow">{formatPuzzleLabel(todayId, timeZone)}</p>
          <h1 className="page-title">Today</h1>
        </div>
        {ready !== null && <TodayProgress probes={ready.probes} solved={ready.solved} records={ready.records} today={todayId} />}
      </div>
      {ready === null && <p className="status">Checking what&rsquo;s out…</p>}
      {ready !== null && (
        <>
          <Challenges records={ready.records} today={todayId} timeZone={timeZone} />
          <div className="today-collection-heading">
            <h2>Puzzles</h2>
            <Link to="/archive">Browse archive <span aria-hidden="true">→</span></Link>
          </div>
          <TodayCards probes={ready.probes} solved={ready.solved} order={gameOrder} />
        </>
      )}
      <div className="today-more">
        <Link to="/learn">Learn to solve <span aria-hidden="true">→</span></Link>
        <Link to="/preview/deduction">Try today&rsquo;s deduction preview <span aria-hidden="true">→</span></Link>
        <Link to="/stats">Your progress <span aria-hidden="true">→</span></Link>
      </div>
    </section>
  )
}

function TodayProgress({ probes, solved, records, today }: {
  readonly probes: readonly TodayPuzzle[]; readonly solved: ReadonlySet<string>
  readonly records: readonly SolveRecord[]; readonly today: string
}) {
  const available = probes.filter(probe => probe.puzzle !== null)
  const completed = available.filter(probe => solved.has(probe.id)).length
  const inProgress = available.filter(probe => !solved.has(probe.id) && probe.elapsedMs != null).length
  const streak = currentStreak(records, today)
  if (available.length === 0) return <p className="today-progress">No puzzles available right now.</p>
  return <div className="today-progress">
    <p className="today-progress-title">Today&rsquo;s progress {streak > 0 && <span className="today-streak">{streak} day{streak === 1 ? '' : 's'} streak</span>}</p>
    <p><strong>{completed} of {available.length}</strong> available puzzles completed</p>
    <progress aria-label="Today's completed puzzles" value={completed} max={available.length} />
    {inProgress > 0 && <p>{inProgress} in progress</p>}
  </div>
}

function progressLabel(solved: boolean, elapsed: number | null): string {
  return solved ? 'Completed' : elapsed !== null ? `In progress · ${formatTime(elapsed)}` : 'Not started'
}

function progressClass(solved: boolean, elapsed: number | null): string {
  return solved ? 'solved' : elapsed !== null ? 'in-progress' : ''
}

/** Rendering is shared by the daily page and controlled publication-state tests. */
export function TodayCards({ probes, solved, order }: {
  readonly probes: readonly TodayPuzzle[]
  readonly solved: ReadonlySet<string>
  readonly order?: readonly PuzzleType[]
}) {
  const groups = new Map<PuzzleType, TodayPuzzle[]>()
  for (const probe of probes) {
    const family = probe.puzzle?.puzzleType ?? familyOf(probe.id)
    const group = groups.get(family)
    if (group) group.push(probe)
    else groups.set(family, [probe])
  }
  const orderedGroups = [...groups].sort(([firstType, first], [secondType, second]) => order ? order.indexOf(firstType) - order.indexOf(secondType) : Number(first.length > 1) - Number(second.length > 1))
  return (
    <ul className="game-cards">
      {orderedGroups.map(([family, entries]) => {
        const probe = entries[0]!
        const sized = family === 'sudoku' || family === 'killer-sudoku' || family === 'train-tracks' && trackVariantOf(probe.id) !== null
        const name = PUZZLE_TYPE_LABEL[family]
        const art = <GamePlate type={family} />
        if (sized) {
          const available = entries.filter(entry => entry.puzzle !== null)
          const complete = available.filter(entry => solved.has(entry.id)).length
          const started = available.filter(entry => !solved.has(entry.id) && entry.elapsedMs != null).length
          const progress = [
            complete > 0 && `${complete} completed`,
            started > 0 && `${started} in progress`,
          ].filter(Boolean).join(' · ')
          const details = `${entries.length} daily puzzles`
          const state = available.length === 0
            ? entries.some(entry => entry.corrupt)
              ? 'A puzzle file looks corrupted — reload or pick it from the archive.'
              : entries.some(entry => entry.unavailable) ? 'Not saved — connect to load.' : 'Not published yet.'
            : progress || 'Choose a puzzle'
          return <li key={family} className="game-card-item">
            <details className={`game-card game-${family} game-card-disclosure`} name="today-variants">
              <summary className="game-card-face" aria-label={`${name} puzzle choices`} aria-description={`${details} · ${state}`}>
                {art}
                <span className="game-card-copy">
                  <span className="game-card-detail">{details}</span>
                  <span className="game-card-title">{name}</span>
                  <span className="game-card-description">{DESCRIPTION[family]}</span>
                  <span className="game-card-state">{state}</span>
                  <span className="game-card-arrow game-card-chevron" aria-hidden="true" />
                </span>
              </summary>
              <ul className="track-variants">
                {entries.map((entry) => {
                  const variant = family === 'sudoku' ? sudokuVariantOf(entry.id)! : family === 'killer-sudoku' ? killerVariantOf(entry.id)! : trackVariantOf(entry.id)!
                  const size = 'side' in variant ? `${variant.side}×${variant.side}` : null
                  const label = <>{variant.label}{size && <span className="choice-size"> {size}</span>}</>
                  const again = solved.has(entry.id)
                  const elapsed = !again ? entry.elapsedMs ?? null : null
                  return <li key={entry.id}>
                    {entry.puzzle === null ? (
                      <div className="track-unpublished">
                        <span>{label}</span><span className="game-card-state">{entry.corrupt ? 'File looks corrupted — reload or pick it from the archive.' : entry.unavailable ? 'Not saved — connect to load.' : 'Not published yet.'}</span>
                      </div>
                    ) : (
                      <Link className="tool-button track-choice" to={`/archive/${entry.id}`} state={{ fromToday: true }}
                        aria-description={`${progressLabel(again, elapsed)}${size ? `, ${size} grid` : ''}`}
                        aria-label={`${elapsed === null ? 'Play' : 'Resume'} ${name} ${variant.label}${again ? ' again' : elapsed !== null ? ` at ${formatTime(elapsed)}` : ''}`}>
                        <span className="track-choice-info"><span>{label}</span><span className={`choice-state${again ? ' solved' : ''}`}><span>{again && <span aria-hidden="true">✓ </span>}{again ? 'Play again' : elapsed !== null ? `Resume · ${formatTime(elapsed)}` : 'Play'}</span>{elapsed === null && <> <span aria-hidden="true">→</span></>}</span></span>
                      </Link>
                    )}
                  </li>
                })}
              </ul>
            </details>
          </li>
        }
        const puzzle = probe.puzzle
        const again = solved.has(probe.id)
        const elapsed = !again ? probe.elapsedMs ?? null : null
        const action = again ? 'Play again' : elapsed !== null ? 'Resume' : 'Play'
        const content = <>
          {art}
          <div className="game-card-copy">
            {puzzle !== null && <p className="game-card-detail">{puzzle.board.width}×{puzzle.board.height}
              {PUZZLE_TYPE_HAS_DIFFICULTY[family] && puzzle.difficulty != null && <> · {DIFFICULTY_LABEL[puzzle.difficulty]}</>}</p>}
            <h3 className="game-card-title">{name}</h3>
            <p className="game-card-description">{DESCRIPTION[family]}</p>
            <p className={`game-card-state ${puzzle !== null ? progressClass(again, elapsed) : ''}`}>
              {puzzle !== null ? progressLabel(again, elapsed) : probe.corrupt ? 'File looks corrupted — reload or pick it from the archive.' : probe.unavailable ? 'Not saved — connect to load.' : 'Not published yet.'}
            </p>
            {puzzle !== null && <><span className="sr-only">{action}</span><span className="game-card-arrow" aria-hidden="true">→</span></>}
          </div>
        </>
        return <li key={family} className="game-card-item">
          <div className={`game-card game-${family}`}>
            {puzzle === null ? <div className="game-card-face">{content}</div> : (
              <Link className="game-card-face game-card-play" to={`/archive/${probe.id}`} state={{ fromToday: true }}
                aria-label={`${elapsed === null ? 'Play' : 'Resume'} ${name}${again ? ' again' : elapsed !== null ? ` at ${formatTime(elapsed)}` : ''}`}
                aria-description={progressLabel(again, elapsed)}>
                {content}
              </Link>
            )}
          </div>
        </li>
      })}
    </ul>
  )
}

/**
 * The family to show before a puzzle has loaded. Read from the id's registered
 * suffix rather than guessed: the publisher only ever writes a family into its own
 * slot, so this holds even when the file is missing. Falling back to the default
 * family is the only thing left to guess, and only for an id no family claims.
 */
function familyOf(id: string): PuzzleType {
  return puzzleTypeOf(id) ?? DEFAULT_PUZZLE_TYPE
}
