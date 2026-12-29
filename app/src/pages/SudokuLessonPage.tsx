import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { SudokuBoard } from '../components/SudokuBoard'
import { TechniqueCelebration } from '../components/TechniqueProgress'
import { sudokuCellName, sudokuDigits } from '../domain/sudoku'
import { SUDOKU_LESSONS, SUDOKU_TECHNIQUES, type SudokuLesson } from '../domain/sudokuLessons'
import { readCompletedLessons, storeCompletedLessons } from '../lib/lessonProgress'
import { finishesTechnique } from '../lib/learningAchievements'

const ALL_DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const

export function SudokuLessonPage() {
  const { lessonId } = useParams()
  const lesson = SUDOKU_LESSONS.find(lesson => lesson.id === lessonId)
  if (!lesson) return <section><h1 className="page-title">Lesson not found</h1><Link to="/learn/sudoku">All Sudoku techniques</Link></section>
  return <LessonExercise key={lesson.id} lesson={lesson} />
}

function LessonExercise({ lesson }: { lesson: SudokuLesson }) {
  const { board, step } = lesson
  const technique = SUDOKU_TECHNIQUES.find(technique => technique.id === lesson.techniqueId)!
  const next = technique.exercises[lesson.exerciseNumber]
  const placement = lesson.kind === 'placement'
  const placeDigit = placement ? Math.log2(step.after) + 1 : 0
  const [selected, setSelected] = useState(step.cell)
  const [answer, setAnswer] = useState<number>(placement ? 0 : step.before)
  const [result, setResult] = useState<'idle' | 'incorrect' | 'correct' | 'revealed'>('idle')
  const [completed, setCompleted] = useState(readCompletedLessons)
  const [saveFailed, setSaveFailed] = useState(false)
  const [newAchievement, setNewAchievement] = useState(false)
  const [clueRequested, setClueRequested] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { window.scrollTo({ top: 0 }); heading.current?.focus({ preventScroll: true }) }, [])
  const explained = result === 'correct' || result === 'revealed'
  const showPattern = lesson.guidance === 'guided' || clueRequested || explained
  // Placement lessons preview the chosen digit in the outlined target cell
  // before checking, and show the placed digit once explained.
  const previewDigit = placement && !explained && answer !== 0 ? answer : 0
  const game = explained
    ? placement
      ? { cells: lesson.game.cells.map((value, cell) => cell === step.cell ? placeDigit : value), notes: lesson.game.notes.map((mask, cell) => cell === step.cell ? 0 : mask) }
      : { cells: lesson.game.cells, notes: lesson.game.notes.map((mask, cell) => cell === step.cell ? step.after : mask) }
    : placement && previewDigit !== 0
      ? { cells: lesson.game.cells.map((value, cell) => cell === step.cell ? previewDigit : value), notes: lesson.game.notes.map((mask, cell) => cell === step.cell ? 0 : mask) }
      : lesson.game
  const hint = { cell: step.cell, candidates: step.after, source: game, reasons: [step.reason], support: showPattern ? lesson.support : [] }
  const check = () => {
    const correct = placement ? answer === placeDigit : answer === step.after
    if (!correct) { setResult('incorrect'); return }
    setResult('correct')
    const before = readCompletedLessons()
    const ids = [...new Set([...completed, ...before, lesson.id])]
    const saved = storeCompletedLessons(ids)
    setCompleted(ids); setSaveFailed(!saved)
    setNewAchievement(saved && finishesTechnique(technique.exercises, before, lesson.id))
  }
  const tryAgain = () => {
    setAnswer(placement ? 0 : step.before); setSelected(step.cell); setResult('idle'); setClueRequested(false)
  }
  // Placement lessons always offer all nine digits, like the in-game number
  // picker — never filtered to the target's candidates, which would leak the
  // answer by elimination of offered choices.
  const placementDigits = placement ? ALL_DIGITS : []
  // Placement boards are inspection-only: the outlined target never moves, so
  // selecting another cell cannot be mistaken for changing the answer cell.
  const onSelect = placement ? () => {} : setSelected
  const boardSelected = placement ? step.cell : selected
  return <section className="lesson-page">
    <header className="lesson-heading">
      <p className="eyebrow">Sudoku · Exercise {lesson.exerciseNumber} of {technique.exercises.length} · {lesson.guidance === 'guided' ? 'Guided' : 'Practice'}{completed.includes(lesson.id) && ' · Completed'}</p>
      <Link to="/learn/sudoku" className="lesson-back" aria-label="All techniques">← All techniques</Link>
      <h1 className="page-title" ref={heading} tabIndex={-1}>{lesson.title}</h1>
    </header>
    <nav className="lesson-siblings" aria-label={`${lesson.title} exercises`}>
      {technique.exercises.map(exercise => <Link key={exercise.id} className="tool-button" to={`/learn/sudoku/${exercise.id}`}
        aria-current={exercise.id === lesson.id ? 'page' : undefined}>Exercise {exercise.exerciseNumber}</Link>)}
    </nav>
    <div className="lesson-workspace">
      <div className="lesson-board">
        <SudokuBoard board={board} game={game} selected={boardSelected} selection={[boardSelected]} locked conflicts={new Set()}
          hint={hint} instructionsId="lesson-board-guide" onSelect={onSelect} />
        <p id="lesson-board-guide" className="lesson-board-guide">Solid outline: target{showPattern ? ' · Dashed: pattern' : ''}. {placement ? 'Board is for inspection only — your digit goes in the outlined target cell, which never moves.' : 'Notes are prepared; the board is for inspection.'}</p>
      </div>
      <section className="lesson-task" aria-labelledby="lesson-idea">
        <h2 id="lesson-idea">The idea</h2>
        <p>{lesson.introduction}</p>
        {showPattern ? <p className="lesson-cue">{lesson.cue}</p>
          : <button type="button" className="tool-button" onClick={() => setClueRequested(true)}>Show a clue</button>}
        {placement ? <fieldset disabled={explained}>
          <legend>Which digit must go in {sudokuCellName(step.cell).toLowerCase()}?</legend>
          <p>Tap a digit to preview it in the outlined cell, then check your answer.</p>
          <div className="lesson-candidates placement">
            {placementDigits.map(digit => <button key={digit} type="button" className="tool-button" aria-label={`Place ${digit}`}
              aria-pressed={answer === digit} onClick={() => { setAnswer(digit); setResult('idle') }}>{digit}</button>)}
          </div>
        </fieldset> : <fieldset disabled={explained}>
          <legend>Which candidates can remain in {sudokuCellName(step.cell).toLowerCase()}?</legend>
          <p>Tap a digit to keep or remove it. Keep every candidate this pattern still allows.</p>
          <div className="lesson-candidates">
            {sudokuDigits(step.before).map(digit => <button key={digit} type="button" className="tool-button" aria-label={`Keep ${digit}`}
              aria-pressed={!!((explained ? step.after : answer) & (1 << (digit - 1)))} onClick={() => { setAnswer(answer ^ (1 << (digit - 1))); setResult('idle') }}>{digit}</button>)}
          </div>
        </fieldset>}
        <div className="lesson-actions">
          {!explained && <><button type="button" className="tool-button primary" onClick={check}>Check answer</button>
            <button type="button" className="tool-button" onClick={() => setResult('revealed')}>Show explanation</button></>}
          {explained && <button type="button" className="tool-button" onClick={tryAgain}>Try again</button>}
        </div>
        <p className="lesson-feedback" role="status" aria-live="polite">
          {result === 'incorrect' && 'Not quite. Revisit the pattern and try again, or open the explanation.'}
          {result === 'correct' && placement && `Lesson complete. ${sudokuCellName(step.cell)} must be ${placeDigit}.`}
          {result === 'correct' && !placement && `Lesson complete. ${sudokuCellName(step.cell)} can retain ${sudokuDigits(step.after).join(', ')}.`}
          {result === 'correct' && newAchievement && <TechniqueCelebration title={technique.title} />}
          {result === 'revealed' && placement && `${sudokuCellName(step.cell)} must be ${placeDigit}. Try again to practice this deduction.`}
          {result === 'revealed' && !placement && `The remaining candidates are ${sudokuDigits(step.after).join(', ')}. Try again to practice this deduction.`}
        </p>
        {saveFailed && <p className="status">This browser could not save your completion. It is shown here until you leave this exercise.</p>}
        {explained && <section className="lesson-explanation" aria-labelledby="lesson-why">
          <h2 id="lesson-why">Why it works</h2><p>{step.reason}</p>
          {next ? <Link className="tool-button primary" to={`/learn/sudoku/${next.id}`} aria-label="Next exercise">Next exercise →</Link>
            : <div className="lesson-actions"><Link className="tool-button primary" to="/learn/sudoku">All techniques →</Link>
              <Link className="tool-button" to="/preview/sudoku">Try a full Sudoku →</Link></div>}
        </section>}
      </section>
    </div>
    <p className="lesson-note">Practice one deduction, rather than solve the full board. Completion saves separately in this browser.</p>
  </section>
}
