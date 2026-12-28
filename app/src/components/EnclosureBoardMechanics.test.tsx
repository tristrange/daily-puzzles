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

it('marks reachable and unreachable tiles with distinct non-colour cues and accessible state', async () => {
  const grid = weightedGrid()
  // Cell 7 (bonus) reachable, cell 8 (penalty) not reachable.
  await act(async () => root.render(<EnclosureBoard grid={grid} walls={[]} reachable={[6, 7]} enclosed={false} instructionsId="help" onToggle={() => {}} />))
  expect(cell(7).dataset['tileReachable']).toBe('true')
  expect(cell(7).getAttribute('aria-label')).toMatch(/reachable/i)
  expect(cell(7).getAttribute('aria-label')).not.toMatch(/unreachable/i)
  expect(cell(8).dataset['tileReachable']).toBe('false')
  expect(cell(8).getAttribute('aria-label')).toMatch(/unreachable/i)
  // Non-tile cells carry no tile-reachable attribute.
  expect(cell(6).dataset['tileReachable']).toBeUndefined()
})

it('says "walled off" for a walled tile instead of "unreachable"', async () => {
  const grid = weightedGrid()
  await act(async () => root.render(<EnclosureBoard grid={grid} walls={[8]} reachable={[6, 7]} enclosed={false} instructionsId="help" onToggle={() => {}} />))
  expect(cell(8).dataset['tileReachable']).toBe('false')
  expect(cell(8).getAttribute('aria-label')).toMatch(/walled off/i)
})

it('activating a portal highlights its matching endpoint read-only', async () => {
  const grid = weightedGrid()
  const toggle = vi.fn()
  await act(async () => root.render(<EnclosureBoard grid={grid} walls={[]} reachable={[6, 11, 17]} enclosed={false} instructionsId="help" onToggle={toggle} />))
  // Tap portal A (cell 11): portal B (cell 17) becomes the highlighted partner.
  await act(async () => { cell(11).click() })
  expect(cell(11).dataset['portalSource']).toBe('true')
  expect(cell(17).dataset['portalLinked']).toBe('true')
  expect(cell(11).getAttribute('aria-label')).toMatch(/selected, highlighting matching endpoint/i)
  expect(cell(17).getAttribute('aria-label')).toMatch(/highlighted as the matching endpoint/i)
  // No wall was toggled — inspection is read-only.
  expect(toggle).not.toHaveBeenCalled()
  // Tap portal B instead: the highlight switches.
  await act(async () => { cell(17).click() })
  expect(cell(17).dataset['portalSource']).toBe('true')
  expect(cell(11).dataset['portalLinked']).toBe('true')
  expect(cell(17).dataset['portalLinked']).toBeUndefined()
  // Tap the same portal again: highlight clears.
  await act(async () => { cell(17).click() })
  expect(cell(17).dataset['portalSource']).toBeUndefined()
  expect(cell(11).dataset['portalLinked']).toBeUndefined()
  expect(toggle).not.toHaveBeenCalled()
})

it('clears the portal highlight on wall edits and Escape', async () => {
  const grid = weightedGrid()
  const toggle = vi.fn()
  const render = (walls: number[]) => root.render(<EnclosureBoard grid={grid} walls={walls} reachable={[6, 11, 17]} enclosed={false} instructionsId="help" onToggle={toggle} />)
  await act(async () => render([]))
  await act(async () => { cell(11).click() })
  expect(cell(17).dataset['portalLinked']).toBe('true')
  // A wall edit (new walls reference) clears the highlight.
  await act(async () => render([7]))
  expect(cell(17).dataset['portalLinked']).toBeUndefined()
  expect(cell(11).dataset['portalSource']).toBeUndefined()
  // Re-activate, then press Escape while a cell holds focus.
  await act(async () => render([]))
  await act(async () => { cell(11).click() })
  expect(cell(17).dataset['portalLinked']).toBe('true')
  await act(async () => cell(11).focus())
  await act(async () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })))
  expect(cell(17).dataset['portalLinked']).toBeUndefined()
  expect(cell(11).dataset['portalSource']).toBeUndefined()
})

it('renders the escape path with step badges, exit marker, and portal hop indicator', async () => {
  // 5x5: horse 12 (centre), portal 7↔24, open board. Witness: 12→7 (adjacent),
  // 7→24 (portal hop), 24 is the boundary corner exit.
  const grid = new EnclosureGrid(5, [], 12, 20, null, { version: 2, tiles: [], portal: [7, 24] })
  await act(async () => root.render(
    <EnclosureBoard grid={grid} walls={[]} reachable={[12, 7, 24]} enclosed={false} instructionsId="help" onToggle={() => {}}
      escapePath={[12, 7, 24]} />,
  ))
  // Step badges are 1-indexed in display order.
  expect(cell(12).dataset['escapeStep']).toBe('0')
  expect(cell(7).dataset['escapeStep']).toBe('1')
  expect(cell(24).dataset['escapeStep']).toBe('2')
  expect(cell(12).querySelector('.enclosure-escape-mark')?.textContent).toBe('1')
  expect(cell(7).querySelector('.enclosure-escape-mark')?.textContent).toBe('2')
  // Cell 24 is the boundary exit (last in path).
  expect(cell(24).dataset['escapeExit']).toBe('true')
  expect(cell(24).querySelector('.enclosure-escape-mark')?.textContent).toBe('▸')
  expect(cell(12).dataset['escapeExit']).toBeUndefined()
  // Cells 7 and 24 form a portal hop (linked by portal, not orthogonally adjacent).
  expect(cell(7).dataset['escapePortal']).toBe('true')
  expect(cell(24).dataset['escapePortal']).toBe('true')
  expect(cell(12).dataset['escapePortal']).toBeUndefined()
  // Accessible labels announce the route.
  expect(cell(12).getAttribute('aria-label')).toMatch(/escape route step 1/i)
  expect(cell(7).getAttribute('aria-label')).toMatch(/escape route step 2/i)
  expect(cell(24).getAttribute('aria-label')).toMatch(/escape route exit/i)
  expect(cell(7).getAttribute('aria-label')).toMatch(/portal crossing on escape route/i)
  // Cells not on the path have no escape attributes.
  expect(cell(0).dataset['escapeStep']).toBeUndefined()
  expect(cell(0).querySelector('.enclosure-escape-mark')).toBeNull()
})

it('renders no escape marks when escapePath is null', async () => {
  const grid = weightedGrid()
  await act(async () => root.render(<EnclosureBoard grid={grid} walls={[]} reachable={[6]} enclosed={false} instructionsId="help" onToggle={() => {}} escapePath={null} />))
  expect(container.querySelector('.enclosure-escape-mark')).toBeNull()
  expect(cell(6).dataset['escapeStep']).toBeUndefined()
})
