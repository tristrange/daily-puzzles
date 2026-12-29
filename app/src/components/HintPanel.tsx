import { useEffect, useRef } from 'react'
import { Link, useInRouterContext, useLocation } from 'react-router-dom'
import type { HintLesson } from '../domain/hintLessons'
import { rememberHint, type HintReturn } from '../lib/hintReturn'
import { cameFromToday } from '../lib/puzzleNavigation'
import { focusHintPanel } from './hintFocus'

function HintLessonLink({ lesson, puzzleId, resume }: { lesson: HintLesson; puzzleId?: string | undefined; resume: HintReturn }) {
  const location = useLocation()
  const returnTo = puzzleId && !location.pathname.startsWith('/archive/')
    ? `/archive/${puzzleId}`
    : `${location.pathname}${location.search}`
  return <p className="hint-lesson">
    <Link className="tool-button" to={lesson.path} state={{ returnTo, fromToday: cameFromToday(location.state) }} onClick={() => rememberHint(resume)}>Practice {lesson.title} <span aria-hidden="true">→</span></Link>
    <span>Return to this hint; your board is saved. Undo and Redo history resets when you leave.</span>
  </p>
}

export function MistakeWarning({ id, onReveal, onDismiss, message = 'Your entries lead to a contradiction. Check your placements and crosses, or try Undo.', supportingReasons }: {
  id: string; onReveal?: (() => void) | undefined; onDismiss: () => void; message?: string; supportingReasons?: readonly string[] | undefined
}) {
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    focusHintPanel(panel.current)
  }, [])
  return <section className="hint-panel" ref={panel} tabIndex={-1} aria-labelledby={`${id}-title`} id={id}
    onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onDismiss() } }}>
    <div className="hint-heading">
      <div><p className="eyebrow">Hint check</p><h2 id={`${id}-title`}>Check your entries</h2></div>
      <button type="button" className="tool-button" onClick={onDismiss} aria-label="Dismiss hint">×</button>
    </div>
    <p>{message}</p>
    {!!supportingReasons?.length && <details className="hint-supporting">
      <summary>Supporting deductions</summary>
      <ol>{supportingReasons.map((reason, i) => <li key={i}>{reason}</li>)}</ol>
    </details>}
    {onReveal && <>
      <button type="button" className="tool-button apply-hint" onClick={onReveal}>Show the mistake</button>
      <span className="hint-undo">Revealing the mistake counts as one hint.</span>
    </>}
  </section>
}

export function HintPanel({ id, location, title, reasons, supportingReasons, effect, onApply, onDismiss, onShowCell, variant = 'logic', lesson, puzzleId, resume }: {
  id: string; location: string; title: string; reasons: readonly string[]; supportingReasons?: readonly string[] | undefined; effect?: string
  onApply?: (() => void) | undefined; onDismiss: () => void; onShowCell: () => void; variant?: 'logic' | 'word'
  lesson?: HintLesson | undefined; puzzleId?: string | undefined; resume?: HintReturn | undefined
}) {
  const panel = useRef<HTMLElement>(null)
  const inRouter = useInRouterContext()
  useEffect(() => {
    focusHintPanel(panel.current)
  }, [reasons])
  return <section className="hint-panel" ref={panel} tabIndex={-1} aria-labelledby={`${id}-title`} id={id}
    onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); onDismiss() } }}>
    <div className="hint-heading">
      <div><p className="eyebrow">{variant === 'word' ? 'Word hint' : 'Explained hint'} · <button type="button" className="hint-location" onClick={onShowCell}
        aria-label={`Show hint target at ${location}`}>{location}</button></p>
        <h2 id={`${id}-title`}>{title}</h2></div>
      <button type="button" className="tool-button" onClick={onDismiss} aria-label="Dismiss hint">×</button>
    </div>
    <p className="hint-key">{variant === 'word' ? 'Solid: start · Dashed: continuation · Bottom badges: hint order' : 'Target: solid outline · Support: dashed'}</p>
    <ol>{reasons.map((reason, i) => <li key={i}>{reason}</li>)}</ol>
    {!!supportingReasons?.length && <details className="hint-supporting">
      <summary>Supporting deductions</summary>
      <ol>{supportingReasons.map((reason, i) => <li key={i}>{reason}</li>)}</ol>
    </details>}
    {effect && <p className="hint-effect">{effect}</p>}
    {onApply && <button type="button" className="tool-button apply-hint" onClick={onApply}>{variant === 'word' ? 'Reveal next letter' : 'Apply move'}</button>}
    <span className="hint-undo">{variant === 'word' ? 'Each revealed letter counts as a hint.' : 'Undo is available until solved.'}</span>
    {lesson && resume && inRouter && <HintLessonLink lesson={lesson} puzzleId={puzzleId} resume={resume} />}
  </section>
}
