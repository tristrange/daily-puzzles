import { Link } from 'react-router-dom'
import { GameIcon, GamePlate } from '../components/GameArtwork'
import type { PuzzleType } from '../domain/board'
import { PUZZLE_TYPE_LABEL } from '../domain/games'
import './HomePage.css'
import './ChallengeLibraryPage.css'

type ChallengeSet = {
  game: PuzzleType
  path?: string
  first: string
  count: number
  sizes: number[]
}

// Keep clues and terrain solutions in the individual previews. The browser test
// checks this shortlist against their fixtures and actual board pickers.
const sets: ChallengeSet[] = [
  { game: 'killer-sudoku', first: 'killer-preview-v1-50014', count: 3, sizes: [9] },
  { game: 'galaxies', path: 'galaxies/experimental', first: 'galaxies-preview-v1-01', count: 3, sizes: [9] },
  { game: 'word-paths', first: 'v4-sixes', count: 4, sizes: [6] },
  { game: 'enclosure', path: 'enclosure/terrain', first: 'switchback-v1', count: 4, sizes: [12, 14, 15, 16] },
  { game: 'tents', first: 'tents-preview-10', count: 3, sizes: [10] },
  { game: 'nurikabe', first: 'nurikabe-preview-v2-1', count: 3, sizes: [9] },
  { game: 'star-battle', first: 'star-preview-v1-1', count: 3, sizes: [10] },
  { game: 'train-tracks', first: 'tracks-preview-v1-1', count: 3, sizes: [8] },
  { game: 'queens', path: 'queens/challenges', first: 'queens-challenge-v1-1', count: 3, sizes: [10, 11] },
  { game: 'trio', first: 'trio-challenge-v1-1', count: 3, sizes: [9] },
]

export default function ChallengeLibraryPage() {
  return <section className="challenge-library">
    <p className="eyebrow">Experimental · Unranked</p>
    <h1 className="page-title">Challenge library</h1>
    <p className="page-intro">These playtests don’t affect daily scores, streaks or rankings.
      Choose a game to open its first board, then use the board picker to try the rest.</p>
    <ul className="game-cards">
      {sets.map(({ game, path = game, first, count, sizes }) => (
        <li key={game} className="game-card-item">
          <Link className="game-card-face game-card-play" to={`/preview/${path}?board=${first}`}
            onClick={event => {
              if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) window.scrollTo({ top: 0 })
            }}>
            {game === 'galaxies'
              ? <span className="game-plate plate-galaxies"><GameIcon type={game} /></span>
              : <GamePlate type={game} />}
            <div className="game-card-copy">
              <h2 className="game-card-title">{PUZZLE_TYPE_LABEL[game]}</h2>
              <p className="game-card-detail">
                {count} {game === 'enclosure' ? <>terrain boards<br /></> : 'boards · '}
                {sizes.map(n => `${n}×${n}`).join(', ')}
              </p>
              <span className="game-card-arrow" aria-hidden="true">→</span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  </section>
}
