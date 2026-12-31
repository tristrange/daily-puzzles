import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'
import { checkedQueensHint, publicQueensHint } from '../domain/queensPressure'
import { PuzzleStage } from '../components/PuzzleView'
import { challengeHint, explainTriple } from '../domain/queensChallenge'
import QueensChallengePage from './QueensChallengePage'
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

it.each(['', '?board=15', '?board=queens-challenge-v1-4'])('falls back to the first saved challenge for %s', search => {
  renderToStaticMarkup(<MemoryRouter initialEntries={['/preview/queens/challenges' + search]}><QueensChallengePage /></MemoryRouter>)
  const props = vi.mocked(PuzzleStage).mock.calls.at(-1)![0]
  expect(props.preview).toBe(true)
  expect(props.puzzle.id).toBe('queens-challenge-v1-1')
  expect(props.getPublicHint).toBe(challengeHint)
  expect(props.explainHint).toBe(explainTriple)
  expect(props.getHint).toBe(checkedQueensHint)
})
