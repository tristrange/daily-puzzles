// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { STATS_STORAGE_KEY } from '../lib/stats'
import { SUDOKU_LESSONS } from '../domain/sudokuLessons'
import { sudokuDigits } from '../domain/sudoku'
import { LearnPage } from './LearnPage'
import { SudokuLessonPage } from './SudokuLessonPage'
import { SudokuCoursePage } from './SudokuCoursePage'

let container: HTMLDivElement, root: Root
beforeEach(() => {
  localStorage.clear(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); localStorage.clear()
  vi.unstubAllGlobals(); vi.restoreAllMocks()
})
async function mount(url = '/learn/sudoku/locked-candidates') {
  await act(async () => root.render(<MemoryRouter initialEntries={[url]}>
    <Routes><Route path="/learn" element={<LearnPage />} />
      <Route path="/learn/sudoku" element={<SudokuCoursePage />} />
      <Route path="/learn/sudoku/:lessonId" element={<SudokuLessonPage />} /></Routes>
  </MemoryRouter>))
}
async function click(name: string) {
  const button = [...container.querySelectorAll<HTMLElement>('button, a')].find(el => el.textContent?.trim() === name || el.getAttribute('aria-label') === name)
  expect(button, name).toBeDefined()
  await act(async () => button!.click())
}

it('teaches one deduction, rejects an unchanged answer and saves only lesson completion', async () => {
  localStorage.setItem(STATS_STORAGE_KEY, '[]')
  localStorage.setItem('daily-progress-sentinel', 'untouched')
  await mount()
  expect(container.querySelectorAll('[role="gridcell"]')).toHaveLength(81)
  expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(2)
  expect(container.querySelector('[data-hint="target"]')?.getAttribute('data-cell')).toBe('9')
  await click('Check answer')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
  expect(localStorage.length).toBe(2)
  await click('Keep 8'); await click('Check answer')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  expect(container.textContent).toContain('2, 6')
  expect(container.querySelector('[data-cell="9"]')?.getAttribute('aria-label')).toContain('notes 2, 6')
  expect(localStorage.getItem(STATS_STORAGE_KEY)).toBe('[]')
  expect(localStorage.getItem('daily-progress-sentinel')).toBe('untouched')
  expect(localStorage.length).toBe(3)
  await click('Next exercise')
  expect(container.querySelector('h1')?.textContent).toBe('Locked candidates')
  expect(document.activeElement).toBe(container.querySelector('h1'))
  expect(container.querySelector('[role="status"]')?.textContent).toBe('')
  await click('All techniques')
  expect(container.textContent).toContain('1 of 27 completed')
})

it('lets a learner reveal an explanation and retry without marking an unanswered lesson complete', async () => {
  await mount()
  await click('Show explanation')
  expect(container.textContent).toContain('2, 6')
  expect(localStorage.length).toBe(0)
  await click('Try again')
  expect(container.querySelector('[role="status"]')?.textContent).toBe('')
  expect(container.querySelector('[aria-label="Keep 8"]')?.getAttribute('aria-pressed')).toBe('true')
})

it('keeps exercises usable when saving completion is blocked', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('Storage blocked') })
  await mount(); await click('Keep 8'); await click('Check answer')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  expect(container.textContent).toContain('could not save')
})

it('offers a way back for an unknown lesson link', async () => {
  await mount('/learn/sudoku/missing')
  expect(container.textContent).toContain('Lesson not found')
  expect(container.querySelector('a')?.getAttribute('href')).toBe('/learn/sudoku')
})

it('counts only known, distinct completed lessons from browser storage', async () => {
  localStorage.setItem('daily-puzzles:sudoku-lessons:v1', JSON.stringify(['pairs', 'pairs', 'unknown', null]))
  await mount('/learn/sudoku')
  expect(container.textContent).toContain('1 of 27 completed')
  expect(container.querySelectorAll('.lesson-completed')).toHaveLength(1)
})

it.each([
  { id: 'hidden-pairs', target: '63', supports: ['65'], remove: [3, 5, 7, 9], remaining: '2, 8' },
  { id: 'naked-triples', target: '34', supports: ['16', '52', '79'], remove: [1, 3], remaining: '2, 6' },
])('lets learners reveal, retry and complete $id with its full pattern visible', async lesson => {
  await mount(`/learn/sudoku/${lesson.id}`)
  expect(container.querySelector('[data-hint="target"]')?.getAttribute('data-cell')).toBe(lesson.target)
  expect([...container.querySelectorAll('[data-hint="support"]')].map(cell => cell.getAttribute('data-cell'))).toEqual(lesson.supports)
  await click('Show explanation')
  expect(container.querySelector('[role="status"]')?.textContent).toContain(lesson.remaining)
  expect(localStorage.length).toBe(0)
  expect(container.querySelectorAll('fieldset:disabled')).toHaveLength(1)
  await click('Try again')
  expect(container.querySelector('[role="status"]')?.textContent).toBe('')
  await click('Check answer')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
  for (const digit of lesson.remove) await click(`Keep ${digit}`)
  await click('Check answer')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  expect(container.querySelector(`[data-cell="${lesson.target}"]`)?.getAttribute('aria-label')).toContain(`notes ${lesson.remaining}`)
  expect(JSON.parse(localStorage.getItem('daily-puzzles:sudoku-lessons:v1') ?? 'null')).toEqual([lesson.id])
})

it('preserves old completion IDs and groups 27 exercises into nine technique cards', async () => {
  localStorage.setItem('daily-puzzles:sudoku-lessons:v1', JSON.stringify(['locked-candidates', 'pairs', 'x-wing']))
  await mount('/learn/sudoku')
  expect(container.textContent).toContain('3 of 27 completed')
  expect(container.querySelectorAll('.lesson-completed')).toHaveLength(3)
  expect(container.querySelectorAll('.lesson-exercise-links a')).toHaveLength(27)
  expect([...container.querySelectorAll('.lesson-progress')].map(progress => progress.textContent)).toEqual(['0 of 3 completed', '0 of 3 completed', '1 of 3 completed', '1 of 3 completed', '0 of 3 completed', '0 of 3 completed', '1 of 3 completed', '0 of 3 completed', '0 of 3 completed'])
  expect(container.querySelectorAll('.lesson-cards li')).toHaveLength(9)
})


it('keeps practice clues optional across checking, retrying and sibling navigation', async () => {
  await mount('/learn/sudoku/locked-candidates-2')
  expect(container.textContent).toContain('Exercise 2 of 3')
  expect(container.querySelector('[data-hint="target"]')?.getAttribute('data-cell')).toBe('45')
  expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(0)
  expect(container.querySelector('.lesson-cue')).toBeNull()
  expect(container.querySelectorAll('.lesson-siblings a')).toHaveLength(3)
  await click('Show a clue')
  expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(2)
  expect(container.querySelector('.lesson-cue')).not.toBeNull()
  await click('Check answer')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
  expect(container.querySelector('.lesson-cue')).not.toBeNull()
  await click('Show explanation')
  expect(localStorage.length).toBe(0)
  await click('Try again')
  expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(0)
  expect(container.querySelector('.lesson-cue')).toBeNull()
  await click('Keep 4'); await click('Check answer')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(2)
  expect(JSON.parse(localStorage.getItem('daily-puzzles:sudoku-lessons:v1') ?? 'null')).toEqual(['locked-candidates-2'])
  await click('Next exercise')
  expect(container.textContent).toContain('Exercise 3 of 3')
  expect(container.querySelector('[role="status"]')?.textContent).toBe('')
  expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(0)
  await click('Show explanation')
  expect(container.querySelector('[aria-label="Next exercise"]')).toBeNull()
  expect(container.textContent).toContain('Try a full Sudoku')
  await click('Exercise 1')
  expect(container.textContent).toContain('Exercise 1 of 3')
  expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(2)
  expect(container.querySelector('[role="status"]')?.textContent).toBe('')
})


it.each(['xy-wing-2', 'swordfish-2'])('lets learners practice %s without spoiling the pattern', async id => {
  const lesson = SUDOKU_LESSONS.find(item => item.id === id)!
  await mount(`/learn/sudoku/${id}`)
  expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(0)
  await click('Show a clue')
  expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(lesson.support.length)
  await click('Show explanation')
  expect(localStorage.length).toBe(0)
  await click('Try again')
  expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(0)
  await click('Check answer')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
  for (const digit of sudokuDigits(lesson.step.before & ~lesson.step.after)) await click(`Keep ${digit}`)
  await click('Check answer')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  expect(JSON.parse(localStorage.getItem('daily-puzzles:sudoku-lessons:v1') ?? 'null')).toEqual([id])
})

const ALL_DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9]

it.each(['naked-singles', 'naked-singles-2', 'naked-singles-3'])(
  'places the forced digit for %s and rejects wrong digits', async id => {
    const lesson = SUDOKU_LESSONS.find(item => item.id === id)!
    const placeDigit = Math.log2(lesson.step.after) + 1
    await mount(`/learn/sudoku/${id}`)
    expect(lesson.kind).toBe('placement')
    // The target cell is outlined; the digit pad offers all nine digits like
    // the in-game number picker, never only the target's candidates.
    expect(container.querySelector('[data-hint="target"]')?.getAttribute('data-cell')).toBe(String(lesson.step.cell))
    const digitButtons = [...container.querySelectorAll('.lesson-candidates button')]
    expect(digitButtons.map(button => button.getAttribute('aria-label'))).toEqual(ALL_DIGITS.map(digit => `Place ${digit}`))
    expect(digitButtons).toHaveLength(9)
    // Choosing a wrong digit previews it in the outlined target cell.
    const wrongDigit = ALL_DIGITS.find(digit => digit !== placeDigit)!
    await click(`Place ${wrongDigit}`)
    const target = () => container.querySelector(`[data-cell="${lesson.step.cell}"]`)!
    expect(target().getAttribute('aria-label')).toContain(`, ${wrongDigit}`)
    expect(target().querySelector('.sudoku-value')?.textContent).toBe(String(wrongDigit))
    // Wrong digit is rejected without saving progress.
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
    expect(localStorage.length).toBe(0)
    // Correct digit previews, then completes the lesson and stays on the board.
    await click(`Place ${placeDigit}`)
    expect(target().getAttribute('aria-label')).toContain(`, ${placeDigit}`)
    expect(target().querySelector('.sudoku-value')?.textContent).toBe(String(placeDigit))
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
    expect(container.querySelector('[role="status"]')?.textContent).toContain(`must be ${placeDigit}`)
    expect(target().getAttribute('aria-label')).toContain(`, ${placeDigit}`)
    expect(JSON.parse(localStorage.getItem('daily-puzzles:sudoku-lessons:v1') ?? 'null')).toEqual([id])
    // The explanation names actual placed peers for all eight excluded digits.
    const reason = container.querySelector('.lesson-explanation p')?.textContent ?? ''
    for (const digit of ALL_DIGITS.filter(digit => digit !== placeDigit)) {
      expect(reason).toContain(`${digit} at R`)
    }
    expect(reason).toContain(`only ${placeDigit} remains`)
  })

it.each(['hidden-singles', 'hidden-singles-2', 'hidden-singles-3'])(
  'places the hidden single for %s, rejecting other valid candidates', async id => {
    const lesson = SUDOKU_LESSONS.find(item => item.id === id)!
    const placeDigit = Math.log2(lesson.step.after) + 1
    await mount(`/learn/sudoku/${id}`)
    expect(lesson.kind).toBe('placement')
    // The target cell shows multiple candidate notes.
    const targetNotes = lesson.game.notes[lesson.step.cell]!
    expect(sudokuDigits(targetNotes).length).toBeGreaterThanOrEqual(2)
    expect(container.querySelectorAll('.lesson-candidates button')).toHaveLength(9)
    // A different valid candidate (present in notes but not the hidden single)
    // is rejected: it is a valid candidate but not the forced digit.
    const otherCandidate = sudokuDigits(targetNotes).find(d => d !== placeDigit)!
    await click(`Place ${otherCandidate}`)
    // Preview replaces the target's notes with the chosen digit.
    const target = () => container.querySelector(`[data-cell="${lesson.step.cell}"]`)!
    expect(target().getAttribute('aria-label')).toContain(`, ${otherCandidate}`)
    expect(target().getAttribute('aria-label')).not.toContain('notes')
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
    expect(localStorage.length).toBe(0)
    // The hidden single digit completes the lesson and shows the unit reason.
    await click(`Place ${placeDigit}`)
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
    expect(target().getAttribute('aria-label')).toContain(`, ${placeDigit}`)
    expect(container.querySelector('.lesson-explanation p')?.textContent).toContain(`can place ${placeDigit} only at`)
    expect(JSON.parse(localStorage.getItem('daily-puzzles:sudoku-lessons:v1') ?? 'null')).toEqual([id])
  })

it('keeps placement boards inspection-only: clicking another cell never moves the target', async () => {
  await mount('/learn/sudoku/naked-singles')
  const lesson = SUDOKU_LESSONS.find(item => item.id === 'naked-singles')!
  const target = () => container.querySelector('[data-hint="target"]')!
  expect(target().getAttribute('data-cell')).toBe(String(lesson.step.cell))
  expect(container.querySelector('.lesson-board-guide')?.textContent).toContain('inspection only')
  const other = container.querySelector<HTMLElement>('[data-cell="40"]')!
  expect(other.getAttribute('data-cell')).not.toBe(String(lesson.step.cell))
  await act(async () => other.click())
  expect(target().getAttribute('data-cell')).toBe(String(lesson.step.cell))
  expect(target().getAttribute('aria-selected')).toBe('true')
  expect(other.getAttribute('aria-selected')).toBe('false')
})

it('reveals the placed digit on the board without recording progress, then resets on retry', async () => {
  await mount('/learn/sudoku/hidden-singles-2')
  const lesson = SUDOKU_LESSONS.find(item => item.id === 'hidden-singles-2')!
  const placeDigit = Math.log2(lesson.step.after) + 1
  const target = () => container.querySelector(`[data-cell="${lesson.step.cell}"]`)!
  // Practice starts with notes visible and the answer hidden.
  expect(target().getAttribute('aria-label')).toContain('notes')
  await click('Show explanation')
  expect(container.querySelector('[role="status"]')?.textContent).toContain(`must be ${placeDigit}`)
  // Revealed board shows the correct digit in the target cell.
  expect(target().getAttribute('aria-label')).toContain(`, ${placeDigit}`)
  expect(target().getAttribute('aria-label')).not.toContain('notes')
  expect(container.querySelector('.lesson-explanation p')?.textContent).toBe(lesson.step.reason)
  expect(localStorage.length).toBe(0)
  // Retry resets the interaction without marking complete.
  await click('Try again')
  expect(container.querySelector('[role="status"]')?.textContent).toBe('')
  expect(target().getAttribute('aria-label')).toContain('notes')
  expect(localStorage.length).toBe(0)
  // A wrong check after reveal still must not record completion.
  await click(`Place ${placeDigit === 1 ? 2 : 1}`)
  await click('Check answer')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
  expect(localStorage.length).toBe(0)
})

it.each(['naked-singles-2', 'hidden-singles-2'])(
  'keeps placement practice clues from revealing the target digit in %s', async id => {
    await mount(`/learn/sudoku/${id}`)
    const lesson = SUDOKU_LESSONS.find(item => item.id === id)!
    const placeDigit = Math.log2(lesson.step.after) + 1
    // Practice: no cue shown initially, support hidden, all nine digits offered.
    expect(container.querySelector('.lesson-cue')).toBeNull()
    expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(0)
    expect(container.querySelectorAll('.lesson-candidates button')).toHaveLength(9)
    expect(container.querySelector('.lesson-feedback')?.textContent).toBe('')
    await click('Show a clue')
    expect(container.querySelector('.lesson-cue')?.textContent).toBe(lesson.cue)
    expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(
      lesson.support.filter(cell => cell !== lesson.step.cell).length,
    )
    // The clue reveals only the generic cue and pattern support; it never
    // reveals the answer digit, the reason, or marks progress.
    const cueText = container.querySelector('.lesson-cue')?.textContent ?? ''
    expect(cueText).not.toMatch(new RegExp(`must be ${placeDigit}\\b`))
    expect(cueText).not.toMatch(new RegExp(`place ${placeDigit}\\b`))
    expect(cueText).not.toMatch(/\d/)
    expect(container.querySelector('.lesson-explanation')).toBeNull()
    expect(localStorage.length).toBe(0)
  })
