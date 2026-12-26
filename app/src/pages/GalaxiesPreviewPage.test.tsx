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
  await click(edge('0:1')); expect(drawn()).toBe(2)
  await click(host.querySelector('[aria-label="Undo last move"]')!); expect(drawn()).toBe(0)
  await click(host.querySelector('[aria-label="Redo last move"]')!); expect(drawn()).toBe(2)
  await click(edge('0:1')); expect(drawn()).toBe(0)
})
it('cancels a gesture without recording history', async () => {
  edge('0:1').setPointerCapture = () => {}
  await pointer(edge('0:1'), 'pointerdown'); expect(drawn()).toBeGreaterThan(0)
  await pointer(edge('0:1'), 'pointercancel'); expect(drawn()).toBe(0)
  expect(host.querySelector<HTMLButtonElement>('[aria-label="Undo last move"]')!.disabled).toBe(true)
})
it('keeps a short two-edge drag as one undoable move', async () => {
  await click(host.querySelector('input')!)
  edge('0:1').setPointerCapture = () => {}
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => edge('3:4') })
  await pointer(edge('0:1'), 'pointerdown')
  await pointer(edge('0:1'), 'pointermove')
  await pointer(edge('0:1'), 'pointerup'); expect(drawn()).toBe(2)
  await click(host.querySelector('[aria-label="Undo last move"]')!); expect(drawn()).toBe(0)
})
