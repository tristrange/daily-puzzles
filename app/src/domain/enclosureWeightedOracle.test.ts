import { describe, expect, it } from 'vitest'
import fixture from '../../../conformance/enclosure-cases/weighted-oracle.json'
import { EnclosureGrid, createEnclosureGame, evaluate, toggleWall } from './enclosure'

// Browser-side assertions for the exhaustive weighted oracle fixture. The
// engine re-derives every entry with an independent oracle in
// engine/tests/test_enclosure_weighted_oracle.py; here the production
// TypeScript evaluator must reproduce the same escaped/reachable/score for
// every legal wall subset, plus the protection, escape and tie semantics.

type Board = (typeof fixture.boards)[number]

const boards: Board[] = fixture.boards

function byName(name: string): Board {
  const board = boards.find(candidate => candidate.name === name)
  if (!board) throw new Error(`missing fixture board ${name}`)
  return board
}

function gridOf(board: Board, withPortal = true) {
  const mechanics = board.mechanics
  return new EnclosureGrid(
    board.size,
    board.water,
    board.horse,
    board.wallBudget,
    board.optimum.score,
    mechanics === null ? null : { ...mechanics, portal: withPortal ? mechanics.portal : [] },
  )
}

describe('weighted enclosure exhaustive oracle fixture', () => {
  it.each(boards)('replays every wall subset for $name', board => {
    const grid = gridOf(board)
    for (const entry of board.entries) {
      expect(evaluate(grid, entry.walls)).toEqual({
        escaped: entry.escaped,
        reachable: entry.reachable,
        score: entry.score,
      })
    }
  })

  it.each(boards)('derives the same optimum and ties from the entries for $name', board => {
    const open = board.entries.filter(entry => !entry.escaped)
    const best = open.length === 0 ? null : Math.max(...open.map(entry => entry.score))
    expect(board.optimum.score).toBe(best)
    const tied = open
      .filter(entry => entry.score === best)
      .map(entry => entry.walls.join(','))
      .sort()
    expect(board.optimum.walls.map(walls => walls.join(',')).sort()).toEqual(tied)
  })

  it.each(boards)('protects the horse, portal endpoints and water for $name', board => {
    const grid = gridOf(board)
    const game = createEnclosureGame(grid)
    const blocked = [board.horse, ...(board.mechanics?.portal ?? []), ...board.water]
    for (const cell of blocked) {
      expect(toggleWall(game, cell)).toBe(game)
      expect(() => evaluate(grid, [cell])).toThrow()
    }
  })

  it('accepts signed, zero and missing optima in the grid constructor', () => {
    const scores = boards.map(board => board.optimum.score)
    expect(scores).toContain(null)
    expect(scores).toContain(0)
    expect(scores.some(score => score !== null && score < 0)).toBe(true)
    expect(scores.some(score => score !== null && score > 0)).toBe(true)
    for (const board of boards) expect(() => gridOf(board)).not.toThrow()
  })

  it('pins tied optima across wall sets and budget sizes', () => {
    expect(byName('signed-negative-tie').optimum.walls).toHaveLength(2)
    expect(byName('three-way-signed-tie').optimum.walls).toHaveLength(3)
    const mixed = byName('escape-budget-two-tie')
    expect(mixed.optimum.walls).toHaveLength(2)
    expect(new Set(mixed.optimum.walls.map(walls => walls.length)).size).toBe(2)
    const grid = gridOf(mixed)
    for (const walls of mixed.optimum.walls) {
      const result = evaluate(grid, walls)
      expect(result.escaped).toBe(false)
      expect(result.score).toBe(mixed.optimum.score)
    }
  })

  it('excludes escaped zero scores from a negative optimum', () => {
    const board = byName('escape-excluded-negative')
    expect(board.entries.some(entry => entry.escaped && entry.score === 0)).toBe(true)
    expect(board.optimum.score).toBe(-3)
    const grid = gridOf(board)
    for (const walls of board.optimum.walls) {
      const result = evaluate(grid, walls)
      expect(result.escaped).toBe(false)
      expect(result.score).toBe(-3)
    }
  })

  it('reaches a remote prize only through the portal edge', () => {
    const board = byName('portal-prize')
    expect(evaluate(gridOf(board, false), [])).toEqual({
      escaped: false,
      reachable: [7, 12, 13],
      score: 8,
    })
    expect(evaluate(gridOf(board), [])).toEqual({
      escaped: false,
      reachable: [7, 12, 13, 16],
      score: 9,
    })
  })

  it('escapes through a boundary portal endpoint for every subset', () => {
    const board = byName('portal-escape-all')
    expect(board.optimum.score).toBeNull()
    expect(board.optimum.walls).toEqual([])
    const grid = gridOf(board)
    for (const entry of board.entries) {
      expect(entry.escaped).toBe(true)
      expect(evaluate(grid, entry.walls).escaped).toBe(true)
    }
  })
})
