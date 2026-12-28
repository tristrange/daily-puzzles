import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { GalaxyBoard } from './galaxies'
import { presentGalaxyLogicHint } from './galaxyHintPresentation'
import { findGalaxyLogicHint } from './galaxyLogicHints'

function daily(day: string): GalaxyBoard {
  return JSON.parse(readFileSync(`public/puzzles/2026-${day}-galaxies.json`, 'utf8')).board
}

const december = daily('12-26')
const ambiguous: GalaxyBoard = { size: 3, centres: [[1, 3], [3, 3], [5, 3]] }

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

    const reasons = view.groups.flatMap(group => group.reasons)
    const positions = new Map(reasons.map((reason, index) => [reason.index, index]))
    expect(positions.size).toBe(view.reasonCount)
    for (const reason of reasons) {
      for (const dependency of reason.step.because) {
        expect(positions.get(dependency), `step ${reason.index} depends on ${dependency}`).toBeLessThan(positions.get(reason.index)!)
      }
    }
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
