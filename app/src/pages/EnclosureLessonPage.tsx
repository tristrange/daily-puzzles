import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { EnclosureBoard } from '../components/EnclosureBoard'
import { TechniqueCelebration } from '../components/TechniqueProgress'
import { createEnclosureGame, enclosureScoreBreakdown, escapeWitness, evaluate, resetEnclosure, toggleWall, type EnclosureGame } from '../domain/enclosure'
import { checkEnclosureObjective, ENCLOSURE_LESSONS, ENCLOSURE_TECHNIQUES, enclosureCellName, enclosureObjectiveText, enclosureStatusText, enclosureSuggestion, type EnclosureLesson, type EnclosureTechnique } from '../domain/enclosureLessons'
import { completeEnclosureLesson, readEnclosureLessons } from '../lib/enclosureLessonProgress'
import { finishesTechnique } from '../lib/learningAchievements'
import { historyCommand, useMoveHistory } from '../lib/useMoveHistory'

type Response = 'idle' | 'incorrect' | 'correct' | 'revealed'

function goalShort(lesson: EnclosureLesson): string {
  const objective = lesson.objective
  if (objective.kind === 'enclose') return 'enclose'
  if (objective.kind === 'score') return `≥ ${objective.target}`
  return `≥ ${objective.target} · ≤ ${objective.maxWalls} walls`
}

export function EnclosureLessonPage() {
  const { lessonId } = useParams()
  const lesson = ENCLOSURE_LESSONS.find(exercise => exercise.id === lessonId)
  const technique = ENCLOSURE_TECHNIQUES.find(item => item.exercises.some(exercise => exercise.id === lessonId))
  if (!lesson || !technique) return <section><h1 className="page-title">Lesson not found</h1><Link to="/learn/enclosure">All Horse Enclosure techniques</Link></section>
  return <EnclosureExercise key={lesson.id} lesson={lesson} technique={technique} />
}

function EnclosureExercise({ lesson, technique }: { lesson: EnclosureLesson; technique: EnclosureTechnique }) {
  const grid = lesson.grid
  const [game, setGame] = useState<EnclosureGame>(() => createEnclosureGame(grid))
  const current = useRef(game)
  const [response, setResponse] = useState<Response>('idle')
  const [notice, setNotice] = useState('')
  const [message, setMessage] = useState('')
  const [suggested, setSuggested] = useState<number | null>(null)
  const [showEscape, setShowEscape] = useState(lesson.guidance === 'guided')
  const [completed, setCompleted] = useState(readEnclosureLessons)
  /** Goal met this visit but the write failed: shown as completed until leaving, per the copy. */
  const [unsaved, setUnsaved] = useState(false)
  const [newAchievement, setNewAchievement] = useState(false)
  const history = useMoveHistory<EnclosureGame>()
  const instructionsId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { window.scrollTo({ top: 0 }); heading.current?.focus({ preventScroll: true }) }, [])
  useEffect(() => {
    const refresh = () => setCompleted(readEnclosureLessons())
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('storage', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('storage', refresh)
    }
  }, [])
  const revealed = response === 'revealed'
  const result = evaluate(grid, game.walls)
  const check = checkEnclosureObjective(lesson, game.walls)
  const hasMechanics = grid.mechanics !== null && (grid.mechanics.tiles.length > 0 || grid.mechanics.portal.length > 0)
  const breakdown = enclosureScoreBreakdown(grid, result.reachable)
  // Escape path aid: one shortest deterministic witness, opt-in like the
  // production board; guided exercises start with it shown. Cleared when the
  // horse becomes enclosed or an example is revealed, so it never reappears
  // without a fresh opt-in.
  const [escapeContext, setEscapeContext] = useState({ escaped: result.escaped, revealed })
  if (escapeContext.escaped !== result.escaped || escapeContext.revealed !== revealed) {
    setEscapeContext({ escaped: result.escaped, revealed })
    if (!result.escaped || revealed) setShowEscape(false)
  }
  const escapeActive = showEscape && result.escaped && !revealed
  const witness = escapeActive ? escapeWitness(grid, game.walls) : null
  const next = technique.exercises[lesson.exerciseNumber]
  const change = (nextGame: EnclosureGame) => { current.current = nextGame; setGame(nextGame) }
  const quiet = () => { setResponse('idle'); setNotice(''); setSuggested(null); setMessage('') }
  const toggle = (cell: number) => {
    if (revealed) return
    const nextGame = toggleWall(current.current, cell)
    if (nextGame === current.current) { setMessage('No walls remaining. Remove a wall before placing another.'); return }
    history.remember(current.current)
    change(nextGame)
    quiet()
  }
  const undo = () => {
    if (revealed) return
    const previous = history.undo(current.current)
    if (previous) { change(previous); quiet(); setMessage('Undid the last move.') }
  }
  const redo = () => {
    if (revealed) return
    const nextGame = history.redo(current.current)
    if (nextGame) { change(nextGame); quiet(); setMessage('Redid the last move.') }
  }
  const reset = () => {
    if (revealed) return
    const nextGame = resetEnclosure(current.current)
    if (nextGame === current.current) return
    history.remember(current.current)
    change(nextGame)
    quiet()
    setMessage('Walls cleared. Undo restores them.')
  }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (revealed) return
    if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-readonly="true"]')) return
    const command = historyCommand(event.nativeEvent)
    if (command) { event.preventDefault(); if (command === 'undo') undo(); else redo() }
  }
  const checkNow = () => {
    if (revealed) return
    const outcome = checkEnclosureObjective(lesson, current.current.walls)
    setNotice('')
    setSuggested(null)
    if (!outcome.met) { setResponse('incorrect'); return }
    const previous = readEnclosureLessons()
    const saved = completeEnclosureLesson(lesson.id)
    setCompleted(readEnclosureLessons())
    setUnsaved(!saved)
    setNewAchievement(saved && finishesTechnique(technique.exercises, previous, lesson.id))
    setResponse('correct')
  }
  const clue = () => {
    setResponse('idle')
    setSuggested(null)
    setNotice(enclosureStatusText(lesson, checkEnclosureObjective(lesson, current.current.walls), current.current.walls))
  }
  const suggest = () => {
    setResponse('idle')
    const walls = current.current.walls
    const escaping = evaluate(grid, walls).escaped
    // The notice refers to the shown escape route, so show it when asking for a suggestion.
    if (escaping) setShowEscape(true)
    const cell = enclosureSuggestion(grid, walls)
    setSuggested(cell)
    setNotice(cell === null
      ? escaping
        ? 'Every cell on the shown escape route is fixed — the horse, water or a portal endpoint — so no wall there is legal.'
        : 'The horse is already enclosed; there is no escape route to block.'
      : `Consider walling ${enclosureCellName(grid, cell)} — it lies on the shown escape route and blocks it. The horse may still find another way.`)
  }
  const reveal = () => {
    if (!lesson.exampleWalls || revealed) return
    history.remember(current.current)
    change({ ...current.current, walls: [...lesson.exampleWalls] })
    setResponse('revealed')
    setNotice('')
    setSuggested(null)
    setMessage('')
  }
  const tryAgain = () => {
    history.clear()
    change(createEnclosureGame(grid))
    setResponse('idle')
    setNotice('')
    setSuggested(null)
    setMessage('')
    setShowEscape(lesson.guidance === 'guided')
    setNewAchievement(false)
    setUnsaved(false)
    window.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }
  const exampleResult = lesson.exampleWalls ? evaluate(grid, lesson.exampleWalls) : null
  const feedback = response === 'correct'
    ? unsaved
      ? `Goal met — ${enclosureStatusText(lesson, check, game.walls)} This browser could not save your completion; it is shown here until you leave this exercise.`
      : `Goal met — ${enclosureStatusText(lesson, check, game.walls)} Saved in this browser.`
    : response === 'revealed' && exampleResult
      ? `One example solution is shown — score ${exampleResult.score}. Other layouts can also meet the goal; this reveal does not mark the exercise complete. Choose Try again to practice.`
      : response === 'incorrect'
        ? enclosureStatusText(lesson, check, game.walls)
        : notice
  return <section className="lesson-page enclosure-lesson enclosure-lesson-scope" onKeyDown={onKeyDown}>
    <header className="lesson-heading">
      <p className="eyebrow">Horse Enclosure · Exercise {lesson.exerciseNumber} of {technique.exercises.length} · {lesson.guidance === 'guided' ? 'Guided' : 'Practice'}{(completed.includes(lesson.id) || unsaved) && ' · Completed'}</p>
      <Link to="/learn/enclosure" className="lesson-back" aria-label="All Horse Enclosure techniques">← All techniques</Link>
      <h1 className="page-title" ref={heading} tabIndex={-1}>{lesson.title}</h1>
    </header>
    <nav className="lesson-siblings" aria-label={`${technique.title} exercises`}>
      {technique.exercises.map(exercise => <Link key={exercise.id} className="tool-button" to={`/learn/enclosure/${exercise.id}`} aria-current={exercise.id === lesson.id ? 'page' : undefined}>Exercise {exercise.exerciseNumber}</Link>)}
    </nav>
    <div className="lesson-workspace">
      <div className="lesson-board enclosure-lesson-board">
        <div className="enclosure-lesson-scores">
          <span>Score: <strong>{result.escaped ? 0 : result.score}</strong></span>
          <span aria-label={`${game.walls.length} of ${grid.wallBudget} walls used; ${grid.wallBudget - game.walls.length} remaining`}>Walls left: <strong>{grid.wallBudget - game.walls.length}<small>/{grid.wallBudget}</small></strong></span>
          <span>Goal: <strong>{goalShort(lesson)}</strong></span>
        </div>
        {hasMechanics && !result.escaped && <div className="enclosure-breakdown" aria-label="Score breakdown">
          <span>Area <strong>{breakdown.area}</strong></span>
          {breakdown.bonus !== 0 && <span>Bonus <strong>+{breakdown.bonus}</strong></span>}
          {breakdown.penalty !== 0 && <span>Penalty <strong>{breakdown.penalty}</strong></span>}
        </div>}
        <div className="lesson-actions">
          <button type="button" className="tool-button" disabled={revealed || !history.canUndo} onClick={undo}>Undo</button>
          <button type="button" className="tool-button" disabled={revealed || !history.canRedo} onClick={redo}>Redo</button>
          <button type="button" className="tool-button" disabled={revealed || game.walls.length === 0} onClick={reset}>Reset walls</button>
          {result.escaped && !revealed && <button type="button" className="tool-button" aria-pressed={escapeActive} aria-label={escapeActive ? 'Hide escape path' : 'Show escape path'} onClick={() => setShowEscape(value => !value)}>{escapeActive ? 'Hide path' : 'Show path'}</button>}
        </div>
        <p id={instructionsId} className="enclosure-instructions">{revealed ? 'Example solution · Read-only' : result.escaped ? 'Escaping' : 'Enclosed'}<span className="sr-only">{revealed ? '' : ' Tap grass to toggle walls. Arrow keys move; Enter or Space toggles.'}</span></p>
        <EnclosureBoard grid={grid} walls={game.walls} reachable={result.reachable} enclosed={!result.escaped} instructionsId={instructionsId}
          {...(revealed ? { readOnly: true } : { onToggle: toggle })}
          escapePath={witness} suggestedCell={suggested} label={`${grid.size} by ${grid.size} Horse Enclosure lesson board`} />
        <p className="lesson-board-guide">Tap grass to place or remove a wall; water, the horse and portal endpoints are fixed. Arrow keys move; Enter or Space toggles. Undo restores your changes.{escapeActive && ' Numbered badges mark one possible escape route, not a solution.'}{suggested !== null && ' The outlined cell is one suggested legal wall.'}</p>
        {message && <p className="status" role="status">{message}</p>}
      </div>
      <section className="lesson-task" aria-labelledby="enclosure-lesson-idea">
        <h2 id="enclosure-lesson-idea">The idea</h2>
        <p>{technique.introduction}</p>
        <h2>Your goal</h2>
        <p>{lesson.prompt}</p>
        <p className="lesson-cue">{enclosureObjectiveText(lesson.objective)}</p>
        {lesson.alternatives.length > 0 && <>
          <h2>Sample plans</h2>
          <ul className="enclosure-alternatives">
            {lesson.alternatives.map((alternative, index) => {
              const alternativeResult = evaluate(grid, alternative.walls)
              const alternativeBreakdown = enclosureScoreBreakdown(grid, alternativeResult.reachable)
              return <li key={index}>
                <span>{alternative.label}</span>
                <span className="enclosure-alternative-result">{alternativeResult.escaped
                  ? 'escapes'
                  : `score ${alternativeResult.score} (area ${alternativeBreakdown.area}${alternativeBreakdown.bonus !== 0 ? `, bonus +${alternativeBreakdown.bonus}` : ''}${alternativeBreakdown.penalty !== 0 ? `, penalty ${alternativeBreakdown.penalty}` : ''})`}</span>
              </li>
            })}
          </ul>
          <p className="lesson-note">Sample plans are evaluated with the real rules. They are comparisons, not the only accepted answers.</p>
        </>}
        <div className="lesson-actions">
          {!revealed && <button type="button" className="tool-button primary" onClick={checkNow}>Check enclosure</button>}
          {!revealed && lesson.guidance === 'practice' && <button type="button" className="tool-button" onClick={clue}>Show a clue</button>}
          {!revealed && lesson.guidance === 'guided' && lesson.suggestFromWitness && <button type="button" className="tool-button" onClick={suggest}>Suggest a wall</button>}
          {!revealed && lesson.guidance === 'guided' && lesson.exampleWalls && <button type="button" className="tool-button" onClick={reveal}>Show one example</button>}
          {revealed && <button type="button" className="tool-button" onClick={tryAgain}>Try again</button>}
        </div>
        <p className="lesson-feedback" role="status" aria-live="polite">
          {feedback}
          {response === 'correct' && newAchievement && <TechniqueCelebration title={technique.title} />}
        </p>
        {(response === 'correct' || revealed) && (next
          ? <Link className="tool-button primary" to={`/learn/enclosure/${next.id}`} aria-label="Next exercise">Next exercise →</Link>
          : <div className="lesson-actions"><Link className="tool-button primary" to="/learn/enclosure">All techniques →</Link><Link className="tool-button" to="/preview/enclosure">Try a full board →</Link></div>)}
      </section>
    </div>
    <p className="lesson-note">Your walls reset when you leave. Lesson completion saves separately in this browser and never touches daily scores, stats or leaderboards.</p>
  </section>
}
