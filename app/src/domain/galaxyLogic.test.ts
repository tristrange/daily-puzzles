import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import fixtures from '../../../conformance/galaxies/logic.json'
import { checkGalaxies, type GalaxyBoard } from './galaxies'
import { deduceGalaxies } from './galaxyLogic'
import { findGalaxyLogicHint } from './galaxyLogicHints'
import { galaxyPractice } from './galaxyPracticeBoards'

function daily(day: string): GalaxyBoard {
  return JSON.parse(readFileSync(`public/puzzles/2026-${day}-galaxies.json`, 'utf8')).board
}

const ambiguous: GalaxyBoard = { size: 3, centres: [[1, 3], [3, 3], [5, 3]] }
const december = daily('12-26')

describe('public Galaxies proofs', () => {
  for (const { board, trace } of fixtures) {
    it(`reproduces the shared ${trace.status} trace`, () => {
      const centres = board.centres.map(([x, y]) => [x!, y!] as const)
      expect(deduceGalaxies({ size: board.size, centres })).toEqual(trace)
    })
  }

  it('forces all cells touching an edge or vertex and never splits a footprint', () => {
    const trace = deduceGalaxies({ size: 2, centres: [[2, 2]] })
    expect(trace.steps.map(s => s.rule)).toEqual([...Array(4).fill('footprint'), ...Array(4).fill('same')])
    expect(deduceGalaxies({ size: 2, centres: [[2, 1], [2, 3]] }).domains).toEqual([[0], [0], [1], [1]])
    expect(deduceGalaxies({ size: 2, centres: [[1, 1], [2, 2]] }).status).toBe('contradiction')
    expect(findGalaxyLogicHint({ size: 2, centres: [[1, 1]] }, new Set())).toEqual({ kind: 'none', reason: 'contradiction' })
    expect(() => deduceGalaxies({ size: 2, centres: [[0, 0]] })).toThrow()
  })

  it('completes practice deterministically, including the two baseline stalls', () => {
    for (const { size, centres, solution } of galaxyPractice) {
      const trace = deduceGalaxies({ size, centres })
      expect(trace.status).toBe('complete')
      expect(trace.domains).toEqual(solution.map(k => [k]))
      expect(trace.steps.every((s, i) => s.because.every(j => j >= 0 && j < i))).toBe(true)
      expect(deduceGalaxies({ size, centres })).toEqual(trace)
    }
    for (const board of galaxyPractice.slice(-2)) {
      expect(deduceGalaxies(board).steps.some(s => s.rule === 'bridge')).toBe(true)
    }
  })

  it('carries a cut witness and explains the forced half-turn pair', () => {
    const board = daily('11-01')
    const trace = deduceGalaxies(board)
    const bridge = trace.steps.find(s => s.rule === 'bridge')
    expect(bridge).toMatchObject({ cell: 5, opposite: 45, target: 6, owner: 4, frontier: [5, 13] })
    const hint = findGalaxyLogicHint(board, new Set(['5:6']))
    expect(hint.kind).toBe('erase')
    if (hint.kind !== 'erase') throw Error('missing correction')
    expect(hint.text).toContain('Every route')
    expect(hint.proof.find(r => r.step.rule === 'bridge')?.cells).toEqual([5, 6, 45, 13])
  })
})

describe('one explained action', () => {
  it('teaches the December 26 wall from its two footprints', () => {
    const hint = findGalaxyLogicHint(december, new Set())
    expect(hint).toMatchObject({ kind: 'draw', edge: '9:18' })
    if (hint.kind !== 'draw') throw Error('missing deduction')
    expect(hint.proof.map(r => r.step.rule)).toEqual(['footprint', 'footprint', 'different'])
    expect(hint.text).toContain('R2C1 touches circle #3')
    expect(hint.text).toContain('R3C1 touches circle #5')
    expect(hint.text).toContain('just one circle')
    expect(hint.proof.at(-1)).toMatchObject({ centres: [2, 4], cells: [9, 18] })
  })

  it('corrects a contradicted wall first, without trusting or changing notes or reading answers', () => {
    const walls = new Set(['2:3', '9:18'])
    const notes = { cells: new Map([[3, 99]]), edges: new Set(['10:19']) }
    const poisoned = { ...december, notes, get solution(): never { throw Error('answer read') } }
    const hint = findGalaxyLogicHint(poisoned, walls)
    expect(hint).toEqual(findGalaxyLogicHint(december, walls))
    expect(hint).toMatchObject({ kind: 'erase', edge: '2:3' })
    if (hint.kind !== 'erase') throw Error('missing correction')
    expect(hint.text).toContain('half-turn around #1')
    expect(hint.text).toContain('R1C4')
    expect(hint.proof.every(r => r.step.because.every(j => hint.proof.some(p => p.index === j)))).toBe(true)
    expect(walls).toEqual(new Set(['2:3', '9:18']))
    expect(findGalaxyLogicHint(poisoned, new Set(['9:18']))).toMatchObject({ kind: 'draw', edge: '10:19' })
    expect(findGalaxyLogicHint(december, new Set(['99:100']))).toEqual({ kind: 'none', reason: 'unknown-edge' })
  })

  it('distinguishes a collective conflict from a specific wrong wall and an honest stall', () => {
    expect(findGalaxyLogicHint(ambiguous, new Set(['0:1', '0:3']))).toMatchObject({
      kind: 'conflict', cell: 0, centres: [0, 1], walls: ['0:1', '0:3'],
    })
    expect(findGalaxyLogicHint(ambiguous, new Set(['3:4', '4:5']))).toEqual({ kind: 'none', reason: 'stalled' })
  })

  it('explains a disjoint-domain wall even on an unresolved board and then stops', () => {
    const board: GalaxyBoard = { size: 4, centres: [...ambiguous.centres, [7, 2], [7, 5], [2, 7], [6, 7]] }
    const trace = deduceGalaxies(board)
    expect(trace.status).toBe('stalled')
    const walls = new Set(trace.steps.flatMap(s => s.rule === 'different' ? [`${s.a}:${s.b}`] : []))
    const hint = findGalaxyLogicHint(board, walls)
    if (hint.kind !== 'draw') throw Error('missing separation')
    expect(hint.proof.at(-1)?.step.rule).toBe('disjoint')
    expect(hint.text).toContain('No circle can take both')
    for (const s of trace.steps) if (s.rule === 'disjoint') walls.add(`${s.a}:${s.b}`)
    expect(findGalaxyLogicHint(board, walls)).toEqual({ kind: 'none', reason: 'stalled' })
  })

  it('resolves October 7 with a shared square and competing mirror requirements', () => {
    const board = daily('10-07')
    expect(deduceGalaxies(board).status).toBe('complete')
    const hint = findGalaxyLogicHint(board, new Set(['0:1']))
    if (hint.kind !== 'erase') throw Error('missing correction')
    const competitions = hint.proof.filter(r => r.step.rule === 'competition')
    expect(competitions).toHaveLength(2)
    expect(competitions[0]!.text).toContain('#12 cannot take R8C2')
    expect(competitions[1]!.text).toContain('clash at R6C5')
    expect(competitions[1]!.text).toContain('#6 cannot take R2C3')
  })

  it('walks December 26 one wall at a time to an independently legal partition', () => {
    const walls = new Set<string>()
    for (let i = 0; i < 67; i++) {
      const hint = findGalaxyLogicHint(december, walls)
      if (hint.kind !== 'draw') throw Error(`stopped at wall ${i}`)
      walls.add(hint.edge)
      expect(walls.size).toBe(i + 1)
    }
    expect(checkGalaxies(december, walls)).toMatch(/^Solved!/)
    expect(findGalaxyLogicHint(december, walls)).toEqual({ kind: 'none', reason: 'complete' })
  })
})
