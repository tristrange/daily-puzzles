import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { NurikabeBoard } from '../components/NurikabeBoard'
import { TentsBoard } from '../components/TentsBoard'
import { TracksBoard } from '../components/TracksBoard'
import { TechniqueCelebration, TechniqueProgress } from '../components/TechniqueProgress'
import '../components/Nurikabe.css'
import { GRID_LESSONS, GRID_TECHNIQUES, type GridLesson } from '../domain/gridLessons'
import { readGridLessons, completeGridLesson } from '../lib/gridLessonProgress'
import { finishesTechnique } from '../lib/learningAchievements'
import { findNurikabeHint } from '../domain/nurikabeHints'
import { findTentsHint } from '../domain/tentsHints'
import { findTrackHint } from '../domain/trackHints'
import { editNurikabeCell } from '../domain/nurikabe'
import { editTent } from '../domain/tents'
import { paintBrush, CROSS, MAYBE } from '../domain/tracksGame'

type Kind = GridLesson['kind']
const names = { nurikabe: 'Nurikabe', tents: 'Tents', 'train-tracks': 'Train Tracks' } as const
const noop = () => {}
const noConflicts = new Set<number>()

/**
 * Whether marking `cell` with `mark` produces a visible contradiction from
 * the public clues and placed marks alone — never the stored solution. For
 * Nurikabe the zero trial budget skips the expensive what-if search: only
 * visible contradictions and direct deductions count.
 */
function contradictsMark(lesson: GridLesson, cell: number, mark: number): boolean {
  if (lesson.kind === 'nurikabe') {
    const modified = editNurikabeCell(lesson.board, lesson.state, cell, mark as 1 | 2)
    return modified !== lesson.state && findNurikabeHint(lesson.board, modified, { limit: 0, spent: 0 }).kind === 'conflict'
  }
  if (lesson.kind === 'tents') {
    const modified = editTent(lesson.board, lesson.state, cell, mark as 1 | 2)
    return modified !== lesson.state && findTentsHint(lesson.board, modified).kind === 'contradiction'
  }
  const modified = paintBrush(lesson.state, cell, mark)
  return modified !== lesson.state && findTrackHint(modified).kind === 'contradiction'
}

/**
 * Whether a non-answer cell is a valid alternate for this exercise: the mark
 * the exercise requests must be FORCED (marking the opposite contradicts) and
 * CONSISTENT (the requested mark does not itself contradict). A cell forced
 * to the opposite mark is a wrong action, not a valid alternate — a grass
 * lesson must never acknowledge a cell forced to hold a tent, or vice versa.
 *
 * For Train Tracks the requested interpretation comes from the answer brush:
 * CROSS requests an empty cell (probe track with MAYBE), MAYBE requests a
 * track cell (probe empty with CROSS). An exact oriented piece is never
 * acknowledged without an orientation proof; current Beginner fixtures use
 * only CROSS and MAYBE, pinned by the domain tests.
 */
function isValidAlternateCell(lesson: GridLesson, cell: number): boolean {
  if (lesson.kind === 'nurikabe') {
    if (lesson.state[cell] !== 0 || lesson.board.clues[cell] !== 0) return false
    const opposite = lesson.value === 1 ? 2 : 1
    return contradictsMark(lesson, cell, opposite) && !contradictsMark(lesson, cell, lesson.value)
  }
  if (lesson.kind === 'tents') {
    if (lesson.state[cell] !== 0 || lesson.board.trees.includes(cell)) return false
    const opposite = lesson.value === 1 ? 2 : 1
    return contradictsMark(lesson, cell, opposite) && !contradictsMark(lesson, cell, lesson.value)
  }
  if (lesson.state.pieces[cell] !== 0 || lesson.board.givens[cell] !== 0) return false
  const brushes = new Set(lesson.answers.map(answer => answer.brush))
  if (brushes.size !== 1) return false
  const brush = lesson.answers[0]!.brush
  if (brush === CROSS) return contradictsMark(lesson, cell, MAYBE) && !contradictsMark(lesson, cell, CROSS)
  if (brush === MAYBE) return contradictsMark(lesson, cell, CROSS) && !contradictsMark(lesson, cell, MAYBE)
  return false
}

export function GridCoursePage({ kind }: { kind: Kind }) {
  const lessons = GRID_LESSONS.filter(lesson => lesson.kind === kind)
  const [completed] = useState(() => readGridLessons(kind))
  return <section className="learn-page">
    <Link to="/learn" className="lesson-back">← All games</Link>
    <h1 className="page-title">{names[kind]} techniques</h1>
    <p className="status">{completed.length} of {lessons.length} completed · Saved in this browser.</p>
    <ol className="lesson-cards">{GRID_TECHNIQUES[kind].map((technique, index) => <li key={technique.id}><p className="eyebrow">Technique {index + 1} · {technique.stage}</p>
      <h2>{technique.title}</h2><p>{technique.intro}</p>
      <TechniqueProgress exercises={lessons.filter(lesson => lesson.technique === technique.id)} completed={completed} />
      <div className="lesson-exercise-links">{lessons.filter(lesson => lesson.technique === technique.id).map(lesson => <Link key={lesson.id} className="tool-button" to={`/learn/${kind}/${lesson.id}`}>
        <span>Exercise {lesson.exerciseNumber} · {lesson.guidance === 'guided' ? 'Guided' : 'Practice'}</span>
        <span className={completed.includes(lesson.id) ? 'lesson-completed' : undefined}>{completed.includes(lesson.id) ? 'Completed' : '→'}</span>
      </Link>)}</div>
    </li>)}</ol>
    <p className="status">The board is prepared for one deduction. Lesson progress is separate from daily games.</p>
  </section>
}

export function GridLessonPage({ kind }: { kind: Kind }) {
  const { lessonId } = useParams()
  const lesson = GRID_LESSONS.find(item => item.kind === kind && item.id === lessonId)
  if (!lesson) return <section><h1 className="page-title">Lesson not found</h1><Link to={`/learn/${kind}`}>All techniques</Link></section>
  return <GridExercise key={lesson.id} lesson={lesson} />
}

function GridExercise({ lesson }: { lesson: GridLesson }) {
  const [selected, setSelected] = useState<number | null>(null)
  const [result, setResult] = useState<'idle' | 'incorrect' | 'alternate' | 'correct' | 'revealed'>('idle')
  const [clue, setClue] = useState(false), [saveFailed, setSaveFailed] = useState(false)
  const [completed, setCompleted] = useState(() => readGridLessons(lesson.kind))
  const [newAchievement, setNewAchievement] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { window.scrollTo({ top: 0 }); heading.current?.focus({ preventScroll: true }) }, [])
  const technique = GRID_TECHNIQUES[lesson.kind].find(item => item.id === lesson.technique)!
  const siblings = GRID_LESSONS.filter(item => item.kind === lesson.kind && item.technique === lesson.technique), next = siblings[lesson.exerciseNumber]
  const explained = result === 'correct' || result === 'revealed'
  const answer = lesson.answers.find(item => item.cell === selected) ?? lesson.answers[0]!
  // Guided exercises and explained states show the full pattern including the
  // answer cell. A practice clue shows only the supporting evidence — never
  // the answer cell or any other accepted answer — so the learner still has
  // to find the target themselves.
  const showAnswer = lesson.guidance === 'guided' || explained
  const showSupport = showAnswer || clue
  const answerCells = new Set(lesson.answers.map(item => item.cell))
  const hintSupport = showAnswer ? answer.support : answer.support.filter(cell => !answerCells.has(cell))
  const width = lesson.kind === 'train-tracks' ? lesson.board.width : lesson.board.size
  const location = (cell: number) => `row ${Math.floor(cell / width) + 1}, column ${cell % width + 1}`
  const scope = `${lesson.axis} ${lesson.line + 1}`
  const prompt = lesson.kind === 'train-tracks' ? lesson.prompt : lesson.kind === 'nurikabe'
    ? lesson.prompt ?? `Find a cell in ${scope} that must be sea to keep the sea connected.`
    : lesson.prompt ?? `Find a tent in ${scope} by comparing its possible arrangements.`
  const explanation = lesson.kind === 'train-tracks' ? lesson.reason : lesson.kind === 'nurikabe'
    ? lesson.reason ?? 'The highlighted sea cells must connect. If this cell were land, every possible route between them would be cut off, so it must be sea.'
    : lesson.technique !== 'arrangements' ? lesson.reason : `${lesson.reason}\n${lesson.axis === 'row' ? 'Column' : 'Row'} ${(lesson.axis === 'row' ? answer.cell % lesson.board.size : Math.floor(answer.cell / lesson.board.size)) + 1} is used in every arrangement, so place a tent.`
  const check = () => {
    if (selected === null) return
    if (!lesson.answers.some(item => item.cell === selected)) {
      // The alternate-forced-cell acknowledgement is a Beginner-stage feature;
      // Core and Advanced exercises keep their original reject-only feedback.
      const beginner = GRID_TECHNIQUES[lesson.kind].find(item => item.id === lesson.technique)?.stage === 'Beginner'
      setResult(beginner && isValidAlternateCell(lesson, selected) ? 'alternate' : 'incorrect')
      return
    }
    const before = readGridLessons(lesson.kind)
    const saved = completeGridLesson(lesson.kind, lesson.id)
    setResult('correct'); setSaveFailed(!saved)
    setCompleted([...new Set([...completed, ...before, lesson.id])])
    setNewAchievement(saved && finishesTechnique(siblings, before, lesson.id))
  }
  const retry = () => { setSelected(null); setResult('idle'); setClue(false); window.scrollTo({ top: 0 }); heading.current?.focus({ preventScroll: true }) }
  const inspection = { selected, onSelect: (cell: number) => { if (!explained) { setSelected(cell); setResult('idle') } } }
  return <section className="lesson-page grid-lesson">
    <header className="lesson-heading"><p className="eyebrow">{names[lesson.kind]} · Exercise {lesson.exerciseNumber} of {siblings.length} · {lesson.guidance === 'guided' ? 'Guided' : 'Practice'}{completed.includes(lesson.id) && ' · Completed'}</p>
      <Link className="lesson-back" to={`/learn/${lesson.kind}`}>← All techniques</Link><h1 className="page-title" ref={heading} tabIndex={-1}>{technique.title}</h1></header>
    <nav className="lesson-siblings" aria-label={`${technique.title} exercises`}>{siblings.map(item => <Link key={item.id} className="tool-button" to={`/learn/${lesson.kind}/${item.id}`} aria-current={item.id === lesson.id ? 'page' : undefined}>Exercise {item.exerciseNumber}</Link>)}</nav>
    <p className="grid-lesson-mobile-prompt" aria-hidden="true">{prompt}</p>
    <div className="lesson-workspace"><div className="lesson-board">
      {lesson.kind === 'train-tracks'
        ? <TracksBoard grid={lesson.board} game={explained ? { ...lesson.state, pieces: lesson.state.pieces.map((piece, cell) => cell === answer.cell ? (lesson.answers.find(item => item.cell === answer.cell)?.brush ?? 0) : piece) } : lesson.state}
            tool={0} locked conflicts={[]} hintId="grid-lesson-guide" inspection={inspection}
            hint={showSupport ? { cell: showAnswer ? answer.cell : -1, brush: lesson.answers.find(item => item.cell === answer.cell)?.brush ?? 0, source: lesson.state,
              steps: [{ cell: showAnswer ? answer.cell : -1, before: 0, after: 0, rule: 'connection', group: hintSupport, reason: showAnswer ? explanation : technique.intro, dependencies: [] }] } : null}
            onRequestHint={noop} onBrush={noop} onClear={noop} onUndo={noop} onRedo={noop} onGestureStart={noop} onPaint={noop} onGestureEnd={noop} />
        : lesson.kind === 'nurikabe'
        ? <NurikabeBoard board={lesson.board} game={explained ? lesson.state.map((mark, cell) => cell === answer.cell ? lesson.value : mark) : lesson.state} brush={lesson.value} locked conflicts={noConflicts} instructionsId="grid-lesson-guide" inspection={inspection}
            hint={showSupport ? { kind: 'deduction', value: lesson.value, rule: lesson.value === 1 ? 'sea-connection' : 'island-expansion', source: lesson.state, cell: showAnswer ? answer.cell : -1, support: hintSupport, reason: showAnswer ? explanation : technique.intro } : null}
            onBegin={noop} onApply={noop} onEnd={noop} onUndo={noop} onRedo={noop} onHint={noop} />
        : <TentsBoard board={lesson.board} game={explained ? lesson.state.map((mark, cell) => cell === answer.cell ? lesson.value : mark) : lesson.state} brush={lesson.value} locked conflicts={noConflicts} instructionsId="grid-lesson-guide" inspection={inspection}
            hint={showSupport ? { value: lesson.value, cell: showAnswer ? answer.cell : -1, support: hintSupport, reason: showAnswer ? explanation : technique.intro } : null}
            onBegin={noop} onApply={noop} onEnd={noop} onUndo={noop} onRedo={noop} onHint={noop} />}
      <p id="grid-lesson-guide" className="lesson-board-guide">Marks are prepared. Select a cell by touch, click or arrow keys. Blue outline: your selection.{showAnswer && ' Green outline: example. Dashed outlines: supporting cells.'}{!showAnswer && showSupport && ' Dashed outlines: supporting cells.'}</p>
    </div><section className="lesson-task" aria-labelledby="grid-lesson-idea">
      <h2 id="grid-lesson-idea">The idea</h2><p>{technique.intro}</p>
      {showAnswer ? <p className="lesson-cue">Follow the highlighted cells to the example at {location(answer.cell)}.</p>
        : showSupport ? <p className="lesson-cue">The dashed outlines show the supporting evidence. Find the cell they force.</p>
        : <button type="button" className="tool-button" onClick={() => setClue(true)}>Show a clue</button>}
      <fieldset disabled={explained}><legend>{prompt}</legend><p>Select a cell on the board, then check your answer.</p>
        <p>{selected === null ? 'Select a cell to begin.' : `Selected ${location(selected)}.`}</p></fieldset>
      <div className="lesson-actions">{!explained ? <><button type="button" className="tool-button primary" disabled={selected === null} onClick={check}>Check answer</button><button type="button" className="tool-button" onClick={() => setResult('revealed')}>Show explanation</button></>
        : <button type="button" className="tool-button" onClick={retry}>Try again</button>}</div>
      <p className="lesson-feedback" role="status" aria-live="polite">{result === 'incorrect' && 'Not quite. Revisit the pattern and try again.'}{result === 'alternate' && 'That cell is a valid forced cell, but it is outside the deduction this exercise asks for. Follow the prompt and try again.'}{result === 'correct' && 'Lesson complete.'}{result === 'correct' && newAchievement && <TechniqueCelebration title={technique.title} />}{result === 'revealed' && 'Example shown. Try again to practice.'}</p>
      {saveFailed && <p className="status">This browser could not save your completion. It is shown here until you leave this exercise.</p>}
      {explained && <section className="lesson-explanation"><h2>Why it works</h2>{explanation.split('\n').map(line => <p key={line}>{line}</p>)}
        {next ? <Link className="tool-button primary" to={`/learn/${lesson.kind}/${next.id}`} aria-label="Next exercise">Next exercise →</Link>
          : <Link className="tool-button primary" to={`/learn/${lesson.kind}`}>All techniques →</Link>}</section>}
    </section></div>
    <p className="lesson-note">Practice one deduction. Completion saves separately from daily games.</p>
  </section>
}
