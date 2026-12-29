import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { TechniqueCelebration, TechniqueProgress } from '../components/TechniqueProgress'
import { GalaxyLessonBoard } from '../components/GalaxyLessonBoard'
import {
  GALAXY_LESSONS,
  GALAXY_TECHNIQUES,
  galaxyEdgeName,
  galaxyLessonById,
  galaxyLessonEdgeFor,
  galaxyTechniqueForLesson,
  type GalaxyLesson,
  type GalaxyLessonEdge,
  type GalaxyTechnique,
} from '../domain/galaxyLessons'
import { readCompletedGalaxyLessons, storeCompletedGalaxyLessons } from '../lib/galaxyLessonProgress'
import { finishesTechnique } from '../lib/learningAchievements'

export function GalaxyCoursePage() {
  const [completed] = useState(readCompletedGalaxyLessons)
  return <section className="learn-page">
    <Link to="/learn" className="lesson-back">← All games</Link>
    <h1 className="page-title">Galaxies techniques</h1>
    <p className="page-intro">
      Draw walls to split the grid into galaxies — one circle each, every galaxy
      matching itself after a half-turn. Learn one deduction at a time.
    </p>
    <p className="status">{completed.length} of {GALAXY_LESSONS.length} completed · Saved in this browser.</p>
    <ol className="lesson-cards">
      {GALAXY_TECHNIQUES.map((technique, index) => <li key={technique.id}>
        <p className="eyebrow">Technique {index + 1} · {technique.stage}</p>
        <h2>{technique.title}</h2>
        <p>{technique.introduction}</p>
        <TechniqueProgress exercises={technique.exercises} completed={completed} />
        <div className="lesson-exercise-links">
          {technique.exercises.map(exercise => <Link
            key={exercise.id}
            className="tool-button"
            to={`/learn/galaxies/${exercise.id}`}
          >
            <span>Exercise {exercise.exerciseNumber} · {exercise.guidance === 'guided' ? 'Guided' : 'Practice'}</span>
            <span className={completed.includes(exercise.id) ? 'lesson-completed' : undefined}>
              {completed.includes(exercise.id) ? 'Completed' : '→'}
            </span>
          </Link>)}
        </div>
      </li>)}
    </ol>
    <p className="status">
      Each exercise prepares a small board with some walls already drawn.
      Tap an edge to draw a wall, then check your answer. Practice boards are
      separate from daily games.
    </p>
  </section>
}

export function GalaxyLessonPage() {
  const { lessonId } = useParams()
  const lesson = galaxyLessonById(lessonId)
  if (!lesson) {
    return <section>
      <h1 className="page-title">Lesson not found</h1>
      <Link to="/learn/galaxies">All Galaxies techniques</Link>
    </section>
  }
  const technique = galaxyTechniqueForLesson(lesson)
  return <GalaxyExercise key={lesson.id} lesson={lesson} technique={technique} />
}

type AnswerResult =
  | { kind: 'idle' }
  | { kind: 'incorrect' }
  | { kind: 'correct'; edge: GalaxyLessonEdge }
  | { kind: 'other-technique'; edge: GalaxyLessonEdge }
  | { kind: 'revealed'; edge: GalaxyLessonEdge }

function GalaxyExercise({ lesson, technique }: { lesson: GalaxyLesson; technique: GalaxyTechnique }) {
  const [drawnEdge, setDrawnEdge] = useState<string | null>(null)
  const [result, setResult] = useState<AnswerResult>({ kind: 'idle' })
  const [clueRequested, setClueRequested] = useState(false)
  const [completed, setCompleted] = useState(readCompletedGalaxyLessons)
  const [saveFailed, setSaveFailed] = useState(false)
  const [newAchievement, setNewAchievement] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    window.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }, [])

  const next = technique.exercises[lesson.exerciseNumber]
  const explained = result.kind === 'correct' || result.kind === 'revealed'

  // The edge whose proof content is currently displayed (for explanation/highlights).
  const activeEdge: GalaxyLessonEdge | null =
    result.kind === 'correct' || result.kind === 'revealed' || result.kind === 'other-technique'
      ? result.edge
      : null

  // What to highlight on the board:
  // - Guided: the guided edge + its evidence always visible
  // - Practice + clue: the shortest technique edge's evidence (not the edge itself)
  // - Explained: the active edge + its evidence
  const displayEdge: GalaxyLessonEdge | null =
    activeEdge ??
    (lesson.guidance === 'guided' ? lesson.guidedEdge : null) ??
    (clueRequested ? lesson.techniqueEdges[0] ?? null : null)

  const showEdgeHighlight = lesson.guidance === 'guided' || explained
  const showEvidence = displayEdge !== null

  // Walls shown on the board. On reveal, any wrong draw is discarded and
  // only the revealed edge's wall is shown.
  const drawnWalls = new Set<string>()
  if (result.kind === 'revealed') {
    drawnWalls.add(result.edge.edge)
  } else if (drawnEdge !== null) {
    drawnWalls.add(drawnEdge)
  }

  const initialWalls = new Set(lesson.initialWalls)

  const toggleEdge = (edge: string) => {
    if (explained) return
    setResult({ kind: 'idle' })
    setDrawnEdge(prev => (prev === edge ? null : edge))
  }

  const check = () => {
    if (drawnEdge === null) return
    const match = galaxyLessonEdgeFor(lesson, drawnEdge)
    if (!match) {
      setResult({ kind: 'incorrect' })
      return
    }
    if (match.kind === 'other-technique') {
      setResult({ kind: 'other-technique', edge: match.edge })
      return
    }
    // Correct: use ONLY freshly-read stored IDs. Never merge with the
    // captured `completed` state, which may be stale after a cross-tab
    // clear or restore — doing so would resurrect deleted completions.
    const before = readCompletedGalaxyLessons()
    const ids = [...new Set([...before, lesson.id])]
    const saved = storeCompletedGalaxyLessons(ids)
    setCompleted(ids)
    setSaveFailed(!saved)
    setNewAchievement(saved && finishesTechnique(technique.exercises, before, lesson.id))
    setResult({ kind: 'correct', edge: match.edge })
  }

  const reveal = () => {
    // Discard any wrong draw; show the shortest-proof technique edge.
    const edge = lesson.guidedEdge ?? lesson.techniqueEdges[0]!
    setDrawnEdge(null)
    setResult({ kind: 'revealed', edge })
  }

  const retry = () => {
    setDrawnEdge(null)
    setResult({ kind: 'idle' })
    setClueRequested(false)
    window.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }

  const boardLabel = `${technique.title}, exercise ${lesson.exerciseNumber}. ${lesson.prompt}`

  // Feedback text depends on the result kind.
  const feedbackText = (() => {
    switch (result.kind) {
      case 'incorrect':
        return 'Not quite — that wall is not forced by the public clues yet. Revisit the circles and half-turn partners, then try another edge.'
      case 'other-technique': {
        const otherTech = GALAXY_TECHNIQUES.find(t =>
          t.id !== technique.id && t.proofRules.some(rule => result.edge.rules.has(rule)))
        const name = otherTech?.title ?? 'a different technique'
        return `That wall is also forced by the public clues, but its proof practises ${name}, not ${technique.title}. Look for a wall that uses ${technique.title.toLowerCase()}.`
      }
      case 'correct':
        return 'Lesson complete. This wall follows from the public clues.'
      case 'revealed':
        return `The wall at ${galaxyEdgeName(lesson.board, result.edge.edge)} is shown on the board. Try again to practice this deduction.`
      case 'idle':
        return ''
    }
  })()

  return <section className="lesson-page">
    <header className="lesson-heading">
      <p className="eyebrow">
        Galaxies · Exercise {lesson.exerciseNumber} of {technique.exercises.length} ·{' '}
        {lesson.guidance === 'guided' ? 'Guided' : 'Practice'}
        {completed.includes(lesson.id) && ' · Completed'}
      </p>
      <Link to="/learn/galaxies" className="lesson-back" aria-label="All Galaxies techniques">
        ← All techniques
      </Link>
      <h1 className="page-title" ref={heading} tabIndex={-1}>{technique.title}</h1>
    </header>
    <nav className="lesson-siblings" aria-label={`${technique.title} exercises`}>
      {technique.exercises.map(exercise => <Link
        key={exercise.id}
        className="tool-button"
        to={`/learn/galaxies/${exercise.id}`}
        aria-current={exercise.id === lesson.id ? 'page' : undefined}
      >
        Exercise {exercise.exerciseNumber}
      </Link>)}
    </nav>
    <div className="lesson-workspace">
      <div className="lesson-board">
        <GalaxyLessonBoard
          board={lesson.board}
          initialWalls={initialWalls}
          drawnWalls={drawnWalls}
          onToggleEdge={toggleEdge}
          highlightCells={showEvidence && displayEdge ? displayEdge.presentation.cells : []}
          highlightEdges={showEdgeHighlight && displayEdge ? [displayEdge.edge] : []}
          highlightCentres={showEvidence && displayEdge ? displayEdge.evidenceCentres : []}
          locked={explained}
          showComplete={explained}
          label={boardLabel}
        />
        <p className="lesson-board-guide">
          {showEdgeHighlight && displayEdge
            ? 'Highlighted cells and circles show the evidence. Dashed line: a wall to draw.'
            : showEvidence
              ? 'Highlighted cells and circles show the evidence.'
              : 'Tap an edge to draw a wall. Pre-drawn walls are locked.'}
          {' '}Use Tab and Space or Enter with a keyboard.
        </p>
      </div>
      <section className="lesson-task" aria-labelledby="galaxy-lesson-idea">
        <h2 id="galaxy-lesson-idea">The idea</h2>
        <p>{technique.introduction}</p>
        {showEvidence && displayEdge
          ? <p className="lesson-cue">{displayEdge.cue}</p>
          : <button type="button" className="tool-button" onClick={() => setClueRequested(true)}>
              Show a clue
            </button>}
        <fieldset disabled={explained}>
          <legend>{lesson.prompt}</legend>
          <p>
            {drawnEdge === null
              ? 'Tap an edge on the board to draw a wall, then check your answer.'
              : `Wall drawn at ${galaxyEdgeName(lesson.board, drawnEdge)}.`}
          </p>
        </fieldset>
        <div className="lesson-actions">
          {!explained && <>
            <button
              type="button"
              className="tool-button primary"
              disabled={drawnEdge === null}
              onClick={check}
            >
              Check answer
            </button>
            <button type="button" className="tool-button" onClick={reveal}>
              Show explanation
            </button>
          </>}
          {explained && <button type="button" className="tool-button" onClick={retry}>Try again</button>}
        </div>
        <p className="lesson-feedback" role="status" aria-live="polite">
          {feedbackText}
          {result.kind === 'correct' && newAchievement && <TechniqueCelebration title={technique.title} />}
        </p>
        {saveFailed && <p className="status">
          This browser could not save your completion. It is shown here until you leave this exercise.
        </p>}
        {(result.kind === 'correct' || result.kind === 'revealed' || result.kind === 'other-technique') && (
          <section className="lesson-explanation" aria-labelledby="galaxy-lesson-why">
            <h2 id="galaxy-lesson-why">Why it works</h2>
            <p>{result.edge.explanation}</p>
            {result.edge.proof.length > 0 && <details>
              <summary>Proof steps from the public clues</summary>
              <ol>
                {result.edge.proof.map((reason, index) => <li key={index}>{reason.text}</li>)}
              </ol>
            </details>}
            {result.kind === 'other-technique' && (
              <p className="status">
                This wall is valid, but it does not count toward {technique.title}.
                Try again and look for a wall that uses {technique.title.toLowerCase()}.
              </p>
            )}
            {result.kind !== 'other-technique' && (next
              ? <Link className="tool-button primary" to={`/learn/galaxies/${next.id}`} aria-label="Next exercise">
                  Next exercise →
                </Link>
              : <div className="lesson-actions">
                  <Link className="tool-button primary" to="/learn/galaxies">All techniques →</Link>
                  <Link className="tool-button" to="/how-to-play">Galaxies rules →</Link>
                </div>)}
            {result.kind === 'other-technique' && (
              <button type="button" className="tool-button" onClick={retry}>Try again</button>
            )}
          </section>
        )}
      </section>
    </div>
    <p className="lesson-note">
      Practice one deduction on a prepared board. Completion saves separately from daily games.
    </p>
  </section>
}
