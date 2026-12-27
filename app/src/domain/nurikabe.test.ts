import { expect, it } from 'vitest'
import raw from '../data/nurikabe-previews.json'
import proof from '@shared/docs/measurements/nurikabe-preview.json'
import { createNurikabeGame, editNurikabeCell, inspectNurikabeIsland, isNurikabeGame, isNurikabeSolved, nurikabeConflicts, parseNurikabeBoard, parseNurikabeBoards, type NurikabeGame } from './nurikabe'

const boards = parseNurikabeBoards(raw)
it('recognizes the independently certified boards from sea shading alone, with optional land dots', () => {
  for (const board of boards) {
    const sample = proof.samples.find(sample => sample.id === board.id)!
    const shaded: NurikabeGame = sample.solution.map((mark, cell) => mark === 0 ? 1 : board.clues[cell] ? 2 : 0)
    expect(shaded).toContain(0)
    expect(isNurikabeSolved(board, shaded)).toBe(true)
    expect(isNurikabeSolved(board, shaded.map(mark => mark === 0 ? 2 : mark))).toBe(true)
    expect(nurikabeConflicts(board, shaded).size).toBe(0)
    const sea = shaded.indexOf(1)
    expect(isNurikabeSolved(board, editNurikabeCell(board, shaded, sea, 0))).toBe(false)
    expect(isNurikabeSolved(board, createNurikabeGame(board))).toBe(false)
  }
})

it('highlights only confirmed local contradictions, allowing unfinished connectivity and clue-less land notes', () => {
  const board = parseNurikabeBoard({ id: 'nurikabe-preview-1', size: 3, clues: [1, 0, 1, 0, 0, 0, 1, 0, 1] })
  let game = createNurikabeGame(board)
  game = editNurikabeCell(board, game, 1, 1)
  game = editNurikabeCell(board, game, 7, 1)
  game = editNurikabeCell(board, game, 4, 2)
  expect(nurikabeConflicts(board, game).size).toBe(0)
  expect(isNurikabeSolved(board, game)).toBe(false)
  expect([...nurikabeConflicts(board, editNurikabeCell(board, game, 1, 2))].sort()).toEqual([0, 1, 2, 4])
  const square = parseNurikabeBoard({ id: 'nurikabe-preview-2', size: 3, clues: [0, 0, 0, 0, 0, 0, 0, 0, 1] })
  const sea: NurikabeGame = [1, 1, 0, 1, 1, 0, 0, 0, 2]
  expect([...nurikabeConflicts(square, sea)]).toEqual([0, 1, 3, 4])
  expect(isNurikabeSolved(square, sea)).toBe(false)
})

it('rejects an oversized island, disconnected sea, merged clues and unnumbered islands at completion', () => {
  const board = parseNurikabeBoard({ id: 'nurikabe-preview-1', size: 3, clues: [1, 0, 1, 0, 0, 0, 1, 0, 1] })
  const solved: NurikabeGame = [2, 1, 2, 1, 1, 1, 2, 1, 2]
  expect(isNurikabeSolved(board, solved)).toBe(true)
  for (const cell of [1, 3, 4, 5, 7]) expect(isNurikabeSolved(board, editNurikabeCell(board, solved, cell, 0))).toBe(false)
  expect(nurikabeConflicts(board, editNurikabeCell(board, solved, 1, 2))).toEqual(new Set([0, 1, 2]))
})

it('protects clues and validates the preview and save boundaries, including sparse arrays', () => {
  const board = boards[0]!, game = createNurikabeGame(board)
  expect(editNurikabeCell(board, game, 0, 1)).toBe(game)
  expect(editNurikabeCell(board, game, -1, 1)).toBe(game)
  expect(isNurikabeGame(board, Array(board.size ** 2))).toBe(false)
  const sparse = Array<number>(25); sparse[0] = 1
  for (const entry of [{ ...raw[0], answer: [] }, { ...raw[0], clues: sparse }, { ...raw[0], size: 1 }, { ...raw[0], clues: [1] }, { ...raw[0], id: '2026-10-23-nurikabe' }]) {
    expect(() => parseNurikabeBoard(entry)).toThrow()
  }
  expect(() => parseNurikabeBoards([raw[0], raw[0]])).toThrow()
})

it('inspects the marked-land island around a clue without counting unknown cells', () => {
  const board = parseNurikabeBoard({ id: 'nurikabe-preview-1', size: 3, clues: [2, 0, 0, 0, 0, 0, 0, 0, 1] })
  // Non-clue cells, out-of-range cells and unmarked clues inspect nothing.
  expect(inspectNurikabeIsland(board, createNurikabeGame(board), 1)).toBeNull()
  expect(inspectNurikabeIsland(board, createNurikabeGame(board), -1)).toBeNull()
  expect(inspectNurikabeIsland(board, createNurikabeGame(board), 9)).toBeNull()
  expect(inspectNurikabeIsland(board, [0, 0, 0, 0, 0, 0, 0, 0, 0] satisfies NurikabeGame, 0)).toBeNull()

  // A fresh game counts only the clue itself; unmarked neighbours are unknown.
  let game = createNurikabeGame(board)
  expect(inspectNurikabeIsland(board, game, 0)).toEqual({
    cells: [0], clues: [0], count: 1, target: 2, enclosed: false, state: 'progress',
  })

  // Land dots join the island; a land dot away from it does not.
  game = editNurikabeCell(board, game, 1, 2)
  game = editNurikabeCell(board, game, 8, 2)
  const growing = inspectNurikabeIsland(board, game, 0)!
  expect(growing.cells).toEqual([0, 1])
  expect(growing.count).toBe(2)
  // At the target size but still open: neighbours 2, 3 and 4 are undecided.
  expect(growing.state).toBe('at-size')
  expect(growing.enclosed).toBe(false)

  // Sealing every neighbour with sea makes the same island genuinely complete.
  for (const cell of [2, 3, 4]) game = editNurikabeCell(board, game, cell, 1)
  const sealed = inspectNurikabeIsland(board, game, 0)!
  expect(sealed.state).toBe('complete')
  expect(sealed.enclosed).toBe(true)
  expect(sealed.count).toBe(2)

  // One more land dot on the island exceeds the target.
  const merged = editNurikabeCell(board, game, 2, 2)
  expect(inspectNurikabeIsland(board, merged, 0)?.state).toBe('over')
  expect(inspectNurikabeIsland(board, merged, 0)?.count).toBe(3)
})

it('reports connected clues as a conflict, not a completion', () => {
  const board = parseNurikabeBoard({ id: 'nurikabe-preview-2', size: 3, clues: [1, 1, 0, 0, 0, 0, 0, 0, 0] })
  const game = createNurikabeGame(board)
  const inspection = inspectNurikabeIsland(board, game, 0)!
  expect(inspection.cells).toEqual([0, 1])
  expect(inspection.clues).toEqual([0, 1])
  expect(inspection.state).toBe('conflict')
  // Even at matching counts the merge is a conflict, never 'complete'.
  expect(inspection.count).toBe(2)
  expect(inspectNurikabeIsland(board, game, 1)?.state).toBe('conflict')
})

it('treats a board-edge island as enclosed once its in-board neighbours are sea', () => {
  const board = parseNurikabeBoard({ id: 'nurikabe-preview-3', size: 3, clues: [1, 0, 0, 0, 0, 0, 0, 0, 0] })
  let game = createNurikabeGame(board)
  expect(inspectNurikabeIsland(board, game, 0)?.state).toBe('at-size')
  game = editNurikabeCell(board, game, 1, 1)
  expect(inspectNurikabeIsland(board, game, 0)?.state).toBe('at-size')
  game = editNurikabeCell(board, game, 3, 1)
  const inspection = inspectNurikabeIsland(board, game, 0)!
  expect(inspection.state).toBe('complete')
  expect(inspection.enclosed).toBe(true)
})

it('accepts every certified daily answer with optional land notes using the browser encoding', async () => {
  const { default: proof } = await import('@shared/docs/measurements/daily-nurikabe-launch.json')
  const { NurikabeGrid } = await import('./nurikabe')
  for (const sample of proof.samples) {
    const board = new NurikabeGrid(sample.id, sample.size, sample.clues)
    const seaOnly = sample.solution.map((value, cell) => value === 0 ? 1 : board.clues[cell] ? 2 : 0) satisfies NurikabeGame
    expect(isNurikabeSolved(board, seaOnly)).toBe(true)
    const explicit = sample.solution.map(value => value === 0 ? 1 : 2) satisfies NurikabeGame
    expect(isNurikabeSolved(board, explicit)).toBe(true)
  }
})

it('distinguishes a sealed island that cannot reach its target from ordinary progress', () => {
  const board = parseNurikabeBoard({ id: 'nurikabe-preview-4', size: 3, clues: [5, 0, 0, 0, 0, 0, 0, 0, 1] })
  let game = createNurikabeGame(board)
  game = editNurikabeCell(board, game, 1, 2)
  // Open island below target with undecided neighbours: ordinary progress.
  const open = inspectNurikabeIsland(board, game, 0)!
  expect(open.state).toBe('progress')
  expect(open.enclosed).toBe(false)
  // Seal every neighbour with sea: 2 of 5 can no longer grow.
  for (const cell of [2, 3, 4]) game = editNurikabeCell(board, game, cell, 1)
  const sealed = inspectNurikabeIsland(board, game, 0)!
  expect(sealed.state).toBe('sealed')
  expect(sealed.enclosed).toBe(true)
  expect(sealed.count).toBe(2)
  expect(sealed.target).toBe(5)
  // Unsealing one neighbour returns it to ordinary progress.
  const reopened = inspectNurikabeIsland(board, editNurikabeCell(board, game, 4, 0), 0)!
  expect(reopened.state).toBe('progress')
  expect(reopened.enclosed).toBe(false)
})
