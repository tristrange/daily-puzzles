import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { TechniqueCelebration, TechniqueProgress } from '../components/TechniqueProgress'
import { GalaxyLessonBoard } from '../components/GalaxyLessonBoard'
import {
  GALAXY_LESSONS,
  GALAXY_TECHNIQUES,
  galaxyEdgeName,
  galaxyLessonById,
  galaxyTechniqueForLesson,
  type GalaxyLesson,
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

function GalaxyExercise({ lesson, technique }: { lesson: GalaxyLesson; technique: GalaxyTechnique }) {
  // The learner's current wall draw. Only one wall can be drawn at a time:
  // tapping a new edge replaces the previous draw.
  const [drawnEdge, setDrawnEdge] = useState<string | null>(null)
  const [result, setResult] = useState<'idle' | 'incorrect' | 'correct' | 'revealed'>('idle')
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
  const explained = result === 'correct' || result === 'revealed'

  // What to highlight on the board:
  // - Guided: target edge + evidence always visible
  // - Practice + clue: evidence visible, target edge NOT revealed
  // - Practice + no clue: nothing highlighted
  // - Explained (correct/revealed): target edge + evidence visible
  const showEvidence = lesson.guidance === 'guided' || clueRequested || explained
  const showTarget = lesson.guidance === 'guided' || explained

  // Walls shown on the board. On reveal, any wrong draw is discarded and
  // only the target wall is shown — never a union of wrong + correct.
  const drawnWalls = new Set<string>()
  if (result === 'revealed') {
    drawnWalls.add(lesson.targetEdge)
  } else if (drawnEdge !== null) {
    drawnWalls.add(drawnEdge)
  }

  const initialWalls = new Set(lesson.initialWalls)

  const toggleEdge = (edge: string) => {
    if (explained) return
    setResult('idle')
    setDrawnEdge(prev => (prev === edge ? null : edge))
  }

  const check = () => {
    if (drawnEdge === null) return
    if (drawnEdge !== lesson.targetEdge) {
      setResult('incorrect')
      return
    }
    setResult('correct')
    const before = readCompletedGalaxyLessons()
    const ids = [...new Set([...completed, ...before, lesson.id])]
    const saved = storeCompletedGalaxyLessons(ids)
    setCompleted(ids)
    setSaveFailed(!saved)
    setNewAchievement(saved && finishesTechnique(technique.exercises, before, lesson.id))
  }

  const reveal = () => {
    // Discard any wrong draw; show only the target wall.
    setDrawnEdge(null)
    setResult('revealed')
  }

  const retry = () => {
    setDrawnEdge(null)
    setResult('idle')
    setClueRequested(false)
    window.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }

  const targetName = galaxyEdgeName(lesson.board, lesson.targetEdge)
  const boardLabel = `${technique.title}, exercise ${lesson.exerciseNumber}. ${lesson.prompt}`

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
          highlightCells={showEvidence ? lesson.presentation.cells : []}
          highlightEdges={showTarget ? [lesson.targetEdge] : []}
          highlightCentres={showEvidence ? lesson.evidenceCentres : []}
          locked={explained}
          showComplete={explained}
          label={boardLabel}
        />
        <p className="lesson-board-guide">
          {showTarget
            ? 'Highlighted cells and circles show the evidence. Dashed line: the wall to draw.'
            : showEvidence
              ? 'Highlighted cells and circles show the evidence.'
              : 'Tap an edge to draw a wall. Pre-drawn walls are locked.'}
          {' '}Use Tab and Space or Enter with a keyboard.
        </p>
      </div>
      <section className="lesson-task" aria-labelledby="galaxy-lesson-idea">
        <h2 id="galaxy-lesson-idea">The idea</h2>
        <p>{technique.introduction}</p>
        {showEvidence
          ? <p className="lesson-cue">{lesson.cue}</p>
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
          {result === 'incorrect' && 'Not quite. Revisit the circles and half-turn partners, then try another edge.'}
          {result === 'correct' && 'Lesson complete. This wall follows from the public clues.'}
          {result === 'correct' && newAchievement && <TechniqueCelebration title={technique.title} />}
          {result === 'revealed' && `The wall at ${targetName} is shown on the board. Try again to practice this deduction.`}
        </p>
        {saveFailed && <p className="status">
          This browser could not save your completion. It is shown here until you leave this exercise.
        </p>}
        {explained && <section className="lesson-explanation" aria-labelledby="galaxy-lesson-why">
          <h2 id="galaxy-lesson-why">Why it works</h2>
          <p>{lesson.explanation}</p>
          {lesson.proof.length > 0 && <details>
            <summary>Proof steps from the public clues</summary>
            <ol>
              {lesson.proof.map((reason, index) => <li key={index}>{reason.text}</li>)}
            </ol>
          </details>}
          {next
            ? <Link className="tool-button primary" to={`/learn/galaxies/${next.id}`} aria-label="Next exercise">
                Next exercise →
              </Link>
            : <div className="lesson-actions">
                <Link className="tool-button primary" to="/learn/galaxies">All techniques →</Link>
                <Link className="tool-button" to="/how-to-play">Galaxies rules →</Link>
              </div>}
        </section>}
      </section>
    </div>
    <p className="lesson-note">
      Practice one deduction on a prepared board. Completion saves separately from daily games.
    </p>
  </section>
}
