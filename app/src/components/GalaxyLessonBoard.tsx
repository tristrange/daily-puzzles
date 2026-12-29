import { useMemo, type CSSProperties } from 'react'
import {
  editableEdges,
  galaxyCompleteRegions,
  galaxyEdges,
} from '../domain/galaxies'
import type { GalaxyBoard } from '../domain/galaxies'
import { galaxyCoordinate } from '../domain/galaxyHintPresentation'
import './Galaxy.css'
import './GalaxyLesson.css'

/**
 * An interactive Galaxies board for Learn exercises. Reuses the exact
 * production visual primitives from GalaxyStage/Galaxy.css — the same
 * `.galaxy-board`, `.galaxy-edge`, `.galaxy-centre` and `.galaxy-complete`
 * classes and CSS custom properties — so the teaching board is visually
 * identical to the live game.
 *
 * Unlike the live GalaxyStage, this board has no gestures, no pin/mirror,
 * no notes, no undo, no timer and no persistence. The learner taps or
 * keyboard-activates an edge to toggle a wall, then checks the answer.
 * Walls already drawn from `initialWalls` are locked; only the learner's
 * own additions can be toggled.
 */

export type GalaxyLessonBoardProps = {
  readonly board: GalaxyBoard
  /** Walls locked in place (pre-drawn by the exercise). */
  readonly initialWalls: ReadonlySet<string>
  /** Walls the learner has drawn during this attempt. */
  readonly drawnWalls: ReadonlySet<string>
  /** Called when the learner taps an editable edge. */
  readonly onToggleEdge: (edge: string) => void
  /** Cells to highlight (guided exercises). */
  readonly highlightCells?: readonly number[]
  /** Edges to highlight (guided target). */
  readonly highlightEdges?: readonly string[]
  /** Centres to highlight (guided exercises). */
  readonly highlightCentres?: readonly number[]
  /** Whether the board is locked (after a correct answer or reveal). */
  readonly locked?: boolean
  /** Show completed-region shading. */
  readonly showComplete?: boolean
  /** Accessible label prefix for the board group. */
  readonly label: string
}

export function GalaxyLessonBoard({
  board,
  initialWalls,
  drawnWalls,
  onToggleEdge,
  highlightCells = [],
  highlightEdges = [],
  highlightCentres = [],
  locked = false,
  showComplete = false,
  label,
}: GalaxyLessonBoardProps) {
  const size = board.size
  const edges = useMemo(() => galaxyEdges(size), [size])
  const editable = useMemo(() => editableEdges(board), [board])
  const editableIds = useMemo(() => new Set(editable.map(e => e.id)), [editable])

  const walls = useMemo(() => {
    const set = new Set(initialWalls)
    for (const w of drawnWalls) set.add(w)
    return set
  }, [initialWalls, drawnWalls])

  const complete = useMemo(
    () => (showComplete ? galaxyCompleteRegions(board, walls) : []),
    [board, walls, showComplete],
  )

  const highlightCellsSet = useMemo(() => new Set(highlightCells), [highlightCells])
  const highlightEdgesSet = useMemo(() => new Set(highlightEdges), [highlightEdges])
  const highlightCentresSet = useMemo(() => new Set(highlightCentres), [highlightCentres])

  return (
    <div className="galaxy-viewport galaxy-lesson-viewport">
      <div
        className="galaxy-board galaxy-lesson-board"
        data-mode="walls"
        style={{ '--size': size } as CSSProperties}
        role="group"
        aria-label={`${label}. ${walls.size} wall${walls.size === 1 ? '' : 's'} drawn.`}
      >
        {complete.map((cells, region) =>
          cells.map(cell => (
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
        {highlightCellsSet.size > 0 &&
          [...highlightCellsSet].map(cell => (
            <div
              key={`hl-${cell}`}
              className="galaxy-lesson-cell-highlight"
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
        {edges.map(edge => {
          const isWall = walls.has(edge.id)
          const isInitial = initialWalls.has(edge.id)
          const isHighlighted = highlightEdgesSet.has(edge.id)
          const isEditable = editableIds.has(edge.id) && !isInitial && !locked
          const classes = [
            'galaxy-edge',
            edge.vertical ? 'vertical' : 'horizontal',
            isWall ? 'drawn' : '',
            isHighlighted ? 'galaxy-lesson-highlight' : '',
            isInitial ? 'galaxy-lesson-initial' : '',
          ]
            .filter(Boolean)
            .join(' ')

          const edgeLabel = `Boundary between ${galaxyCoordinate(size, edge.a)} and ${galaxyCoordinate(size, edge.b)}${isWall ? ', wall drawn' : ''}${isInitial ? ', pre-drawn' : ''}`

          if (isEditable) {
            return (
              <button
                key={edge.id}
                type="button"
                data-galaxy-edge={edge.id}
                className={classes}
                style={{ left: `calc(${edge.x} * var(--half))`, top: `calc(${edge.y} * var(--half))` }}
                aria-label={edgeLabel}
                aria-pressed={isWall}
                onClick={() => onToggleEdge(edge.id)}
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
            />
          )
        })}
        {board.centres.map(([x, y], i) => (
          <span
            key={`centre-${i}`}
            className={`galaxy-centre numbered${highlightCentresSet.has(i) ? ' galaxy-lesson-highlight' : ''}`}
            data-centre-number={i + 1}
            aria-hidden="true"
            style={{ left: `calc(${x} * var(--half))`, top: `calc(${y} * var(--half))` }}
          />
        ))}
      </div>
    </div>
  )
}
