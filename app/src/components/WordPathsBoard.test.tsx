import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { WordGrid } from '../domain/wordPaths'
import { createWordGame, submitWord } from '../domain/wordGame'
import { WordPathsBoard } from './WordPathsBoard'
const grid = new WordGrid(4, 2, ['C','A','T',null,'L','I','O','N'], [3,4])
const noop = () => {}
const render = (accepted: boolean) => renderToStaticMarkup(
  <WordPathsBoard game={accepted ? submitWord({ ...createWordGame(grid), trace: [0,1,2] }).game : { ...createWordGame(grid), trace: [4,5] }}
    onSelect={() => []} onRestoreTrace={noop} onSubmit={noop} onUndo={noop} onRedo={noop} onRequestHint={noop} instructionsId="help" />,
)
describe('Word Paths board markup', () => {
  it('names letters, blockers and trace order with one tab stop', () => {
    const html = render(false)
    expect(html).toContain('role="grid"')
    expect(html).toContain('aria-describedby="help"')
    expect(html).toContain('Row 1, column 4, blocked')
    expect(html).toContain('Row 2, column 1, L, selected letter 1')
    expect(html.match(/tabindex="0"/g)).toHaveLength(1)
    expect(html.match(/role="row"/g)).toHaveLength(2)
  })
  it('labels accepted words and marks them unavailable for reuse', () => {
    const html = render(true)
    expect(html).toContain('accepted 3-letter word CAT')
    expect(html).toContain('aria-disabled="true"')
  })
  it('keeps hinted order distinct from a reversed unfinished trace', () => {
    const html = renderToStaticMarkup(<WordPathsBoard game={{ ...createWordGame(grid), trace: [2, 1, 0] }}
      hintPath={[0, 1, 2]} hintId="hint" onRequestHint={noop} instructionsId="help"
      onSelect={() => []} onRestoreTrace={noop} onSubmit={noop} onUndo={noop} onRedo={noop} />)
    expect(html).toContain('C, selected letter 3, hint letter 1, start here')
    const start = html.match(/<button[^>]*data-cell="0"[^>]*>.*?<\/button>/)![0]
    expect(start).toContain('<small aria-hidden="true">3</small>')
    expect(start).toContain('<small class="word-hint-order" aria-hidden="true">1</small>')
  })
  it('separates traversal order from target highlight when target is interior', () => {
    // Simulates the 2026-10-02 PIG forced-cell hint: path [5,11,10] with
    // target 11 (interior). Badges must follow traversal order (5→11→10),
    // the start label must be on path[0] (cell 5), and the target highlight
    // must be on cell 11.
    // Use a 4x3 grid with 3 letters (P, I, G) at cells 5, 6, 10 and blockers
    // elsewhere. Word lengths [3] sum to 3 = letter count.
    const letters: (string | null)[] = Array(12).fill(null)
    letters[5] = 'P'; letters[6] = 'I'; letters[10] = 'G'
    const g = new WordGrid(4, 3, letters, [3])
    const html = renderToStaticMarkup(<WordPathsBoard game={createWordGame(g)}
      hintPath={[5, 6, 10]} hintTarget={6} hintId="hint" onRequestHint={noop} instructionsId="help"
      onSelect={() => []} onRestoreTrace={noop} onSubmit={noop} onUndo={noop} onRedo={noop} />)
    // Cell 5 (path[0]): badge 1, "start here", data-hint="support" (not target)
    const cell5 = html.match(/<button[^>]*data-cell="5"[^>]*>.*?<\/button>/)![0]
    expect(cell5).toContain('hint letter 1, start here')
    expect(cell5).toContain('data-hint="support"')
    expect(cell5).toContain('<small class="word-hint-order" aria-hidden="true">1</small>')
    // Cell 6 (interior, target): badge 2, data-hint="target", NO "start here"
    const cell6 = html.match(/<button[^>]*data-cell="6"[^>]*>.*?<\/button>/)![0]
    expect(cell6).toContain('hint letter 2')
    expect(cell6).not.toContain('start here')
    expect(cell6).toContain('data-hint="target"')
    expect(cell6).toContain('<small class="word-hint-order" aria-hidden="true">2</small>')
    // Cell 10 (path[2]): badge 3, data-hint="support"
    const cell10 = html.match(/<button[^>]*data-cell="10"[^>]*>.*?<\/button>/)![0]
    expect(cell10).toContain('hint letter 3')
    expect(cell10).toContain('data-hint="support"')
    expect(cell10).toContain('<small class="word-hint-order" aria-hidden="true">3</small>')
  })
})
