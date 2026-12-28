import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { checkedQueensHint, publicQueensHint } from '../domain/queensPressure'
import { PuzzleStage } from '../components/PuzzleView'
import QueensPreviewPage from './QueensPreviewPage'

vi.mock('../components/PuzzleView', () => ({
  PuzzleStage: vi.fn(() => null),
}))

it('routes preview Queens Hint through public pressure rules and Check through the checked provider', () => {
  renderToStaticMarkup(<MemoryRouter initialEntries={['/preview/queens?board=15']}><QueensPreviewPage /></MemoryRouter>)
  const props = vi.mocked(PuzzleStage).mock.calls[0]![0]
  expect(props.puzzle.id).toBe('queens-preview-15')
  expect(props.getPublicHint).toBe(publicQueensHint)
  expect(props.getHint).toBe(checkedQueensHint)
})
