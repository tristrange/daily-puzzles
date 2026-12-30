import { GameplayToolbar } from './GameplayToolbar'
import { usePublishedSolve } from '../lib/usePublishedSolve'
import { useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import type { Puzzle } from '../domain/puzzle'
import type { WordGrid } from '../domain/wordPaths'
import { createWordGame, clearTrace, traceCell, submitWord, wordBadge, remainingCounts, removeWord, undoWord, resetWordGame, isWordSolved, spellPath, type WordGame } from '../domain/wordGame'
import { usePlayClock } from '../lib/usePlayClock'
import { formatTime } from '../domain/game'
import { clearWordProgress, readWordProgress, storeWordProgress } from '../lib/wordProgress'
import { buildShareText, buildWordSolutionShareText, copyText, puzzleShareLink, type ShareResult } from '../lib/share'
import { SolvedPanel } from './SolvedPanel'
import { WordPathsBoard } from './WordPathsBoard'
import { useMoveHistory } from '../lib/useMoveHistory'
import { checkWordProgress, findWordHint } from '../domain/wordHints'
import { findWordTeachHint, type WordTeachHint } from '../domain/wordTeachHints'
import { HintPanel } from './HintPanel'
import { focusHintPanel } from './hintFocus'

export function WordPathsStage({ puzzle, grid, timeZone, previewBoard }: {
  puzzle: Pick<Puzzle, 'id' | 'puzzleType'>; grid: WordGrid; timeZone: string; previewBoard?: ShareResult['previewBoard']
}) {
  const preview = previewBoard !== undefined
  const [initial] = useState(() => readWordProgress(puzzle.id, grid, preview))
  const [game, setGame] = useState<WordGame>(() => initial?.game ?? createWordGame(grid))
  const current = useRef(game)
  const history = useMoveHistory<WordGame>()
  const [saving, setSaving] = useState(true)
  const [message, setMessage] = useState('')
  const stage = useRef<HTMLDivElement>(null)
  const hintButton = useRef<HTMLButtonElement>(null)
  const hintId = useId()
  const [hint, setHint] = useState<
    | { kind: 'teach'; teach: WordTeachHint }
    | { kind: 'reveal'; path: readonly number[]; revealed: number }
    | null
  >(null)
  const [offerReveal, setOfferReveal] = useState(false)
  const [shownHints, setShownHints] = useState(initial?.hints ?? 0)
  const hintsUsed = useRef(initial?.hints ?? 0)
  const hintReasons = useMemo(() => {
    if (!hint) return []
    if (hint.kind === 'teach') return hint.teach.reasons
    return [
      `This ${hint.path.length}-letter word leaves a way to finish using your accepted words.`,
      'Trace and submit it yourself. Your current selection stays unchanged.',
    ]
  }, [hint])
  const completed = useRef(false)
  const clearSavedProgress = () => clearWordProgress(puzzle.id, preview, grid.vocabularyVersion)
  const { save, saved, retry, streak } = usePublishedSolve(timeZone, { clearProgress: clearSavedProgress })
  const firstSolve = saved?.firstSolve ?? null
  const [copied, setCopied] = useState<'idle' | 'result' | 'solution' | 'failed'>('idle')
  const [shareText, setShareText] = useState<string | null>(null)
  const instructionsId = useId()
  const solved = isWordSolved(game)
  const multiset = grid.vocabularyVersion === 4

  const { time, settle, stop, restartAttempt } = usePlayClock(initial ?? { elapsedMs: 0 }, time => {
    setSaving(storeWordProgress(puzzle.id, current.current, time, preview, hintsUsed.current))
  })
  const elapsed = time.elapsedMs
  const change = (next: WordGame) => {
    current.current = next
    setGame(next)
    setSaving(storeWordProgress(puzzle.id, next, settle(), preview, hintsUsed.current))
  }
  const select = (cell: number): readonly number[] => {
    if (completed.current) return current.current.trace
    const next = traceCell(current.current, cell)
    if (next !== current.current) { change(next); setMessage('') }
    return next.trace
  }
  const restoreTrace = (path: readonly number[]) => {
    if (!completed.current) change({ ...current.current, trace: [...path] })
  }
  const submit = () => {
    if (completed.current) return
    const before = current.current
    const result = submitWord(before)
    setMessage(result.message)
    if (!result.accepted) return
    setHint(null)
    setOfferReveal(false)
    history.remember(clearTrace(before))
    if (!isWordSolved(result.game)) {
      change(result.game)
      return
    }
    current.current = result.game
    setGame(result.game)
    const stoppedTime = stop()
    completed.current = true
    if (preview) clearSavedProgress()
    else {
      void save({ id: puzzle.id, puzzleType: puzzle.puzzleType, size: grid.width,
        ...stoppedTime, hints: hintsUsed.current, solvedAt: Date.now() }).then((persisted) => {
        if (!persisted) {
          setSaving(storeWordProgress(puzzle.id, before, stoppedTime, preview, hintsUsed.current))
        }
      })
    }
    setMessage(`Solved in ${formatTime(stoppedTime.elapsedMs)}!`)
  }
  const undo = () => {
    if (completed.current) return
    const previous = history.undo(current.current, undoWord(current.current))
    if (!previous) return
    setHint(null)
    setOfferReveal(false)
    change(previous)
    setMessage('Undid the last move.')
  }
  const redo = () => {
    if (completed.current) return
    const next = history.redo(current.current)
    if (!next) return
    setHint(null)
    setOfferReveal(false)
    change(next)
    setMessage('Redid the last move.')
  }
  const remove = (path: readonly number[]) => {
    if (completed.current) return
    const before = current.current
    if (!before.words.includes(path)) return
    history.remember(before)
    setHint(null)
    setOfferReveal(false)
    change(removeWord(before, path))
    setMessage(`Removed ${spellPath(grid, path)}. Undo brings it back.`)
    stage.current?.querySelector<HTMLButtonElement>(`[data-cell="${path[0]}"]`)?.focus({ preventScroll: true })
  }
  const reset = () => {
    if (completed.current) return
    setHint(null)
    setOfferReveal(false)
    history.remember(current.current)
    restartAttempt()
    change(resetWordGame(current.current))
    setMessage('Board cleared. Undo brings it back; total time and hints are kept.')
  }
  const countHint = () => {
    hintsUsed.current += 1; setShownHints(hintsUsed.current)
    setSaving(storeWordProgress(puzzle.id, current.current, settle(), preview, hintsUsed.current))
  }
  const requestHint = () => {
    if (completed.current) return
    if (hint) {
      focusHintPanel(stage.current?.querySelector<HTMLElement>('.hint-panel') ?? null)
      return
    }
    setOfferReveal(false)
    const teach = findWordTeachHint(current.current)
    if (teach.kind === 'hint') {
      setHint({ kind: 'teach', teach: teach.hint })
      setMessage('Explained hint: trace the highlighted word and submit it yourself.')
      countHint()
      return
    }
    if (teach.kind === 'dead-end') {
      setMessage(teach.reasons.join(' '))
      return
    }
    if (teach.kind === 'limit') {
      setMessage('The hint search reached its limit. No conclusion has been proved; keep exploring.')
      return
    }
    if (multiset) {
      setMessage('No explained hint is available for this position. No hint was charged.')
      return
    }
    // Stall: no teachable conclusion. Offer the reveal as a separate, labelled action.
    setOfferReveal(true)
    setMessage('No explained hint is available for this position. You can reveal a word instead — that counts as a hint and does not explain the reasoning.')
  }
  const check = () => {
    const status = checkWordProgress(current.current)
    setMessage(status === 'limit' ? 'Check reached its limit. No conclusion was proved.'
      : status === 'dead-end' ? 'No complete cover remains. Remove a word or use Undo.'
      : 'Your accepted words still allow a complete cover.')
  }
  const requestReveal = () => {
    if (completed.current) return
    setOfferReveal(false)
    const result = findWordHint(current.current)
    if (result.kind === 'hint') {
      setHint({ kind: 'reveal', path: result.path, revealed: 1 })
      setMessage('Word reveal (not an explained hint). Starting letter revealed. Ask for another letter only if you need it.')
      countHint()
    } else setMessage(result.kind === 'dead-end'
      ? (current.current.words.length > 0
        ? 'Your accepted words leave no way to finish. Use Undo or remove a word to try a different path.'
        : 'No complete set of words was found in this board’s vocabulary.')
      : result.kind === 'limit' ? 'The hint search reached its limit. No dead end has been proved; keep exploring.' : '')
  }
  const traceTeachPath = () => {
    if (!hint || hint.kind !== 'teach' || completed.current) return
    const path = hint.teach.path
    const before = current.current
    // Record pre-application state for undo, but only when the trace
    // actually changes — a no-op application must not create history
    // or clear a valid redo stack.
    const traceChanged = before.trace.length !== path.length
      || !before.trace.every((cell, i) => cell === path[i])
    if (traceChanged) history.remember(before)
    change({ ...before, trace: [...path] })
    setHint(null)
    setMessage('Word traced. Review it and press Submit to accept. Undo restores your previous selection.')
  }
  const revealLetter = () => {
    if (!hint || hint.kind !== 'reveal' || completed.current || hint.revealed >= hint.path.length) return
    setHint({ ...hint, revealed: hint.revealed + 1 })
    countHint()
  }
  const dismissHint = () => { setHint(null); setOfferReveal(false); hintButton.current?.focus({ preventScroll: true }) }
  const showHintCell = () => {
    const cell = stage.current?.querySelector<HTMLElement>('[data-hint="target"]')
    cell?.focus({ preventScroll: true })
    cell?.scrollIntoView({ block: 'center' })
  }
  const share = async (variant: 'result' | 'solution') => {
    const result: ShareResult = {
      puzzleId: puzzle.id, puzzleType: 'word-paths', width: grid.width, height: grid.height,
      elapsedMs: firstSolve?.elapsedMs ?? elapsed, hints: firstSolve?.hints ?? hintsUsed.current, streak,
      link: puzzleShareLink(puzzle.id, previewBoard), ...(previewBoard === undefined ? {} : { previewBoard }),
    }
    const text = variant === 'result' ? buildShareText(result) : buildWordSolutionShareText(result, current.current)
    const ok = await copyText(text)
    setCopied(ok ? variant : 'failed')
    setShareText(ok ? null : text)
    setMessage(ok ? 'Share text copied.' : 'Could not reach the clipboard. Copy the text shown below.')
  }
  const traced = game.trace.map((cell) => grid.letters[cell]).join('')

  // V4 keeps one count per open length and one removable entry per accepted path.
  const counts = remainingCounts(game)
  const slots = [...new Set(grid.wordLengths)].sort((a, b) => a - b).flatMap(length => {
    const filled = game.words.filter(word => word.length === length).map(path => ({ length, path }))
    const left = counts.get(length)
    return [...filled, ...(left ? [{ length, path: null }] : [])]
  })

  return (
    <div className="word-game" ref={stage}>
      {!saving && (!solved || retry) && <p className="status error" role="status">Progress can&rsquo;t be saved in this browser. Keep this page open to retain it.</p>}
      <div className="word-workspace">
        <div className="word-play-area">
          <GameplayToolbar time={time} hints={shownHints}
            undo={undo} undoDisabled={solved || (!history.canUndo && game.words.length === 0)} redo={redo} redoDisabled={solved || !history.canRedo}
            reset={reset} resetDisabled={solved || (game.words.length === 0 && game.trace.length === 0)}>
            <button ref={hintButton} type="button" className="tool-button" onClick={requestHint} disabled={solved}
              aria-label="Get a word hint" aria-expanded={hint !== null} aria-controls={hint ? hintId : undefined}>Hint</button>
            {multiset && <button type="button" className="tool-button" onClick={check} disabled={solved}
              aria-label="Check progress">Check</button>}
          </GameplayToolbar>
          <WordPathsBoard game={game} locked={solved} instructionsId={instructionsId} onSelect={select}
            onRestoreTrace={restoreTrace} onSubmit={submit} onUndo={undo} onRedo={redo} onRequestHint={requestHint}
            hintPath={hint ? (hint.kind === 'teach'
              ? hint.teach.path
              : hint.path.slice(0, hint.revealed)) : []}
            hintTarget={hint?.kind === 'teach' ? hint.teach.target : undefined}
            hintId={hint ? hintId : undefined} />
          <div className="word-selection">
            <output aria-live="polite" aria-label="Selected word">{traced || (solved ? 'All letters used' : 'Select letters')}</output>
            <div className="word-actions">
              <button type="button" className="tool-button" disabled={solved || !game.trace.length} onClick={() => { change(clearTrace(current.current)); setMessage('Selection cleared.') }} aria-label="Clear selection">Clear</button>
              <button type="button" className="tool-button primary" disabled={solved || !game.trace.length} onClick={submit} aria-label="Submit word">Submit</button>
            </div>
          </div>
        </div>
        <ol className="word-slots" aria-label="Words to find" style={{ '--word-slot-columns': multiset ? 3 : grid.wordLengths.length } as CSSProperties}>
          {slots.map(({ length, path }) => {
            const word = path ? spellPath(grid, path) : null
            const badge = multiset && path ? `${wordBadge(game, path)} · ` : ''
            return <li key={multiset ? word ?? length : length} data-length={path ? length : undefined} className={path ? `filled${solved ? '' : ' removable'}` : ''}>
              {word && path && !solved
                ? <button className="word-slot-remove" type="button" value={length} onClick={() => remove(path)} aria-label={`Remove ${word}, ${length} letters`}>
                  <span>{badge}{length} letters</span>
                  <span className="word-slot-value"><strong>{word}</strong><span aria-hidden="true">×</span></span>
                </button>
                : <><span>{badge}{length} letters</span><strong>{word ?? (multiset ? `${counts.get(length)} left` : '·'.repeat(length))}</strong></>}
            </li>
          })}
        </ol>
      </div>
      <p className="word-feedback" role="status">{message || '\u00a0'}</p>
      {hint && hint.kind === 'teach' && <HintPanel id={hintId} variant="logic"
        location={`Row ${Math.floor(hint.teach.target / grid.width) + 1}, column ${hint.teach.target % grid.width + 1}`}
        title={hint.teach.path.map((cell) => grid.letters[cell]).join(' ')}
        reasons={hintReasons} onApply={traceTeachPath}
        onDismiss={dismissHint} onShowCell={showHintCell} />}
      {hint && hint.kind === 'reveal' && <HintPanel id={hintId} variant="word"
        location={`Row ${Math.floor(hint.path[0]! / grid.width) + 1}, column ${hint.path[0]! % grid.width + 1}`}
        title={hint.path.map((cell, i) => i < hint.revealed ? grid.letters[cell] : '·').join(' ')}
        reasons={hintReasons} onApply={hint.revealed < hint.path.length ? revealLetter : undefined}
        onDismiss={dismissHint} onShowCell={showHintCell} />}
      {offerReveal && !hint && <div className="hint-panel" role="group" aria-label="Reveal option">
        <p>No explained hint is available for this position.</p>
        <button type="button" className="tool-button" onClick={requestReveal}>Reveal a word instead</button>
        <span className="hint-undo">Revealing counts as a hint and does not explain the reasoning.</span>
        <button type="button" className="tool-button" onClick={dismissHint} aria-label="Dismiss reveal offer">×</button>
      </div>}
      <details className="game-help">
        <summary>How to play and keyboard shortcuts</summary>
        <p className="word-instructions" id={instructionsId}>
          {multiset && 'Move up, down, left or right. '}Drag adjoining letters and release to submit. Or tap letters, then Submit.
          With a keyboard: arrows move, Space selects, Enter submits; Backspace removes a letter and Escape clears selection. H asks for a hint.
        </p>
        <p className="word-note">Use every letter once. {multiset && 'Use each spelling only once. Equal lengths can be filled in any order. '}Tap an accepted word to remove it; Undo brings it back. Only words in this game&rsquo;s English list are accepted.</p>
        {multiset && <p className="word-note">The counts show how many words of each length are left. Match the letter badges to the word list. Hint explains a forced path when possible. Use Check for free to see if you can still cover every letter.</p>}
      </details>
      <SolvedPanel puzzleId={preview ? undefined : puzzle.id} candidate={saved?.candidate ?? null} solved={solved} firstSolve={firstSolve} streak={streak} retrySave={retry} copied={copied} shareText={shareText} onShare={share} />
    </div>
  )
}
