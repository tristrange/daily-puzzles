// @vitest-environment jsdom
import { act } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import raw from '../data/nurikabe-previews.json'
import dailyRaw from '../../../conformance/schema-cases/nurikabe.accept.json'
import dailyProof from '@shared/docs/measurements/daily-nurikabe-launch.json'
import { parsePuzzle, isNurikabePuzzle } from '../domain/puzzle'
import { readStoredStats } from '../lib/stats'
import proof from '@shared/docs/measurements/nurikabe-preview.json'
import { createNurikabeGame, parseNurikabeBoards, type NurikabeGame } from '../domain/nurikabe'
import { readNurikabeProgress, storeNurikabeProgress } from '../lib/nurikabeProgress'
import { NurikabeStage } from './NurikabeStage'

const board = parseNurikabeBoards(raw)[0]!
let container: HTMLDivElement, root: Root
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  Element.prototype.scrollIntoView = vi.fn()
  localStorage.clear()
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks() })
const cell = (index: number) => container.querySelector<HTMLButtonElement>(`[data-cell="${index}"]`)!
const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === text || button.getAttribute('aria-label') === text)!
const click = async (text: string) => { await act(async () => button(text).click()) }
const key = async (index: number, value: string, ctrlKey = false) => {
  await act(async () => cell(index).focus())
  await act(async () => cell(index).dispatchEvent(new KeyboardEvent('keydown', { key: value, ctrlKey, bubbles: true })))
}

it('checks sea and land marks without revealing a cell or using a hint', async () => {
  await act(async () => root.render(<NurikabeStage board={board} />))
  await click('Check')
  expect(container.textContent).toContain('Add a sea or land mark before checking')
  await key(1, 's')
  await key(4, 'l')
  const saved = readNurikabeProgress(board)
  await click('Check')
  expect(container.textContent).toContain('Your sea and land marks agree')
  expect(container.querySelector('[data-hint="target"]')).toBeNull()
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(readNurikabeProgress(board)?.game).toEqual(saved?.game)
  expect(readNurikabeProgress(board)?.hints).toBe(0)
})

it.each([{ cell: 1, key: 'l', mark: '2' }, { cell: 4, key: 's', mark: '1' }])(
  'offers a wrong mark at $cell as an optional, counted correction via Check', async ({ cell: index, key: value, mark }) => {
    await act(async () => root.render(<NurikabeStage board={board} />))
    await key(index, value)
    // Check detects the answer-directed mistake and offers to show it.
    await click('Check')
    expect(container.textContent).toContain('At least one sea or land mark')
    expect(container.querySelector('[data-hint="target"]')).toBeNull()
    expect(readNurikabeProgress(board)?.hints).toBe(0)
    // The Hint button does NOT reveal answer-directed mistakes — it uses
    // public-only reasoning. Verify it never shows 'Show the mistake'.
    await click('Hint')
    expect(container.textContent).not.toContain('Show the mistake')
    // Dismiss any hint or conflict panel that opened.
    const dismiss = [...container.querySelectorAll<HTMLButtonElement>('button')].find(b => b.getAttribute('aria-label') === 'Dismiss hint')
    if (dismiss) await act(async () => dismiss.click())
    // Now use Check → Show the mistake for the answer-directed correction.
    await click('Check')
    await click('Show the mistake')
    expect(cell(index).dataset['hint']).toBe('target')
    // Hint count includes both the earlier Hint click and this correction.
    expect(readNurikabeProgress(board)?.hints).toBeGreaterThanOrEqual(1)
    expect(button('Hint').getAttribute('aria-expanded')).toBe('false')
    expect(button('Hint').hasAttribute('aria-controls')).toBe(false)
    await click('Apply move')
    expect(cell(index).dataset['mark']).toBe('0')
    expect(document.activeElement).toBe(button('Check'))
    await click('Undo')
    expect(cell(index).dataset['mark']).toBe(mark)
  },
)

it('returns focus to Check when a revealed correction is dismissed', async () => {
  await act(async () => root.render(<NurikabeStage board={board} />))
  await key(1, 'l'); await click('Check'); await click('Show the mistake'); await click('Dismiss hint')
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(document.activeElement).toBe(button('Check'))
  expect(readNurikabeProgress(board)?.hints).toBe(1)
})

it('clears a check after a changed mark, undo, redo or confirmed reset', async () => {
  await act(async () => root.render(<NurikabeStage board={board} />))
  const result = () => container.querySelector('.game-check-result')
  await key(1, 's'); await click('Check')
  expect(result()?.textContent).toContain('Your sea and land marks agree')
  await key(2, 's')
  expect(result()?.textContent).toBe('')
  await click('Check'); await click('Undo')
  expect(result()?.textContent).toBe('')
  await click('Check'); await click('Redo')
  expect(result()?.textContent).toBe('')
  await click('Check')
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await click('Reset')
  expect(result()?.textContent).toBe('')
})

it('does not claim a position is correct when its solution is not verified', async () => {
  const ambiguous = { id: 'test', size: 2, clues: [2, 0, 0, 0] }
  await act(async () => root.render(<NurikabeStage board={ambiguous} />))
  await key(1, 's')
  await click('Check')
  expect(container.textContent).toContain('could not verify a unique solution')
  expect(container.querySelector('[data-hint="target"]')).toBeNull()
  expect(container.textContent).toContain('Hints used: 0')
})

it('supports keyboard and virtual clicks, immutable clues, saved Undo/Redo and confirmed Reset', async () => {
  await act(async () => root.render(<NurikabeStage board={board} />))
  expect(button('Reset').disabled).toBe(true)
  await key(0, 's')
  expect(button('Undo').disabled).toBe(true)
  await key(1, 'l')
  expect(readNurikabeProgress(board)?.game[1]).toBe(2)
  await key(1, 'z', true)
  expect(readNurikabeProgress(board)?.game[1]).toBe(0)
  await click('Redo')
  expect(readNurikabeProgress(board)?.game[1]).toBe(2)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await click('Reset'); expect(readNurikabeProgress(board)?.game[1]).toBe(2)
  confirm.mockReturnValue(true)
  await click('Reset'); expect(button('Reset').disabled).toBe(true)
  await click('Undo'); expect(readNurikabeProgress(board)?.game[1]).toBe(2)
  await act(async () => cell(2).click())
  expect(readNurikabeProgress(board)?.game[2]).toBe(1)
  await key(2, 'End')
  expect(document.activeElement).toBe(cell(4))
  await act(async () => root.unmount()); root = createRoot(container)
  await act(async () => root.render(<NurikabeStage board={board} />))
  expect(cell(1).getAttribute('aria-label')).toContain('Land')
  expect(button('Undo').disabled).toBe(true)
})

it('commits a painted stroke as one history entry and rolls back interrupted or multitouch gestures', async () => {
  await act(async () => root.render(<NurikabeStage board={board} />))
  const grid = container.querySelector<HTMLElement>('[role="grid"]')!
  Object.assign(grid, { setPointerCapture: () => {}, hasPointerCapture: () => false })
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: (x: number) => cell(x) })
  const pointer = async (type: string, index: number, id = 1) => {
    const event = new MouseEvent(type, { bubbles: true, clientX: index, button: 0 })
    Object.defineProperty(event, 'pointerId', { value: id })
    await act(async () => grid.dispatchEvent(event))
  }
  await pointer('pointerdown', 1)
  await key(1, 'h')
  await click('Check')
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(container.querySelector('.game-check-result')?.textContent).toBe('')
  expect(container.textContent).toContain('Hints used: 0')
  await pointer('pointermove', 2); await pointer('pointermove', 3)
  expect(cell(3).getAttribute('aria-label')).toContain('fixed land')
  await pointer('pointercancel', 2)
  expect(readNurikabeProgress(board)?.game).toEqual(createNurikabeGame(board))
  expect(button('Undo').disabled).toBe(true)
  await pointer('pointerdown', 1); await pointer('pointermove', 2); await pointer('pointerdown', 5, 2)
  expect(readNurikabeProgress(board)?.game).toEqual(createNurikabeGame(board))
  await pointer('pointerdown', 1); await pointer('pointermove', 2); await pointer('pointermove', 1); await pointer('pointerup', 2)
  expect(readNurikabeProgress(board)?.game.slice(1, 3)).toEqual([1, 1])
  await click('Undo')
  expect(readNurikabeProgress(board)?.game).toEqual(createNurikabeGame(board))
  expect(button('Undo').disabled).toBe(true)
  await click('Redo')
  await pointer('pointerdown', 5); await pointer('pointermove', 7)
  await key(7, 'z', true)
  expect(readNurikabeProgress(board)?.game).toEqual(createNurikabeGame(board))
})

it('completes from sea shading, locks the result and clears only its preview save', async () => {
  const solution: NurikabeGame = proof.samples[0]!.solution.map((mark, cell) => mark === 0 ? 1 : board.clues[cell] ? 2 : 0)
  const last = solution.lastIndexOf(1), unfinished = solution.map((mark, cell) => cell === last ? 0 : mark)
  storeNurikabeProgress(board, unfinished, { elapsedMs: 5000 }, 0)
  localStorage.setItem('daily-puzzles.stats', 'keep')
  await act(async () => root.render(<NurikabeStage board={board} />))
  await key(last, 's')
  expect(container.querySelector('.nurikabe-feedback[role="status"]')?.textContent).toContain('Solved in 0:05')
  expect(button('Undo').disabled).toBe(true)
  expect(button('Reset').disabled).toBe(true)
  expect(readNurikabeProgress(board)).toBeNull()
  expect(localStorage.getItem(`daily-puzzles.nurikabe-preview.v1.${board.id}`)).toBeNull()
  expect(localStorage.getItem('daily-puzzles.stats')).toBe('keep')
  expect(container.querySelector('[role="gridcell"]')?.getAttribute('aria-readonly')).toBe('true')
})

it('warns when saving is blocked but keeps editing usable', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('blocked') })
  await act(async () => root.render(<NurikabeStage board={board} />))
  await key(1, 's')
  expect(container.textContent).toContain('Progress can’t be saved')
  expect(cell(1).dataset['mark']).toBe('1')
  await click('Undo')
  expect(cell(1).dataset['mark']).toBe('0')
})

it('Check reveals nothing and charges nothing when the solution cannot be verified', async () => {
  const ambiguous = { id: 'test', size: 2, clues: [2, 0, 0, 0] }
  await act(async () => root.render(<NurikabeStage board={ambiguous} />))
  // Make a mark first so Check has something to validate.
  await key(1, 's')
  // Check path: the solver cannot verify uniqueness, so Check reports it.
  await click('Check')
  expect(container.textContent).toContain('could not verify a unique solution')
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(container.querySelector('[data-hint="target"]')).toBeNull()
  expect(container.textContent).toContain('Hints used: 0')
  // Hint path: public-only, never calls the solver. It offers a deduction
  // or honest stall — never an 'unverified' message.
  await click('Hint')
  expect(container.textContent).not.toContain('could not verify')
})

it('records only the first daily solve, shares the result and keeps preview saves separate', async () => {
  vi.spyOn(performance, 'now').mockReturnValue(1000)
  const puzzle = parsePuzzle(dailyRaw)
  if (!isNurikabePuzzle(puzzle)) throw Error('Nurikabe fixture required')
  const answer = dailyProof.samples.find(sample => sample.id === '2026-10-25-nurikabe')
  if (!answer) throw Error('Nurikabe proof required')
  const launchPuzzle = parsePuzzle({ ...dailyRaw, seed: answer.seed, board: { size: 7, clues: answer.clues } })
  if (!isNurikabePuzzle(launchPuzzle)) throw Error('Nurikabe fixture required')
  const dailyBoard = launchPuzzle.board
  const solvedGame: NurikabeGame = answer.solution.map(mark => mark === 0 ? 1 : 2)
  const last = solvedGame.lastIndexOf(1)
  const unfinished = solvedGame.map((mark, index) => index === last ? 0 : mark)
  storeNurikabeProgress(dailyBoard, unfinished, { elapsedMs: 65000, attemptElapsedMs: 12000 }, 2, true)
  storeNurikabeProgress(board, createNurikabeGame(board), { elapsedMs: 3333 }, 0)
  const originalPreview = localStorage.getItem(`daily-puzzles.nurikabe-preview.v1.${board.id}`)
  await act(async () => root.render(<MemoryRouter><NurikabeStage board={dailyBoard} puzzle={launchPuzzle} /></MemoryRouter>))
  await click('Hint')
  expect(container.textContent).toContain('Hints used: 3')
  await click('Apply move')
  expect(readStoredStats()).toHaveLength(1)
  expect(readStoredStats()[0]).toMatchObject({ id: launchPuzzle.id, puzzleType: 'nurikabe', elapsedMs: 65000, attemptElapsedMs: 12000, hints: 3 })
  expect(button('Hint').disabled).toBe(true)
  expect(localStorage.getItem(`daily-puzzles.nurikabe.v1.${dailyBoard.id}`)).toBeNull()
  expect(localStorage.getItem(`daily-puzzles.nurikabe-preview.v1.${board.id}`)).toBe(originalPreview)
  await click('Copy result')
  expect(container.querySelector('textarea')?.value).toContain('Nurikabe 7×7')
  expect(container.querySelector('textarea')?.value).toContain('3 hints')
  expect(container.querySelector('textarea')?.value).not.toContain('🟦')
  await click('Copy with solution')
  expect(container.querySelector('textarea')?.value).toContain('🟦')
  await act(async () => root.unmount()); root = createRoot(container)
  storeNurikabeProgress(dailyBoard, unfinished, { elapsedMs: 1000 }, 0, true)
  await act(async () => root.render(<MemoryRouter><NurikabeStage board={dailyBoard} puzzle={launchPuzzle} /></MemoryRouter>))
  await key(last, 's')
  expect(readStoredStats()).toHaveLength(1)
  expect(readStoredStats()[0]?.elapsedMs).toBe(65000)
  expect(readStoredStats()[0]?.hints).toBe(3)
  expect(container.textContent).toContain('your first solve, 1:05, still counts')
})

it('keeps hint count accurate, counts Check-revealed corrections and deductions, and clears stale panels through history and reload', async () => {
  await act(async () => root.render(<NurikabeStage board={board} />))
  await key(1, 'l')
  // Hint path is public-only: a wrong mark that creates a visible conflict
  // shows a conflict panel (not counted as a hint) with visible evidence.
  await key(1, 'h')
  expect(container.textContent).not.toContain('Show the mistake')
  // Conflict panels do not increment the hint count — only proven hints do.
  expect(readNurikabeProgress(board)?.hints).toBe(0)
  // Dismiss the conflict panel, then use Check → Show the mistake for the
  // answer-directed correction flow.
  const dismiss = [...container.querySelectorAll<HTMLButtonElement>('button')].find(b => b.getAttribute('aria-label') === 'Dismiss hint')
  if (dismiss) await act(async () => dismiss.click())
  await click('Check')
  await click('Show the mistake')
  expect(cell(1).dataset['hint']).toBe('target')
  expect(cell(1).dataset['mark']).toBe('2')
  expect(readNurikabeProgress(board)?.hints).toBe(1)
  await click('Apply move')
  expect(cell(1).dataset['mark']).toBe('0')
  await click('Undo')
  expect(cell(1).dataset['mark']).toBe('2')
  expect(container.querySelector('.hint-panel')).toBeNull()
  await click('Redo')
  // Clear the wrong mark, then Hint offers a real deduction.
  await key(1, '0')
  await click('Hint')
  expect(readNurikabeProgress(board)?.hints).toBe(2)
  const target = container.querySelector<HTMLElement>('[data-hint="target"]')!
  const targetButton = container.querySelector<HTMLButtonElement>('.hint-location')!
  await act(async () => targetButton.click())
  expect(document.activeElement).toBe(target)
  await key(Number(target.dataset['cell']), 'Escape')
  expect(container.querySelector('.hint-panel')).toBeNull()
  expect(document.activeElement).toBe(button('Hint'))
  await click('Hint')
  expect(readNurikabeProgress(board)?.hints).toBe(3)
  await click('Apply move')
  await click('Undo'); await click('Redo')
  expect(readNurikabeProgress(board)?.hints).toBe(3)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await click('Reset')
  expect(readNurikabeProgress(board)?.hints).toBe(3)
  confirm.mockReturnValue(true)
  await click('Reset')
  expect(readNurikabeProgress(board)?.hints).toBe(3)
  expect(readNurikabeProgress(board)?.game).toEqual(createNurikabeGame(board))
  await click('Undo')
  const saved = readNurikabeProgress(board)
  await act(async () => root.unmount()); root = createRoot(container)
  await act(async () => root.render(<NurikabeStage board={board} />))
  expect(readNurikabeProgress(board)).toMatchObject({ game: saved?.game, hints: 3 })
  expect(container.textContent).toContain('Hints used: 3')
  await click('Hint')
  await key(2, 's')
  expect(container.querySelector('.hint-panel')).toBeNull()
})

it('inspects a clue island live, toggles, and never mutates progress for inspection alone', async () => {
  await act(async () => root.render(<NurikabeStage board={board} />))
  const size = board.size
  // A clue with target above one, so a fresh island is still in progress.
  const clueCell = board.clues.findIndex(clue => clue >= 2)
  const target = board.clues[clueCell]!
  const row = Math.floor(clueCell / size), col = clueCell % size
  const adjacent = (cell: number) => {
    const r = Math.floor(cell / size), c = cell % size
    return [r > 0 ? cell - size : -1, r + 1 < size ? cell + size : -1,
      c > 0 ? cell - 1 : -1, c + 1 < size ? cell + 1 : -1].filter(next => next >= 0)
  }
  // A non-clue neighbour that touches no other clue, so marking it land
  // grows this island alone instead of merging two clues.
  const neighbour = [row > 0 ? clueCell - size : -1, row + 1 < size ? clueCell + size : -1,
    col > 0 ? clueCell - 1 : -1, col + 1 < size ? clueCell + 1 : -1]
    .find(cell => cell >= 0 && board.clues[cell] === 0
      && adjacent(cell).every(next => next === clueCell || board.clues[next] === 0))!
  const status = () => container.querySelector<HTMLElement>('.nurikabe-island-status')
  expect(status()).toBeNull()

  // Keyboard Enter on the clue inspects; the count starts at the clue alone.
  const savedBefore = readNurikabeProgress(board)
  await key(clueCell, 'Enter')
  expect(status()?.dataset['state']).toBe('progress')
  expect(status()?.textContent).toContain(`1/${target}`)
  expect(cell(clueCell).dataset['island']).toBe('progress')
  expect(cell(clueCell).getAttribute('aria-label')).toContain('selected island')
  expect(cell(clueCell).getAttribute('aria-label')).toContain(`1 of ${target} land cells marked`)
  expect(cell(neighbour).dataset['island']).toBeUndefined()
  expect(button('Undo').disabled).toBe(true)

  // Toggling inspection on and off leaves the saved attempt untouched.
  await key(clueCell, 'Enter')
  expect(status()).toBeNull()
  expect(readNurikabeProgress(board)?.game).toEqual(savedBefore?.game)
  expect(readNurikabeProgress(board)?.hints).toBe(savedBefore?.hints)

  // A virtual click inspects too, and marking land updates the count live.
  await act(async () => cell(clueCell).click())
  expect(status()?.textContent).toContain(`1/${target}`)
  await key(neighbour, 'l')
  expect(status()?.textContent).toContain(`2/${target}`)
  // At the target size but not sealed: the remaining neighbours are undecided.
  expect(status()?.dataset['state']).toBe('at-size')
  expect(cell(neighbour).dataset['island']).toBe('at-size')
  expect(cell(neighbour).getAttribute('aria-label')).toContain('selected island')
  await key(neighbour, 'z', true)
  expect(status()?.textContent).toContain(`1/${target}`)
  expect(status()?.dataset['state']).toBe('progress')
  await click('Redo')
  expect(status()?.textContent).toContain(`2/${target}`)

  // Tapping the same clue toggles off; another clue switches the inspection.
  await act(async () => cell(clueCell).click())
  expect(status()).toBeNull()
  const otherClue = board.clues.findIndex((clue, cell) => clue > 0 && cell !== clueCell)
  await act(async () => cell(otherClue).click())
  expect(status()).not.toBeNull()
  expect(cell(otherClue).dataset['island']).toBeTruthy()
  expect(cell(clueCell).dataset['island']).toBeUndefined()

  // A confirmed Reset clears the inspection along with the board.
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  await click('Reset')
  expect(status()).toBeNull()
  confirm.mockRestore()
})

it('distinguishes at-size, complete, over and connected-clue islands while inspecting', async () => {
  const custom = { id: 'nurikabe-preview-9', size: 3, clues: [2, 0, 0, 0, 0, 0, 0, 0, 1] }
  await act(async () => root.render(<NurikabeStage board={custom} />))
  const status = () => container.querySelector<HTMLElement>('.nurikabe-island-status')!
  await key(0, 'Enter')
  expect(status().dataset['state']).toBe('progress')
  await key(1, 'l')
  expect(status().dataset['state']).toBe('at-size')
  expect(status().textContent).toContain('2/2')
  expect(status().textContent).toContain('not sealed yet')
  for (const cell of [2, 3, 4]) await key(cell, 's')
  expect(status().dataset['state']).toBe('complete')
  expect(status().textContent).toContain('sealed in by sea')
  expect(cell(0).dataset['island']).toBe('complete')
  await key(2, 'l')
  expect(status().dataset['state']).toBe('over')
  expect(status().textContent).toContain('3/2')
  expect(status().textContent).toContain('Over target')
  expect(cell(0).dataset['island']).toBe('over')

  await act(async () => root.unmount()); root = createRoot(container)
  const merged = { id: 'nurikabe-preview-8', size: 3, clues: [1, 1, 0, 0, 0, 0, 0, 0, 0] }
  await act(async () => root.render(<NurikabeStage board={merged} />))
  await key(0, 'Enter')
  expect(status().dataset['state']).toBe('conflict')
  expect(status().textContent).toContain('cannot merge')
  expect(cell(0).dataset['island']).toBe('conflict')
  expect(cell(1).dataset['island']).toBe('conflict')
})

it('flags a sealed island that cannot reach its target while inspecting', async () => {
  const custom = { id: 'nurikabe-preview-7', size: 3, clues: [5, 0, 0, 0, 0, 0, 0, 0, 1] }
  await act(async () => root.render(<NurikabeStage board={custom} />))
  const status = () => container.querySelector<HTMLElement>('.nurikabe-island-status')!
  await key(0, 'Enter')
  await key(1, 'l')
  expect(status().dataset['state']).toBe('progress')
  for (const cell of [2, 3, 4]) await key(cell, 's')
  expect(status().dataset['state']).toBe('sealed')
  expect(status().textContent).toContain('2/5')
  expect(status().textContent).toContain('Sealed too small')
  expect(status().textContent).toContain('cannot grow')
  expect(cell(0).dataset['island']).toBe('sealed')
  expect(cell(1).dataset['island']).toBe('sealed')
  expect(cell(0).getAttribute('aria-label')).toContain('sealed too small')
  // Erasing one sea mark reopens the island to ordinary progress.
  await key(4, '0')
  expect(status().dataset['state']).toBe('progress')
})
