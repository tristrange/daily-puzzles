// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { trioCandidateNames, trioCellName } from '../domain/trioHints'
import { TRIO_LESSONS, TRIO_TECHNIQUES, TRIO_TECHNIQUE_RULE_PHRASES } from '../domain/trioLessons'
import { readCompletedTrioLessons, storeCompletedTrioLessons } from '../lib/trioLessonProgress'
import { LearnPage } from './LearnPage'
import { TrioCoursePage } from './TrioCoursePage'
import { TrioLessonPage } from './TrioLessonPage'

const KEY = 'daily-puzzles:trio-lessons:v1'
let container: HTMLDivElement, root: Root
beforeEach(() => {
  localStorage.clear(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount()); container.remove(); localStorage.clear()
  Reflect.deleteProperty(document, 'elementFromPoint')
  vi.unstubAllGlobals(); vi.restoreAllMocks()
})
async function mount(url: string) {
  await act(async () => root.render(<MemoryRouter initialEntries={[url]}><Routes>
    <Route path="/learn" element={<LearnPage />} />
    <Route path="/learn/trio" element={<TrioCoursePage />} />
    <Route path="/learn/trio/:lessonId" element={<TrioLessonPage />} />
  </Routes></MemoryRouter>))
}
function control(name: string): HTMLElement {
  const element = [...container.querySelectorAll<HTMLElement>('button, a')].find(el => el.getAttribute('aria-label') === name || el.textContent?.trim() === name)
  if (!element) throw Error(`Missing control ${name}`)
  return element
}
async function click(name: string) { await act(async () => control(name).click()) }
function cell(index: number): HTMLButtonElement { return container.querySelector<HTMLButtonElement>(`[data-cell="${index}"]`)! }
async function select(index: number) { await act(async () => cell(index).focus()) }
async function edit(index: number, symbol: number) {
  await select(index)
  await act(async () => cell(index).dispatchEvent(new KeyboardEvent('keydown', { key: String(symbol), bubbles: true })))
}
function status() { return container.querySelector('[role="status"]')?.textContent }
const practice = TRIO_LESSONS.filter(lesson => lesson.guidance === 'practice')
const practiceSamples = TRIO_TECHNIQUES.map(technique => technique.exercises[1]!)
const techniqueById = (id: string) => TRIO_TECHNIQUES.find(technique => technique.id === id)!
const responseSamples = [
  techniqueById('line-quotas').exercises[0]!,
  techniqueById('link-clues').exercises[1]!,
  techniqueById('quota-no-three').exercises[0]!,
  techniqueById('relation-propagation').exercises[2]!,
  techniqueById('candidate-chains').exercises[1]!,
]

it('adds Trio with six techniques and twenty-one exercises while retaining separate game completions', async () => {
  localStorage.setItem(KEY, JSON.stringify([TRIO_LESSONS[0]!.id, TRIO_LESSONS[0]!.id, null, 'unknown']))
  localStorage.setItem('daily-puzzles:star-battle-lessons:v1', '["star-battle-fill"]')
  await mount('/learn')
  expect([...container.querySelectorAll('.lesson-cards h2')].map(el => el.textContent)).toEqual(['Queens', 'Sudoku', 'Killer Sudoku', 'Star Battle', 'Trio', 'Nurikabe', 'Tents', 'Train Tracks', 'Galaxies', 'Word Paths', 'Horse Enclosure'])
  await click('Learn Trio →')
  expect(container.textContent).toContain('1 of 21 completed')
  expect(container.querySelectorAll('.lesson-cards li')).toHaveLength(6)
  expect(container.querySelectorAll('.lesson-exercise-links a')).toHaveLength(21)
  expect(container.querySelectorAll('.lesson-completed')).toHaveLength(1)
  expect(localStorage.getItem('daily-puzzles:star-battle-lessons:v1')).toBe('["star-battle-fill"]')
})

it.each(practiceSamples)('starts $id without any answer, target, support or hidden coordinate cue', async lesson => {
  await mount(`/learn/trio/${lesson.id}`)
  expect(container.querySelectorAll('[data-hint]')).toHaveLength(0)
  expect(container.querySelectorAll('[data-selected]')).toHaveLength(0)
  expect(container.querySelector('.lesson-cue')).toBeNull()
  expect(container.querySelector('.lesson-explanation')).toBeNull()
  expect(container.querySelectorAll('.lesson-candidates button')).toHaveLength(0)
  expect(control('Check answer').hasAttribute('disabled')).toBe(true)
  const task = container.querySelector('.lesson-task')!.textContent!
  expect(task).toContain(`In ${lesson.scope}`)
  for (const example of lesson.examples) expect(task).not.toContain(trioCellName(example.cell))
  expect(document.activeElement).toBe(container.querySelector('h1'))
})

it.each(responseSamples)('shows the named candidate removal on the board before checking $id', async lesson => {
  const example = lesson.examples.at(-1)!
  localStorage.setItem('daily-progress-sentinel', 'unchanged')
  localStorage.setItem('daily-puzzles:sudoku-lessons:v1', '["pairs"]')
  await mount(`/learn/trio/${lesson.id}`)
  const before = cell(example.cell).getAttribute('aria-label')
  await edit(example.cell, lesson.goal.remove)
  expect(container.querySelector('[data-selected]')?.getAttribute('data-cell')).toBe(String(example.cell))
  const after = cell(example.cell).getAttribute('aria-label')
  const displayed = cell(example.cell).innerHTML
  expect(after).not.toBe(before)
  expect(localStorage.getItem(KEY)).toBeNull()
  await click('Check answer')
  expect(status()).toContain('Lesson complete')
  expect(status()).toContain(trioCandidateNames(example.candidates))
  expect(container.querySelector('[data-hint="target"]')?.getAttribute('data-cell')).toBe(String(example.cell))
  expect(container.querySelectorAll('.trio-lesson-reasons li')).toHaveLength(example.reasons.length)
  expect(cell(example.cell).innerHTML).toBe(displayed)
  expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([lesson.id])
  expect(localStorage.getItem('daily-progress-sentinel')).toBe('unchanged')
  expect(localStorage.getItem('daily-puzzles:sudoku-lessons:v1')).toBe('["pairs"]')
  expect(localStorage.length).toBe(3)
})

it.each(practice[0]!.examples.map(example => ({ lesson: practice[0]!, example })))('accepts an alternative candidate answer at $example.cell in $lesson.id', async ({ lesson, example }) => {
  await mount(`/learn/trio/${lesson.id}`)
  await edit(example.cell, lesson.goal.remove); await click('Check answer')
  expect(status()).toContain('Lesson complete')
  expect(container.querySelector('[data-hint="target"]')?.getAttribute('data-cell')).toBe(String(example.cell))
})

it('rejects removing a still-possible candidate and a correct mask in the wrong scope', async () => {
  const lesson = techniqueById('candidate-chains').exercises[1]!, example = lesson.examples[0]!
  await mount(`/learn/trio/${lesson.id}`)
  const extra = ([1, 2, 3] as const).find(symbol => example.proven & (1 << (symbol - 1)))!
  await edit(example.cell, lesson.goal.remove); await edit(example.cell, extra); await click('Check answer')
  expect(status()).toContain('Not quite')
  expect(localStorage.getItem(KEY)).toBeNull()
  const other = lesson.game.notes.findIndex((mask, index) => mask === 7 && !lesson.examples.some(example => example.cell === index))
  expect(other).toBeGreaterThanOrEqual(0)
  await edit(other, lesson.goal.remove); await click('Check answer')
  expect(status()).toContain('Not quite')
  expect(container.querySelectorAll('[data-hint]')).toHaveLength(0)
})

it('reveals optional clues as evidence only, and resets clue, response and selection on retry and navigation', async () => {
  const lesson = practice[0]!
  const technique = TRIO_TECHNIQUES.find(item => item.exercises.some(exercise => exercise.id === lesson.id))!
  await mount(`/learn/trio/${lesson.id}`)
  await click('Show a clue')
  // practice clues outline evidence only: the answer cell is neither marked nor named
  expect(container.querySelectorAll('[data-hint="target"]')).toHaveLength(0)
  expect(container.querySelectorAll('[data-hint="support"]').length).toBeGreaterThan(0)
  expect(container.querySelectorAll('[data-selected]')).toHaveLength(0)
  expect(container.querySelector('.lesson-explanation')).toBeNull()
  const cue = container.querySelector('.lesson-cue')!.textContent!
  expect(cue).toContain(TRIO_TECHNIQUE_RULE_PHRASES[technique.id]!)
  expect(cue).not.toContain(trioCellName(lesson.examples[0]!.cell))
  for (const example of lesson.examples) expect(cell(example.cell).getAttribute('data-hint')).toBeNull()
  const before = cell(lesson.examples[0]!.cell).getAttribute('aria-label')
  await click('Show explanation')
  expect(status()).toContain('Example shown')
  expect(control('Notes').hasAttribute('disabled')).toBe(true)
  expect(cell(lesson.examples[0]!.cell).getAttribute('aria-label')).not.toBe(before)
  // the full explanation marks and names the example, unlike the practice clue
  expect(container.querySelectorAll('[data-hint="target"]')).toHaveLength(1)
  expect(container.querySelector('.lesson-cue')!.textContent).toContain(trioCellName(lesson.examples[0]!.cell))
  expect(localStorage.getItem(KEY)).toBeNull()
  vi.mocked(window.scrollTo).mockClear()
  await click('Try again')
  expect(window.scrollTo).toHaveBeenCalledWith({ top: 0 })
  expect(container.querySelectorAll('[data-hint], [data-selected]')).toHaveLength(0)
  expect(control('Check answer').hasAttribute('disabled')).toBe(true)
  expect(document.activeElement).toBe(container.querySelector('h1'))
  await click('Show explanation'); await click('Next exercise')
  expect(container.textContent).toContain('Exercise 3 of 3')
  expect(container.querySelectorAll('[data-hint], [data-selected]')).toHaveLength(0)
  expect(status()).toBe('')
  expect(document.activeElement).toBe(container.querySelector('h1'))
  await click('Exercise 1')
  expect(container.querySelectorAll('[data-hint="target"]')).toHaveLength(1)
  expect(container.querySelectorAll('[data-selected]')).toHaveLength(0)
  expect(control('Check answer').hasAttribute('disabled')).toBe(true)
})

it('merges a completion saved by another tab after the exercise mounted', async () => {
  const lesson = practice[0]!, other = TRIO_LESSONS.at(-1)!.id
  await mount(`/learn/trio/${lesson.id}`)
  localStorage.setItem(KEY, JSON.stringify([other]))
  await edit(lesson.examples[0]!.cell, lesson.goal.remove); await click('Check answer')
  expect(readCompletedTrioLessons()).toEqual([lesson.id, other])
})

it('keeps completion usable when saving fails and reads malformed or unavailable storage safely', async () => {
  const lesson = practice[0]!
  localStorage.setItem(KEY, 'not-json'); expect(readCompletedTrioLessons()).toEqual([])
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw Error('Storage blocked') })
  await mount(`/learn/trio/${lesson.id}`); await edit(lesson.examples[0]!.cell, lesson.goal.remove)
  await click('Check answer')
  expect(status()).toContain('Lesson complete')
  expect(container.textContent).toContain('could not save your completion')
  expect(container.textContent).toContain('· Completed')
  expect(storeCompletedTrioLessons([lesson.id])).toBe(false)
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw Error('Storage blocked') })
  expect(readCompletedTrioLessons()).toEqual([])
})

it('allows pointer, virtual click and arrow-key editing without writing daily progress', async () => {
  const lesson = TRIO_LESSONS.find(item => item.id === 'trio-quota-no-three-2')!, index = lesson.examples[0]!.cell
  await mount(`/learn/trio/${lesson.id}`)
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: vi.fn(() => cell(index)) })
  const grid = container.querySelector<HTMLElement>('[role="grid"]')!
  Object.defineProperties(grid, {
    setPointerCapture: { value: vi.fn() }, hasPointerCapture: { value: () => false }, releasePointerCapture: { value: vi.fn() },
  })
  const before = cell(index).getAttribute('aria-label')
  const pointer = Object.assign(new Event('pointerdown', { bubbles: true }), { button: 0, pointerId: 1, clientX: 1, clientY: 1 })
  await act(async () => cell(index).dispatchEvent(pointer))
  await act(async () => cell(index).dispatchEvent(Object.assign(new Event('pointerup', { bubbles: true }), { pointerId: 1 })))
  expect(cell(index).getAttribute('data-selected')).toBe('true')
  expect(document.activeElement).toBe(cell(index))
  expect(cell(index).getAttribute('aria-label')).not.toBe(before)
  await click('Undo')
  expect(cell(index).getAttribute('aria-label')).toBe(before)
  await act(async () => cell(index).click())
  expect(cell(index).getAttribute('aria-label')).not.toBe(before)
  await act(async () => grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })))
  const left = Math.floor(index / 9) * 9 + Math.max(0, index % 9 - 1)
  expect(cell(left).getAttribute('data-selected')).toBe('true')
  expect(document.activeElement).toBe(cell(left))
  await select(index)
  expect(cell(index).getAttribute('data-selected')).toBe('true')
  expect(localStorage.length).toBe(0)
})

it('offers a course and full-board link after the last practice', async () => {
  await mount(`/learn/trio/${TRIO_LESSONS.at(-1)!.id}`)
  await click('Show explanation')
  expect(container.querySelector('[aria-label="Next exercise"]')).toBeNull()
  expect(control('Try a full Trio →').getAttribute('href')).toBe('/preview/trio')
  await click('All techniques →')
  expect(container.textContent).toContain('0 of 21 completed')
})

it('shows a useful unknown lesson route', async () => {
  await mount('/learn/trio/unknown')
  expect(container.querySelector('h1')?.textContent).toBe('Lesson not found')
  expect(control('All Trio techniques').getAttribute('href')).toBe('/learn/trio')
})
