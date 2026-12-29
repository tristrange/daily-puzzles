import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import certificate from '../../../docs/measurements/trio-lessons.json'
import catalog from '../data/trio-lessons.json'
import { trioCandidateNames } from './trioHints'
import { TRIO_NAMES } from './trio'
import { applyTrioLessonExample, checkTrioLessonAnswer, isDirectGuidedTrioLesson, prepareTrioExercise, TRIO_LESSONS, TRIO_TECHNIQUES } from './trioLessons'

it('keeps twenty-one distinct source positions in six ordered techniques with guided first examples', () => {
  expect(TRIO_TECHNIQUES.map(technique => technique.id)).toEqual(['line-quotas', 'no-three-runs', 'link-clues', 'quota-no-three', 'relation-propagation', 'candidate-chains'])
  expect(TRIO_LESSONS).toHaveLength(21)
  expect(new Set(TRIO_LESSONS.map(lesson => lesson.source)).size).toBe(21)
  expect(TRIO_TECHNIQUES.map(technique => technique.exercises.map(lesson => lesson.guidance).join())).toEqual([
    'guided,practice,practice', 'guided,practice,practice', 'guided,practice,practice',
    'guided,practice,practice,practice', 'guided,practice,practice,practice', 'guided,practice,practice,practice',
  ])
  expect(JSON.stringify(catalog)).not.toMatch(/solution/)
  expect(TRIO_LESSONS.map(lesson => lesson.id)).toEqual(certificate.lessons.map(lesson => lesson.id))
})

it.each(certificate.lessons)('matches the certified prefix, every scoped answer and exact source for $id', proof => {
  const lesson = TRIO_LESSONS.find(lesson => lesson.id === proof.id)!
  const masks = lesson.game.cells.map((value, cell) => value ? 1 << (value - 1) : lesson.game.notes[cell])
  expect(masks).toEqual(proof.candidates)
  expect(lesson.goal).toEqual(proof.goal)
  expect(lesson.examples.map(example => ({ cell: example.cell, after: example.candidates }))).toEqual(proof.examples.map(example => ({ cell: example.cell, after: example.after })))
  const raw = readFileSync(new URL(`../../public/puzzles/${lesson.source}.json`, import.meta.url))
  expect(createHash('sha256').update(raw).digest('hex')).toBe(proof.source_sha256)
  const source: unknown = JSON.parse(raw.toString('utf8'))
  expect(source).toMatchObject({ id: lesson.source, type: 'trio', board: { givens: lesson.board.givens, relations: lesson.board.relations } })
  for (const [index, example] of lesson.examples.entries()) {
    expect(example.hint.steps.map(step => ({ cell: step.cell, remove: step.before & ~step.after, rule: step.rule, group: [...step.group] }))).toEqual(proof.examples[index]!.witness)
    expect(checkTrioLessonAnswer(lesson, { cell: example.cell, candidates: example.candidates })).toBe(true)
    expect(checkTrioLessonAnswer(lesson, { cell: example.cell, candidates: lesson.game.notes[example.cell]! })).toBe(false)
    expect(checkTrioLessonAnswer(lesson, { cell: example.cell, candidates: 0 })).toBe(false)
    expect(example.reasons.length).toBeGreaterThanOrEqual(isDirectGuidedTrioLesson(lesson) ? 1 : 2)
    expect(example.reasons.length).toBeLessThanOrEqual(isDirectGuidedTrioLesson(lesson) ? 1 : 5)
    expect(example.reasons.at(-1)).toContain(trioCandidateNames(example.candidates))
    const solution = proof.unique_solution[example.cell]!
    const solutionBit = 1 << (solution - 1)
    expect(example.candidates & solutionBit).not.toBe(0)
    expect(example.proven & solutionBit).not.toBe(0)
    for (let mask = 1; mask < 8; mask++) if (checkTrioLessonAnswer(lesson, { cell: example.cell, candidates: mask })) {
      expect(mask & solutionBit).not.toBe(0)
      expect(mask & (1 << (lesson.goal.remove - 1))).toBe(0)
    }
    const applied = applyTrioLessonExample(lesson, example)
    expect(applied.cells.every((value, cell) => cell === example.cell || value === lesson.game.cells[cell])).toBe(true)
    expect(applied.notes.every((value, cell) => cell === example.cell || value === lesson.game.notes[cell])).toBe(true)
  }
})

it('accepts qualified alternatives and only accepts extra restrictions proved from the original board', () => {
  const lesson = TRIO_LESSONS.find(lesson => lesson.id === 'trio-quota-no-three-2')!
  expect(lesson.guidance).toBe('practice')
  expect(lesson.examples.length).toBeGreaterThan(1)
  for (const example of lesson.examples) expect(checkTrioLessonAnswer(lesson, example)).toBe(true)
  const chains = TRIO_TECHNIQUES.find(technique => technique.id === 'candidate-chains')!
  for (const lesson of chains.exercises) {
    for (const example of lesson.examples) {
      expect([1, 2, 4].filter(bit => example.candidates & bit)).toHaveLength(2)
      const proof = certificate.lessons.find(item => item.id === lesson.id)!
      for (const bit of [1, 2, 4]) {
        const accepted = checkTrioLessonAnswer(lesson, { cell: example.cell, candidates: bit })
        expect(accepted).toBe(bit === example.proven)
        if (accepted) expect(bit).toBe(1 << (proof.unique_solution[example.cell]! - 1))
      }
      expect(example.reasons.at(-1)).toContain(TRIO_NAMES[lesson.goal.remove])
    }
  }
})

it('rejects missing alternatives, changed witness premises, padding and malformed preparation', () => {
  const quotaTechnique = catalog.find(technique => technique.id === 'quota-no-three')!
  const chainTechnique = catalog.find(technique => technique.id === 'candidate-chains')!
  const original = quotaTechnique.exercises.find(exercise => exercise.examples.length > 1)!
  const omitted = structuredClone(original); omitted.examples.pop()
  expect(() => prepareTrioExercise(omitted, 1, quotaTechnique.id)).toThrow('every scoped answer')
  const tampered = structuredClone(original); tampered.examples[0]!.witness[0]!.group = [0, 1, 2]
  expect(() => prepareTrioExercise(tampered, 1, quotaTechnique.id)).toThrow('unjustified premises')
  const padded = structuredClone(original); padded.examples[0]!.witness.unshift(padded.examples[0]!.witness[0]!)
  expect(() => prepareTrioExercise(padded, 1, quotaTechnique.id)).toThrow()
  const prefix = structuredClone(original); prefix.prefix = 9999
  expect(() => prepareTrioExercise(prefix, 1, quotaTechnique.id)).toThrow('prefix')
  const goal = structuredClone(original); goal.goal.line = 18
  expect(() => prepareTrioExercise(goal, 1, quotaTechnique.id)).toThrow('goal line')
  const partial = structuredClone(chainTechnique.exercises[1]!)
  partial.examples[1]!.witness[0]!.remove = 2
  expect(() => prepareTrioExercise(partial, 1, chainTechnique.id)).toThrow('full restriction')
})

it('enforces each beginner technique named rule on every witness action', () => {
  const quotas = catalog.find(technique => technique.id === 'line-quotas')!.exercises[0]!
  const runs = catalog.find(technique => technique.id === 'no-three-runs')!.exercises[0]!
  const links = catalog.find(technique => technique.id === 'link-clues')!.exercises[0]!
  expect(() => prepareTrioExercise(quotas, 0, 'line-quotas')).not.toThrow()
  expect(() => prepareTrioExercise(quotas, 0, 'no-three-runs')).toThrow('no-three')
  expect(() => prepareTrioExercise(quotas, 0, 'link-clues')).toThrow('link')
  expect(() => prepareTrioExercise(runs, 0, 'no-three-runs')).not.toThrow()
  expect(() => prepareTrioExercise(runs, 0, 'line-quotas')).toThrow('line counts')
  expect(() => prepareTrioExercise(runs, 0, 'link-clues')).toThrow('link')
  expect(() => prepareTrioExercise(links, 0, 'link-clues')).not.toThrow()
  expect(() => prepareTrioExercise(links, 0, 'line-quotas')).toThrow('line counts')
  expect(() => prepareTrioExercise(links, 0, 'no-three-runs')).toThrow('no-three')
  const families: [string, readonly string[]][] = [['line-quotas', ['row-count', 'column-count']], ['no-three-runs', ['no-three']], ['link-clues', ['same', 'different']]]
  for (const [id, family] of families) {
    const technique = TRIO_TECHNIQUES.find(item => item.id === id)!
    expect(technique.exercises.map(lesson => lesson.guidance).join()).toBe('guided,practice,practice')
    for (const lesson of technique.exercises) for (const example of lesson.examples) {
      // guided demonstrates exactly one direct named-rule step; practice ramps to chains
      if (isDirectGuidedTrioLesson(lesson)) expect(example.hint.steps.length).toBe(1)
      else expect(example.hint.steps.length).toBeGreaterThanOrEqual(2)
      for (const step of example.hint.steps) expect(family).toContain(step.rule)
    }
  }
  // witness length is enforced per mode: guided beginner exactly one direct step,
  // practice and advanced chain two to five restrictions
  const padded = structuredClone(quotas)
  padded.examples[0]!.witness.push({ ...padded.examples[0]!.witness[0]! })
  expect(() => prepareTrioExercise(padded, 0, 'line-quotas')).toThrow('witness length')
  const advanced = catalog.find(technique => technique.id === 'quota-no-three')!.exercises[0]!
  const shortened = structuredClone(advanced)
  shortened.examples[0]!.witness = shortened.examples[0]!.witness.slice(0, 1)
  expect(() => prepareTrioExercise(shortened, 0, 'quota-no-three')).toThrow(/witness length|direct-rule shortcut/)
})
