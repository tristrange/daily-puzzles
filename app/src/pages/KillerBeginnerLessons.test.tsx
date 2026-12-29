// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { KillerCoursePage, KillerLessonPage } from './KillerLessonPages'
import {
  KILLER_LAST_DIGIT_LESSONS,
  KILLER_SINGLE_FEASIBLE_LESSONS,
  beginnerAcceptableAnswers,
  beginnerCage,
} from '../domain/killerBeginnerLessons'

let container: HTMLDivElement, root: Root
beforeEach(() => {
  localStorage.clear(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

async function mount(url: string) {
  await act(async () => root.render(<MemoryRouter initialEntries={[url]}><Routes>
    <Route path="/learn/killer-sudoku" element={<KillerCoursePage />} />
    <Route path="/learn/killer-sudoku/:lessonId" element={<KillerLessonPage />} />
  </Routes></MemoryRouter>))
}
async function click(name: string) {
  const button = [...container.querySelectorAll<HTMLElement>('button, a')].find(el => el.textContent?.trim() === name || el.getAttribute('aria-label') === name)
  expect(button, name).toBeDefined(); await act(async () => button!.click())
}
const feedback = () => container.querySelector('.lesson-feedback')?.textContent ?? ''
const saved = () => JSON.parse(localStorage.getItem('daily-puzzles:killer-sudoku-lessons:v1') ?? '[]') as string[]
const cellValue = (cell: number) => container.querySelector(`[data-cell="${cell}"] .sudoku-value`)?.textContent ?? null

it('course page lists four technique groups with correct totals', async () => {
  await mount('/learn/killer-sudoku')
  const cards = container.querySelectorAll('ol.lesson-cards > li')
  expect(cards).toHaveLength(4)
  expect(container.textContent).toContain('0 of 13 completed')
  expect(container.textContent).toContain('Last digit in a cage')
  expect(container.textContent).toContain('Only one digit fits')
  expect(container.textContent).toContain('Compare cage combinations')
  expect(container.textContent).toContain('The 45 rule')
  expect(container.textContent).toContain('Technique 1 · Beginner')
  expect(container.textContent).toContain('Technique 2 · Beginner')
  expect(container.textContent).toContain('Technique 3 · Core')
  expect(container.textContent).toContain('Technique 4 · Advanced')
  // 13 exercise links total (3+3+3+4)
  expect(container.querySelectorAll('.lesson-exercise-links a')).toHaveLength(13)
})

it('course page shows saved progress for new beginner lessons', async () => {
  localStorage.setItem('daily-puzzles:killer-sudoku-lessons:v1', JSON.stringify(['cage-last-digit-1', 'cage-last-digit-2']))
  await mount('/learn/killer-sudoku')
  expect(container.textContent).toContain('2 of 13 completed')
  expect(container.querySelectorAll('.lesson-completed')).toHaveLength(2)
})

it.each(KILLER_LAST_DIGIT_LESSONS)('$id: guided/practice flow with number picker, honest feedback, and persistence', async lesson => {
  localStorage.setItem('daily-progress-sentinel', 'untouched')
  await mount(`/learn/killer-sudoku/${lesson.id}`)
  const cage = beginnerCage(lesson)
  const answer = beginnerAcceptableAnswers(lesson)[0]!

  // Target cell is highlighted
  expect(container.querySelector('[data-hint="target"]')).not.toBeNull()

  // Check without picking a digit gives honest feedback
  await click('Check answer')
  expect(feedback()).toContain('Pick a digit')

  // The real board starts empty at the target and previews each picked digit.
  expect(cellValue(lesson.targetCell)).toBeNull()
  // Pick a wrong digit that doesn't conflict with peers
  const wrongDigit = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(d => d !== answer)!
  await click(`Answer ${wrongDigit}`)
  expect(cellValue(lesson.targetCell)).toBe(String(wrongDigit))
  await click('Check answer')
  expect(feedback()).toContain('Not quite')
  expect(cellValue(lesson.targetCell)).toBe(String(wrongDigit))
  expect(saved()).toEqual([])

  // Pick the correct digit: it previews and remains on the board when accepted.
  await click(`Answer ${answer}`)
  expect(cellValue(lesson.targetCell)).toBe(String(answer))
  await click('Check answer')
  expect(feedback()).toContain('Lesson complete')
  expect(cellValue(lesson.targetCell)).toBe(String(answer))
  expect(saved()).toContain(lesson.id)
  expect(localStorage.getItem('daily-progress-sentinel')).toBe('untouched')

  // Explanation is visible after correct answer
  expect(container.querySelector('.lesson-explanation')?.textContent).toContain(String(cage.sum))
})

it.each(KILLER_SINGLE_FEASIBLE_LESSONS)('$id: guided/practice flow with number picker, honest feedback, and persistence', async lesson => {
  localStorage.setItem('daily-progress-sentinel', 'untouched')
  await mount(`/learn/killer-sudoku/${lesson.id}`)
  const answer = beginnerAcceptableAnswers(lesson)[0]!

  // Target cell is highlighted
  expect(container.querySelector('[data-hint="target"]')).not.toBeNull()

  expect(cellValue(lesson.targetCell)).toBeNull()
  // Pick a wrong digit
  const wrongDigit = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(d => d !== answer)!
  await click(`Answer ${wrongDigit}`)
  expect(cellValue(lesson.targetCell)).toBe(String(wrongDigit))
  await click('Check answer')
  expect(feedback()).toContain('Not quite')
  expect(cellValue(lesson.targetCell)).toBe(String(wrongDigit))
  expect(saved()).toEqual([])

  // Pick the correct digit
  await click(`Answer ${answer}`)
  expect(cellValue(lesson.targetCell)).toBe(String(answer))
  await click('Check answer')
  expect(feedback()).toContain('Lesson complete')
  expect(cellValue(lesson.targetCell)).toBe(String(answer))
  expect(saved()).toContain(lesson.id)
  expect(localStorage.getItem('daily-progress-sentinel')).toBe('untouched')
})

it('reveal shows the correct digit on the real board without saving, and Try again undoes it', async () => {
  const lesson = KILLER_LAST_DIGIT_LESSONS[0]!
  const answer = beginnerAcceptableAnswers(lesson)[0]!
  await mount(`/learn/killer-sudoku/${lesson.id}`)
  await click('Show explanation')
  expect(feedback()).toContain('Example shown')
  expect(cellValue(lesson.targetCell)).toBe(String(answer))
  expect(saved()).toEqual([])
  // Try again resets the board numeral and picker.
  await click('Try again')
  expect(container.querySelector('[aria-pressed="true"]')).toBeNull()
  expect(cellValue(lesson.targetCell)).toBeNull()
})

it('reveal shows the correct digit beside the cage total on a cage-clue target cell', async () => {
  const lesson = KILLER_SINGLE_FEASIBLE_LESSONS[0]!
  const answer = beginnerAcceptableAnswers(lesson)[0]!
  await mount(`/learn/killer-sudoku/${lesson.id}`)
  const cell = () => container.querySelector(`[data-cell="${lesson.targetCell}"]`)!
  expect(cell().querySelector('.killer-sum')?.textContent).toBe('12')
  await click('Show explanation')
  expect(cell().querySelector('.sudoku-value')?.textContent).toBe(String(answer))
  expect(cell().querySelector('.killer-sum')?.textContent).toBe('12')
  expect(saved()).toEqual([])
  await click('Try again')
  expect(cell().querySelector('.sudoku-value')).toBeNull()
  expect(cell().querySelector('.killer-sum')?.textContent).toBe('12')
})

it('clue shows support highlights without giving the answer', async () => {
  const lesson = KILLER_LAST_DIGIT_LESSONS[1]! // practice exercise (index 1)
  await mount(`/learn/killer-sudoku/${lesson.id}`)
  // Target is always highlighted
  expect(container.querySelector('[data-hint="target"]')).not.toBeNull()
  // Initially no support highlights (practice mode)
  expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(0)
  await click('Show a clue')
  // After clue, support cells are highlighted
  expect(container.querySelectorAll('[data-hint="support"]').length).toBeGreaterThan(0)
  // The answer is NOT revealed by the clue
  expect(feedback()).toBe('')
  expect(saved()).toEqual([])
})

it('guided exercise (index 0) shows support highlights by default', async () => {
  const lesson = KILLER_LAST_DIGIT_LESSONS[0]!
  await mount(`/learn/killer-sudoku/${lesson.id}`)
  expect(container.querySelector('[data-hint="target"]')).not.toBeNull()
  expect(container.querySelectorAll('[data-hint="support"]').length).toBeGreaterThan(0)
})

it('practice exercise (index > 0) shows target but hides support until clue is requested', async () => {
  const lesson = KILLER_SINGLE_FEASIBLE_LESSONS[1]!
  await mount(`/learn/killer-sudoku/${lesson.id}`)
  // Target is always visible
  expect(container.querySelector('[data-hint="target"]')).not.toBeNull()
  // Support is hidden initially
  expect(container.querySelectorAll('[data-hint="support"]')).toHaveLength(0)
  await click('Show a clue')
  expect(container.querySelectorAll('[data-hint="support"]').length).toBeGreaterThan(0)
})

it('number picker buttons are disabled after explanation is shown', async () => {
  const lesson = KILLER_LAST_DIGIT_LESSONS[0]!
  await mount(`/learn/killer-sudoku/${lesson.id}`)
  await click('Show explanation')
  const buttons = container.querySelectorAll<HTMLButtonElement>('[aria-label^="Answer "]')
  for (const button of buttons) expect(button.disabled).toBe(true)
})

it('next exercise link navigates within the technique group', async () => {
  const lesson = KILLER_LAST_DIGIT_LESSONS[0]!
  const answer = beginnerAcceptableAnswers(lesson)[0]!
  await mount(`/learn/killer-sudoku/${lesson.id}`)
  await click(`Answer ${answer}`)
  await click('Check answer')
  await click('Next exercise')
  expect(container.textContent).toContain('Exercise 2 of 3')
})

it('last exercise of last-digit group links to single-feasible group', async () => {
  const lesson = KILLER_LAST_DIGIT_LESSONS[2]!
  const answer = beginnerAcceptableAnswers(lesson)[0]!
  await mount(`/learn/killer-sudoku/${lesson.id}`)
  await click(`Answer ${answer}`)
  await click('Check answer')
  const nextLink = container.querySelector<HTMLAnchorElement>('a[href*="single-feasible-1"]')
  expect(nextLink).not.toBeNull()
})

it('last exercise of single-feasible group links to combination group', async () => {
  const lesson = KILLER_SINGLE_FEASIBLE_LESSONS[2]!
  const answer = beginnerAcceptableAnswers(lesson)[0]!
  await mount(`/learn/killer-sudoku/${lesson.id}`)
  await click(`Answer ${answer}`)
  await click('Check answer')
  const nextLink = container.querySelector<HTMLAnchorElement>('a[href*="cage-combinations"]')
  expect(nextLink).not.toBeNull()
})

it('honest feedback for digit that conflicts with peers', async () => {
  const lesson = KILLER_LAST_DIGIT_LESSONS[0]!
  await mount(`/learn/killer-sudoku/${lesson.id}`)
  // Find a digit that conflicts with the target cell's peers
  const cage = beginnerCage(lesson)
  const placedInCage = cage.cells
    .filter(c => c !== lesson.targetCell)
    .map(c => lesson.board.givens[c]!)
    .filter(v => v !== 0)
  // Pick a digit that's already placed in the cage (conflicts via cage no-repeat)
  const conflictingDigit = placedInCage[0]!
  await click(`Answer ${conflictingDigit}`)
  await click('Check answer')
  expect(feedback()).toContain('Not quite')
  expect(saved()).toEqual([])
})

it('sibling navigation links work within each technique group', async () => {
  await mount('/learn/killer-sudoku/cage-last-digit-1')
  const nav = container.querySelector('nav.lesson-siblings')
  expect(nav).not.toBeNull()
  const links = nav!.querySelectorAll('a')
  expect(links).toHaveLength(3)
  expect(links[0]!.getAttribute('aria-current')).toBe('page')
})
