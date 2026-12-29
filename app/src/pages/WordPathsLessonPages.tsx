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
import { useMoveHistory } from '../lib/useMoveHistory'

export function WordPathsCoursePage() {
  const [completed] = useState(() => readWordLessons())
  return <section className="learn-page">
    <Link to="/learn" className="lesson-back">← All games</Link>
    <h1 className="page-title">Word Paths techniques</h1>
    <p className="status">{completed.length} of {WORD_PATHS_LESSONS.length} completed · Saved in this browser.</p>
    <ol className="lesson-cards">{WORD_PATHS_TECHNIQUES.map((technique, index) => {
      const lessons = WORD_PATHS_LESSONS.filter((lesson) => lesson.technique === technique.id)
      return <li key={technique.id}><p className="eyebrow">Technique {index + 1} · Look ahead</p>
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

type Snapshot = { words: readonly (readonly number[])[]; trace: readonly number[] }

function WordPathsExercise({ lesson, technique }: { lesson: WordLesson; technique: WordLessonTechnique }) {
  const [playerWords, setPlayerWords] = useState<readonly (readonly number[])[]>([])
  const [trace, setTrace] = useState<readonly number[]>([])
  const [response, setResponse] = useState<'idle' | 'incorrect' | 'correct' | 'revealed'>('idle')
  const [verdict, setVerdict] = useState<WordLessonVerdict | null>(null)
  const [message, setMessage] = useState('')
  const [clueRequested, setClueRequested] = useState(false)
  const [explainedAnswer, setExplainedAnswer] = useState<WordLessonAnswer | null>(null)
  const [completed, setCompleted] = useState(() => readWordLessons())
  const [saveFailed, setSaveFailed] = useState(false)
  const [newAchievement, setNewAchievement] = useState(false)
  const history = useMoveHistory<Snapshot>()
  const heading = useRef<HTMLHeadingElement>(null)
  const instructionsId = useId()
  const hintId = useId()
  useEffect(() => { window.scrollTo({ top: 0 }); heading.current?.focus({ preventScroll: true }) }, [])

  const { grid } = lesson
  const siblings = WORD_PATHS_LESSONS.filter((item) => item.technique === lesson.technique)
  const next = siblings[lesson.exerciseNumber]
  const explained = response === 'correct' || response === 'revealed'
  const allWords = [...lesson.prepared, ...playerWords]
  const game: WordGame = { grid, words: allWords, trace }
  const snapshot = (): Snapshot => ({ words: playerWords, trace })

  // Guided lessons show the forced word from the start; practice lessons show
  // only the requested clue until the player answers or reveals.
  const showPattern = lesson.guidance === 'guided' || explained
  const highlight = explained && explainedAnswer ? explainedAnswer
    : lesson.guidance === 'guided' ? lesson.answers[0]! : null
  const clue = !explained && clueRequested && lesson.guidance === 'practice' ? lesson.answers[0]!.evidence.clue : null
  const hintPath = highlight ? highlight.path : []
  const hintTarget = highlight ? highlight.evidence.target : clue?.cell

  const select = (cell: number): readonly number[] => {
    if (explained) return trace
    const next = traceCell(game, cell)
    if (next !== game) { setTrace(next.trace); setMessage('') }
    return next.trace
  }
  const restoreTrace = (path: readonly number[]) => { if (!explained) setTrace([...path]) }
  const submit = () => {
    if (explained) return
    const result = submitWord(game)
    if (!result.accepted) { setMessage(result.message); return }
    const submitted = trace
    const outcome = evaluateWordLessonMove(grid, allWords, submitted)
    // Mirror production: undoing a submitted word restores the pre-submit
    // words with an empty selection.
    history.remember({ words: playerWords, trace: [] })
    setPlayerWords([...playerWords, submitted])
    setTrace([])
    setMessage('')
    setVerdict(outcome)
    if (outcome.kind === 'correct') {
      setResponse('correct')
      setExplainedAnswer(outcome.answer)
      const before = readWordLessons()
      const saved = completeWordLesson(lesson.id)
      setCompleted([...new Set([...completed, ...before, lesson.id])])
      setSaveFailed(!saved)
      setNewAchievement(saved && finishesTechnique(siblings, before, lesson.id))
      return
    }
    setResponse('incorrect')
  }
  const undo = () => {
    if (explained) return
    const previous = history.undo(snapshot())
    if (previous) {
      setPlayerWords(previous.words); setTrace(previous.trace)
      setResponse('idle'); setVerdict(null); setMessage('Undid the last move.')
      return
    }
    if (trace.length > 0) { setTrace([]); setMessage('Selection cleared.'); return }
    if (playerWords.length > 0) {
      setPlayerWords(playerWords.slice(0, -1))
      setResponse('idle'); setVerdict(null); setMessage('Removed the last word. Undo brings it back.')
    }
  }
  const redo = () => {
    if (explained) return
    const nextSnapshot = history.redo(snapshot())
    if (!nextSnapshot) return
    setPlayerWords(nextSnapshot.words); setTrace(nextSnapshot.trace)
    setResponse('idle'); setVerdict(null); setMessage('Redid the last move.')
  }
  const remove = (length: number) => {
    if (explained) return
    const path = playerWords.find((word) => word.length === length)
    if (!path) return
    history.remember(snapshot())
    setPlayerWords(playerWords.filter((word) => word.length !== length))
    setResponse('idle'); setVerdict(null)
    setMessage(`Removed ${spellPath(grid, path)}. Undo brings it back.`)
  }
  const clear = () => { if (!explained) { setTrace([]); setMessage('Selection cleared.') } }
  const reveal = () => {
    if (explained) return
    const answer = lesson.answers[0]!
    const overlap = playerWords.some((path) => path.some((cell) => answer.path.includes(cell)))
    const slotFree = !playerWords.some((path) => path.length === answer.length)
    if (!overlap && slotFree) {
      history.remember(snapshot())
      setPlayerWords([...playerWords, answer.path])
    }
    setTrace([])
    setResponse('revealed')
    setExplainedAnswer(answer)
    setVerdict(null)
    setMessage('')
  }
  const retry = () => {
    history.clear()
    setPlayerWords([]); setTrace([]); setResponse('idle'); setVerdict(null)
    setExplainedAnswer(null); setClueRequested(false); setMessage('')
    window.scrollTo({ top: 0 }); heading.current?.focus({ preventScroll: true })
  }
  const requestClue = () => { if (!explained && lesson.guidance === 'practice') setClueRequested(true) }

  const traced = trace.map((cell) => grid.letters[cell]).join('')
  const feedback = response === 'correct' ? 'Lesson complete.'
    : response === 'revealed' ? 'Example shown. Try again to practise.'
    : response === 'incorrect' && verdict ? incorrectText(verdict)
    : message
  const location = (cell: number) => wordCellName(grid, cell)

  return <section className="lesson-page word-lesson">
    <header className="lesson-heading"><p className="eyebrow">Word Paths · Exercise {lesson.exerciseNumber} of {siblings.length} · {lesson.guidance === 'guided' ? 'Guided' : 'Practice'}{completed.includes(lesson.id) && ' · Completed'}</p>
      <Link className="lesson-back" to="/learn/word-paths">← All techniques</Link><h1 className="page-title" ref={heading} tabIndex={-1}>{technique.title}</h1></header>
    <nav className="lesson-siblings" aria-label={`${technique.title} exercises`}>{siblings.map((item) => <Link key={item.id} className="tool-button" to={`/learn/word-paths/${item.id}`} aria-current={item.id === lesson.id ? 'page' : undefined}>Exercise {item.exerciseNumber}</Link>)}</nav>
    <p className="word-lesson-mobile-prompt" aria-hidden="true">{lesson.prompt}</p>
    <div className="lesson-workspace"><div className="lesson-board"><div className="word-workspace">
      <WordPathsBoard game={game} locked={explained} instructionsId={instructionsId} onSelect={select}
        onRestoreTrace={restoreTrace} onSubmit={submit} onUndo={undo} onRedo={redo} onRequestHint={requestClue}
        hintPath={hintPath} hintTarget={hintTarget} hintId={(highlight || clue?.cell !== undefined) ? hintId : undefined} />
      <div className="word-selection">
        <output aria-live="polite" aria-label="Selected word">{traced || (explained ? 'Example shown' : 'Select letters')}</output>
        <div className="word-actions">
          <button type="button" className="tool-button" disabled={explained || !trace.length} onClick={clear} aria-label="Clear selection">Clear</button>
          <button type="button" className="tool-button primary" disabled={explained || !trace.length} onClick={submit} aria-label="Submit word">Submit</button>
        </div>
      </div>
      <ol className="word-slots" aria-label="Words to find" style={{ '--word-slot-columns': grid.wordLengths.length } as CSSProperties}>
        {[...grid.wordLengths].sort((a, b) => a - b).map((length) => {
          const prepared = lesson.prepared.find((path) => path.length === length)
          const owned = playerWords.find((path) => path.length === length)
          const path = prepared ?? owned
          const word = path ? spellPath(grid, path) : null
          return <li key={length} data-length={path ? length : undefined} className={path ? (owned && !explained ? 'filled removable' : 'filled') : ''}>
            {owned && !explained
              ? <button className="word-slot-remove" type="button" value={length} onClick={() => remove(length)} aria-label={`Remove ${word}, ${length} letters`}>
                <span>{length} letters</span>
                <span className="word-slot-value"><strong>{word}</strong><span aria-hidden="true">×</span></span>
              </button>
              : <><span>{length} letters{prepared ? ' · prepared' : ''}</span><strong>{word ?? '·'.repeat(length)}</strong></>}
          </li>
        })}
      </ol>
      <p id={instructionsId} className="lesson-board-guide">Prepared words stay fixed. Drag adjoining letters and release to submit, or tap letters then Submit. Arrows move, Space selects, Enter submits, Backspace removes a letter, Escape clears the selection.{highlight ? ' Green outline: example. Dashed outlines: supporting cells.' : clue?.cell !== undefined ? ' Green outline: clue cell.' : ''}</p>
    </div></div>
    <section className="lesson-task" aria-labelledby="word-lesson-idea">
      <h2 id="word-lesson-idea">The idea</h2><p>{technique.intro}</p>
      {showPattern && highlight ? <p className="lesson-cue">Follow the highlighted letters to the example starting at {location(highlight.path[0]!)}.</p>
        : clue ? <p className="lesson-cue">{clue.text}</p>
        : <button type="button" className="tool-button" onClick={() => setClueRequested(true)}>Show a clue</button>}
      <fieldset disabled={explained}><legend>{lesson.prompt}</legend>
        <p>Trace a word on the board, then submit it. Submitting checks whether the word is forced by the visible letters, lengths, blockers and prepared words.</p>
        <p>{trace.length === 0 ? 'Select letters to begin.' : `Selected: ${traced}.`}</p></fieldset>
      <div className="lesson-actions">{!explained ? <>
        <button type="button" className="tool-button" disabled={!history.canUndo && !trace.length && !playerWords.length} onClick={undo}>Undo</button>
        <button type="button" className="tool-button" disabled={!history.canRedo} onClick={redo}>Redo</button>
        <button type="button" className="tool-button" onClick={reveal}>Show explanation</button>
      </> : <button type="button" className="tool-button" onClick={retry}>Try again</button>}</div>
      <p className="lesson-feedback" role="status" aria-live="polite">{feedback}
        {response === 'correct' && newAchievement && <TechniqueCelebration title={technique.title} />}</p>
      {saveFailed && <p className="status">This browser could not save your completion. It is shown here until you leave this exercise.</p>}
      {explained && explainedAnswer && <section className="lesson-explanation" aria-labelledby="word-lesson-why">
        <h2 id="word-lesson-why">Why it works</h2>
        <ol className="trio-lesson-reasons">{explainedAnswer.evidence.reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ol>
        {lesson.answers.length > 1 && <p>Any word that every completion needs is accepted here. This board also forces {lesson.answers.filter((answer) => answer.mask !== explainedAnswer.mask).map((answer) => `“${answer.word}”`).join(' and ')}.</p>}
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
      ? `“${verdict.word}” fits the rules, but not every completion uses it — a different ${verdict.length}-letter word can finish the board. Undo and look for a word that every completion needs.`
      : `“${verdict.word}” fits the rules, but no completion uses it. Undo and look for a word that every completion needs.`
  }
  if (verdict.kind === 'unexplainable') return `“${verdict.word}” is forced in this position, but its proof is too complex for this lesson. Undo to the prepared position.`
  if (verdict.kind === 'dead-end') return 'No completion exists from this position. Undo to the prepared position and try again.'
  if (verdict.kind === 'limit') return 'The check reached its search limit, so this attempt is not counted. Undo and try again.'
  return ''
}
