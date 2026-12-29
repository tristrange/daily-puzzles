// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WORD_PATHS_VOCABULARY, spellPath } from '../domain/wordPaths'
import { WORD_PATHS_LESSONS, type WordLesson } from '../domain/wordLessons'
import { exportBackup, importBackup } from '../lib/backup'
import { readWordLessons } from '../lib/wordLessonProgress'
import { WordPathsCoursePage, WordPathsLessonPage } from './WordPathsLessonPages'

let container: HTMLDivElement, root: Root
beforeEach(() => {
  localStorage.clear(); sessionStorage.clear()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount()); container.remove()
  localStorage.clear(); sessionStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals()
})

const mount = async (url: string) => act(async () => root.render(
  <MemoryRouter initialEntries={[url]}><Routes>
    <Route path="/learn/word-paths" element={<WordPathsCoursePage />} />
    <Route path="/learn/word-paths/:lessonId" element={<WordPathsLessonPage />} />
  </Routes></MemoryRouter>,
))

const lesson = (id: string) => WORD_PATHS_LESSONS.find((l) => l.id === id)!
const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>('button')]
  .find((el) => el.textContent?.trim() === text || el.getAttribute('aria-label') === text)!
const click = async (el: Element | undefined) => act(async () => { (el as HTMLElement | undefined)?.click() })
const cell = (index: number) => container.querySelector<HTMLButtonElement>(`[data-cell="${index}"]`)!
const trace = async (path: readonly number[]) => { for (const c of path) await click(cell(c)) }
const submit = () => click(button('Submit word'))
const feedback = () => container.querySelector('.lesson-feedback')?.textContent ?? ''
const stored = () => JSON.parse(localStorage.getItem('daily-puzzles:word-paths-lessons:v1') ?? 'null')

/** Compact independent DFS used only to pick wrong answers for flow tests. */
const VOCAB = new Set(WORD_PATHS_VOCABULARY)
function candidateWords(l: WordLesson): { cells: number[]; word: string }[] {
  const grid = l.grid
  const occupied = new Set(l.prepared.flat())
  const filled = new Set(l.prepared.map((p) => p.length))
  const remaining = grid.wordLengths.filter((n) => !filled.has(n))
  const out: { cells: number[]; word: string }[] = []
  const walk = (cell: number, prefix: string, cells: number[]): void => {
    const word = prefix + grid.letters[cell]!
    const next = [...cells, cell]
    if (remaining.includes(next.length) && VOCAB.has(word)) out.push({ cells: next, word })
    if (next.length === Math.max(...remaining)) return
    const row = Math.floor(cell / grid.width), col = cell % grid.width
    for (const other of [row > 0 ? cell - grid.width : -1, col + 1 < grid.width ? cell + 1 : -1,
      row + 1 < grid.height ? cell + grid.width : -1, col > 0 ? cell - 1 : -1]) {
      if (other >= 0 && grid.letters[other] !== null && !occupied.has(other) && !next.includes(other)) walk(other, word, next)
    }
  }
  for (let c = 0; c < grid.cellCount; c++) {
    if (grid.letters[c] !== null && !occupied.has(c)) walk(c, '', [])
  }
  return out
}
const forcedKeys = (l: WordLesson) => new Set(l.answers.map((a) => `${a.word}:${[...a.path].sort((a, b) => a - b).join(',')}`))
function wrongWord(l: WordLesson) {
  const forced = forcedKeys(l)
  const wrong = candidateWords(l).find((p) => !forced.has(`${p.word}:${[...p.cells].sort((a, b) => a - b).join(',')}`))
  if (!wrong) throw new Error(`no wrong word on ${l.id}`)
  return wrong
}

describe('word paths course page', () => {
  it('lists every technique and exercise with saved completion counts', async () => {
    localStorage.setItem('daily-puzzles:word-paths-lessons:v1', JSON.stringify(['word-corridor-1', 'bogus']))
    await mount('/learn/word-paths')
    expect(container.querySelectorAll('ol.lesson-cards > li')).toHaveLength(4)
    expect(container.querySelectorAll('.lesson-exercise-links a')).toHaveLength(12)
    expect(container.textContent).toContain('1 of 12 completed')
    expect(container.textContent).toContain('Follow the only corridor')
    expect(container.querySelectorAll('.lesson-completed')).toHaveLength(1)
  })
})

describe('guided lesson', () => {
  it('shows the forced word, accepts it, saves completion and explains the evidence', async () => {
    const l = lesson('word-corridor-1')
    await mount(`/learn/word-paths/${l.id}`)
    // Guided highlight: one solid target, dashed support, order badges.
    expect(container.querySelectorAll('[data-hint="target"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(3)
    expect(container.querySelectorAll('.word-hint-order')).toHaveLength(4)
    await trace(l.answers[0]!.path)
    expect(container.querySelector('output')?.textContent).toBe('LEAF')
    await submit()
    expect(feedback()).toContain('Lesson complete')
    expect(stored()).toEqual([l.id])
    expect(container.querySelector('.lesson-explanation')?.textContent).toContain('row 4, column 3')
    expect(container.querySelector('.lesson-explanation')?.textContent).toContain('LEAF')
    // Board locks after the explanation.
    expect(button('Submit word').disabled).toBe(true)
    // No daily-game persistence is written by lessons.
    expect(Object.keys(localStorage).filter((k) => k.startsWith('daily-puzzles.word-progress'))).toHaveLength(0)
  })

  it('rejects invalid traces with the production message and keeps the attempt unsaved', async () => {
    const l = lesson('word-corridor-1')
    await mount(`/learn/word-paths/${l.id}`)
    await trace([0, 1])
    await submit()
    expect(feedback()).toContain('length')
    expect(stored()).toBeNull()
    expect(container.querySelector('.lesson-explanation')).toBeNull()
  })

  it('marks a valid but unforced word incorrect, applies it, and undo removes it', async () => {
    const l = lesson('word-corridor-1')
    const wrong = wrongWord(l)
    await mount(`/learn/word-paths/${l.id}`)
    await trace(wrong.cells)
    await submit()
    expect(feedback()).toContain(`“${wrong.word}” fits the rules, but`)
    expect(stored()).toBeNull()
    // The word was applied by the production rules and can be undone.
    expect(container.querySelector(`.word-slots [data-length="${wrong.cells.length}"]`)?.textContent).toContain(wrong.word)
    await click(button('Undo'))
    expect(container.querySelector('.word-slots')?.textContent).not.toContain(wrong.word)
    expect(feedback()).toContain('Undid')
  })

  it('traces and submits with the keyboard alone', async () => {
    const l = lesson('word-corridor-1')
    await mount(`/learn/word-paths/${l.id}`)
    const board = container.querySelector<HTMLElement>('.word-board')!
    const key = async (k: string) => act(async () => {
      board.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
    })
    // Focus starts at cell 0; walk to the LEAF path [8, 11, 10, 9].
    await key('ArrowDown'); await key('ArrowDown'); await key('ArrowRight'); await key('ArrowRight')
    await key(' '); await key('ArrowDown'); await key(' '); await key('ArrowLeft'); await key(' '); await key('ArrowLeft'); await key(' ')
    expect(container.querySelector('output')?.textContent).toBe('LEAF')
    await key('Enter')
    expect(feedback()).toContain('Lesson complete')
    expect(stored()).toEqual([l.id])
  })
})

describe('practice lesson', () => {
  it('hides the answer, offers a non-revealing clue, and accepts the forced word', async () => {
    const l = lesson('word-corridor-2')
    await mount(`/learn/word-paths/${l.id}`)
    expect(container.querySelectorAll('[data-hint]')).toHaveLength(0)
    await click(button('Show a clue'))
    // The clue marks only the bottleneck cell, with no order badges.
    expect(container.querySelectorAll('[data-hint="target"]')).toHaveLength(1)
    expect(container.querySelectorAll('.word-hint-order')).toHaveLength(0)
    expect(container.querySelector('.lesson-cue')?.textContent).toContain('row 1, column 2')
    await trace(l.answers[0]!.path)
    await submit()
    expect(feedback()).toContain('Lesson complete')
    expect(stored()).toEqual([l.id])
  })

  it('accepts every genuinely forced word and explains the actual choice', async () => {
    const l = lesson('word-corridor-2')
    expect(l.answers.length).toBeGreaterThanOrEqual(2)
    for (const answer of l.answers) {
      localStorage.clear()
      await act(async () => root.unmount()); root = createRoot(container)
      await mount(`/learn/word-paths/${l.id}`)
      await trace(answer.path)
      await submit()
      expect(feedback(), answer.word).toContain('Lesson complete')
      expect(stored()).toEqual([l.id])
      const explanation = container.querySelector('.lesson-explanation')?.textContent ?? ''
      expect(explanation).toContain(answer.word)
      expect(explanation).toContain('Any word that every completion needs is accepted')
    }
  })

  it('reveals a verified example without saving, and try again resets', async () => {
    const l = lesson('word-corridor-2')
    await mount(`/learn/word-paths/${l.id}`)
    const wrong = wrongWord(l)
    await trace(wrong.cells)
    await submit()
    expect(feedback()).toContain('fits the rules, but')
    await click(button('Show explanation'))
    expect(feedback()).toContain('Example shown')
    expect(stored()).toBeNull()
    const explanation = container.querySelector('.lesson-explanation')?.textContent ?? ''
    expect(explanation).toContain(l.answers[0]!.word)
    await click(button('Try again'))
    expect(container.querySelectorAll('[data-hint]')).toHaveLength(0)
    expect(container.querySelector('.lesson-explanation')).toBeNull()
    expect(container.querySelector('output')?.textContent).toBe('Select letters')
  })
})

describe('combine lesson with prepared words', () => {
  it('keeps prepared words fixed and accepts the new forced deduction', async () => {
    const l = lesson('word-combine-2')
    await mount(`/learn/word-paths/${l.id}`)
    // Prepared word shown as fixed; no remove button exists for it.
    expect(container.querySelector('.word-slots')?.textContent).toContain('MINT')
    expect(container.querySelector('.word-slots')?.textContent).toContain('prepared')
    expect(container.querySelectorAll('.word-slot-remove')).toHaveLength(0)
    // Prepared cells cannot be traced.
    await click(cell(l.prepared[0]![0]!))
    expect(container.querySelector('output')?.textContent).toBe('Select letters')
    const cut = l.answers.find((a) => a.word === 'CUT')!
    await trace(cut.path)
    await submit()
    expect(feedback()).toContain('Lesson complete')
    expect(stored()).toEqual([l.id])
  })
})

describe('technique achievements', () => {
  it('celebrates completing a technique and preserves earlier completions', async () => {
    localStorage.setItem('daily-puzzles:word-paths-lessons:v1', JSON.stringify(['word-corridor-1', 'word-corridor-2']))
    const l = lesson('word-corridor-3')
    await mount(`/learn/word-paths/${l.id}`)
    await trace(l.answers[0]!.path)
    await submit()
    expect(feedback()).toContain('Lesson complete')
    expect(container.textContent).toContain('Follow the only corridor practiced!')
    expect(stored()).toEqual(['word-corridor-1', 'word-corridor-2', 'word-corridor-3'])
  })
})

describe('competition lesson', () => {
  it('explains rival elimination with the actual rival words', async () => {
    const l = lesson('word-competition-1')
    await mount(`/learn/word-paths/${l.id}`)
    await trace(l.answers[0]!.path)
    await submit()
    expect(feedback()).toContain('Lesson complete')
    const explanation = container.querySelector('.lesson-explanation')?.textContent ?? ''
    expect(explanation).toContain('FAR')
    expect(explanation).toContain('Words cannot share a cell')
    // A rival word is valid English but honestly rejected as unforced.
    localStorage.clear()
    await act(async () => root.unmount()); root = createRoot(container)
    await mount(`/learn/word-paths/${l.id}`)
    const fit = candidateWords(l).find((p) => p.word === 'FIT')!
    await trace(fit.cells)
    await submit()
    expect(feedback()).toContain('“FIT” fits the rules, but')
    expect(stored()).toBeNull()
  })
})

describe('spellPath sanity for test paths', () => {
  it('matches the words used above', () => {
    for (const l of WORD_PATHS_LESSONS) {
      for (const a of l.answers) expect(spellPath(l.grid, a.path)).toBe(a.word)
    }
  })
})

describe('backup round-trip', () => {
  it('carries word lesson completion through export and import', async () => {
    const l = lesson('word-corridor-1')
    await mount(`/learn/word-paths/${l.id}`)
    await trace(l.answers[0]!.path)
    await submit()
    expect(stored()).toEqual([l.id])
    const envelope = exportBackup()
    expect(envelope).toContain('daily-puzzles:word-paths-lessons:v1')
    localStorage.clear()
    expect(readWordLessons()).toEqual([])
    const result = importBackup(envelope)
    expect(result.persisted).toBe(true)
    expect(readWordLessons()).toEqual([l.id])
  })
})
