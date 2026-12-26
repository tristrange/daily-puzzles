import { expect, it } from 'vitest'
import previews from './enclosureV4Previews.json'
import solutions from './enclosureV4Solutions.json'
import { isEnclosurePuzzle, parsePuzzle } from './puzzle'
import { parseEnclosureSolution } from '../lib/enclosureSolution'

it('replays every Python playtest witness through the daily parser and browser scoring', () => {
  expect(previews.length).toBe(16)
  expect(solutions).toHaveLength(previews.length)
  previews.forEach(({ seed, recipeVersion, optimalScore, ...board }, index) => {
    const id = `2000-03-${String(index + 1).padStart(2, '0')}-enclosure`
    const puzzle = parsePuzzle({ id, type: 'enclosure', seed, generatorVersion: recipeVersion,
      board: { ...board, optimalWeightedScore: optimalScore } })
    if (!isEnclosurePuzzle(puzzle)) throw Error('Expected enclosure')
    expect(parseEnclosureSolution(solutions[index], id, puzzle.board)).toEqual(solutions[index])
  })
})
