import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { WordPathsPreviewPage } from './WordPathsPreviewPage'
import { puzzleIdsForDay } from '../domain/dates'
afterEach(() => vi.unstubAllGlobals())
it('keeps all ten original links and groups the opt-in boards separately', () => {
  vi.stubGlobal('localStorage', { getItem: () => null })
  const html = renderToStaticMarkup(<MemoryRouter initialEntries={['/preview/word-paths?board=2']}><WordPathsPreviewPage /></MemoryRouter>)
  expect(html.match(/<option value="\d+"/g)).toHaveLength(10)
  expect(html.match(/<option value="v4-/g)).toHaveLength(4)
  expect(html).toContain('Experimental · Unranked')
  expect(html).toContain('Word Paths')
  expect(html).toContain('Board 2 of 10')
  expect(html).toContain('6×6')
  expect(html).toContain('href="/how-to-play#word-paths"')
  expect(html).toContain('role="grid"')
  expect(html).toContain('do not count toward daily stats')
  expect(puzzleIdsForDay('2026-09-25')).not.toContain('2026-09-25-words')
})
