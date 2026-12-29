import './QueensPreviewPage.css'
import { useSearchParams } from 'react-router-dom'
import { PuzzleStage } from '../components/PuzzleView'
import { Board } from '../domain/board'
import { checkedQueensHint, publicQueensHint } from '../domain/queensPressure'
import samples from '../data/queens-playtest.json'

const boards = samples.map(({ size, regions }) =>
  new Board(size, regions, Array<number>(size).fill(1), 'queens'))

export default function QueensPreviewPage() {
  const [params, setParams] = useSearchParams()
  const requested = Number(params.get('board')) - 1
  const index = boards[requested] ? requested : 0
  const board = boards[index]!
  const id = `queens-preview-${index + 1}`
  return <article className="puzzle queens-preview queens-challenge">
    <div className="puzzle-heading">
      <h1>Queens</h1>
      <label>Board <select className="tool-button" value={index + 1}
        onChange={event => setParams({ board: event.target.value })}>
        {boards.map(({ size }, i) => <option key={i} value={i + 1}>{i + 1} · {size}×{size}</option>)}
      </select></label>
      <p>Round two starts at 15 · Progress is unsaved.</p>
    </div>
    <PuzzleStage key={id} puzzle={{ id, puzzleType: 'queens' }} board={board} timeZone="UTC" preview getHint={checkedQueensHint} getPublicHint={publicQueensHint} />
  </article>
}
