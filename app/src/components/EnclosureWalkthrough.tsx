import { useMemo, useRef, useState } from 'react'
import { evaluate, isPortalHop, toggleWall } from '../domain/enclosure'
import {
  ENCLOSURE_WALKTHROUGH_STEPS,
  ENCLOSURE_WALKTHROUGH_TOOLS,
  enclosureWalkthroughGrid,
  enclosureWalkthroughInitial,
  enclosureWalkthroughRehearsalComplete,
} from '../domain/enclosureWalkthrough'
import { WalkthroughShell, WalkthroughTools } from './WalkthroughShell'
import './Enclosure.css'
import './EnclosureWalkthrough.css'

/**
 * The interactive Horse Enclosure first-run walkthrough. Steps through two
 * compact certified practice boards — a classic 4×4 and a weighted 5×5 with
 * cherries, a bee and a portal — from the starting position to valid,
 * engine-scored enclosures (see domain/enclosureWalkthrough.ts and its tests).
 *
 * The board reuses the exact production visual primitives from Enclosure.css —
 * the same `.enclosure-board`, `.enclosure-row`, `.enclosure-cell` classes,
 * the same data-terrain/data-wall/data-reachable/data-tile/data-portal/
 * data-escape-* attributes, the same horse, water, tile, portal, wall and
 * escape marks, and the same score/breakdown/status lines — so the teaching
 * board is visually identical to the live game. It is deliberately not the
 * live `EnclosureBoard`/`EnclosureStage`: no persistence, no timer, no
 * leaderboard, no ranked attempts. Practice cells carry `data-wt-cell` rather
 * than the live board's `data-cell`, so test and assistive selectors for the
 * real board never collide with the practice board.
 *
 * Every reachable tint, score, breakdown and escape route comes from the real
 * engine: `evaluate` recomputes on every wall change, `escapeWitness` routes
 * are certified in the domain tests, and rehearsals place walls through the
 * real `toggleWall` (budget, water, horse and portal protections included).
 * Rehearsal targets are real buttons, so Enter and Space toggle them exactly
 * like the live board's cells. All state is in-memory; nothing here writes
 * game progress, stats, ranked attempts or scores.
 */

export type EnclosureWalkthroughProps = {
  /** Called when the learner finishes or dismisses the walkthrough. */
  readonly onDone?: (() => void) | undefined
  /** Label for the final/dismiss button. Defaults to "Start playing". */
  readonly doneLabel?: string | undefined
  /** When false, hides the Back/Next navigation (e.g. embedded in rules). */
  readonly showNavigation?: boolean | undefined
}

const steps = ENCLOSURE_WALKTHROUGH_STEPS

/** Stable empty portal list for classic boards (avoids a new array per render). */
const NO_PORTAL: readonly number[] = []

/** The horse mark, identical to the live board's artwork. */
function HorseMark() {
  return (
    <svg className="enclosure-horse" viewBox="0 0 64 64" fill="currentColor" aria-hidden="true">
      <path d="M15 24C20 21 29 22 34 23C34 18 37 13 41 11L42 8L46 12L48 10L49 14C51 17 56 18 59 21Q61 23 59 26L55 27L48 23C47 27 45 31 43 34L41 47L43 53H37L36 43L35 39C29 41 22 39 19 38L15 44L17 50L20 53H13L10 43L12 35C9 31 9 27 15 24Z" />
      <path d="M13 25C5 20 5 28 5 34Q5 40 1 43C9 41 11 34 10 29Q11 27 14 29ZM17 36L23 38L21 44L26 51V53H21L16 45ZM32 36L38 37L34 48L37 53H32L29 45Z" />
      <circle cx="49" cy="18" r="1.25" fill="var(--surface)" />
    </svg>
  )
}

export function EnclosureWalkthrough({ onDone, doneLabel = 'Start playing', showNavigation = true }: EnclosureWalkthroughProps) {
  const [stepIndex, setStepIndex] = useState(0)
  /** Step indices whose rehearsal the learner has completed. */
  const [rehearsed, setRehearsed] = useState<ReadonlySet<number>>(new Set())
  const [confirmed, setConfirmed] = useState(false)
  /** The live practice walls; opens on the step's initial state. */
  const [walls, setWalls] = useState<readonly number[]>(() => enclosureWalkthroughInitial(steps[0]!))
  const wallsRef = useRef(walls)
  /** Real rule feedback (budget exhausted), shown like the live stage. */
  const [message, setMessage] = useState('')
  const headingRef = useRef<HTMLHeadingElement>(null)

  const step = steps[stepIndex]!
  const grid = enclosureWalkthroughGrid(step)
  const rehearse = step.rehearse
  const rehearseDone = rehearsed.has(stepIndex)
  const active = rehearse !== undefined && !rehearseDone

  // The real engine, recomputed on every wall change.
  const result = useMemo(() => evaluate(grid, walls), [grid, walls])
  const mechanics = grid.mechanics
  const hasMechanics = mechanics !== null && (mechanics.tiles.length > 0 || mechanics.portal.length > 0)
  const tileMap = useMemo(() => new Map(mechanics?.tiles.map(([cell, delta]) => [cell, delta]) ?? []), [mechanics])
  const portal = mechanics?.portal ?? NO_PORTAL
  const portalIndex = useMemo(() => new Map(portal.map((cell, i) => [cell, i])), [portal])
  const escapePath = step.escapePath ?? null
  const escapeStep = useMemo(() => new Map((escapePath ?? []).map((cell, index) => [cell, index])), [escapePath])
  const escapeExit = escapePath && escapePath.length > 0 ? escapePath[escapePath.length - 1]! : null
  const escapePortalHop = useMemo(() => {
    const hop = new Set<number>()
    if (escapePath) {
      for (let i = 1; i < escapePath.length; i++) {
        const a = escapePath[i - 1]!, b = escapePath[i]!
        if (isPortalHop(grid, a, b)) { hop.add(a); hop.add(b) }
      }
    }
    return hop
  }, [escapePath, grid])

  const highlight = useMemo(() => new Set(step.highlightCells ?? []), [step.highlightCells])
  const support = useMemo(() => new Set(step.supportCells ?? []), [step.supportCells])

  const completeRehearsal = () => {
    // Move focus before the rehearsal buttons unmount, so keyboard navigation
    // and Escape remain inside the dialog.
    headingRef.current?.focus({ preventScroll: true })
    wallsRef.current = [...step.walls]
    setWalls([...step.walls])
    setRehearsed((prev) => new Set(prev).add(stepIndex))
    setConfirmed(true)
    setMessage('')
  }

  const applyWalls = (next: readonly number[]) => {
    if (active && enclosureWalkthroughRehearsalComplete(step, next)) {
      completeRehearsal()
      return
    }
    wallsRef.current = next
    setWalls(next)
  }

  const goTo = (index: number) => {
    const next = steps[index]!
    setStepIndex(index)
    const initial = enclosureWalkthroughInitial(next)
    wallsRef.current = initial
    setWalls(initial)
    setConfirmed(false)
    setMessage('')
    // The destination reopens at its initial state, so drop its rehearsal
    // completion (and every later step's): the learner must be able to redo
    // it. Only strictly earlier completed steps stay marked.
    setRehearsed((prev) => new Set([...prev].filter((i) => i < index)))
  }

  /** One wall toggle through the real `toggleWall` rule. */
  const toggle = (cell: number) => {
    if (!active) return
    const next = toggleWall({ grid, walls: wallsRef.current }, cell)
    if (next.walls === wallsRef.current) {
      setMessage('No walls remaining. Remove a wall before placing another.')
      return
    }
    setMessage('')
    applyWalls(next.walls)
  }

  const renderCell = (cell: number) => {
    const row = Math.floor(cell / grid.size), col = cell % grid.size
    const terrain = cell === grid.horse ? 'horse' : grid.water.includes(cell) ? 'water' : 'grass'
    const wall = walls.includes(cell)
    const isReachable = result.reachable.includes(cell)
    const tileDelta = tileMap.get(cell)
    const portalIdx = portalIndex.get(cell)
    const isPortal = portalIdx !== undefined
    const escapeIndex = escapeStep.get(cell)
    const onEscapePath = escapeIndex !== undefined
    const isEscapeExit = cell === escapeExit
    const isEscapePortal = escapePortalHop.has(cell)
    const isTarget = active && rehearse!.cells.includes(cell)

    const parts = [terrain]
    if (tileDelta !== undefined) {
      parts.push(`${tileDelta > 0 ? 'cherry' : 'bee'} tile ${tileDelta > 0 ? '+' : ''}${tileDelta}`)
      parts.push(isReachable ? 'reachable' : wall ? 'walled off' : 'unreachable')
    }
    if (isPortal) parts.push(`portal ${portalIdx === 0 ? 'A' : 'B'}, protected, connects to ${portalIdx === 0 ? 'B' : 'A'}`)
    if (wall) parts.push('wall')
    if (isReachable && tileDelta === undefined) parts.push(`reachable${!result.escaped ? ', enclosed' : ''}`)
    if (onEscapePath) parts.push(isEscapeExit ? 'escape route exit' : `escape route step ${escapeIndex! + 1}`)
    if (isEscapePortal) parts.push('portal crossing on escape route')
    const description = parts.join(', ')

    const classes = ['enclosure-cell']
    if (highlight.has(cell)) classes.push('walkthrough-highlight')
    if (support.has(cell)) classes.push('walkthrough-support')
    if (isTarget) classes.push('walkthrough-rehearse')

    const content = (
      <>
        {terrain === 'horse' && <HorseMark />}
        {terrain === 'water' && <span className="enclosure-water-mark" aria-hidden="true">≈</span>}
        {tileDelta !== undefined && (
          <span className={`enclosure-tile-mark ${tileDelta > 0 ? 'enclosure-tile-bonus' : 'enclosure-tile-penalty'}`} aria-hidden="true">
            {tileDelta > 0 ? '+' : ''}{tileDelta}
          </span>
        )}
        {isPortal && (
          <span className={`enclosure-portal-mark enclosure-portal-${portalIdx === 0 ? 'a' : 'b'}`} aria-hidden="true">
            {portalIdx === 0 ? 'A' : 'B'}
          </span>
        )}
        {wall && <span className="enclosure-wall-mark" aria-hidden="true" />}
        {onEscapePath && <span className="enclosure-escape-mark" aria-hidden="true">{isEscapeExit ? '▸' : String(escapeIndex! + 1)}</span>}
      </>
    )

    const dataProps = {
      'data-wt-cell': cell,
      'data-terrain': terrain,
      'data-wall': wall,
      'data-reachable': isReachable,
      'data-tile': tileDelta !== undefined ? (tileDelta > 0 ? 'bonus' : 'penalty') : undefined,
      'data-tile-reachable': tileDelta !== undefined ? (isReachable ? 'true' : 'false') : undefined,
      'data-portal': isPortal ? (portalIdx === 0 ? 'a' : 'b') : undefined,
      'data-escape-step': onEscapePath ? escapeIndex : undefined,
      'data-escape-exit': isEscapeExit ? 'true' : undefined,
      'data-escape-portal': isEscapePortal ? 'true' : undefined,
    } as const

    if (isTarget) {
      const action = wall ? 'remove the wall at' : 'place a wall at'
      return (
        <button
          key={cell}
          type="button"
          {...dataProps}
          className={classes.join(' ')}
          aria-label={`${action} row ${row + 1}, column ${col + 1} (${description})`}
          onClick={() => toggle(cell)}
        >
          {content}
        </button>
      )
    }
    return (
      <span key={cell} {...dataProps} className={classes.join(' ')} aria-hidden="true">
        {content}
      </span>
    )
  }

  // Score breakdown for weighted boards, mirroring the live stage.
  const shownReachable = new Set(result.reachable)
  const areaPoints = result.reachable.length
  const bonusPoints = (mechanics?.tiles ?? []).filter(([cell, delta]) => delta > 0 && shownReachable.has(cell)).reduce((sum, [, delta]) => sum + delta, 0)
  const penaltyPoints = (mechanics?.tiles ?? []).filter(([cell, delta]) => delta < 0 && shownReachable.has(cell)).reduce((sum, [, delta]) => sum + delta, 0)
  const scoreUnit = hasMechanics ? 'points' : 'cells'
  const wallsLeft = grid.wallBudget - walls.length

  return (
    <WalkthroughShell
      className="enclosure-walkthrough"
      steps={steps}
      stepIndex={stepIndex}
      onGoTo={goTo}
      onDone={onDone}
      doneLabel={doneLabel}
      showNavigation={showNavigation}
      headingRef={headingRef}
      tools={<WalkthroughTools heading="Board tools" items={ENCLOSURE_WALKTHROUGH_TOOLS}
        note="Any valid enclosure can be submitted — the walkthrough plans are certified examples, not mandatory optima." />}
    >
      <div className="enclosure-scores">
        <span>Score: <strong>{result.escaped ? 0 : result.score}</strong></span>
        <span aria-label={`${walls.length} of ${grid.wallBudget} walls used; ${wallsLeft} remaining`}>
          Walls left: <strong>{wallsLeft}<small>/{grid.wallBudget}</small></strong>
        </span>
      </div>
      {hasMechanics && (
        <div className="enclosure-breakdown" aria-label="Score breakdown">
          {result.escaped ? <span>Close every route to the edge</span> : (
            <>
              <span>Area <strong>{areaPoints}</strong></span>
              {bonusPoints !== 0 && <span>Bonus <strong>+{bonusPoints}</strong></span>}
              {penaltyPoints !== 0 && <span>Penalty <strong>{penaltyPoints}</strong></span>}
            </>
          )}
        </div>
      )}

      <div className="enclosure-board-slot" data-weighted={hasMechanics}>
        <div
          className={`enclosure-board walkthrough-board${step.showEnclosed ? ' walkthrough-solved' : ''}`}
          role="group"
          aria-label={`Practice Horse Enclosure board, step: ${step.title}. ${result.escaped ? 'The horse can escape' : `Enclosed, score ${result.score}`}, ${walls.length} of ${grid.wallBudget} walls placed.`}
          data-enclosed={!result.escaped}
          data-readonly={!active}
        >
          {Array.from({ length: grid.size }, (_, row) => (
            <div className="enclosure-row" key={row}>
              {Array.from({ length: grid.size }, (_, col) => renderCell(row * grid.size + col))}
            </div>
          ))}
        </div>
      </div>

      <p className="enclosure-status" aria-live="polite">
        {result.escaped
          ? `The horse can escape. Reachable area: ${result.reachable.length} cells.`
          : `Enclosed! Score: ${result.score} ${scoreUnit} (area: ${result.reachable.length} cells).`}
      </p>
      {escapePath && result.escaped && (
        <p className="enclosure-status" role="status">
          One possible escape route ({escapePath.length} {escapePath.length === 1 ? 'cell' : 'cells'}), not a solution.
        </p>
      )}
      {message && <p className="enclosure-status" role="status">{message}</p>}

      <p className="walkthrough-body">{step.body}</p>

      {rehearse && !rehearseDone && (
        <p className="walkthrough-rehearse-prompt" role="status">{rehearse.prompt}</p>
      )}
      {rehearse && rehearseDone && confirmed && (
        <p className="walkthrough-rehearse-success" role="status">{rehearse.success}</p>
      )}
    </WalkthroughShell>
  )
}
