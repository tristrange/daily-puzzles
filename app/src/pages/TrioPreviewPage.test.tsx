import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { TrioPreviewPage } from './TrioPreviewPage'

afterEach(() => vi.unstubAllGlobals())
it('keeps the five original boards alongside opt-in challenges without daily stats', () => {
  vi.stubGlobal('localStorage', { getItem: () => null })
  const html = renderToStaticMarkup(<MemoryRouter initialEntries={['/preview/trio?board=2']}><TrioPreviewPage /></MemoryRouter>)
  expect(html.match(/role="gridcell"/g)).toHaveLength(81)
  expect(html.match(/<option /g)).toHaveLength(8)
  expect(html).toContain('label="Unranked challenges"')
  expect(html).toContain('href="/how-to-play#trio"')
  expect(html).toContain('Preview solves do not count toward daily stats')
  expect(html).toContain('Board 2 of 5')
  expect(html).toContain('Symbol to place')
  expect(html).toContain('aria-label="Get an explained hint"')
})

it.each([
  ['trio-challenge-v1-3', 'Challenge 3 of 3 · Unranked'],
  ['trio-challenge-v2-1', 'Preview · Board 1 of 5'],
  ['6', 'Preview · Board 1 of 5'],
  ['5', 'Preview · Board 5 of 5'],
])('resolves %s without renumbering the preview', (value, label) => {
  vi.stubGlobal('localStorage', { getItem: () => null })
  const html = renderToStaticMarkup(<MemoryRouter initialEntries={[`/preview/trio?board=${value}`]}><TrioPreviewPage /></MemoryRouter>)
  expect(html).toContain(label)
  expect(html.match(/role="gridcell"/g)).toHaveLength(81)
})
