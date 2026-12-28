// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import GalaxiesPreviewPage from './GalaxiesPreviewPage'
let host: HTMLDivElement
let root: ReturnType<typeof createRoot>
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div'); document.body.append(host); root = createRoot(host)
  await act(async () => root.render(<GalaxiesPreviewPage />))
})
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals() })
const edge = (id: string) => host.querySelector<HTMLButtonElement>(`[data-galaxy-edge="${id}"]`)!
const drawn = () => host.querySelectorAll('.galaxy-edge.drawn').length
async function click(button: Element) { await act(async () => { button.dispatchEvent(new MouseEvent('click', { bubbles: true })) }) }
async function pointer(button: Element, type: string) {
  await act(async () => { button.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0 })) })
}
it('mirrors keyboard edits and undoes both edges together', async () => {
  await click(host.querySelectorAll('.galaxy-centre')[3]!)
  await click(edge('1:2')); expect(drawn()).toBe(2)
  await click(host.querySelector('[aria-label="Undo last move"]')!); expect(drawn()).toBe(0)
  await click(host.querySelector('[aria-label="Redo last move"]')!); expect(drawn()).toBe(2)
  await click(edge('1:2')); expect(drawn()).toBe(0)
})
it('cancels a gesture without recording history', async () => {
  edge('1:2').setPointerCapture = () => {}
  await pointer(edge('1:2'), 'pointerdown'); expect(drawn()).toBeGreaterThan(0)
  await pointer(edge('1:2'), 'pointercancel'); expect(drawn()).toBe(0)
  expect(host.querySelector<HTMLButtonElement>('[aria-label="Undo last move"]')!.disabled).toBe(true)
})
it('keeps a short two-edge drag as one undoable move', async () => {
  edge('1:2').setPointerCapture = () => {}
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => edge('4:5') })
  await pointer(edge('1:2'), 'pointerdown')
  await pointer(edge('1:2'), 'pointermove')
  await pointer(edge('1:2'), 'pointerup'); expect(drawn()).toBe(2)
  await click(host.querySelector('[aria-label="Undo last move"]')!); expect(drawn()).toBe(0)
})
it('teaches a public proof with highlights and keeps its visit-local hint count across Undo', async () => {
  const hint = [...host.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent?.trim() === 'Hint')!
  await click(hint)
  const panel = host.querySelector<HTMLElement>('.galaxy-hint-panel')!
  expect(panel.textContent).toContain('R1C1 touches circle #1')
  expect(panel.textContent).toContain('No solution asset is used')
  const summary = panel.querySelector<HTMLElement>('.galaxy-hint-summary')!
  const status = host.querySelector<HTMLElement>('.galaxy-preview-status')!
  expect(status.textContent).not.toBe(summary.textContent)
  expect(status.textContent).toContain('Hint open')
  expect(panel.getAttribute('aria-describedby')).toBe(summary.id)
  expect(host.querySelector('[data-hint="target"]')?.getAttribute('data-galaxy-edge')).toBe('0:3')
  expect(host.querySelectorAll('[data-galaxy-hint-cell]')).toHaveLength(2)
  expect(host.querySelectorAll('[data-galaxy-hint-cell][data-hint="support"]')).toHaveLength(2)
  expect(host.querySelectorAll('.galaxy-centre.hint-centre.numbered')).toHaveLength(2)
  expect(host.querySelector('.game-status')?.textContent).toContain('Hints used: 1')

  const details = panel.querySelector<HTMLDetailsElement>('details.galaxy-proof-details')!
  await click(details.querySelector('summary')!)
  expect(details.open).toBe(true)
  expect(panel.querySelectorAll('.galaxy-proof-group')).toHaveLength(3)
  for (const group of panel.querySelectorAll('.galaxy-proof-group')) {
    expect(group.querySelectorAll('.galaxy-proof-highlight')).toHaveLength(1)
  }
  await click(panel.querySelector('.apply-hint')!)
  expect(host.querySelector('.galaxy-hint-panel')).toBeNull()
  expect(edge('0:3').getAttribute('aria-pressed')).toBe('true')
  expect(host.querySelector('.game-status')?.textContent).toContain('Hints used: 1')

  await click(host.querySelector('[aria-label="Undo last move"]')!)
  expect(edge('0:3').getAttribute('aria-pressed')).toBe('false')
  expect(host.querySelector('.game-status')?.textContent).toContain('Hints used: 1')
})

it('unmarking a cell preserves a mirrored partner reassigned to a different circle', async () => {
  const mode = (name: string) => [...host.querySelectorAll('.galaxy-mode-picker .tool-option')]
    .find(el => el.textContent?.trim() === name)!
  const cell = (id: number) => host.querySelector<HTMLButtonElement>(`[data-galaxy-cell="${id}"]`)!
  const cellNotes = () => host.querySelectorAll('.galaxy-cell-note').length

  await click(mode('Ownership'))
  // Select the first circle, mark cell 0 — partner is marked too.
  await click(host.querySelectorAll('.galaxy-centre')[0]!)
  await click(cell(0))
  expect(cellNotes()).toBe(2)
  const partnerCell = [...host.querySelectorAll('.galaxy-cell-note')]
    .map(el => Number(el.getAttribute('data-cell')))
    .find(c => c !== 0)!

  // Reassign the partner to the second circle.
  await click(host.querySelectorAll('.galaxy-centre')[0]!) // re-pins; selection kept
  await click(host.querySelectorAll('.galaxy-centre')[1]!) // switch to circle 2
  await click(cell(partnerCell))
  let notes = [...host.querySelectorAll('.galaxy-cell-note')]
  expect(notes.find(el => Number(el.getAttribute('data-cell')) === partnerCell)?.getAttribute('data-centre-number')).toBe('2')

  // Reselect circle 1 and unmark cell 0: the partner (circle 2) survives.
  await click(host.querySelectorAll('.galaxy-centre')[1]!) // re-pins; selection kept
  await click(host.querySelectorAll('.galaxy-centre')[0]!) // switch back to circle 1
  await click(cell(0))
  notes = [...host.querySelectorAll('.galaxy-cell-note')]
  expect(notes.find(el => Number(el.getAttribute('data-cell')) === 0)).toBeUndefined()
  expect(notes.find(el => Number(el.getAttribute('data-cell')) === partnerCell)?.getAttribute('data-centre-number')).toBe('2')
})

it('shares the daily preview interaction: hover previews, click pins, edits release the pin', async () => {
  const centre = (i: number) => host.querySelectorAll('.galaxy-centre')[i]!
  const guide = () => host.querySelector('.galaxy-symmetry-guide')
  const hover = async (target: Element, type: string, pointerType = 'mouse') => {
    const event = new MouseEvent(type, { bubbles: true })
    Object.defineProperty(event, 'pointerType', { value: pointerType })
    await act(async () => { target.dispatchEvent(event) })
  }

  // No contextual rule paragraph exists anymore.
  expect(host.querySelector('#galaxy-rule')).toBeNull()

  // Mouse hover previews transiently; touch pointers never hover.
  await hover(centre(0), 'pointerover')
  expect(guide()).not.toBeNull()
  await hover(centre(0), 'pointerout')
  expect(guide()).toBeNull()
  await hover(centre(0), 'pointerover', 'touch')
  expect(guide()).toBeNull()

  // Clicking pins the guide; an edge edit releases the pin while the
  // selection survives, so the wall still mirrors around the circle
  // (centre 4 reflects edge 1:2 onto a second wall on this board).
  await click(centre(3))
  expect(guide()).not.toBeNull()
  await click(edge('1:2'))
  expect(drawn()).toBe(2)
  expect(guide()).toBeNull()
  expect(centre(3).getAttribute('aria-pressed')).toBe('true')
})

it('pointer clicks outside circles dismiss the pin; circle switches move it', async () => {
  const centre = (i: number) => host.querySelectorAll('.galaxy-centre')[i]!
  const guide = () => host.querySelector('.galaxy-symmetry-guide')
  const pointerClick = async (target: Element) => {
    await act(async () => { target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })) })
  }

  await click(centre(0))
  expect(guide()).not.toBeNull()

  // Inert board background click releases the pin; the selection survives.
  await pointerClick(host.querySelector('.galaxy-board')!)
  expect(guide()).toBeNull()
  expect(centre(0).getAttribute('aria-pressed')).toBe('true')

  // Switching circles with a pointer click moves the pin, no premature clear.
  await pointerClick(centre(1))
  expect(guide()).not.toBeNull()
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')
  expect(centre(0).getAttribute('aria-pressed')).toBe('false')

  // Toolbar click dismisses too, selection kept.
  await pointerClick(host.querySelector('.game-toolbar')!)
  expect(guide()).toBeNull()
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')

  // One click on the still-selected circle re-pins; clicking the pinned
  // circle again deselects as before.
  await click(centre(1))
  expect(guide()).not.toBeNull()
  expect(centre(1).getAttribute('aria-pressed')).toBe('true')
  await click(centre(1))
  expect(guide()).toBeNull()
  expect(centre(1).getAttribute('aria-pressed')).toBe('false')
})
