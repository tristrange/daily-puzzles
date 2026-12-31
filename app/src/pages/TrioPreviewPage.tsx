import { Link, useSearchParams } from 'react-router-dom'
import challenges from '../data/trio-challenges.json'
import raw from '../data/trio-previews.json'
import { parseTrioBoard } from '../domain/trio'
import { TrioStage } from '../components/TrioStage'
import './TrioPreviewPage.css'

const boards = raw.map(parseTrioBoard)
const challengeBoards = challenges.map(parseTrioBoard)

export function TrioPreviewPage() {
  const [params, setParams] = useSearchParams()
  const value = params.get('board')
  const challenge = challengeBoards.findIndex(entry => entry.id === value)
  const requested = Number(value ?? '1')
  const index = Number.isInteger(requested) && requested >= 1 && requested <= boards.length ? requested - 1 : 0
  const board = challengeBoards[challenge] ?? boards[index]!
  return <section className="puzzle-page trio-preview" data-challenge={challenge >= 0}>
    <Link to="/" className="back-link" aria-label="All puzzles"><span aria-hidden="true">←</span><span className="back-label">All puzzles</span></Link>
    <article className="puzzle">
      <div className="puzzle-heading">
        <h1>Trio</h1>
        <p className="puzzle-detail" aria-live="polite">{challenge >= 0
          ? <>Challenge {challenge + 1} of {challengeBoards.length} · Unranked · 9×9</>
          : <>Preview · Board {index + 1} of {boards.length} · 9×9</>}</p>
      </div>
      <TrioStage key={board.id} board={board} />
      <div className="puzzle-actions">
        <Link className="puzzle-rules" to={{ pathname: '/how-to-play', hash: '#trio' }} target="_blank" rel="noopener" aria-label="Trio rules (opens in a new tab)">Rules <span aria-hidden="true">↗</span></Link>
      </div>
      <div className="word-preview-picker">
        <label htmlFor="trio-preview-board">Choose a board</label>
        <select id="trio-preview-board" value={challenge >= 0 ? board.id : index + 1} onChange={(event) => { setParams({ board: event.target.value }); window.scrollTo({ top: 0 }) }}>
          {boards.map((entry, i) => <option key={entry.id} value={i + 1}>Board {i + 1} of {boards.length}</option>)}
          <optgroup label="Unranked challenges">
            {challengeBoards.map((entry, i) => <option key={entry.id} value={entry.id}>Challenge {i + 1} of {challengeBoards.length}</option>)}
          </optgroup>
        </select>
      </div>
      <p className="word-note">Challenges use longer deduction chains. An = pair takes two of the three places for its symbol in a row or column.</p>
      <p className="word-note preview-note">Preview solves do not count toward daily stats or streaks. Your progress is saved separately.</p>
    </article>
  </section>
}
