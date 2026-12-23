// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EnclosureGrid } from '../domain/enclosure'
import { EnclosureBoard } from './EnclosureBoard'

let container: HTMLDivElement, root: Root
beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove() })
const cell = (index: number) => container.querySelector<HTMLButtonElement>(`[data-cell="${index}"]`)!

function weightedGrid() {
  // 5x5 board with bonus at 7, penalty at 8, portal between 11 and 17.
  const water = Array.from({ length: 25 }, (_, i) => i).filter(c => ![6, 7, 8, 11, 12, 17, 18].includes(c))
  return new EnclosureGrid(5, water, 6, 2, null, {
    version: 2,
    tiles: [[7, 5], [8, -3]],
    portal: [11, 17],
  })
}

it('renders bonus tiles with signed labels and data attributes', async () => {
  const grid = weightedGrid()
  await act(async () => root.render(<EnclosureBoard grid={grid} walls={[]} reachable={[6, 7]} enclosed={false} instructionsId="help" onToggle={() => {}} />))
  expect(cell(7).dataset['tile']).toBe('bonus')
  expect(cell(7).getAttribute('aria-label')).toMatch(/tile \+5/i)
  expect(cell(7).querySelector('.enclosure-tile-bonus')?.textContent).toBe('+5')
})

it('renders penalty tiles with signed labels and data attributes', async () => {
  const grid = weightedGrid()
  await act(async () => root.render(<EnclosureBoard grid={grid} walls={[]} reachable={[6, 8]} enclosed={false} instructionsId="help" onToggle={() => {}} />))
  expect(cell(8).dataset['tile']).toBe('penalty')
  expect(cell(8).getAttribute('aria-label')).toMatch(/tile -3/i)
  expect(cell(8).querySelector('.enclosure-tile-penalty')?.textContent).toBe('-3')
})

it('renders portal endpoints with matching labels and protected status', async () => {
  const grid = weightedGrid()
  await act(async () => root.render(<EnclosureBoard grid={grid} walls={[]} reachable={[6, 11, 17]} enclosed={false} instructionsId="help" onToggle={() => {}} />))
  expect(cell(11).dataset['portal']).toBe('a')
  expect(cell(17).dataset['portal']).toBe('b')
  expect(cell(11).getAttribute('aria-label')).toMatch(/portal A, protected/i)
  expect(cell(17).getAttribute('aria-label')).toMatch(/portal B, protected/i)
  expect(cell(11).getAttribute('aria-readonly')).toBe('true')
  expect(cell(17).getAttribute('aria-readonly')).toBe('true')
})

it('does not toggle walls on portal endpoints', async () => {
  const grid = weightedGrid()
  const toggle = vi.fn()
  await act(async () => root.render(<EnclosureBoard grid={grid} walls={[]} reachable={[]} enclosed={false} instructionsId="help" onToggle={toggle} />))
  await act(async () => { cell(11).click(); cell(17).click() })
  expect(toggle).not.toHaveBeenCalled()
})

it('allows walling bonus and penalty tiles', async () => {
  const grid = weightedGrid()
  const toggle = vi.fn()
  await act(async () => root.render(<EnclosureBoard grid={grid} walls={[]} reachable={[]} enclosed={false} instructionsId="help" onToggle={toggle} />))
  await act(async () => { cell(7).click(); cell(8).click() })
  expect(toggle.mock.calls).toEqual([[7], [8]])
})

it('distinguishes tile and portal marks without relying solely on color', async () => {
  const grid = weightedGrid()
  await act(async () => root.render(<EnclosureBoard grid={grid} walls={[]} reachable={[]} enclosed={false} instructionsId="help" onToggle={() => {}} />))
  // Bonus uses a circle outline, penalty uses a dashed square, portals use A/B letters.
  expect(cell(7).querySelector('.enclosure-tile-bonus')).toBeTruthy()
  expect(cell(8).querySelector('.enclosure-tile-penalty')).toBeTruthy()
  expect(cell(11).querySelector('.enclosure-portal-a')?.textContent).toBe('A')
  expect(cell(17).querySelector('.enclosure-portal-b')?.textContent).toBe('B')
})
