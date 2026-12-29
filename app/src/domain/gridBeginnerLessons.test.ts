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
// orthogonally adjacent unmarked cells to be sea. The test parses the island
// named in the prompt and proves every answer is adjacent to that specific
// island, not just to any completed island.
it('nurikabe island-complete: every answer is adjacent to the island named in the prompt', () => {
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
    const size = board.size
    // Parse the island named in the prompt: "The island at row X, column Y has all N of its cells."
    const named = lesson.prompt?.match(/The island at row (\d+), column (\d+) has all (\d+) of its cells/)
    expect(named, `prompt names the island: ${lesson.prompt}`).toBeTruthy()
    if (!named) throw Error('Expected a named island in the prompt')
    const clueCell = (Number(named[1]) - 1) * size + (Number(named[2]) - 1)
    const target = Number(named[3])
    expect(board.clues[clueCell]).toBe(target)
    // Flood-fill the named island's land group from the current marks
    expect(state[clueCell]).toBe(2)
    const group = [clueCell], seen = new Set(group)
    for (const cur of group) for (const next of nurikabeNeighbours(size, cur)) {
      if (state[next] === 2 && !seen.has(next)) { seen.add(next); group.push(next) }
    }
    // The named island is complete: exactly its clue count of land cells
    expect(group.length).toBe(target)
    // Its unmarked orthogonal boundary, restricted to the target line, is exactly the answers
    const boundary = [...new Set(group.flatMap(c => nurikabeNeighbours(size, c)))]
      .filter(c => !group.includes(c) && state[c] === 0)
    const inLine = boundary.filter(cell =>
      lesson.axis === 'row' ? Math.floor(cell / size) === lesson.line : cell % size === lesson.line)
      .sort((a, b) => a - b)
    expect(lesson.answers.map(a => a.cell).sort((a, b) => a - b)).toEqual(inLine)
    expect(inLine.length).toBeGreaterThan(0)
    for (const answer of lesson.answers) {
      // Every answer is orthogonally adjacent to the named island
      expect(group.some(c => nurikabeNeighbours(size, c).includes(answer.cell))).toBe(true)
      // Support is exactly the named island's cells
      expect([...answer.support].sort((a, b) => a - b)).toEqual([...group].sort((a, b) => a - b))
      expect(solved.cells[answer.cell]).toBe(1)
      expect(state[answer.cell]).toBe(0)
    }
    // No other completed island contributes boundary cells in the target line,
    // so the named island alone explains every accepted answer
    const groups: number[][] = [], allSeen = new Set<number>()
    for (let cell = 0; cell < state.length; cell++) if (state[cell] === 2 && !allSeen.has(cell)) {
      const g = [cell]; allSeen.add(cell)
      for (const cur of g) for (const next of nurikabeNeighbours(size, cur)) {
        if (state[next] === 2 && !allSeen.has(next)) { allSeen.add(next); g.push(next) }
      }
      groups.push(g)
    }
    for (const g of groups) {
      if (g.includes(clueCell)) continue
      const clue = g.find(c => board.clues[c]! > 0)
      if (clue === undefined || g.length !== board.clues[clue]!) continue
      const otherBoundary = [...new Set(g.flatMap(c => nurikabeNeighbours(size, c)))]
        .filter(c => !g.includes(c) && state[c] === 0)
        .filter(cell => lesson.axis === 'row' ? Math.floor(cell / size) === lesson.line : cell % size === lesson.line)
      expect(otherBoundary, `no other completed island forces cells in the target line`).toEqual([])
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
// Independent rule: a fixed piece's open end must be met in the finished
// route, so the cell it faces must contain track joining it. The test parses
// the source cell and directions narrated in the reason and proves each
// against the board, the state and the verified solution.
it('tracks piece-connection: narrated source and directions match the accepted target', () => {
  const exercises = beginnerTracks.filter(e => e.technique === 'piece-connection')
  expect(exercises).toHaveLength(3)
  const dirIndex = (name: string) => ['north', 'east', 'south', 'west'].indexOf(name)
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
    // The explanation states what the rule establishes; it must not claim the
    // direction is unfixed without proof
    expect(lesson.reason).not.toContain('direction is not yet fixed')
    expect(lesson.reason).not.toContain('a east connection')
    // Parse the narration: "The fixed track at row X, column Y has an open end
    // facing DIR, toward row A, column B. ... joining it from the DIR2."
    const narrated = lesson.reason.match(/The fixed track at row (\d+), column (\d+) has an open end facing (north|east|south|west), toward row (\d+), column (\d+)\..*joining it from the (north|east|south|west)/)
    expect(narrated, `reason narrates source and directions: ${lesson.reason}`).toBeTruthy()
    if (!narrated) throw Error('Expected narrated source and directions in the reason')
    const source = (Number(narrated[1]) - 1) * board.width + (Number(narrated[2]) - 1)
    const facing = dirIndex(narrated[3]!)
    const target = (Number(narrated[4]) - 1) * board.width + (Number(narrated[5]) - 1)
    const joining = dirIndex(narrated[6]!)
    expect(facing).toBeGreaterThanOrEqual(0)
    expect(joining).toBe((facing + 2) % 4)
    for (const answer of lesson.answers) {
      expect(state.pieces[answer.cell]).toBe(0)
      expect(solution[answer.cell]).not.toBe(0)
      expect(answer.brush).toBe(MAYBE)
      // The narrated target is the accepted answer cell
      expect(target).toBe(answer.cell)
      // The narrated source is the supporting fixed piece
      expect(answer.support).toContain(source)
      const sourcePiece = state.pieces[source]!
      expect(sourcePiece).toBeGreaterThanOrEqual(1)
      expect(sourcePiece).toBeLessThanOrEqual(6)
      expect(board.givens[source]).toBe(sourcePiece) // a fixed given, not a player mark
      // The source piece has an end facing the answer cell
      expect(PIECE_ENDS[sourcePiece]!).toContain(facing)
      expect(board.neighbour(source, facing)).toBe(answer.cell)
      // The answer cell is unmarked, so that end is genuinely open
      // The verified solution meets the end from the narrated joining side
      expect(PIECE_ENDS[solution[answer.cell]!]!).toContain(joining)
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

// ---------- Tracks beginner answer brushes ----------
// The lesson page acknowledges an alternate forced cell only when the
// requested interpretation is unambiguous (a single CROSS or MAYBE answer
// brush). An exact oriented piece would need an orientation proof, so every
// Beginner tracks answer must use CROSS or MAYBE — pinned here at family
// level so a future fixture with an oriented brush fails loudly.
it('tracks beginner: every answer brush is CROSS or MAYBE, never an exact oriented piece', () => {
  const exercises = beginnerTracks.filter(e => e.technique === 'piece-connection' || e.technique === 'line-full')
  expect(exercises).toHaveLength(6)
  for (const exercise of exercises) {
    const lesson = GRID_LESSONS.find(l => l.id === exercise.id)!
    if (lesson.kind !== 'train-tracks') throw Error('Expected Train Tracks')
    expect(lesson.answers.length).toBeGreaterThan(0)
    for (const answer of lesson.answers) {
      expect([CROSS, MAYBE], `${lesson.id} cell ${answer.cell} brush`).toContain(answer.brush)
    }
  }
})
