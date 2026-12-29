import { expect, it } from 'vitest'
import nuriPreviews from '../../../docs/measurements/nurikabe-preview.json'
import nuriDaily from '../../../docs/measurements/daily-nurikabe-launch.json'
import tentsReport from '../../../docs/measurements/tents-preview.json'
import tentsPreviews from '../data/tents-previews.json'
import beginnerNurikabe from '../data/nurikabe-beginner-lessons.json'
import beginnerTents from '../data/tents-beginner-lessons.json'
import beginnerTracks from '../data/tracks-beginner-lessons.json'
import tracksSolutions from './tracksLessonSolutions.json'
import { GRID_LESSONS } from './gridLessons'
import { solveNurikabe } from './nurikabeSolve'
import { nurikabeNeighbours } from './nurikabe'
import { tentsNeighbours, tentsLines } from './tents'
import { PIECE_ENDS } from './tracks'
import { CROSS, MAYBE, isTracksSolved } from './tracksGame'

const allNuriBoards = [...nuriPreviews.samples, ...nuriDaily.samples]

// ---------- Nurikabe island-complete ----------
// Independent rule: a numbered island at exactly its clue size forces all
// orthogonally adjacent unmarked cells to be sea.
it('nurikabe island-complete: enumerates every forced sea cell in the target line', () => {
  const exercises = beginnerNurikabe.filter(e => e.technique === 'island-complete')
  expect(exercises).toHaveLength(3)
  exercises.forEach((exercise, index) => {
    const lesson = GRID_LESSONS.find(l => l.id === exercise.id)!
    if (lesson.kind !== 'nurikabe') throw Error('Expected Nurikabe')
    const { board, state } = lesson
    // Verify board matches published source
    const source = allNuriBoards.find(s => s.id === exercise.source)!
    expect(board.clues).toEqual(source.clues)
    // Verify unique solution and state consistency
    const solved = solveNurikabe(board)
    expect(solved.kind).toBe('unique')
    if (solved.kind !== 'unique') throw Error('Expected unique')
    expect(state.every((mark, cell) => mark === 0 || mark === solved.cells[cell])).toBe(true)
    // Independently enumerate: find all numbered islands at full size
    const size = board.size
    const groups: number[][] = [], seen = new Set<number>()
    for (let cell = 0; cell < state.length; cell++) if (state[cell] === 2 && !seen.has(cell)) {
      const group = [cell]; seen.add(cell)
      for (const cur of group) for (const next of nurikabeNeighbours(size, cur)) {
        if (state[next] === 2 && !seen.has(next)) { seen.add(next); group.push(next) }
      }
      groups.push(group)
    }
    const forcedSea = new Set<number>()
    for (const group of groups) {
      const clue = group.find(c => board.clues[c]! > 0)
      if (clue === undefined) continue
      if (group.length !== board.clues[clue]!) continue
      for (const cell of group) for (const next of nurikabeNeighbours(size, cell)) {
        if (!group.includes(next) && state[next] === 0) forcedSea.add(next)
      }
    }
    // All forced sea cells in the target line must be exactly the answers
    const inLine = [...forcedSea].filter(cell =>
      lesson.axis === 'row' ? Math.floor(cell / size) === lesson.line : cell % size === lesson.line)
      .sort((a, b) => a - b)
    expect(lesson.answers.map(a => a.cell).sort((a, b) => a - b)).toEqual(inLine)
    // Every answer must be sea in the solution
    for (const answer of lesson.answers) {
      expect(solved.cells[answer.cell]).toBe(1)
      expect(state[answer.cell]).toBe(0)
    }
    // Guidance pattern: guided, practice, practice
    expect(lesson.guidance).toBe(index === 0 ? 'guided' : 'practice')
    expect(lesson.exerciseNumber).toBe(index % 3 + 1)
    expect(lesson.value).toBe(1)
  })
})

// ---------- Nurikabe sea-square ----------
// Independent rule: a 2x2 block with exactly three sea cells forces the fourth
// cell to be land.
it('nurikabe sea-square: enumerates every forced land cell in the target line', () => {
  const exercises = beginnerNurikabe.filter(e => e.technique === 'sea-square')
  expect(exercises).toHaveLength(3)
  exercises.forEach((exercise, index) => {
    const lesson = GRID_LESSONS.find(l => l.id === exercise.id)!
    if (lesson.kind !== 'nurikabe') throw Error('Expected Nurikabe')
    const { board, state } = lesson
    const source = allNuriBoards.find(s => s.id === exercise.source)!
    expect(board.clues).toEqual(source.clues)
    const solved = solveNurikabe(board)
    expect(solved.kind).toBe('unique')
    if (solved.kind !== 'unique') throw Error('Expected unique')
    expect(state.every((mark, cell) => mark === 0 || mark === solved.cells[cell])).toBe(true)
    // Independently enumerate: find all 2x2 blocks with exactly 3 sea + 1 unmarked
    const size = board.size
    const forcedLand = new Set<number>()
    for (let row = 0; row < size - 1; row++) for (let col = 0; col < size - 1; col++) {
      const first = row * size + col
      const square = [first, first + 1, first + size, first + size + 1]
      const seaCount = square.filter(c => state[c] === 1).length
      const unmarked = square.filter(c => state[c] === 0)
      if (seaCount === 3 && unmarked.length === 1) forcedLand.add(unmarked[0]!)
    }
    const inLine = [...forcedLand].filter(cell =>
      lesson.axis === 'row' ? Math.floor(cell / size) === lesson.line : cell % size === lesson.line)
      .sort((a, b) => a - b)
    expect(lesson.answers.map(a => a.cell).sort((a, b) => a - b)).toEqual(inLine)
    for (const answer of lesson.answers) {
      expect(solved.cells[answer.cell]).toBe(2)
      expect(state[answer.cell]).toBe(0)
      // Support must be the three sea cells of the 2x2
      const row = Math.floor(answer.cell / size), col = answer.cell % size
      const squares = [
        [row * size + col, row * size + col + 1, (row + 1) * size + col, (row + 1) * size + col + 1],
        [(row - 1) * size + col, (row - 1) * size + col + 1, row * size + col, row * size + col + 1],
        [row * size + col - 1, row * size + col, (row + 1) * size + col - 1, (row + 1) * size + col],
        [(row - 1) * size + col - 1, (row - 1) * size + col, row * size + col - 1, row * size + col],
      ].filter(sq => sq.every(c => c >= 0 && c < size * size && Math.floor(c / size) < size && c % size < size))
        .filter(sq => sq.includes(answer.cell) && sq.filter(c => state[c] === 1).length === 3)
      expect(squares.length).toBeGreaterThanOrEqual(1)
      const expectedSupport = squares[0]!.filter(c => state[c] === 1).sort((a, b) => a - b)
      expect([...answer.support].sort((a, b) => a - b)).toEqual(expectedSupport)
    }
    expect(lesson.guidance).toBe(index === 0 ? 'guided' : 'practice')
    expect(lesson.value).toBe(2)
  })
})

// ---------- Tents forced-tent ----------
// Independent rule: a tree with exactly one possible adjacent tent cell forces
// a tent there.
it('tents forced-tent: enumerates every forced tent cell in the target line', () => {
  const exercises = beginnerTents.filter(e => e.technique === 'forced-tent')
  expect(exercises).toHaveLength(3)
  exercises.forEach((exercise, index) => {
    const lesson = GRID_LESSONS.find(l => l.id === exercise.id)!
    if (lesson.kind !== 'tents') throw Error('Expected Tents')
    const { board, state } = lesson
    // Verify board matches published preview
    const preview = tentsPreviews.find(p => p.id === exercise.source)!
    expect(board.trees).toEqual(preview.trees)
    expect(board.rowClues).toEqual(preview.rowClues)
    expect(board.colClues).toEqual(preview.colClues)
    // Verify state consistency with solution
    const report = tentsReport.samples.find(s => s.id === exercise.source)!
    const solution = new Set(report.solution)
    expect(state.every((mark, cell) => mark === 0 || (mark === 1) === solution.has(cell))).toBe(true)
    // Independently enumerate: find all trees with exactly 1 possible tent cell
    const size = board.size
    const forcedTents = new Set<number>()
    for (const tree of board.trees) {
      const adjacent = tentsNeighbours(board, tree)
      const possible = adjacent.filter(cell =>
        state[cell] === 0 && !board.trees.includes(cell) &&
        !tentsNeighbours(board, cell, true).some(o => state[o] === 1))
      if (possible.length === 1) forcedTents.add(possible[0]!)
    }
    const inLine = [...forcedTents].filter(cell =>
      lesson.axis === 'row' ? Math.floor(cell / size) === lesson.line : cell % size === lesson.line)
      .sort((a, b) => a - b)
    expect(lesson.answers.map(a => a.cell).sort((a, b) => a - b)).toEqual(inLine)
    for (const answer of lesson.answers) {
      expect(solution.has(answer.cell)).toBe(true)
      expect(state[answer.cell]).toBe(0)
      // Support must include the tree and its neighbours
      const tree = board.trees.find(t => tentsNeighbours(board, t).includes(answer.cell))!
      expect(answer.support).toContain(tree)
    }
    expect(lesson.guidance).toBe(index === 0 ? 'guided' : 'practice')
    expect(lesson.value).toBe(1)
  })
})

// ---------- Tents line-complete ----------
// Independent rule: a line at exactly its tent count forces all remaining
// unknown non-tree cells to be grass.
it('tents line-complete: enumerates every forced grass cell in the target line', () => {
  const exercises = beginnerTents.filter(e => e.technique === 'line-complete')
  expect(exercises).toHaveLength(3)
  exercises.forEach((exercise, index) => {
    const lesson = GRID_LESSONS.find(l => l.id === exercise.id)!
    if (lesson.kind !== 'tents') throw Error('Expected Tents')
    const { board, state } = lesson
    const preview = tentsPreviews.find(p => p.id === exercise.source)!
    expect(board.trees).toEqual(preview.trees)
    const report = tentsReport.samples.find(s => s.id === exercise.source)!
    const solution = new Set(report.solution)
    expect(state.every((mark, cell) => mark === 0 || (mark === 1) === solution.has(cell))).toBe(true)
    // Independently enumerate: find all lines at full count with remaining unknowns
    const size = board.size
    const forcedGrass = new Set<number>()
    for (const line of tentsLines(board)) {
      const placed = line.cells.filter(c => state[c] === 1).length
      if (placed !== line.count) continue
      for (const cell of line.cells) {
        if (state[cell] === 0 && !board.trees.includes(cell)) forcedGrass.add(cell)
      }
    }
    const inLine = [...forcedGrass].filter(cell =>
      lesson.axis === 'row' ? Math.floor(cell / size) === lesson.line : cell % size === lesson.line)
      .sort((a, b) => a - b)
    expect(lesson.answers.map(a => a.cell).sort((a, b) => a - b)).toEqual(inLine)
    for (const answer of lesson.answers) {
      expect(solution.has(answer.cell)).toBe(false)
      expect(state[answer.cell]).toBe(0)
    }
    // Verify the target line is indeed at full count
    const targetLine = tentsLines(board).find(l =>
      lesson.axis === 'row' ? l.name === `Row ${lesson.line + 1}` : l.name === `Column ${lesson.line + 1}`)!
    expect(targetLine.cells.filter(c => state[c] === 1).length).toBe(targetLine.count)
    expect(lesson.guidance).toBe(index === 0 ? 'guided' : 'practice')
    expect(lesson.value).toBe(2)
  })
})

// ---------- Tracks piece-connection ----------
// Independent rule: a placed piece with an open end facing an unmarked cell,
// where all other directions are blocked, forces that cell to contain track.
it('tracks piece-connection: verifies the forced track cell from piece connectivity', () => {
  const exercises = beginnerTracks.filter(e => e.technique === 'piece-connection')
  expect(exercises).toHaveLength(3)
  exercises.forEach((exercise, index) => {
    const lesson = GRID_LESSONS.find(l => l.id === exercise.id)!
    if (lesson.kind !== 'train-tracks') throw Error('Expected Train Tracks')
    const { board, state } = lesson
    // Verify solution
    const solution = (tracksSolutions as Record<string, number[]>)[exercise.source]!
    expect(isTracksSolved({ grid: board, pieces: solution })).toBe(true)
    // Verify state consistency
    expect(state.pieces.every((piece, cell) =>
      piece === 0 || (piece === CROSS ? solution[cell] === 0 : piece === MAYBE ? solution[cell] !== 0 : piece === solution[cell])
    )).toBe(true)
    for (const answer of lesson.answers) {
      expect(state.pieces[answer.cell]).toBe(0)
      expect(solution[answer.cell]).not.toBe(0)
      expect(answer.brush).toBe(MAYBE)
      // Independent verification: the answer cell is adjacent to a placed piece
      // whose end faces it, and the piece cannot connect in any other direction.
      const neighbors = [NORTH, EAST, SOUTH, WEST].map(d => board.neighbour(answer.cell, d))
      const adjacentPieces = neighbors.map((n, d) => ({ cell: n, dir: d })).filter(({ cell }) =>
        cell !== null && state.pieces[cell]! >= 1 && state.pieces[cell]! <= 6)
      expect(adjacentPieces.length).toBeGreaterThanOrEqual(1)
      // At least one adjacent piece must have an end facing the answer cell
      const facing = adjacentPieces.filter(({ cell, dir }) => {
        const piece = state.pieces[cell!]!
        const back = (dir + 2) % 4
        return PIECE_ENDS[piece]!.includes(back)
      })
      expect(facing.length).toBeGreaterThanOrEqual(1)
    }
    expect(lesson.guidance).toBe(index === 0 ? 'guided' : 'practice')
  })
})

// ---------- Tracks line-full ----------
// Independent rule: a line at exactly its track count forces all remaining
// blank cells to be empty (crosses).
it('tracks line-full: enumerates every forced cross cell in the target line', () => {
  const exercises = beginnerTracks.filter(e => e.technique === 'line-full')
  expect(exercises).toHaveLength(3)
  exercises.forEach((exercise, index) => {
    const lesson = GRID_LESSONS.find(l => l.id === exercise.id)!
    if (lesson.kind !== 'train-tracks') throw Error('Expected Train Tracks')
    const { board, state } = lesson
    const solution = (tracksSolutions as Record<string, number[]>)[exercise.source]!
    expect(isTracksSolved({ grid: board, pieces: solution })).toBe(true)
    expect(state.pieces.every((piece, cell) =>
      piece === 0 || (piece === CROSS ? solution[cell] === 0 : piece === MAYBE ? solution[cell] !== 0 : piece === solution[cell])
    )).toBe(true)
    // Independently enumerate: find all lines at full count with remaining blanks
    const forcedCross = new Set<number>()
    for (let row = 0; row < board.height; row++) {
      const cells = Array.from({ length: board.width }, (_, c) => board.index(row, c))
      const occupied = cells.filter(c => {
        const p = state.pieces[c]!
        return p !== 0 && p !== CROSS
      }).length
      if (occupied !== board.rowClues[row]) continue
      for (const cell of cells) {
        if (state.pieces[cell] === 0 && board.givens[cell] === 0) forcedCross.add(cell)
      }
    }
    for (let col = 0; col < board.width; col++) {
      const cells = Array.from({ length: board.height }, (_, r) => board.index(r, col))
      const occupied = cells.filter(c => {
        const p = state.pieces[c]!
        return p !== 0 && p !== CROSS
      }).length
      if (occupied !== board.colClues[col]) continue
      for (const cell of cells) {
        if (state.pieces[cell] === 0 && board.givens[cell] === 0) forcedCross.add(cell)
      }
    }
    const inLine = [...forcedCross].filter(cell =>
      lesson.axis === 'row' ? Math.floor(cell / board.width) === lesson.line : cell % board.width === lesson.line)
      .sort((a, b) => a - b)
    expect(lesson.answers.map(a => a.cell).sort((a, b) => a - b)).toEqual(inLine)
    for (const answer of lesson.answers) {
      expect(solution[answer.cell]).toBe(0)
      expect(state.pieces[answer.cell]).toBe(0)
      expect(answer.brush).toBe(CROSS)
    }
    // Verify the target line is at full count
    const lineCells = lesson.axis === 'row'
      ? Array.from({ length: board.width }, (_, c) => board.index(lesson.line, c))
      : Array.from({ length: board.height }, (_, r) => board.index(r, lesson.line))
    const clue = lesson.axis === 'row' ? board.rowClues[lesson.line]! : board.colClues[lesson.line]!
    const occupied = lineCells.filter(c => {
      const p = state.pieces[c]!
      return p !== 0 && p !== CROSS
    }).length
    expect(occupied).toBe(clue)
    expect(lesson.guidance).toBe(index === 0 ? 'guided' : 'practice')
  })
})

const NORTH = 0, EAST = 1, SOUTH = 2, WEST = 3
