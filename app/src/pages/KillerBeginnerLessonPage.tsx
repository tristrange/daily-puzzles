import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { SudokuBoard } from '../components/SudokuBoard'
import { TechniqueCelebration } from '../components/TechniqueProgress'
import {
  KILLER_LAST_DIGIT_LESSONS,
  KILLER_SINGLE_FEASIBLE_LESSONS,
  beginnerAcceptableAnswers,
  type KillerBeginnerLesson,
} from '../domain/killerBeginnerLessons'
import { createSudokuGame, SUDOKU_PEERS, type SudokuGame } from '../domain/sudoku'
import { completeKillerLesson, readKillerLessons } from '../lib/killerLessonProgress'
import { finishesTechnique } from '../lib/learningAchievements'

const TECHNIQUE_TITLES = {
  'last-digit': 'Last digit in a cage',
  'single-feasible': 'Only one digit fits',
} as const

const TECHNIQUE_GROUPS = {
  'last-digit': KILLER_LAST_DIGIT_LESSONS,
  'single-feasible': KILLER_SINGLE_FEASIBLE_LESSONS,
} as const

export function KillerBeginnerLessonPage({ lesson, index }: { lesson: KillerBeginnerLesson; index: number }) {
  const group = TECHNIQUE_GROUPS[lesson.technique]
  const title = TECHNIQUE_TITLES[lesson.technique]
  const acceptable = beginnerAcceptableAnswers(lesson)
  const baseGame = createSudokuGame(lesson.board)
  const [selected, setSelected] = useState<number | null>(null)
  const [focused, setFocused] = useState(lesson.targetCell)
  const [result, setResult] = useState<'idle' | 'incorrect' | 'correct' | 'revealed'>('idle')
  const [clue, setClue] = useState(false)
  const [completed, setCompleted] = useState(readKillerLessons)
  const [saveFailed, setSaveFailed] = useState(false)
  const [newAchievement, setNewAchievement] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { window.scrollTo({ top: 0 }); heading.current?.focus({ preventScroll: true }) }, [])

  const explained = result === 'correct' || result === 'revealed'
  const showSupport = index === 0 || clue || explained

  // Build the display game: show the picked digit as a preview on the target
  // cell, or the correct digit when the answer is accepted or revealed.
  const displayDigit = explained ? acceptable[0]! : selected
  const game: SudokuGame = displayDigit !== null && displayDigit !== undefined
    ? { ...baseGame, cells: baseGame.cells.map((v, i) => i === lesson.targetCell ? displayDigit : v) }
    : baseGame

  // Always highlight the target cell and cage; support cells appear with clue/explanation
  const hint = {
    cell: lesson.targetCell,
    candidates: 0,
    source: game,
    reasons: [],
    support: showSupport ? lesson.support : [],
  }

  // Check if a digit conflicts with visible peers (for honest feedback)
  const digitConflicts = (digit: number): boolean => {
    for (const peer of SUDOKU_PEERS[lesson.targetCell]!) {
      if (lesson.board.givens[peer] === digit) return true
    }
    return false
  }

  const check = () => {
    if (selected === null) { setResult('incorrect'); return }
    if (!acceptable.includes(selected)) {
      setResult('incorrect')
      return
    }
    const before = readKillerLessons()
    const saved = completeKillerLesson(lesson.id)
    setResult('correct')
    setSaveFailed(!saved)
    setCompleted([...new Set([...completed, ...before, lesson.id])])
    setNewAchievement(saved && finishesTechnique(group, before, lesson.id))
  }

  const tryAgain = () => {
    setSelected(null)
    setFocused(lesson.targetCell)
    setResult('idle')
    setClue(false)
  }

  const feedback = () => {
    if (result === 'idle') return ''
    if (result === 'correct') return 'Lesson complete.'
    if (result === 'revealed') return 'Example shown. Try again to practice.'
    // incorrect
    if (selected === null) return 'Pick a digit from the number pad first.'
    if (digitConflicts(selected)) {
      return `Not quite. ${selected} already appears in the same row, column or box as the target cell.`
    }
    if (lesson.technique === 'last-digit') {
      return `Not quite. ${selected} does not conflict with any placed digit, but the cage total rules it out. Subtract the placed digits from the cage sum.`
    }
    return `Not quite. ${selected} does not conflict with the row, column or box, but the cage sum and the other cell’s clues rule it out. Check which digits the cage total allows.`
  }

  return <section className="lesson-page">
    <header className="lesson-heading">
      <p className="eyebrow">Killer Sudoku · Exercise {index + 1} of {group.length} · {index === 0 ? 'Guided' : 'Practice'}{completed.includes(lesson.id) && ' · Completed'}</p>
      <Link to="/learn/killer-sudoku" className="lesson-back">← All techniques</Link>
      <h1 className="page-title" ref={heading} tabIndex={-1}>{title}</h1>
    </header>
    <nav className="lesson-siblings" aria-label={`${title} exercises`}>
      {group.map((item, i) => <Link key={item.id} className="tool-button" to={`/learn/killer-sudoku/${item.id}`} aria-current={i === index ? 'page' : undefined}>Exercise {i + 1}</Link>)}
    </nav>
    <div className="lesson-workspace">
      <div className="lesson-board">
        <SudokuBoard
          board={lesson.board}
          game={game}
          selected={focused}
          selection={[lesson.targetCell]}
          locked
          conflicts={new Set()}
          hint={hint}
          cageActive
          cageFocus={lesson.targetCell}
          instructionsId="killer-beginner-guide"
          onSelect={setFocused}
        />
        <p id="killer-beginner-guide" className="lesson-board-guide">
          {showSupport
            ? 'The shaded cage is the one to inspect. The target cell is outlined; dashed outlines show the supporting placed digits.'
            : 'The shaded cage is the one to inspect. The target cell is outlined. Show a clue if you would like the supporting digits highlighted.'}
        </p>
      </div>
      <section className="lesson-task">
        <h2>The idea</h2>
        <p>{lesson.prompt}</p>
        {showSupport ? <p className="lesson-cue">{lesson.cue}</p> : <button type="button" className="tool-button" onClick={() => setClue(true)}>Show a clue</button>}

        <div className="sudoku-keypad" role="group" aria-label="Pick the digit for the target cell">
          {Array.from({ length: 9 }, (_, i) => i + 1).map(digit => (
            <button
              key={digit}
              type="button"
              className="tool-button"
              aria-label={`Answer ${digit}`}
              aria-pressed={selected === digit}
              disabled={explained}
              onClick={() => { setSelected(digit); setResult('idle') }}
            >{digit}</button>
          ))}
        </div>
        <p className="sudoku-mode" role="status">
          {selected === null ? 'Pick the digit that belongs in the target cell.' : `You picked ${selected}.`}
        </p>

        <div className="lesson-actions">
          {!explained ? <>
            <button type="button" className="tool-button primary" onClick={check}>Check answer</button>
            <button type="button" className="tool-button" onClick={() => setResult('revealed')}>Show explanation</button>
          </> : <button type="button" className="tool-button" onClick={tryAgain}>Try again</button>}
        </div>
        <p className="lesson-feedback" role="status" aria-live="polite">
          {feedback()}
          {result === 'correct' && newAchievement && <TechniqueCelebration title={title} />}
        </p>
        {saveFailed && <p className="status">This browser could not save your completion.</p>}
        {explained && <section className="lesson-explanation">
          <h2>Why it works</h2>
          <p>{lesson.explanation}</p>
          {group[index + 1]
            ? <Link className="tool-button primary" aria-label="Next exercise" to={`/learn/killer-sudoku/${group[index + 1]!.id}`}>Next exercise →</Link>
            : lesson.technique === 'last-digit'
              ? <Link className="tool-button primary" to={`/learn/killer-sudoku/${KILLER_SINGLE_FEASIBLE_LESSONS[0]!.id}`}>Next technique →</Link>
              : <Link className="tool-button primary" to={`/learn/killer-sudoku/${'cage-combinations'}`}>Next technique →</Link>}
        </section>}
      </section>
    </div>
    <p className="lesson-note">Practice one deduction. Completion saves separately from your puzzles.</p>
  </section>
}
