import { Link, useSearchParams } from 'react-router-dom'
import experimental from '@shared/conformance/word-paths/v4/previews.json'
import { parsePuzzle } from '../domain/puzzle'
import { WordGrid } from '../domain/wordPaths'
import { experimentalWordBoards, isExperimentalWordBoard } from '../domain/wordPreview'
import { WordPathsStage } from '../components/WordPathsStage'

const samples = import.meta.glob('@shared/conformance/word-paths/v3/*-words.json', { eager: true, import: 'default' })
const originals = Object.entries(samples).sort(([a], [b]) => a.localeCompare(b)).map(([, raw], index) => {
  const puzzle = parsePuzzle(raw)
  if (puzzle.puzzleType !== 'word-paths' || !(puzzle.board instanceof WordGrid)) throw new Error('Expected a Word Paths preview')
  return { puzzle, grid: puzzle.board, board: index + 1 }
})

const trials = experimental.map(({ id, width, height, letters, wordLengths }) => {
  if (!isExperimentalWordBoard(id)) throw new Error('Unknown Word Paths preview')
  const grid = new WordGrid(width, height, letters, wordLengths, 4)
  return { puzzle: { id, puzzleType: 'word-paths' as const }, grid, board: id }
})

export function WordPathsPreviewPage() {
  const [params, setParams] = useSearchParams()
  const requested = params.get('board')
  const trial = trials.find(({ board }) => board === requested)
  const { puzzle, grid, board } = trial ?? originals.find(({ board }) => board === Number(requested)) ?? originals[0]!
  return (
    <section className={`puzzle-page word-preview${trial ? ' word-preview-experimental' : ''}`}>
      <article className="puzzle">
        <div className="puzzle-heading">
          <p className="eyebrow">{trial ? 'Experimental preview · Unranked' : 'Playtest preview'}</p>
          <h1>Word Paths</h1>
          <div className="word-preview-picker">
            <label htmlFor="word-preview-board">Choose a board</label>
            <select id="word-preview-board" value={board} onChange={(event) => setParams({ board: event.target.value })}>
              <optgroup label="Original previews">
                {originals.map(({ board }) => <option key={board} value={board}>Board {board}</option>)}
              </optgroup>
              <optgroup label="Experimental · Unranked">
                {trials.map(({ board }) => <option key={board} value={board}>{experimentalWordBoards[board]}</option>)}
              </optgroup>
            </select>
          </div>
          <p className="puzzle-detail" aria-live="polite">
            {trial ? `${grid.wordLengths.length} different words` : `Board ${board} of ${originals.length}`} · {grid.width}×{grid.height}
            {trial && ' · Use every letter once'}
          </p>
        </div>
        <WordPathsStage key={puzzle.id} puzzle={puzzle} grid={grid}
          timeZone={Intl.DateTimeFormat().resolvedOptions().timeZone} previewBoard={board} />
        {!trial && <div className="puzzle-actions">
          <Link className="puzzle-rules" to={{ pathname: '/how-to-play', hash: '#word-paths' }} aria-label="Word Paths rules">Rules</Link>
        </div>}
        <p className="word-note preview-note">Preview solves do not count toward daily stats or streaks. Your progress is saved separately.</p>
      </article>
    </section>
  )
}
