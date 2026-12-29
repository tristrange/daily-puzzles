// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { spellPath } from '../domain/wordPaths'
import { WORD_PATHS_LESSONS, WORD_PATHS_TECHNIQUES } from '../domain/wordLessons'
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
  <MemoryRouter key={url} initialEntries={[url]}><Routes>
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
const output = () => container.querySelector('output')?.textContent ?? ''
const slots = () => container.querySelector('.word-slots')?.textContent ?? ''
const stored = () => JSON.parse(localStorage.getItem('daily-puzzles:word-paths-lessons:v1') ?? 'null')
const LESSON_KEY = 'daily-puzzles:word-paths-lessons:v1'

describe('word paths course page', () => {
  it('lists every technique with meaningful stage tags and saved counts', async () => {
    localStorage.setItem(LESSON_KEY, JSON.stringify(['word-corridor-1', 'bogus']))
    await mount('/learn/word-paths')
    expect(container.querySelectorAll('ol.lesson-cards > li')).toHaveLength(4)
    expect(container.querySelectorAll('.lesson-exercise-links a')).toHaveLength(12)
    expect(container.textContent).toContain('1 of 12 completed')
    const eyebrows = [...container.querySelectorAll('.eyebrow')].map((el) => el.textContent)
    expect(eyebrows).toEqual([
      'Technique 1 · Beginner', 'Technique 2 · Beginner', 'Technique 3 · Advanced', 'Technique 4 · Advanced',
    ])
    expect(WORD_PATHS_TECHNIQUES.map((t) => t.stage)).toEqual(['Beginner', 'Beginner', 'Advanced', 'Advanced'])
    expect(container.querySelectorAll('.lesson-completed')).toHaveLength(1)
  })

  it('re-reads completions when another tab clears them', async () => {
    localStorage.setItem(LESSON_KEY, JSON.stringify(['word-corridor-1']))
    await mount('/learn/word-paths')
    expect(container.textContent).toContain('1 of 12 completed')
    localStorage.removeItem(LESSON_KEY)
    await act(async () => { window.dispatchEvent(new Event('storage')) })
    expect(container.textContent).toContain('0 of 12 completed')
    expect(container.querySelectorAll('.lesson-completed')).toHaveLength(0)
  })
})

describe('guided lesson', () => {
  it('shows the forced word, accepts it, saves completion and explains the evidence', async () => {
    const l = lesson('word-corridor-1')
    await mount(`/learn/word-paths/${l.id}`)
    expect(container.querySelectorAll('[data-hint="target"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(3)
    expect(container.querySelectorAll('.word-hint-order')).toHaveLength(4)
    await trace(l.answers[0]!.path)
    expect(output()).toBe('LEAF')
    await submit()
    expect(feedback()).toContain('Lesson complete')
    expect(feedback()).toContain('Saved in this browser')
    expect(stored()).toEqual([l.id])
    expect(slots()).toContain('LEAF')
    expect(container.querySelector('.lesson-explanation')?.textContent).toContain('row 4, column 3')
    expect(container.querySelector('.lesson-explanation')?.textContent).toContain('LEAF')
    expect(button('Submit word').disabled).toBe(true)
    expect(Object.keys(localStorage).filter((k) => k.startsWith('daily-puzzles.word-progress'))).toHaveLength(0)
  })

  it('rejects invalid traces with the production message and keeps the trace editable', async () => {
    const l = lesson('word-corridor-1')
    await mount(`/learn/word-paths/${l.id}`)
    await trace([0, 1])
    await submit()
    expect(feedback()).toContain('length')
    expect(output()).toBe('SO')
    expect(stored()).toBeNull()
    expect(container.querySelector('.lesson-explanation')).toBeNull()
  })

  it('keeps a valid but unforced word as an editable trace, never an accepted word', async () => {
    const l = lesson('word-corridor-1')
    await mount(`/learn/word-paths/${l.id}`)
    await trace([4, 7, 10]) // SEA: valid English, forced by no completion
    await submit()
    expect(feedback()).toContain('“SEA” fits the rules, but')
    expect(output()).toBe('SEA') // retained as the editable attempt
    expect(slots()).not.toContain('SEA') // never committed to accepted words
    expect(stored()).toBeNull()
    await click(button('Try again'))
    expect(output()).toBe('Select letters')
    expect(feedback()).not.toContain('fits the rules')
  })

  it('blocks guess-then-forced circumvention: a guess never commits, so later moves stay judged against the prepared position', async () => {
    const l = lesson('word-corridor-1')
    await mount(`/learn/word-paths/${l.id}`)
    // YES [6,3,0] is valid and appears in some completion, but is not forced.
    await trace([6, 3, 0])
    await submit()
    expect(feedback()).toContain('“YES” fits the rules, but')
    expect(slots()).not.toContain('YES')
    expect(stored()).toBeNull()
    // CLOSE [5,2,1,4,7] becomes forced only AFTER YES is accepted. Because the
    // guess was never committed, it must still be judged unforced here.
    await click(button('Clear selection'))
    await trace([5, 2, 1, 4, 7])
    await submit()
    expect(feedback()).toContain('“CLOSE” fits the rules, but')
    expect(feedback()).not.toContain('Lesson complete')
    expect(slots()).not.toContain('CLOSE')
    expect(stored()).toBeNull()
  })

  it('traces and submits with the keyboard alone', async () => {
    const l = lesson('word-corridor-1')
    await mount(`/learn/word-paths/${l.id}`)
    const board = container.querySelector<HTMLElement>('.word-board')!
    const key = async (k: string) => act(async () => {
      board.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
    })
    await key('ArrowDown'); await key('ArrowDown'); await key('ArrowRight'); await key('ArrowRight')
    await key(' '); await key('ArrowDown'); await key(' '); await key('ArrowLeft'); await key(' '); await key('ArrowLeft'); await key(' ')
    expect(output()).toBe('LEAF')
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

  it('reveal resets a wrong attempt and shows the true answer on board and slot', async () => {
    const l = lesson('word-corridor-2')
    await mount(`/learn/word-paths/${l.id}`)
    await trace([5, 4, 6]) // EAT: valid but unforced
    await submit()
    expect(feedback()).toContain('“EAT” fits the rules, but')
    expect(output()).toBe('EAT')
    await click(button('Show explanation'))
    expect(feedback()).toContain('Example shown')
    expect(output()).toBe('Example shown') // temporary attempt reset
    expect(slots()).toContain('BEE') // true answer shown in its word slot
    expect(slots()).not.toContain('EAT')
    expect(container.querySelector('.lesson-explanation')?.textContent).toContain('BEE')
    expect(container.querySelectorAll('[data-hint="target"]')).toHaveLength(1)
    expect(stored()).toBeNull()
    await click(button('Try again'))
    expect(container.querySelectorAll('[data-hint]')).toHaveLength(0)
    expect(container.querySelector('.lesson-explanation')).toBeNull()
    expect(output()).toBe('Select letters')
    expect(slots()).not.toContain('BEE')
  })

  it('reveal clears a partially traced answer without conflict', async () => {
    const l = lesson('word-corridor-2')
    await mount(`/learn/word-paths/${l.id}`)
    await trace([1, 3]) // B, E — the start of the forced BEE path
    await click(button('Show explanation'))
    expect(feedback()).toContain('Example shown')
    expect(output()).toBe('Example shown')
    expect(slots()).toContain('BEE')
    expect(container.querySelector('[data-cell="1"]')?.getAttribute('data-hint')).toBe('target')
    expect(stored()).toBeNull()
  })
})

describe('combine lesson with prepared words', () => {
  it('keeps prepared words fixed and accepts the new forced deduction', async () => {
    const l = lesson('word-combine-2')
    await mount(`/learn/word-paths/${l.id}`)
    expect(slots()).toContain('MINT')
    expect(slots()).toContain('prepared')
    expect(container.querySelectorAll('.word-slot-remove')).toHaveLength(0)
    await click(cell(l.prepared[0]![0]!))
    expect(output()).toBe('Select letters')
    const cut = l.answers.find((a) => a.word === 'CUT')!
    await trace(cut.path)
    await submit()
    expect(feedback()).toContain('Lesson complete')
    expect(stored()).toEqual([l.id])
  })
})

describe('completion storage freshness', () => {
  it('saves from a fresh read, never resurrecting completions cleared elsewhere', async () => {
    localStorage.setItem(LESSON_KEY, JSON.stringify(['word-corridor-1']))
    const l = lesson('word-corridor-2')
    await mount(`/learn/word-paths/${l.id}`)
    // Another tab clears storage; this tab's captured state is now stale.
    localStorage.clear()
    await trace(l.answers[0]!.path)
    await submit()
    expect(feedback()).toContain('Lesson complete')
    expect(stored()).toEqual([l.id]) // only the fresh read plus this lesson
  })

  it('refreshes the lesson header when another tab clears completions', async () => {
    localStorage.setItem(LESSON_KEY, JSON.stringify(['word-corridor-1']))
    const l = lesson('word-corridor-1')
    await mount(`/learn/word-paths/${l.id}`)
    expect(container.querySelector('.eyebrow')?.textContent).toContain('Completed')
    localStorage.removeItem(LESSON_KEY)
    await act(async () => { window.dispatchEvent(new Event('storage')) })
    expect(container.querySelector('.eyebrow')?.textContent).not.toContain('Completed')
  })
})

describe('failed save honesty', () => {
  it('keeps a failed save honest: the badge survives refreshes, no save is claimed, retry clears it', async () => {
    const l = lesson('word-corridor-1')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    await mount(`/learn/word-paths/${l.id}`)
    await trace(l.answers[0]!.path)
    await submit()
    expect(feedback()).toContain('Lesson complete')
    expect(feedback()).toContain('could not save')
    expect(feedback()).not.toContain('Saved in this browser')
    expect(container.querySelector('.eyebrow')?.textContent).toContain('Completed')
    expect(stored()).toBeNull()
    // A storage read-back refresh must not drop the unsaved badge.
    await act(async () => { window.dispatchEvent(new Event('storage')) })
    expect(container.querySelector('.eyebrow')?.textContent).toContain('Completed')
    expect(feedback()).toContain('could not save')
    // Retry clears the ephemeral marker, as the copy promises.
    await click(button('Try again'))
    expect(container.querySelector('.eyebrow')?.textContent).not.toContain('Completed')
    expect(feedback()).not.toContain('could not save')
    expect(stored()).toBeNull()
  })

  it('drops an unsaved completion after leaving the exercise and never stores it', async () => {
    const l = lesson('word-corridor-1')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    await mount(`/learn/word-paths/${l.id}`)
    await trace(l.answers[0]!.path)
    await submit()
    expect(container.querySelector('.eyebrow')?.textContent).toContain('Completed')
    await mount('/learn/word-paths')
    expect(container.textContent).toContain('0 of 12 completed')
    await mount(`/learn/word-paths/${l.id}`)
    expect(container.querySelector('.eyebrow')?.textContent).not.toContain('Completed')
    expect(stored()).toBeNull()
  })

  it('announces the technique achievement only when the finishing save persists, and never twice', async () => {
    localStorage.setItem(LESSON_KEY, JSON.stringify(['word-corridor-1', 'word-corridor-2']))
    const l = lesson('word-corridor-3')
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    await mount(`/learn/word-paths/${l.id}`)
    await trace(l.answers[0]!.path)
    await submit()
    expect(feedback()).toContain('could not save')
    expect(container.textContent).not.toContain('practiced!')
    // Storage works again: retry and complete — the first persisted finish celebrates once.
    spy.mockRestore()
    await click(button('Try again'))
    await trace(l.answers[0]!.path)
    await submit()
    expect(feedback()).toContain('Saved in this browser')
    expect(container.textContent).toContain('Follow the only corridor practiced!')
    expect(stored()).toEqual(['word-corridor-1', 'word-corridor-2', 'word-corridor-3'])
    // Completing again after retry must not re-celebrate a stored finish.
    await click(button('Try again'))
    expect(container.textContent).not.toContain('practiced!')
    await trace(l.answers[0]!.path)
    await submit()
    expect(container.textContent).not.toContain('practiced!')
  })
})

describe('technique achievements', () => {
  it('celebrates completing a technique and preserves earlier completions', async () => {
    localStorage.setItem(LESSON_KEY, JSON.stringify(['word-corridor-1', 'word-corridor-2']))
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
    localStorage.clear()
    await act(async () => root.unmount()); root = createRoot(container)
    await mount(`/learn/word-paths/${l.id}`)
    await trace([9, 10, 7]) // FIT: valid rival, not forced
    await submit()
    expect(feedback()).toContain('“FIT” fits the rules, but')
    expect(stored()).toBeNull()
  })

  it('loads the replacement practice board with a single unambiguous forced word', async () => {
    const l = lesson('word-competition-2')
    expect(l.answers).toHaveLength(1)
    expect(l.answers[0]!.word).toBe('TRAIN')
    await mount(`/learn/word-paths/${l.id}`)
    await trace(l.answers[0]!.path)
    await submit()
    expect(feedback()).toContain('Lesson complete')
    expect(container.querySelector('.lesson-explanation')?.textContent).toContain('TRAIN')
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
    expect(envelope).toContain(LESSON_KEY)
    localStorage.clear()
    expect(readWordLessons()).toEqual([])
    const result = importBackup(envelope)
    expect(result.persisted).toBe(true)
    expect(readWordLessons()).toEqual([l.id])
  })
})

describe('spellPath sanity for test paths', () => {
  it('matches the words used above', () => {
    for (const l of WORD_PATHS_LESSONS) {
      for (const a of l.answers) expect(spellPath(l.grid, a.path)).toBe(a.word)
    }
  })
})
