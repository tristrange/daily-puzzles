import { expect, it } from 'vitest'
import harderDaily from '../../public/puzzles/2026-11-05-tracks-small.json'
import samples from '../data/tracks-previews.json'
import { TrackGrid } from './tracks'
import { applyTrackHint, findTrackHint } from './trackHints'
import { solveTracks } from './tracksCheck'
import { CROSS, MAYBE, createTracksGame, isTracksSolved } from './tracksGame'

it.each(samples)('solves $id by direct public deductions, consistent with independent Check', board => {
  const { width, height, rowClues, colClues, givens } = board
  const grid = new TrackGrid(width, height, rowClues, colClues, givens)
  let game = createTracksGame(grid)
  const moves = []
  const advanced = new Map<string, number>()
  let runs = 0, last = -2
  while (!isTracksSolved(game) && moves.length < 2 * grid.cellCount) {
    const result = findTrackHint(game, 'direct')
    if (result.kind !== 'hint') throw Error(`Move ${moves.length + 1}: ${result.kind}`)
    const { hint } = result
    expect(hint.steps.every(step => step.reason && step.group.length &&
      step.rule !== 'line-pattern' && step.rule !== 'contradiction')).toBe(true)
    if (findTrackHint(game, 'basic').kind === 'none') {
      if (moves.length > last + 1) runs++
      last = moves.length
      const rule = hint.steps.at(-1)!.rule
      advanced.set(rule, (advanced.get(rule) ?? 0) + 1)
    }
    moves.push({ cell: hint.cell, brush: hint.brush })
    game = applyTrackHint(game, hint)
  }
  expect(isTracksSolved(game)).toBe(true)
  expect(runs).toBeGreaterThanOrEqual(5)
  for (const rule of ['line-capacity', 'line-connection', 'loop']) {
    expect(advanced.get(rule) ?? 0).toBeGreaterThanOrEqual(2)
  }
  expect([...advanced.values()].reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(12)

  // Only check after recording the entire public solve.
  const answer = solveTracks(grid)
  if (answer.kind !== 'unique') throw Error(answer.kind)
  for (const { cell, brush } of moves) {
    const piece = answer.pieces[cell]!
    if (brush === MAYBE) expect(piece).not.toBe(0)
    else expect(brush).toBe(piece || CROSS)
  }
})

it('stops at a direct stall even when daily Hint has a stronger proof', () => {
  const { width, height, rowClues, colClues, givens } = harderDaily.board
  let game = createTracksGame(new TrackGrid(width, height, rowClues, colClues, givens))
  for (let i = 0; i < 2 * game.grid.cellCount; i++) {
    const next = findTrackHint(game, 'direct')
    if (next.kind !== 'hint') break
    game = applyTrackHint(game, next.hint)
  }
  expect(findTrackHint(game, 'direct').kind).toBe('none')
  expect(findTrackHint(game).kind).toBe('hint')
})
