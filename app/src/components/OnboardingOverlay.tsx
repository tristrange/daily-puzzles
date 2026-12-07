import { useEffect, useId, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Board, type PuzzleType } from '../domain/board'
import { ONBOARDING_CONTENT, type OnboardingExample } from '../domain/onboardingContent'
import { PUZZLE_TYPE_LABEL } from '../domain/games'
import { regionColours } from '../lib/colours'
import { PUZZLE_LESSON_PATHS } from '../lib/lessonPaths'
import { GameIcon } from './GameArtwork'

/**
 * A small decorative board for the introduction. Region-coloured only for the
 * marks games, where a real `Board` is the honest way to get the same swatch
 * assignment the player's board uses; the other families get a plain grid of
 * glyphs. Entirely `aria-hidden`: the rules text carries the meaning.
 */
function OnboardingExampleView({ example, puzzleType }: { readonly example: OnboardingExample; readonly puzzleType: PuzzleType }) {
  const colours = useMemo(() => {
    if (!example.regions) return null
    const regionCount = Math.max(...example.regions) + 1
    const board = new Board(
      example.size,
      example.regions,
      Array.from({ length: regionCount }, () => (puzzleType === 'star-battle' ? 2 : 1)),
      puzzleType === 'star-battle' ? 'star-battle' : 'queens',
    )
    return regionColours(board)
  }, [example, puzzleType])
  const highlighted = useMemo(() => new Set(example.highlight ?? []), [example.highlight])
  return (
    <figure className="onboarding-example">
      <div className="onboarding-example-grid" style={{ gridTemplateColumns: `repeat(${example.size}, 1fr)` }} aria-hidden="true">
        {example.cells.map((glyph, cell) => (
          <span
            key={cell}
            className={`onboarding-example-cell${highlighted.has(cell) ? ' highlighted' : ''}`}
            style={colours && example.regions ? { background: colours[example.regions[cell] ?? 0] } : undefined}
          >
            {glyph ?? ''}
          </span>
        ))}
      </div>
      <figcaption>{example.caption}</figcaption>
    </figure>
  )
}

/**
 * The first-run introduction shown once per game family when a puzzle of that
 * family is opened. It owns the screen while visible — the play clocks read
 * `PlayClockPausedContext` and stop — and it never touches puzzle state, so
 * dismissing it leaves the board, history, hints and timers exactly as they
 * were.
 *
 * Focus moves to the primary action on open and returns to whatever had it
 * before on close; Escape dismisses, matching the hint panels.
 */
export function OnboardingOverlay({ puzzleType, returnTo, fromToday, onDismiss }: {
  readonly puzzleType: PuzzleType
  /** Canonical `/archive/<id>` path of the loaded puzzle, so the lesson can return to it. */
  readonly returnTo: string
  readonly fromToday: boolean
  readonly onDismiss: () => void
}) {
  const content = ONBOARDING_CONTENT[puzzleType]
  const label = PUZZLE_TYPE_LABEL[puzzleType]
  const lessonPath = PUZZLE_LESSON_PATHS[puzzleType]
  const titleId = useId()
  const panel = useRef<HTMLElement>(null)
  const startButton = useRef<HTMLButtonElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)

  useEffect(() => {
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    startButton.current?.focus({ preventScroll: true })
    return () => { previousFocus.current?.focus({ preventScroll: true }) }
  }, [])

  /** Keep Tab inside the dialog while it is modal. */
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onDismiss()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = panel.current?.querySelectorAll<HTMLElement>('button, a[href], [tabindex]:not([tabindex="-1"])')
    if (!focusable || focusable.length === 0) return
    const first = focusable[0]!, last = focusable[focusable.length - 1]!
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  return (
    <div className="onboarding-backdrop">
      <section
        className="onboarding-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={panel}
        onKeyDown={onKeyDown}
      >
        <p className="eyebrow">First time playing {label}?</p>
        <h2 id={titleId} className="onboarding-title">
          <span className="onboarding-icon" aria-hidden="true"><GameIcon type={puzzleType} /></span>
          {label}
        </h2>
        <p className="onboarding-intro">{content.intro}</p>
        {content.example && <OnboardingExampleView example={content.example} puzzleType={puzzleType} />}
        <h3 className="onboarding-heading">Rules</h3>
        <ul className="onboarding-list">
          {content.rules.map((rule) => <li key={rule}>{rule}</li>)}
        </ul>
        <h3 className="onboarding-heading">Controls</h3>
        <ul className="onboarding-list">
          {content.controls.map((control) => <li key={control}>{control}</li>)}
        </ul>
        <div className="onboarding-actions">
          <button ref={startButton} type="button" className="tool-button primary onboarding-start" onClick={onDismiss}>
            Start playing
          </button>
          {lessonPath && (
            <Link className="tool-button" to={lessonPath} state={{ returnTo, fromToday }} onClick={onDismiss}
              aria-label={`Take the guided ${label} lesson`}>
              Guided lesson <span aria-hidden="true">→</span>
            </Link>
          )}
          <Link
            className="onboarding-rules-link"
            to={{ pathname: '/how-to-play', hash: `#${puzzleType}` }}
            target="_blank"
            rel="noopener"
            aria-label={`Read the full ${label} rules (opens in a new tab)`}
          >
            Full rules <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </section>
    </div>
  )
}
