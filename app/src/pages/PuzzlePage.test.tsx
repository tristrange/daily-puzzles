import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { expect, it } from 'vitest'
import { PuzzlePage } from './PuzzlePage'

it.each([['word-paths', '2026-10-15-words'], ['tents', '2026-10-20-tents']])('allows daily %s to load through the ordinary puzzle route', (family, id) => {
  const html = renderToStaticMarkup(
    <MemoryRouter initialEntries={[`/puzzle/${id}`]}>
      <Routes><Route path="/puzzle/:id" element={<PuzzlePage />} /></Routes>
    </MemoryRouter>,
  )
  expect(html).not.toContain('playing screen is not ready yet')
  expect(html).toContain('Loading puzzle')
  expect(html).toContain(`href="/archive?game=${family}"`)
})

it('blocks a disabled daily family from the ordinary puzzle route', () => {
  const html = renderToStaticMarkup(
    <MemoryRouter initialEntries={['/puzzle/2027-01-04-galaxies']}>
      <Routes><Route path="/puzzle/:id" element={<PuzzlePage />} /></Routes>
    </MemoryRouter>,
  )
  expect(html).toContain('playing screen is not ready yet')
  expect(html).not.toContain('Loading puzzle')
})

it('returns to the archive window the puzzle was opened from', () => {
  const html = renderToStaticMarkup(
    <MemoryRouter initialEntries={['/puzzle/2026-10-15-words?page=2']}>
      <Routes><Route path="/puzzle/:id" element={<PuzzlePage />} /></Routes>
    </MemoryRouter>,
  )
  expect(html).toContain('href="/archive?game=word-paths&amp;page=2"')
})

it('preserves archive view choices in the return link', () => {
  const html = renderToStaticMarkup(
    <MemoryRouter initialEntries={['/puzzle/2026-10-15-words?page=2&days=14&order=oldest&range=90']}>
      <Routes><Route path="/puzzle/:id" element={<PuzzlePage />} /></Routes>
    </MemoryRouter>,
  )
  expect(html).toContain('href="/archive?game=word-paths&amp;page=2&amp;days=14&amp;order=oldest&amp;range=90"')
})
