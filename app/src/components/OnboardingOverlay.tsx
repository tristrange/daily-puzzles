import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Board, type PuzzleType } from '../domain/board'
import { ONBOARDING_CONTENT, type OnboardingExample } from '../domain/onboardingContent'
import { PUZZLE_TYPE_LABEL } from '../domain/games'
import { regionColours } from '../lib/colours'
import { PUZZLE_LESSON_PATHS } from '../lib/lessonPaths'
import { GameIcon } from './GameArtwork'

type CageCell = {
  readonly sum: number
  readonly first: boolean
  readonly top: boolean
  readonly right: boolean
  readonly bottom: boolean
  readonly left: boolean
}

/**
 * A small decorative board for the introduction. Region-coloured only for the
 * marks games, where a real `Board` is the honest way to get the same swatch
 * assignment the player's board uses; the other families get a plain grid of
 * glyphs, with clue gutters, cage outlines, box borders or word lengths where
 * the family has them. Entirely `aria-hidden`: the rules text carries the
 * meaning.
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
  const clued = example.rowClues !== undefined && example.colClues !== undefined
  const cages = useMemo(() => {
    if (!example.cages) return null
    const byCell = new Map<number, CageCell>()
    for (const cage of example.cages) {
      const first = Math.min(...cage.cells)
      for (const cell of cage.cells) {
        const row = Math.floor(cell / example.size), col = cell % example.size
        byCell.set(cell, {
          sum: cage.sum,
          first: cell === first,
          top: row === 0 || !cage.cells.includes(cell - example.size),
          right: col === example.size - 1 || !cage.cells.includes(cell + 1),
          bottom: row === example.size - 1 || !cage.cells.includes(cell + example.size),
          left: col === 0 || !cage.cells.includes(cell - 1),
        })
      }
    }
    return byCell
  }, [example])
  const size = example.size
  return (
    <figure className="onboarding-example">
      <div
        className={`onboarding-example-grid${clued ? ' clued' : ''}${size > 6 ? ' dense' : ''}`}
        style={{ gridTemplateColumns: clued ? `1.1rem repeat(${size}, 1fr)` : `repeat(${size}, 1fr)` }}
        aria-hidden="true"
      >
        {clued && (
          <>
            <span className="onboarding-clue" />
            {example.colClues!.map((clue, col) => <span key={`col-${col}`} className="onboarding-clue">{clue}</span>)}
          </>
        )}
        {example.cells.map((glyph, cell) => {
          const row = Math.floor(cell / size), col = cell % size
          const cage = cages?.get(cell)
          const boxRight = example.boxes === true && size === 9 && col % 3 === 2 && col < size - 1
          const boxBottom = example.boxes === true && size === 9 && row % 3 === 2 && row < size - 1
          return (
            <Fragment key={cell}>
              {clued && col === 0 && <span className="onboarding-clue">{example.rowClues![row]}</span>}
              <span
                className={`onboarding-example-cell${highlighted.has(cell) ? ' highlighted' : ''}${boxRight ? ' box-right' : ''}${boxBottom ? ' box-bottom' : ''}`}
                style={colours && example.regions ? { background: colours[example.regions[cell] ?? 0] } : undefined}
              >
                {cage && (
                  <span
                    className="killer-cage"
                    data-top={cage.top}
                    data-right={cage.right}
                    data-bottom={cage.bottom}
                    data-left={cage.left}
                  />
                )}
                {cage?.first && <span className="killer-sum">{cage.sum}</span>}
                {glyph ?? ''}
              </span>
            </Fragment>
          )
        })}
      </div>
      {example.wordLengths && (
        <div className="onboarding-example-lengths" aria-hidden="true">
          {example.wordLengths.map((length) => <span key={length} className="onboarding-length">{length} letters</span>)}
        </div>
      )}
      <figcaption>
        <span className={`onboarding-example-tag${example.complete ? ' complete' : ''}`}>
          {example.complete ? 'Solved board' : 'Partial board'}
        </span>
        {example.caption}
      </figcaption>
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
 * While it is visible, every background control is inert: the global
 * navigation, the archive back link, the page heading and the stage. Focus
 * moves to the primary action on open and returns to whatever had it before
 * on close; Escape dismisses, matching the hint panels.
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

  useLayoutEffect(() => {
    // Read the focus target before the background goes inert: an element that
    // becomes inert while focused loses focus, so it must be captured first.
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    // Make the whole background inert without a portal: walk up from the panel
    // and inert every ancestor's other children, which covers the shell
    // header and skip link, the archive back link, and the page heading and
    // stage (the last two are also inert via their own props). The layout
    // cleanup below runs before the focus effect's passive cleanup on
    // unmount, so inertness lifts before focus is restored.
    const inerted: HTMLElement[] = []
    let node = panel.current?.parentElement ?? null
    while (node !== null && node !== document.body) {
      const parent = node.parentElement
      if (parent === null) break
      for (const child of parent.children) {
        if (child !== node && child instanceof HTMLElement) {
          child.setAttribute('inert', '')
          inerted.push(child)
        }
      }
      node = parent
    }
    return () => {
      for (const element of inerted) element.removeAttribute('inert')
    }
  }, [])

  useEffect(() => {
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
