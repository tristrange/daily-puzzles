import { useEffect, useId, useRef, type ReactNode, type RefObject } from 'react'
import './WalkthroughShell.css'

/**
 * Shared chrome for the interactive first-run walkthroughs (Train Tracks and
 * Tents): the step header with a programmatically focusable title, the
 * Back/dots/Next navigation, and the final-step tools reference. The board,
 * step data and rehearsal logic stay with each family component; this shell
 * only owns what is identical between them.
 *
 * Focus behaviour mirrors the Galaxies walkthrough (which keeps its own
 * implementation): navigating steps moves focus to the step heading
 * (tabIndex=-1), so the onboarding dialog's focus trap wraps Shift+Tab from
 * the heading back into the dialog, and a rehearsal handler can move focus to
 * the heading before its button unmounts.
 */

export type WalkthroughShellProps = {
  /** Family root class, e.g. "tracks-walkthrough"; the shell adds "walkthrough". */
  readonly className: string
  readonly steps: readonly { readonly id: string; readonly title: string }[]
  readonly stepIndex: number
  readonly onGoTo: (index: number) => void
  /** Called when the learner finishes; absent on the rules page (restart instead). */
  readonly onDone?: (() => void) | undefined
  readonly doneLabel?: string
  readonly showNavigation?: boolean
  /** Parent-owned ref to the step heading, for focus moves around rehearsals. */
  readonly headingRef: RefObject<HTMLHeadingElement | null>
  /** Board, body text and rehearsal prompts for the current step. */
  readonly children: ReactNode
  /** Reference block rendered on the final step only. */
  readonly tools?: ReactNode | undefined
}

export function WalkthroughShell({
  className,
  steps,
  stepIndex,
  onGoTo,
  onDone,
  doneLabel = 'Start playing',
  showNavigation = true,
  headingRef,
  children,
  tools,
}: WalkthroughShellProps) {
  const headingId = useId()
  const navigated = useRef(false)

  useEffect(() => {
    if (!navigated.current) return
    headingRef.current?.focus({ preventScroll: true })
    headingRef.current?.parentElement?.scrollIntoView?.({ block: 'start' })
  }, [stepIndex, headingRef])

  const step = steps[stepIndex]!
  const isFirst = stepIndex === 0
  const isLast = stepIndex === steps.length - 1

  const goTo = (index: number) => {
    navigated.current = true
    onGoTo(index)
  }

  return (
    <div className={`walkthrough ${className}`}>
      <div className="walkthrough-header">
        <p className="walkthrough-progress" aria-live="polite">
          Step {stepIndex + 1} of {steps.length}
        </p>
        <h3 id={headingId} ref={headingRef} tabIndex={-1} className="walkthrough-title">
          {step.title}
        </h3>
      </div>

      {children}

      {isLast && tools}

      {showNavigation && (
        <div className="walkthrough-nav">
          <button
            type="button"
            className="tool-button"
            onClick={() => goTo(stepIndex - 1)}
            disabled={isFirst}
            aria-label="Previous step"
          >
            Back
          </button>
          <div className="walkthrough-dots" aria-hidden="true">
            {steps.map((s, i) => (
              <span
                key={s.id}
                className={`walkthrough-dot${i === stepIndex ? ' current' : ''}${i < stepIndex ? ' done' : ''}`}
              />
            ))}
          </div>
          {isLast ? (
            <button
              type="button"
              className="tool-button primary"
              onClick={onDone ?? (() => goTo(0))}
            >
              {onDone ? doneLabel : 'Restart walkthrough'}
            </button>
          ) : (
            <button
              type="button"
              className="tool-button primary"
              onClick={() => goTo(stepIndex + 1)}
              aria-label="Next step"
            >
              Next
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** The optional tools reference shown on a walkthrough's final step. */
export function WalkthroughTools({
  heading,
  items,
  note,
}: {
  readonly heading: string
  readonly items: readonly { readonly name: string; readonly description: string }[]
  readonly note: string
}) {
  return (
    <div className="walkthrough-tools" aria-label={heading}>
      <h4 className="walkthrough-tools-heading">{heading}</h4>
      <ul className="walkthrough-tools-list">
        {items.map((tool) => (
          <li key={tool.name}>
            <strong>{tool.name}</strong> — {tool.description}
          </li>
        ))}
      </ul>
      <p className="walkthrough-tools-note">{note}</p>
    </div>
  )
}
