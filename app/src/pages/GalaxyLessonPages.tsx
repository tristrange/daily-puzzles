import { useEffect, useMemo, useRef, useState } from 'react'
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
  const [drawnWalls, setDrawnWalls] = useState<ReadonlySet<string>>(new Set())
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
  const showPattern = lesson.guidance === 'guided' || clueRequested || explained
  // The target edge highlight is only shown for guided exercises or after
  // the answer is explained — never from a practice clue alone, so independent
  // practice does not reveal the solution.
  const showTarget = lesson.guidance === 'guided' || explained
  const initialWalls = useState(() => new Set(lesson.initialWalls))[0]

  // When revealed, show the target wall drawn on the board.
  const effectiveDrawn = useMemo(() => {
    if (result === 'revealed') return new Set([...drawnWalls, lesson.targetEdge])
    return drawnWalls
  }, [drawnWalls, result, lesson.targetEdge])

  const toggleEdge = (edge: string) => {
    if (explained) return
    setResult('idle')
    setDrawnWalls(prev => {
      const next = new Set(prev)
      if (next.has(edge)) next.delete(edge)
      else {
        // Only one learner-drawn wall at a time: tapping a new edge replaces.
        next.clear()
        next.add(edge)
      }
      return next
    })
  }

  const check = () => {
    if (drawnWalls.size === 0) return
    const edge = [...drawnWalls][0]!
    if (!lesson.acceptedEdges.includes(edge)) {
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

  const retry = () => {
    setDrawnWalls(new Set())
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
        Galaxies · Exercise {lesson.exerciseNumber} of {technique.exercises.length} · {' '}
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
          drawnWalls={effectiveDrawn}
          onToggleEdge={toggleEdge}
          highlightCells={showPattern ? lesson.highlightCells : []}
          highlightEdges={showTarget ? [lesson.targetEdge] : []}
          highlightCentres={showPattern ? lesson.highlightCentres : []}
          locked={explained}
          showComplete={explained}
          label={boardLabel}
        />
        <p className="lesson-board-guide">
          {showTarget
            ? 'Highlighted cells and circles show the evidence. Dashed line: the wall to draw.'
            : showPattern
              ? 'Highlighted cells and circles show the evidence.'
              : 'Tap an edge to draw a wall. Pre-drawn walls are locked.'}
          {' '}Use Tab and Space or Enter with a keyboard.
        </p>
      </div>
      <section className="lesson-task" aria-labelledby="galaxy-lesson-idea">
        <h2 id="galaxy-lesson-idea">The idea</h2>
        <p>{technique.introduction}</p>
        {showPattern
          ? <p className="lesson-cue">{lesson.cue}</p>
          : <button type="button" className="tool-button" onClick={() => setClueRequested(true)}>
              Show a clue
            </button>}
        <fieldset disabled={explained}>
          <legend>{lesson.prompt}</legend>
          <p>
            {drawnWalls.size === 0
              ? 'Tap an edge on the board to draw a wall, then check your answer.'
              : `Wall drawn at ${galaxyEdgeName(lesson.board, [...drawnWalls][0]!)}.`}
          </p>
        </fieldset>
        <div className="lesson-actions">
          {!explained && <>
            <button
              type="button"
              className="tool-button primary"
              disabled={drawnWalls.size === 0}
              onClick={check}
            >
              Check answer
            </button>
            <button type="button" className="tool-button" onClick={() => setResult('revealed')}>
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
