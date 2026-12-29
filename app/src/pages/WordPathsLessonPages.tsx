import { useEffect, useId, useRef, useState, type CSSProperties } from 'react'
import { Link, useParams } from 'react-router-dom'
import { WordPathsBoard } from '../components/WordPathsBoard'
import { TechniqueCelebration, TechniqueProgress } from '../components/TechniqueProgress'
import { spellPath, submitWord, traceCell, type WordGame } from '../domain/wordGame'
import {
  WORD_PATHS_LESSONS, WORD_PATHS_TECHNIQUES, evaluateWordLessonMove, wordCellName,
  type WordLesson, type WordLessonAnswer, type WordLessonTechnique, type WordLessonVerdict,
} from '../domain/wordLessons'
import { completeWordLesson, readWordLessons } from '../lib/wordLessonProgress'
import { finishesTechnique } from '../lib/learningAchievements'

/** Re-read completions when another tab or a returning visit changes them. */
function useFreshCompletions(): [readonly string[], (ids: string[]) => void] {
  const [completed, setCompleted] = useState(() => readWordLessons())
  useEffect(() => {
    const refresh = () => setCompleted(readWordLessons())
    const onVisibility = () => { if (!document.hidden) refresh() }
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('storage', refresh)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('storage', refresh)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
  return [completed, setCompleted]
}

export function WordPathsCoursePage() {
  const [completed] = useFreshCompletions()
  return <section className="learn-page">
    <Link to="/learn" className="lesson-back">← All games</Link>
    <h1 className="page-title">Word Paths techniques</h1>
    <p className="status">{completed.length} of {WORD_PATHS_LESSONS.length} completed · Saved in this browser.</p>
    <ol className="lesson-cards">{WORD_PATHS_TECHNIQUES.map((technique, index) => {
      const lessons = WORD_PATHS_LESSONS.filter((lesson) => lesson.technique === technique.id)
      return <li key={technique.id}><p className="eyebrow">Technique {index + 1} · {technique.stage}</p>
        <h2>{technique.title}</h2><p>{technique.intro}</p>
        <TechniqueProgress exercises={lessons} completed={completed} />
        <div className="lesson-exercise-links">{lessons.map((lesson) => <Link key={lesson.id} className="tool-button" to={`/learn/word-paths/${lesson.id}`}>
          <span>Exercise {lesson.exerciseNumber} · {lesson.guidance === 'guided' ? 'Guided' : 'Practice'}</span>
          <span className={completed.includes(lesson.id) ? 'lesson-completed' : undefined}>{completed.includes(lesson.id) ? 'Completed' : '→'}</span>
        </Link>)}</div>
      </li>
    })}</ol>
    <p className="status">Each board is prepared for one deduction. Lesson progress is separate from daily games.</p>
  </section>
}

export function WordPathsLessonPage() {
  const { lessonId } = useParams()
  const lesson = WORD_PATHS_LESSONS.find((item) => item.id === lessonId)
  const technique = WORD_PATHS_TECHNIQUES.find((item) => item.id === lesson?.technique)
  if (!lesson || !technique) return <section><h1 className="page-title">Lesson not found</h1><Link to="/learn/word-paths">All Word Paths techniques</Link></section>
  return <WordPathsExercise key={lesson.id} lesson={lesson} technique={technique} />
}

function WordPathsExercise({ lesson, technique }: { lesson: WordLesson; technique: WordLessonTechnique }) {
  const [trace, setTrace] = useState<readonly number[]>([])
  // Pointer moves can arrive faster than React commits renders, so the trace
  // is mirrored in a ref: select and submit read the latest trace
  // synchronously instead of a render-captured closure (the same pattern the
  // production WordPathsStage uses with its `current` ref).
  const traceRef = useRef<readonly number[]>([])
  const applyTrace = (next: readonly number[]) => { traceRef.current = next; setTrace(next) }
  const [response, setResponse] = useState<'idle' | 'incorrect' | 'correct' | 'revealed'>('idle')
  const [verdict, setVerdict] = useState<WordLessonVerdict | null>(null)
  const [message, setMessage] = useState('')
  const [clueRequested, setClueRequested] = useState(false)
  const [explainedAnswer, setExplainedAnswer] = useState<WordLessonAnswer | null>(null)
  const [completed, setCompleted] = useFreshCompletions()
  /** Goal met this visit but the write failed: shown as completed until leaving or retry, per the copy. */
  const [unsaved, setUnsaved] = useState(false)
  const [newAchievement, setNewAchievement] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const instructionsId = useId()
  const hintId = useId()
  useEffect(() => { window.scrollTo({ top: 0 }); heading.current?.focus({ preventScroll: true }) }, [])

  const { grid } = lesson
  const siblings = WORD_PATHS_LESSONS.filter((item) => item.technique === lesson.technique)
  const next = siblings[lesson.exerciseNumber]
  const explained = response === 'correct' || response === 'revealed'
  // The only accepted words are the fixed prepared words and, once explained,
  // the demonstrated answer. A wrong attempt is never committed to accepted
  // words — it stays an editable trace — so guessing cannot manufacture a
  // later "forced" move. Every submission is judged against the fixed
  // prepared position only.
  const words = explainedAnswer ? [...lesson.prepared, explainedAnswer.path] : lesson.prepared
  const game: WordGame = { grid, words, trace }

  // Guided lessons show the forced word from the start; practice lessons show
  // only the requested clue until the player answers or reveals.
  const highlight = explained && explainedAnswer ? explainedAnswer
    : lesson.guidance === 'guided' ? lesson.answers[0]! : null
  const clue = !explained && clueRequested && lesson.guidance === 'practice' ? lesson.answers[0]!.evidence.clue : null
  const hintPath = highlight ? highlight.path : []
  const hintTarget = highlight ? highlight.evidence.target : clue?.cell

  const editTrace = (next: readonly number[]) => {
    applyTrace(next)
    setMessage('')
    if (response === 'incorrect') { setResponse('idle'); setVerdict(null) }
  }
  const select = (cell: number): readonly number[] => {
    if (explained) return traceRef.current
    // Compute from the synchronous ref, not the render-captured game, so
    // closely spaced pointer moves each see the previous move's trace.
    const current: WordGame = { grid, words, trace: traceRef.current }
    const next = traceCell(current, cell)
    if (next !== current) editTrace(next.trace)
    return next.trace
  }
  const restoreTrace = (path: readonly number[]) => { if (!explained) editTrace([...path]) }
  const submit = () => {
    if (explained) return
    // Judge the synchronous trace: a drag can release in the same task as its
    // last move, before any render commits.
    const submitted = traceRef.current
    // Validate with the production rules against the fixed prepared words.
    const result = submitWord({ grid, words: lesson.prepared, trace: submitted })
    if (!result.accepted) { setMessage(result.message); return }
    const outcome = evaluateWordLessonMove(grid, lesson.prepared, submitted)
    setVerdict(outcome)
    if (outcome.kind === 'correct') {
      setResponse('correct')
      setExplainedAnswer(outcome.answer)
      applyTrace([])
      setMessage('')
      // Save from a fresh read: never merge stale captured completions back in.
      const before = readWordLessons()
      const saved = completeWordLesson(lesson.id)
      // Show exactly what is stored; a failed write is tracked separately.
      setCompleted(readWordLessons())
      setUnsaved(!saved)
      setNewAchievement(saved && finishesTechnique(siblings, before, lesson.id))
      return
    }
    // Not forced: commit nothing; the attempt stays as an editable trace.
    setResponse('incorrect')
    setMessage('')
  }
  const clear = () => {
    if (explained) return
    applyTrace([])
    setResponse('idle')
    setVerdict(null)
    setMessage('Selection cleared.')
  }
  const reveal = () => {
    if (explained) return
    // Reset any temporary attempt first, so the demonstrated path is shown
    // on the board and in its word slot without a conflicting wrong word.
    applyTrace([])
    setResponse('revealed')
    setExplainedAnswer(lesson.answers[0]!)
    setVerdict(null)
    setMessage('')
  }
  const retry = () => {
    applyTrace([])
    setResponse('idle')
    setVerdict(null)
    setExplainedAnswer(null)
    setClueRequested(false)
    setUnsaved(false)
    setNewAchievement(false)
    setMessage('')
    window.scrollTo({ top: 0 })
    heading.current?.focus({ preventScroll: true })
  }
  const requestClue = () => { if (!explained && lesson.guidance === 'practice') setClueRequested(true) }
  const undoTrace = () => { if (!explained && traceRef.current.length > 0) clear() }

  const traced = trace.map((cell) => grid.letters[cell]).join('')
  const feedback = response === 'correct'
    ? unsaved
      ? 'Lesson complete. This browser could not save your completion; it is shown here until you leave or retry this exercise.'
      : 'Lesson complete. Saved in this browser.'
    : response === 'revealed' ? 'Example shown. Try again to practise.'
    : response === 'incorrect' && verdict ? incorrectText(verdict)
    : message
  const location = (cell: number) => wordCellName(grid, cell)

  return <section className="lesson-page word-lesson">
    <header className="lesson-heading"><p className="eyebrow">Word Paths · Exercise {lesson.exerciseNumber} of {siblings.length} · {lesson.guidance === 'guided' ? 'Guided' : 'Practice'}{(completed.includes(lesson.id) || unsaved) && ' · Completed'}</p>
      <Link className="lesson-back" to="/learn/word-paths">← All techniques</Link><h1 className="page-title" ref={heading} tabIndex={-1}>{technique.title}</h1></header>
    <nav className="lesson-siblings" aria-label={`${technique.title} exercises`}>{siblings.map((item) => <Link key={item.id} className="tool-button" to={`/learn/word-paths/${item.id}`} aria-current={item.id === lesson.id ? 'page' : undefined}>Exercise {item.exerciseNumber}</Link>)}</nav>
    <p className="word-lesson-mobile-prompt" aria-hidden="true">{lesson.prompt}</p>
    <div className="lesson-workspace"><div className="lesson-board"><div className="word-workspace">
      <div className="word-play-area">
        <WordPathsBoard game={game} locked={explained} instructionsId={instructionsId} onSelect={select}
          onRestoreTrace={restoreTrace} onSubmit={submit} onUndo={undoTrace} onRedo={() => {}} onRequestHint={requestClue}
          hintPath={hintPath} hintTarget={hintTarget} hintId={(highlight || clue?.cell !== undefined) ? hintId : undefined} />
        <div className="word-selection">
          <output aria-live="polite" aria-label="Selected word">{traced || (explained ? 'Example shown' : 'Select letters')}</output>
          <div className="word-actions">
            <button type="button" className="tool-button" disabled={explained || !trace.length} onClick={clear} aria-label="Clear selection">Clear</button>
            <button type="button" className="tool-button primary" disabled={explained || !trace.length} onClick={submit} aria-label="Submit word">Submit</button>
          </div>
        </div>
      </div>
      <ol className="word-slots" aria-label="Words to find" style={{ '--word-slot-columns': grid.wordLengths.length } as CSSProperties}>
        {[...grid.wordLengths].sort((a, b) => a - b).map((length) => {
          const prepared = lesson.prepared.find((path) => path.length === length)
          const demonstrated = explainedAnswer && explainedAnswer.path.length === length ? explainedAnswer.path : undefined
          const path = prepared ?? demonstrated
          const word = path ? spellPath(grid, path) : null
          return <li key={length} data-length={path ? length : undefined} className={path ? 'filled' : ''}>
            <span>{length} letters{prepared ? ' · prepared' : ''}</span>
            <strong>{word ?? '·'.repeat(length)}</strong>
          </li>
        })}
      </ol>
    </div>
    <p id={instructionsId} className="lesson-board-guide">Prepared words stay fixed. Drag adjoining letters and release to submit, or tap letters then Submit. Arrows move, Space selects, Enter submits, Backspace removes a letter, Escape clears the selection.{highlight ? ' Green outline: example. Dashed outlines: supporting cells.' : clue?.cell !== undefined ? ' Green outline: clue cell.' : ''}</p>
    </div>
    <section className="lesson-task" aria-labelledby="word-lesson-idea">
      <h2 id="word-lesson-idea">The idea</h2><p>{technique.intro}</p>
      {highlight ? <p className="lesson-cue">Follow the highlighted letters to the example starting at {location(highlight.path[0]!)}.</p>
        : clue ? <p className="lesson-cue">{clue.text}</p>
        : <button type="button" className="tool-button" onClick={() => setClueRequested(true)}>Show a clue</button>}
      <fieldset disabled={explained}><legend>{lesson.prompt}</legend>
        <p>Trace a word on the board, then submit it. Submitting checks the word against the prepared position only: it must be forced by the visible letters, lengths, blockers and prepared words. A wrong attempt stays as an editable trace and is never accepted.</p>
        <p>{trace.length === 0 ? 'Select letters to begin.' : `Selected: ${traced}.`}</p></fieldset>
      <div className="lesson-actions">{!explained ? <>
        {response === 'incorrect' && <button type="button" className="tool-button" onClick={retry}>Try again</button>}
        <button type="button" className="tool-button" onClick={reveal}>Show explanation</button>
      </> : <button type="button" className="tool-button" onClick={retry}>Try again</button>}</div>
      <p className="lesson-feedback" role="status" aria-live="polite">{feedback}
        {response === 'correct' && newAchievement && <TechniqueCelebration title={technique.title} />}</p>
      {explained && explainedAnswer && <section className="lesson-explanation" aria-labelledby="word-lesson-why">
        <h2 id="word-lesson-why">Why it works</h2>
        <ol className="trio-lesson-reasons">{explainedAnswer.evidence.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ol>
        {lesson.answers.length > 1 && <p>Any word that every completion needs is accepted here. This board also forces {lesson.answers.filter((answer) => answer.key !== explainedAnswer.key).map((answer) => `“${answer.word}”`).join(' and ')}.</p>}
        {next ? <Link className="tool-button primary" to={`/learn/word-paths/${next.id}`} aria-label="Next exercise">Next exercise →</Link>
          : <Link className="tool-button primary" to="/learn/word-paths">All techniques →</Link>}
      </section>}
    </section></div>
    <p className="lesson-note">Practise one deduction. The board resets when you leave; lesson completion saves separately from daily games.</p>
  </section>
}

function incorrectText(verdict: WordLessonVerdict): string {
  if (verdict.kind === 'not-forced') {
    return verdict.inSomeCover
      ? `“${verdict.word}” fits the rules, but not every completion of the prepared position uses it — a different ${verdict.length}-letter word can finish the board. Edit the trace or try again, and look for a word that every completion needs.`
      : `“${verdict.word}” fits the rules, but no completion of the prepared position uses it. Edit the trace or try again, and look for a word that every completion needs.`
  }
  if (verdict.kind === 'unexplainable') return `“${verdict.word}” is forced in this position, but its proof is too complex for this lesson. Try again and look for the deduction this lesson teaches.`
  if (verdict.kind === 'dead-end') return 'No completion exists from this position. Try again from the prepared position.'
  if (verdict.kind === 'limit') return 'The check reached its search limit, so this attempt is not counted. Try again.'
  return ''
}
