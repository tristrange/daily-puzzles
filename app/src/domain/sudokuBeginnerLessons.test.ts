import { expect, it } from 'vitest'
import certificates from '../../../docs/measurements/sudoku-beginner-lessons.json'
import positions from '../data/sudoku-beginner-lessons.json'
import { solveSudoku, SUDOKU_PEERS, SUDOKU_UNITS, sudokuDigits, sudokuSingle } from './sudoku'
import { deduceSudoku, nextSudokuStep } from './sudokuHints'
import { SUDOKU_LESSONS, SUDOKU_TECHNIQUES } from './sudokuLessons'

const beginnerIds = ['naked-singles', 'naked-singles-2', 'naked-singles-3',
  'hidden-singles', 'hidden-singles-2', 'hidden-singles-3']
const labelOf = (cell: number) => `R${Math.floor(cell / 9) + 1}C${cell % 9 + 1}`

it.each(certificates.lessons)('places a sound $id digit on an independently certified position', certificate => {
  const lesson = SUDOKU_LESSONS.find(lesson => lesson.id === certificate.id)
  expect(lesson).toBeDefined()
  if (!lesson) throw Error('Missing lesson')
  expect(lesson.kind).toBe('placement')
  // The board has a unique solution matching the independent certificate.
  expect(solveSudoku(lesson.board)).toEqual({ kind: 'unique', cells: certificate.unique_solution })
  // The step resolves to exactly one digit — the placement answer.
  expect(sudokuSingle(lesson.step.after)).toBe(true)
  expect(lesson.step).toMatchObject({ cell: certificate.step.cell, before: certificate.step.before,
    after: certificate.step.after, rule: certificate.step.rule, group: certificate.step.group })
  // The placed digit matches the independently verified solution.
  const digit = Math.log2(lesson.step.after) + 1
  expect(certificate.unique_solution[lesson.step.cell]).toBe(digit)
  // The source givens also have a unique solution.
  const exercise = Object.values(positions).flat().find(item => item.id === lesson.id)
  if (!exercise) throw Error('Missing source givens')
  const original = { ...lesson.board, givens: exercise.givens }
  expect(solveSudoku(original)).toEqual({ kind: 'unique', cells: certificate.unique_solution })
  // The advertised rule is independently reproducible from the source givens.
  expect(deduceSudoku(original, exercise.givens).steps.find(step => step.rule === certificate.step.rule)).toMatchObject(certificate.step)
  // Every candidate mask still contains the solution digit (no solution lookup).
  const masks = lesson.game.cells.map((value, cell) => value ? 1 << (value - 1) : lesson.game.notes[cell]!)
  for (const [cell, mask] of masks.entries()) {
    if (mask === 0) continue // naked-single boards hide notes
    expect(mask & (1 << (certificate.unique_solution[cell]! - 1))).not.toBe(0)
  }
})

it('orders beginner techniques before locked candidates with placement kind', () => {
  expect(SUDOKU_TECHNIQUES.slice(0, 2).map(technique => technique.id)).toEqual(['naked-singles', 'hidden-singles'])
  expect(SUDOKU_TECHNIQUES[2]!.id).toBe('locked-candidates')
  for (const id of beginnerIds) {
    const lesson = SUDOKU_LESSONS.find(lesson => lesson.id === id)!
    expect(lesson.kind).toBe('placement')
    expect(sudokuSingle(lesson.step.after)).toBe(true)
  }
  // Existing techniques keep their elimination kind.
  for (const technique of SUDOKU_TECHNIQUES.slice(2)) {
    for (const exercise of technique.exercises) {
      expect(exercise.kind).toBe('elimination')
    }
  }
})

it.each(positions['naked-singles'])('$id is a genuine naked single: peers exclude all but one digit', exercise => {
  const lesson = SUDOKU_LESSONS.find(lesson => lesson.id === exercise.id)!
  const { cell, before, after } = lesson.step
  const digit = Math.log2(after) + 1
  // The target cell is empty in the prepared game.
  expect(lesson.game.cells[cell]).toBe(0)
  // The answer digit is among the before candidates.
  expect(before & after).toBe(after)
  // Independent public-state proof: placed peers exclude exactly 8 distinct
  // digits. The same digit may appear in multiple peers (row + column).
  const placedPeers = SUDOKU_PEERS[cell]!.filter(peer => lesson.game.cells[peer] !== 0)
  const excludedDigits = new Set(placedPeers.map(peer => lesson.game.cells[peer]!))
  expect(excludedDigits.size).toBe(8)
  expect(excludedDigits.has(digit)).toBe(false)
  // Every excluded before-candidate is excluded by at least one placed peer.
  const excluded = before & ~after
  expect(sudokuDigits(excluded)).toHaveLength(8)
  for (const excludedDigit of sudokuDigits(excluded)) {
    expect(excludedDigits.has(excludedDigit)).toBe(true)
    const excluders = placedPeers.filter(peer => lesson.game.cells[peer] === excludedDigit)
    expect(excluders.length).toBeGreaterThan(0)
  }
  // All support cells are placed peers (the visible evidence).
  for (const support of lesson.support) {
    expect(lesson.game.cells[support]).not.toBe(0)
    expect(SUDOKU_PEERS[cell]).toContain(support)
  }
  // The explanation names actual placed peers for all eight excluded digits:
  // parse each "d at RrCc" back to the board and verify that cell really holds
  // that digit and is a peer of the target.
  const reason = lesson.step.reason
  const named = [...reason.matchAll(/(\d) at R(\d)C(\d+)/g)].map(match => ({
    digit: Number(match[1]),
    cell: (Number(match[2]) - 1) * 9 + Number(match[3]) - 1,
  }))
  expect(named).toHaveLength(8)
  expect(named.map(entry => entry.digit).sort()).toEqual([...excludedDigits].sort())
  for (const entry of named) {
    expect(lesson.game.cells[entry.cell]).toBe(entry.digit)
    expect(SUDOKU_PEERS[cell]).toContain(entry.cell)
  }
  expect(reason).toContain('Those eight digits are excluded')
  expect(reason).toContain(`only ${digit} remains`)
  // The step is reproducible by replaying from the source givens.
  const sourceMasks = exercise.givens.map(value => value ? 1 << (value - 1) : 511)
  const steps: string[] = []
  let masks = [...sourceMasks]
  while (true) {
    const step = nextSudokuStep(masks, 'easy')
    if (!step) break
    steps.push(step.rule)
    if (step.rule === 'naked-single') {
      expect(step).toMatchObject({ cell, after, rule: 'naked-single' })
      break
    }
    masks[step.cell] = step.after
  }
  expect(steps).toContain('naked-single')
})

it.each(positions['hidden-singles'])('$id is a genuine hidden single: unique digit position with other candidates present', exercise => {
  const lesson = SUDOKU_LESSONS.find(lesson => lesson.id === exercise.id)!
  const { cell, before, after, group } = lesson.step
  const digit = Math.log2(after) + 1
  // The target cell is empty and shows multiple candidate notes.
  expect(lesson.game.cells[cell]).toBe(0)
  expect(sudokuDigits(before).length).toBeGreaterThanOrEqual(2)
  expect(lesson.game.notes[cell]).toBe(before)
  // The target cell really has other candidates besides the answer.
  expect(sudokuDigits(before & ~after).length).toBeGreaterThanOrEqual(1)
  // The group is a valid unit (row, column or box).
  const unitIndex = SUDOKU_UNITS.findIndex(unit => unit.length === group.length && unit.every((c, i) => group[i] === c))
  expect(unitIndex).toBeGreaterThanOrEqual(0)
  // Visible evidence: the target shows the digit plus at least one other note,
  // while every other unit cell either has a placed digit (not the answer) or
  // shows visible notes that exclude the answer digit.
  expect(lesson.game.cells[cell]).toBe(0)
  expect(lesson.game.notes[cell]).toBe(before)
  expect(sudokuDigits(lesson.game.notes[cell]!).length).toBeGreaterThanOrEqual(2)
  const places = group.filter(c => (lesson.game.notes[c]! & after) !== 0 || lesson.game.cells[c] === digit)
  expect(places).toEqual([cell])
  for (const other of group) {
    if (other === cell) continue
    // Every other unit cell exposes public evidence: a placed digit or notes.
    expect(lesson.game.cells[other] !== 0 || lesson.game.notes[other] !== 0).toBe(true)
    // No other unit cell has the answer digit placed.
    expect(lesson.game.cells[other]).not.toBe(digit)
    // No other unit cell shows the answer digit in its visible notes.
    expect(lesson.game.notes[other]! & after).toBe(0)
  }
  // The explanation names the actual unit, target cell and target's other notes.
  const unitName = unitIndex < 9 ? `Row ${unitIndex + 1}` : unitIndex < 18 ? `Column ${unitIndex - 8}` : `Box ${unitIndex - 17}`
  const reason = lesson.step.reason
  expect(reason).toContain(`${unitName} can place ${digit} only at ${labelOf(cell)}`)
  expect(reason).toContain(`notes also show ${sudokuDigits(before & ~after).join(', ')}`)
})

it('keeps practice cues from naming the target cell or digit', () => {
  for (const id of ['naked-singles-2', 'naked-singles-3', 'hidden-singles-2', 'hidden-singles-3']) {
    const lesson = SUDOKU_LESSONS.find(lesson => lesson.id === id)!
    const cellName = `R${Math.floor(lesson.step.cell / 9) + 1}C${lesson.step.cell % 9 + 1}`
    const digit = String(Math.log2(lesson.step.after) + 1)
    expect(lesson.cue).not.toContain(cellName)
    expect(lesson.cue).not.toContain(`row ${Math.floor(lesson.step.cell / 9) + 1}`)
    expect(lesson.cue).not.toContain(`column ${lesson.step.cell % 9 + 1}`)
    // The cue must not simply state the answer digit as the placement.
    expect(lesson.cue).not.toMatch(new RegExp(`must be ${digit}\\b`))
    expect(lesson.cue).not.toMatch(new RegExp(`place ${digit}\\b`))
  }
})
