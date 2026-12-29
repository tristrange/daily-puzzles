// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { QUEENS_LESSONS, QUEEN_RULE_LABELS, queenForbiddenReasons } from '../domain/queensLessons'
import { QueensCoursePage, QueensLessonPage } from './QueensLessonPages'

let container: HTMLDivElement, root: Root
beforeEach(() => {
  localStorage.clear(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

async function mount(lessonId: string) {
  await act(async () => root.render(<MemoryRouter initialEntries={[`/learn/queens/${lessonId}`]}><Routes>
    <Route path="/learn/queens/:lessonId" element={<QueensLessonPage />} /><Route path="/learn/queens" element={<QueensCoursePage />} />
  </Routes></MemoryRouter>))
}
const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(item => item.textContent?.trim() === text)!
const choose = async (cell: number) => act(async () => container.querySelector<HTMLElement>(`[data-cell="${cell}"]`)!.click())
const click = async (text: string) => act(async () => button(text).click())
const feedback = () => container.querySelector('[role="status"]')?.textContent ?? ''

it.each(['queen-rules-out', 'last-cell', 'pair', 'chain', 'squeeze'])('checks %s practice without affecting daily play', async technique => {
  const lesson = QUEENS_LESSONS.find(item => item.technique === technique && item.guidance === 'practice')!
  localStorage.setItem('daily-progress-sentinel', 'unchanged')
  await mount(lesson.id)
  expect(container.querySelectorAll('[data-hint], [data-selected]')).toHaveLength(0)
  expect(button('Check answer').disabled).toBe(true)
  // Pick a cell that is not an answer. For queen-rules-out, pick one genuinely unforced
  // by the source queen so the generic "Not quite" path is exercised (alternate-rule
  // cells get specific feedback, tested separately below).
  let wrongCell: number
  if (lesson.technique === 'queen-rules-out') {
    wrongCell = Array.from({ length: lesson.board.cellCount }, (_, cell) => cell).find(cell =>
      !lesson.answers.includes(cell) && !lesson.game.queens.has(cell) && !lesson.game.marks.has(cell)
      && queenForbiddenReasons(lesson.board, lesson.sourceQueen, cell).length === 0
    )!
  } else {
    wrongCell = Array.from({ length: lesson.board.cellCount }, (_, cell) => cell).find(cell => !lesson.answers.includes(cell))!
  }
  await choose(wrongCell)
  await click('Check answer')
  expect(feedback()).toContain('Not quite')
  await click('Show explanation')
  expect(localStorage.getItem('daily-puzzles:queens-lessons:v1')).toBeNull()
  await click('Try again')
  expect(container.querySelectorAll('[data-hint], [data-selected]')).toHaveLength(0)
  const target = lesson.answers.at(-1)!
  await choose(target); await click('Check answer')
  expect(feedback()).toContain('Lesson complete')
  expect(container.querySelector(`[data-cell="${target}"]`)?.getAttribute('aria-label')).toContain(lesson.action === 'queen' ? 'queen' : 'marked')
  for (const cell of lesson.removed) expect(container.querySelector(`[data-cell="${cell}"]`)?.getAttribute('aria-label')).toContain('marked')
  expect(JSON.parse(localStorage.getItem('daily-puzzles:queens-lessons:v1')!)).toEqual([lesson.id])
  expect(localStorage.getItem('daily-progress-sentinel')).toBe('unchanged')
})

it.each(['queens-forbid-row', 'queens-forbid-region', 'queens-forbid-touch'])(
  'gives truthful alternate-rule feedback for %s without completing', async lessonId => {
    const lesson = QUEENS_LESSONS.find(item => item.id === lessonId)!
    if (lesson.technique !== 'queen-rules-out') throw Error('expected queen-rules-out')
    localStorage.setItem('daily-progress-sentinel', 'unchanged')
    await mount(lesson.id)
    // Find a blank cell forbidden by the source queen via a DIFFERENT rule (not the named one).
    const alternateCell = Array.from({ length: lesson.board.cellCount }, (_, cell) => cell).find(cell => {
      if (lesson.answers.includes(cell) || lesson.game.queens.has(cell) || lesson.game.marks.has(cell)) return false
      const reasons = queenForbiddenReasons(lesson.board, lesson.sourceQueen, cell)
      return reasons.length > 0 && !reasons.includes(lesson.ruleType)
    })
    expect(alternateCell, 'expected an alternate-rule cell to exist').toBeDefined()
    const reasons = queenForbiddenReasons(lesson.board, lesson.sourceQueen, alternateCell!)
      .filter(rule => rule !== lesson.ruleType)
    await choose(alternateCell!)
    await click('Check answer')
    // Immediate truthful feedback: names the actual rule, redirects to the named rule.
    expect(feedback()).toContain('ruled out too, by')
    expect(feedback()).toContain('For this exercise, find a cell ruled out by')
    for (const reason of reasons) expect(feedback()).toContain(QUEEN_RULE_LABELS[reason])
    expect(feedback()).toContain(QUEEN_RULE_LABELS[lesson.ruleType])
    // No completion is saved for an alternate-rule cell.
    expect(feedback()).not.toContain('Lesson complete')
    expect(localStorage.getItem('daily-puzzles:queens-lessons:v1')).toBeNull()
    expect(localStorage.getItem('daily-progress-sentinel')).toBe('unchanged')
    // The named rule is still achievable afterwards.
    await choose(lesson.answers[0]!)
    await click('Check answer')
    expect(feedback()).toContain('Lesson complete')
    expect(JSON.parse(localStorage.getItem('daily-puzzles:queens-lessons:v1')!)).toEqual([lesson.id])
    // Verify the feedback named the correct alternate rule(s).
    expect(reasons.length).toBeGreaterThan(0)
  },
)

it('does not tell a beginner the already placed queen is ruled out', async () => {
  const lesson = QUEENS_LESSONS.find(item => item.id === 'queens-forbid-row')!
  if (lesson.technique !== 'queen-rules-out') throw Error('expected queen-rules-out')
  expect(queenForbiddenReasons(lesson.board, lesson.sourceQueen, lesson.sourceQueen)).toEqual([])
  await mount(lesson.id)
  await choose(lesson.sourceQueen)
  await click('Check answer')
  expect(feedback()).not.toContain('ruled out too')
  expect(feedback()).toContain('Not quite')
  expect(localStorage.getItem('daily-puzzles:queens-lessons:v1')).toBeNull()
})
