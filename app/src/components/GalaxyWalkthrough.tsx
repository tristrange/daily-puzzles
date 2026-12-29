import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react'
import {
  editableEdges,
  galaxyCompleteRegions,
  galaxyEdges,
} from '../domain/galaxies'
import {
  GALAXY_WALKTHROUGH_BOARD,
  GALAXY_WALKTHROUGH_STEPS,
  GALAXY_WALKTHROUGH_TOOLS,
  type GalaxyWalkthroughStep,
} from '../domain/galaxyWalkthrough'
import './Galaxy.css'
import './GalaxyWalkthrough.css'

/**
 * A read-only Galaxies board that reuses the exact production visual
 * primitives from GalaxyStage/Galaxy.css: the same `.galaxy-board`,
 * `.galaxy-edge`, `.galaxy-centre` and `.galaxy-complete` classes, the same
 * CSS custom properties (`--cell`, `--half`, `--size`), and the same
 * completed-region shading derived from `galaxyCompleteRegions`.
 *
 * The board is deliberately not the live `GalaxyStage`: it has no gestures,
 * no pin/mirror, no notes, no undo, no timer, no persistence and no hint
 * counting. It renders walls and circles from walkthrough step data and
 * optionally lets the learner tap one rehearsed edge. Sharing CSS classes
 * (not a hand-drawn copy) keeps the teaching board visually identical to the
 * real game.
 */

type BoardProps = {
  readonly step: GalaxyWalkthroughStep
  readonly rehearsedWalls: ReadonlySet<string>
  readonly onRehearse: ((edge: string) => void) | undefined
}

function WalkthroughBoard({ step, rehearsedWalls, onRehearse }: BoardProps) {
  const board = GALAXY_WALKTHROUGH_BOARD
  const size = board.size
  const edges = useMemo(() => galaxyEdges(size), [size])
  const editable = useMemo(() => editableEdges(board), [board])
  const editableIds = useMemo(() => new Set(editable.map((e) => e.id)), [editable])

  const walls = useMemo(() => {
    const set = new Set(step.walls)
    for (const w of rehearsedWalls) set.add(w)
    return set
  }, [step.walls, rehearsedWalls])

  const complete = useMemo(
    () => (step.showComplete ? galaxyCompleteRegions(board, walls) : []),
    [board, walls, step.showComplete],
  )

  const highlightCells = useMemo(() => new Set(step.highlightCells ?? []), [step.highlightCells])
  const highlightEdges = useMemo(() => new Set(step.highlightEdges ?? []), [step.highlightEdges])
  const highlightCentres = useMemo(() => new Set(step.highlightCentres ?? []), [step.highlightCentres])

  const rehearseEdge = step.rehearse?.edge
  const rehearseDone = rehearseEdge !== undefined && walls.has(rehearseEdge)

  return (
    <div className="galaxy-viewport galaxy-walkthrough-viewport">
      <div
        className="galaxy-board galaxy-walkthrough-board"
        data-mode="walls"
        style={{ '--size': size } as CSSProperties}
        role="group"
        aria-label={`Practice Galaxies board, step: ${step.title}. ${walls.size} wall${walls.size === 1 ? '' : 's'} drawn.`}
      >
        {complete.map((cells, region) =>
          cells.map((cell) => (
            <div
              key={`complete-${region}-${cell}`}
              className="galaxy-complete"
              data-cell={cell}
              aria-hidden="true"
              style={{
                left: `calc(${cell % size} * var(--cell))`,
                top: `calc(${Math.floor(cell / size)} * var(--cell))`,
                width: 'var(--cell)',
                height: 'var(--cell)',
              }}
            />
          )),
        )}
        {edges.map((edge) => {
          const isWall = walls.has(edge.id)
          const isHighlighted = highlightEdges.has(edge.id)
          const isRehearseTarget = edge.id === rehearseEdge && !rehearseDone
          const isEditable = editableIds.has(edge.id)
          const classes = [
            'galaxy-edge',
            edge.vertical ? 'vertical' : 'horizontal',
            isWall ? 'drawn' : '',
            isHighlighted ? 'walkthrough-highlight' : '',
            isRehearseTarget ? 'walkthrough-rehearse' : '',
          ]
            .filter(Boolean)
            .join(' ')

          if (isRehearseTarget && onRehearse) {
            return (
              <button
                key={edge.id}
                type="button"
                data-galaxy-edge={edge.id}
                className={classes}
                style={{ left: `calc(${edge.x} * var(--half))`, top: `calc(${edge.y} * var(--half))` }}
                aria-label={`Draw wall between row ${Math.floor(edge.a / size) + 1}, column ${edge.a % size + 1} and row ${Math.floor(edge.b / size) + 1}, column ${edge.b % size + 1}`}
                onClick={() => onRehearse(edge.id)}
              />
            )
          }

          return (
            <span
              key={edge.id}
              data-galaxy-edge={edge.id}
              className={classes}
              aria-hidden="true"
              style={{ left: `calc(${edge.x} * var(--half))`, top: `calc(${edge.y} * var(--half))` }}
              data-editable={isEditable ? 'true' : undefined}
            />
          )
        })}
        {highlightCells.size > 0 &&
          [...highlightCells].map((cell) => (
            <div
              key={`hl-${cell}`}
              className="galaxy-walkthrough-cell-highlight"
              data-cell={cell}
              aria-hidden="true"
              style={{
                left: `calc(${cell % size} * var(--cell))`,
                top: `calc(${Math.floor(cell / size)} * var(--cell))`,
                width: 'var(--cell)',
                height: 'var(--cell)',
              }}
            />
          ))}
        {board.centres.map(([x, y], i) => (
          <span
            key={`centre-${i}`}
            className={`galaxy-centre${highlightCentres.has(i) ? ' walkthrough-highlight' : ''}`}
            data-centre-number={i + 1}
            aria-hidden="true"
            style={{ left: `calc(${x} * var(--half))`, top: `calc(${y} * var(--half))` }}
          />
        ))}
      </div>
    </div>
  )
}

export type GalaxyWalkthroughProps = {
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: () => void
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean
}

/**
 * The interactive Galaxies first-run walkthrough. Steps through a small
 * certified practice board from empty to solved, showing only logically
 * forced wall placements verified by the public-clue deduction engine.
 *
 * Shared between the first-run OnboardingOverlay and the How to play page so
 * returning users can replay it without resetting onboarding or leaving a
 * saved attempt.
 */
export function GalaxyWalkthrough({
  onDone,
  doneLabel = 'Start playing',
  showNavigation = true,
}: GalaxyWalkthroughProps) {
  const [stepIndex, setStepIndex] = useState(0)
  const [rehearsedWalls, setRehearsedWalls] = useState<Set<string>>(new Set())
  const [rehearseConfirmed, setRehearseConfirmed] = useState(false)
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const navigated = useRef(false)
  useEffect(() => {
    if (!navigated.current) return
    heading.current?.focus({ preventScroll: true })
    heading.current?.parentElement?.scrollIntoView?.({ block: 'start' })
  }, [stepIndex])

  const step = GALAXY_WALKTHROUGH_STEPS[stepIndex]!
  const isFirst = stepIndex === 0
  const isLast = stepIndex === GALAXY_WALKTHROUGH_STEPS.length - 1

  // The rehearsal edge is part of the step's walls; the learner places it.
  // Until they do, we hide it from the board.
  const effectiveStep = useMemo(() => {
    if (!step.rehearse || rehearsedWalls.has(step.rehearse.edge)) return step
    return { ...step, walls: step.walls.filter((w) => w !== step.rehearse!.edge) }
  }, [step, rehearsedWalls])

  const handleRehearse = (edge: string) => {
    // The rehearsal button becomes a static wall. Move focus before it is
    // removed so keyboard navigation and Escape remain inside the dialog.
    heading.current?.focus({ preventScroll: true })
    setRehearsedWalls((prev) => new Set(prev).add(edge))
    setRehearseConfirmed(true)
  }

  const goTo = (index: number) => {
    navigated.current = true
    setStepIndex(index)
    setRehearseConfirmed(false)
    // Keep rehearsed walls only if we are still on or past the rehearse step.
    const rehearseStepIndex = GALAXY_WALKTHROUGH_STEPS.findIndex((s) => s.rehearse)
    if (index < rehearseStepIndex) setRehearsedWalls(new Set())
  }

  return (
    <div className="galaxy-walkthrough">
      <div className="galaxy-walkthrough-header">
        <p className="galaxy-walkthrough-progress" aria-live="polite">
          Step {stepIndex + 1} of {GALAXY_WALKTHROUGH_STEPS.length}
        </p>
        <h3 id={headingId} ref={heading} tabIndex={-1} className="galaxy-walkthrough-title">
          {step.title}
        </h3>
      </div>

      <WalkthroughBoard
        step={effectiveStep}
        rehearsedWalls={rehearsedWalls}
        onRehearse={step.rehearse && !rehearsedWalls.has(step.rehearse.edge) ? handleRehearse : undefined}
      />

      <p className="galaxy-walkthrough-body">{step.body}</p>

      {step.rehearse && !rehearsedWalls.has(step.rehearse.edge) && (
        <p className="galaxy-walkthrough-rehearse-prompt" role="status">
          {step.rehearse.prompt}
        </p>
      )}
      {step.rehearse && rehearsedWalls.has(step.rehearse.edge) && rehearseConfirmed && (
        <p className="galaxy-walkthrough-rehearse-success" role="status">
          {step.rehearse.success}
        </p>
      )}

      {isLast && (
        <div className="galaxy-walkthrough-tools" aria-label="Board mode tools">
          <h4 className="galaxy-walkthrough-tools-heading">Board modes (optional notes)</h4>
          <ul className="galaxy-walkthrough-tools-list">
            {GALAXY_WALKTHROUGH_TOOLS.map((tool) => (
              <li key={tool.name}>
                <strong>{tool.name}</strong> — {tool.description}
              </li>
            ))}
          </ul>
          <p className="galaxy-walkthrough-tools-note">
            Only Walls solves the puzzle. The others are working notes and are never required.
          </p>
        </div>
      )}

      {showNavigation && (
        <div className="galaxy-walkthrough-nav">
          <button
            type="button"
            className="tool-button"
            onClick={() => goTo(stepIndex - 1)}
            disabled={isFirst}
            aria-label="Previous step"
          >
            Back
          </button>
          <div className="galaxy-walkthrough-dots" aria-hidden="true">
            {GALAXY_WALKTHROUGH_STEPS.map((s, i) => (
              <span
                key={s.id}
                className={`galaxy-walkthrough-dot${i === stepIndex ? ' current' : ''}${i < stepIndex ? ' done' : ''}`}
              />
            ))}
          </div>
          {isLast ? (
            <button type="button" className="tool-button primary" onClick={onDone ?? (() => goTo(0))}>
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
