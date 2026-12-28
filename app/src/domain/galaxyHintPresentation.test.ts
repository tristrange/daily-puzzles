import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { GalaxyBoard } from './galaxies'
import { presentGalaxyLogicHint, type GalaxyHintPresentation } from './galaxyHintPresentation'
import type { GalaxyStep } from './galaxyLogic'
import { findGalaxyLogicHint, type GalaxyReason } from './galaxyLogicHints'

function daily(day: string): GalaxyBoard {
  return JSON.parse(readFileSync(`public/puzzles/2026-${day}-galaxies.json`, 'utf8')).board
}

const december = daily('12-26')
const ambiguous: GalaxyBoard = { size: 3, centres: [[1, 3], [3, 3], [5, 3]] }

function expectDependencyOrder(view: GalaxyHintPresentation) {
  const reasons = view.groups.flatMap(group => group.reasons)
  const positions = new Map(reasons.map((reason, index) => [reason.index, index]))
  expect(positions.size).toBe(view.reasonCount)
  for (const reason of reasons) {
    for (const dependency of reason.step.because) {
      expect(positions.get(dependency), `step ${reason.index} depends on ${dependency}`)
        .toBeLessThan(positions.get(reason.index)!)
    }
  }
}

describe('Galaxies teaching-hint presentation', () => {
  it('keeps December 26 concise and highlights its two public footprints without answer data', () => {
    const poisoned = { ...december, get solution(): never { throw Error('answer read') } }
    const hint = findGalaxyLogicHint(poisoned, new Set())
    const view = presentGalaxyLogicHint(poisoned, hint)
    expect(view).toMatchObject({ kind: 'action', action: 'add', targetCells: [9, 18], centres: [2, 4], reasonCount: 3 })
    expect(view.summary).toContain('R2C1 touches circle #3')
    expect(view.summary).toContain('R3C1 touches circle #5')
    expect(view.summary).toContain('just one circle')
    expect(view.groups).toHaveLength(3)
    expect(view.cells).toEqual([9, 18])
  })

  it('groups repeated exclusions and orders every premise before its dependent step', () => {
    const board = daily('10-07')
    const hint = findGalaxyLogicHint(board, new Set(['0:1']))
    const view = presentGalaxyLogicHint(board, hint)
    expect(view.kind).toBe('action')
    expect(view.reasonCount).toBeGreaterThan(50)
    expect(view.groups.length).toBeLessThan(view.reasonCount)
    expect(view.summary).toContain('off-board half-turn partner')
    expect(view.summary).toContain('half-turn partner already ruled out')
    expect(view.summary).toContain('no connected route')
    expect(view.summary).toContain('competing-owner')
    expect(view.summary.length).toBeLessThan(700)
    expect(view.groups.some(group => group.rule === 'outside' && group.reasons.length > 1)).toBe(true)
    expect(view.groups.filter(group => group.rule === 'competition')).toHaveLength(2)

    expectDependencyOrder(view)
  })

  it('preserves October 3 dependency chronology using the solution only as a test oracle', () => {
    const board = daily('10-03')
    const oracle = (JSON.parse(readFileSync('public/solutions/galaxies/2026-10-03-galaxies.json', 'utf8')) as {
      solution: number[]
    }).solution
    const walls = new Set<string>()
    for (let cell = 0; cell < oracle.length; cell++) {
      const row = Math.floor(cell / board.size)
      const column = cell % board.size
      if (column + 1 < board.size && oracle[cell] !== oracle[cell + 1]) walls.add(`${cell}:${cell + 1}`)
      if (row + 1 < board.size && oracle[cell] !== oracle[cell + board.size]) walls.add(`${cell}:${cell + board.size}`)
    }
    walls.delete('39:48')
    const publicBoard = { ...board, get solution(): never { throw Error('answer read') } }
    const hint = findGalaxyLogicHint(publicBoard, walls)
    expect(hint).toMatchObject({ kind: 'draw', edge: '39:48' })
    const view = presentGalaxyLogicHint(publicBoard, hint)
    expect(view.reasonCount).toBe(181)
    expect(view.groups.length).toBeLessThan(view.reasonCount)
    expectDependencyOrder(view)
  })

  it('splits a synthetic cross-group cycle instead of sorting it arbitrarily', () => {
    // A -> B and C -> D are valid original dependencies. Merging A with D and
    // B with C would create a quotient cycle despite unrelated original pairs.
    const steps: GalaxyStep[] = [
      { rule: 'outside', cell: 0, owner: 0, because: [] },
      { rule: 'outside', cell: 1, owner: 0, because: [0] },
      { rule: 'outside', cell: 1, owner: 1, because: [] },
      { rule: 'outside', cell: 0, owner: 1, because: [2] },
      { rule: 'different', a: 0, b: 1, left: [0], right: [1], because: [0, 1, 2, 3] },
    ]
    const proof: GalaxyReason[] = steps.map((step, index) => ({
      step,
      index,
      text: `step ${index}`,
      cells: 'a' in step ? [step.a, step.b] : [step.cell],
      centres: 'a' in step ? [...step.left, ...step.right] : [step.owner],
    }))
    const view = presentGalaxyLogicHint({ size: 2, centres: [[1, 1], [3, 3]] }, {
      kind: 'draw', edge: '0:1', text: 'conclusion', proof,
    })
    expect(view.groups).toHaveLength(4)
    expect(view.groups.some(group => group.reasons.length > 1)).toBe(true)
    expectDependencyOrder(view)
  })

  it('refuses to present or authorize an action with no supporting proof', () => {
    const view = presentGalaxyLogicHint(december, { kind: 'draw', edge: '9:18', text: 'Unsupported answer', proof: [] })
    expect(view).toMatchObject({ kind: 'none', action: null, targetCells: [], groups: [] })
    expect(view.summary).toContain('No supporting proof')
  })

  it('presents a collective conflict and an honest stall without an action', () => {
    const conflict = presentGalaxyLogicHint(ambiguous, findGalaxyLogicHint(ambiguous, new Set(['0:1', '0:3'])))
    expect(conflict).toMatchObject({
      kind: 'conflict', action: null, targetCells: [0], conflictWalls: ['0:1', '0:3'], groups: [],
    })
    expect(conflict.summary).toContain('cannot tell which')

    const stalled = presentGalaxyLogicHint(ambiguous, findGalaxyLogicHint(ambiguous, new Set(['3:4', '4:5'])))
    expect(stalled).toMatchObject({ kind: 'none', action: null, targetCells: [], groups: [] })
    expect(stalled.summary).toContain('does not prove that guessing is necessary')
    expect(stalled.summary).toContain('No hint was counted')
  })
})
