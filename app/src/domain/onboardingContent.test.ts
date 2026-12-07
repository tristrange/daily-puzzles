import { describe, expect, it } from 'vitest'
import { Board } from './board'
import { ONBOARDING_CONTENT } from './onboardingContent'
import { conflicts, createGame, piecesNeeded } from './game'
import { EnclosureGrid, evaluate } from './enclosure'

/**
 * The decorative example boards must show legal positions, not just plausible
 * glyphs: a first-run player copies what they see. The marks examples are
 * checked with the same conflict rules the live board uses, and the enclosure
 * example with the engine's own reachability evaluation.
 */

describe('onboarding example boards', () => {
  it.each(['queens', 'star-battle'] as const)('%s example is a legal partial position', (type) => {
    const example = ONBOARDING_CONTENT[type].example!
    const regionCount = Math.max(...example.regions!) + 1
    const board = new Board(
      example.size,
      example.regions!,
      Array.from({ length: regionCount }, () => (type === 'star-battle' ? 2 : 1)),
      type,
    )
    const pieces = example.cells.flatMap((glyph, cell) => glyph === (type === 'queens' ? '♛' : '★') ? [cell] : [])
    const marks = example.cells.flatMap((glyph, cell) => glyph === '×' ? [cell] : [])
    const game = { ...createGame(board), queens: new Set(pieces), marks: new Set(marks) }
    expect(pieces.length).toBeGreaterThan(0)
    expect(pieces.length).toBeLessThanOrEqual(piecesNeeded(board))
    expect(conflicts(game)).toEqual([])
  })

  it('enclosure example actually contains the horse', () => {
    const example = ONBOARDING_CONTENT.enclosure.example!
    const walls = example.cells.flatMap((glyph, cell) => glyph === '▦' ? [cell] : [])
    const horse = example.cells.findIndex((glyph) => glyph === '🐴')
    expect(horse).toBeGreaterThanOrEqual(0)
    const grid = new EnclosureGrid(example.size, [], horse, walls.length, null)
    const result = evaluate(grid, walls)
    expect(result.escaped).toBe(false)
    expect(result.score).toBe(4)
    expect(result.reachable).toEqual([5, 6, 9, 10])
  })

  it('every family has rules and controls and a sized example', () => {
    for (const [type, content] of Object.entries(ONBOARDING_CONTENT)) {
      expect(content.rules.length, type).toBeGreaterThanOrEqual(3)
      expect(content.controls.length, type).toBeGreaterThanOrEqual(2)
      const example = content.example!
      expect(example.cells.length, type).toBe(example.size * example.size)
      if (example.regions) expect(example.regions.length, type).toBe(example.size * example.size)
    }
  })
})
