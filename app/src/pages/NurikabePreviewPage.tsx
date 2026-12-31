import { Link, useSearchParams } from 'react-router-dom'
import challenges from '../data/nurikabe-challenge-v2.json'
import candidates from '../data/nurikabe-harder-v1.json'
import raw from '../data/nurikabe-previews.json'
import { parseNurikabeBoards } from '../domain/nurikabe'
import { NurikabeStage } from '../components/NurikabeStage'

const boards = parseNurikabeBoards(raw)
const harder = parseNurikabeBoards(candidates)
const challenge = parseNurikabeBoards(challenges)

export function NurikabePreviewPage() {
  const [params, setParams] = useSearchParams()
  const requested = Number(params.get('board') ?? '1')
  const index = Number.isInteger(requested) && requested >= 1 && requested <= boards.length ? requested - 1 : 0
  const challengeIndex = challenge.findIndex(entry => entry.id === params.get('board'))
  const candidate = challenge[challengeIndex] ?? harder.find(entry => entry.id === params.get('board'))
  const board = candidate ?? boards[index]!
  return <section className="puzzle-page nurikabe-preview">
    <Link to="/" className="back-link" aria-label="All puzzles"><span aria-hidden="true">←</span><span className="back-label">All puzzles</span></Link>
    <article className="puzzle">
      <div className="puzzle-heading">
        <h1>Nurikabe</h1>
        <p className="puzzle-detail" aria-live="polite">{candidate
          ? <>Unranked preview · {board.size}×{board.size}<br />{challengeIndex >= 0
            ? `Challenge ${challengeIndex + 1}`
            : `Experimental harder candidate ${harder.indexOf(candidate) + 1}`}</>
          : <>Preview · Board {index + 1} of {boards.length} · {board.size}×{board.size}</>}</p>
      </div>
      <NurikabeStage key={board.id} board={board} />
      <div className="puzzle-actions">
        <Link className="puzzle-rules" to={{ pathname: '/how-to-play', hash: '#nurikabe' }} target="_blank" rel="noopener" aria-label="Nurikabe rules (opens in a new tab)">Rules <span aria-hidden="true">↗</span></Link>
      </div>
      <div className="word-preview-picker">
        <label htmlFor="nurikabe-preview-board">Choose a board</label>
        <select id="nurikabe-preview-board" value={candidate?.id ?? index + 1} onChange={event => { setParams({ board: event.target.value }); window.scrollTo({ top: 0 }) }}>
          {boards.map((entry, i) => <option key={entry.id} value={i + 1}>Board {i + 1} of {boards.length} · {entry.size}×{entry.size}</option>)}
          <optgroup label="Experimental · Unranked">
            {harder.map((entry, i) => <option key={entry.id} value={entry.id}>Harder candidate {i + 1} · {entry.size}×{entry.size}</option>)}
          </optgroup>
          <optgroup label="Challenges · Unranked">
            {challenge.map((entry, i) => <option key={entry.id} value={entry.id}>Challenge {i + 1} · {entry.size}×{entry.size}</option>)}
          </optgroup>
        </select>
      </div>
      <p className="word-note preview-note">Preview solves do not count toward daily stats, streaks or leaderboards. Your progress is saved separately.</p>
    </article>
  </section>
}
