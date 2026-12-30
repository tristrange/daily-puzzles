import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import raw from '../data/tents-previews.json'
import { TentsPreviewPage } from './TentsPreviewPage'

afterEach(() => vi.unstubAllGlobals())
it.each([
  ['9', '9', 10, 'Preview · Board 9 of 12 · 10×10', '9'],
  ['6', '6', 8, 'Preview · Board 6 of 12 · 8×8', '6'],
  ['-1', '1', 8, 'Preview · Board 1 of 12 · 8×8', '1'],
  ['10', '10', 10, 'Unranked qualified preview 1 of 3 · Board 10 of 12 · 10×10', 'tents-preview-10'],
  ['tents-preview-10', '10', 10, 'Unranked qualified preview 1 of 3 · Board 10 of 12 · 10×10', 'tents-preview-10'],
  ['tents-preview-11', '11', 10, 'Unranked qualified preview 2 of 3 · Board 11 of 12 · 10×10', 'tents-preview-11'],
  ['tents-preview-12', '12', 10, 'Unranked qualified preview 3 of 3 · Board 12 of 12 · 10×10', 'tents-preview-12'],
  ['tents-preview-1', '1', 8, 'Preview · Board 1 of 12 · 8×8', '1'],
])('opens the selected preview or a safe fallback (%s)', (requested, shown, size, detail, selected) => {
  vi.stubGlobal('localStorage', { getItem: () => null })
  const html = renderToStaticMarkup(<MemoryRouter initialEntries={[`/preview/tents?board=${requested}`]}><TentsPreviewPage /></MemoryRouter>)
  expect(html.match(/role="gridcell"/g)).toHaveLength(size ** 2)
  expect(html.match(/<option /g)).toHaveLength(12)
  expect(html).toContain(detail)
  expect(html).toContain(`aria-label="${size} by ${size} Tents puzzle"`)
  expect(html).toContain('href="/how-to-play#tents"')
  expect(html).toContain('Preview solves do not count toward daily stats')
  expect(html).toContain('aria-label="Get an explained hint"')
  expect(html).toMatch(new RegExp(`<option[^>]*value="${selected}"[^>]*selected`))
  expect(selected).toBe(shown === '10' || shown === '11' || shown === '12' ? `tents-preview-${shown}` : shown)
  expect(html).toContain('optgroup label="Qualified · Unranked"')
})

it('keeps the nine original numeric links, order and public-only shipped data', () => {
  expect(raw.slice(0, 9).map(entry => entry.id)).toEqual(Array.from({ length: 9 }, (_, i) => `tents-preview-${i + 1}`))
  expect(raw.slice(9).map(entry => entry.id)).toEqual(['tents-preview-10', 'tents-preview-11', 'tents-preview-12'])
  expect(JSON.stringify(raw)).not.toMatch(/"(?:solution|answer)"/i)
  expect(raw.slice(9).every(entry => entry.size === 10 && entry.source?.criteria === 'deep' && entry.source.protocol === 'tents-study-v1')).toBe(true)
})
