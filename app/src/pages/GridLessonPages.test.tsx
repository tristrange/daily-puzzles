// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GRID_LESSONS, type GridLesson } from '../domain/gridLessons'
import { GridCoursePage, GridLessonPage } from './GridLessonPages'
import { editNurikabeCell } from '../domain/nurikabe'
import { findNurikabeHint } from '../domain/nurikabeHints'
import { editTent } from '../domain/tents'
import { findTentsHint } from '../domain/tentsHints'
import { findTrackHint } from '../domain/trackHints'
import { CROSS, MAYBE, paintBrush } from '../domain/tracksGame'

let container: HTMLDivElement, root: Root
beforeEach(() => {
  localStorage.clear(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true); vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); localStorage.clear(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

it.each(['nurikabe', 'tents'] as const)('checks an unassisted %s lesson and keeps daily progress separate', async kind => {
  const lessons = GRID_LESSONS.filter(lesson => lesson.kind === kind), lesson = lessons[2]!
  if (lesson.kind === 'train-tracks') throw Error('Expected a grid lesson')
  localStorage.setItem('daily-progress-sentinel', 'unchanged')
  await act(async () => root.render(<MemoryRouter initialEntries={[`/learn/${kind}/${lesson.id}`]}><Routes>
    <Route path={`/learn/${kind}/:lessonId`} element={<GridLessonPage kind={kind} />} />
    <Route path={`/learn/${kind}`} element={<GridCoursePage kind={kind} />} />
  </Routes></MemoryRouter>))
  const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find(element => element.textContent?.trim() === text)!
  const choose = async (cell: number) => act(async () => container.querySelector<HTMLButtonElement>(`[data-cell="${cell}"]`)!.click())
  const click = async (text: string) => act(async () => button(text).click())
  expect(container.querySelectorAll('[data-hint], [data-selected]')).toHaveLength(0)
  expect(button('Check answer').disabled).toBe(true)
  await choose(lesson.state.findIndex((_, cell) => !lesson.answers.some(answer => answer.cell === cell)))
  await click('Check answer')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
  expect(localStorage.getItem(`daily-puzzles:${kind}-lessons:v1`)).toBeNull()
  await click('Show explanation')
  expect(container.querySelector('.lesson-explanation')?.textContent).toContain('Why it works')
  expect(localStorage.getItem(`daily-puzzles:${kind}-lessons:v1`)).toBeNull()
  await click('Try again')
  expect(container.querySelectorAll('[data-hint], [data-selected]')).toHaveLength(0)
  await choose(lesson.answers.at(-1)!.cell); await click('Check answer')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  expect(JSON.parse(localStorage.getItem(`daily-puzzles:${kind}-lessons:v1`) ?? 'null')).toEqual([lesson.id])
  expect(localStorage.getItem('daily-progress-sentinel')).toBe('unchanged')
})

it.each(['protect', 'line'])('checks a %s exercise and preserves earlier Tents completion', async technique => {
  const lesson = GRID_LESSONS.find(item => item.kind === 'tents' && item.technique === technique && item.guidance === 'practice')!
  localStorage.setItem('daily-puzzles:tents-lessons:v1', JSON.stringify(['tents-line-arrangements-1']))
  await act(async () => root.render(<MemoryRouter initialEntries={[`/learn/tents/${lesson.id}`]}><Routes>
    <Route path="/learn/tents/:lessonId" element={<GridLessonPage kind="tents" />} />
    <Route path="/learn/tents" element={<GridCoursePage kind="tents" />} />
  </Routes></MemoryRouter>))
  expect(container.querySelectorAll('[data-hint], [data-selected]')).toHaveLength(0)
  expect(container.querySelectorAll('.lesson-siblings a')).toHaveLength(3)
  const answer = lesson.answers[0]!.cell
  await act(async () => container.querySelector<HTMLButtonElement>(`[data-cell="${answer}"]`)!.click())
  const check = [...container.querySelectorAll('button')].find(button => button.textContent === 'Check answer')!
  await act(async () => check.click())
  expect(container.querySelector(`[data-cell="${answer}"]`)?.getAttribute('data-mark')).toBe('2')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  expect(JSON.parse(localStorage.getItem('daily-puzzles:tents-lessons:v1')!)).toEqual(['tents-line-arrangements-1', lesson.id])
})

it.each(['matching', 'matching-count'])('practices %s without revealing the answer or losing prior completion', async technique => {
  const lesson = GRID_LESSONS.find(item => item.kind === 'tents' && item.technique === technique && item.guidance === 'practice')!
  if (lesson.kind !== 'tents') throw Error('Expected Tents')
  localStorage.setItem('daily-puzzles:tents-lessons:v1', JSON.stringify(['tents-line-arrangements-1']))
  await act(async () => root.render(<MemoryRouter initialEntries={[`/learn/tents/${lesson.id}`]}><Routes>
    <Route path="/learn/tents/:lessonId" element={<GridLessonPage kind="tents" />} />
  </Routes></MemoryRouter>))
  expect(container.querySelectorAll('[data-hint], [data-selected]')).toHaveLength(0)
  const answer = lesson.answers.at(-1)!.cell
  await act(async () => container.querySelector<HTMLButtonElement>(`[data-cell="${answer}"]`)!.click())
  const check = [...container.querySelectorAll('button')].find(button => button.textContent === 'Check answer')!
  await act(async () => check.click())
  expect(container.querySelector(`[data-cell="${answer}"]`)?.getAttribute('data-mark')).toBe(String(lesson.value))
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  expect(container.querySelector('.lesson-explanation')?.textContent).toContain('remaining set')
  expect(JSON.parse(localStorage.getItem('daily-puzzles:tents-lessons:v1')!)).toEqual(['tents-line-arrangements-1', lesson.id])
})

it.each(['island-shapes', 'connect-land'])('checks a %s exercise and preserves earlier Nurikabe completion', async technique => {
  const lesson = GRID_LESSONS.find(item => item.kind === 'nurikabe' && item.technique === technique && item.guidance === 'practice')!
  localStorage.setItem('daily-puzzles:nurikabe-lessons:v1', JSON.stringify(['nurikabe-sea-connection-1']))
  await act(async () => root.render(<MemoryRouter initialEntries={[`/learn/nurikabe/${lesson.id}`]}><Routes>
    <Route path="/learn/nurikabe/:lessonId" element={<GridLessonPage kind="nurikabe" />} />
    <Route path="/learn/nurikabe" element={<GridCoursePage kind="nurikabe" />} />
  </Routes></MemoryRouter>))
  expect(container.querySelectorAll('[data-hint], [data-selected]')).toHaveLength(0)
  const answer = lesson.answers[0]!.cell
  await act(async () => container.querySelector<HTMLButtonElement>(`[data-cell="${answer}"]`)!.click())
  const check = [...container.querySelectorAll('button')].find(button => button.textContent === 'Check answer')!
  await act(async () => check.click())
  expect(container.querySelector(`[data-cell="${answer}"]`)?.getAttribute('data-mark')).toBe('2')
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  expect(JSON.parse(localStorage.getItem('daily-puzzles:nurikabe-lessons:v1')!)).toEqual(['nurikabe-sea-connection-1', lesson.id])
})

it.each(['corridor', 'counts', 'loop', 'edges', 'line-pattern', 'contradiction'])('checks a Train Tracks %s exercise without changing daily progress', async technique => {
  const lesson = GRID_LESSONS.find(item => item.kind === 'train-tracks' && item.technique === technique && item.guidance === 'practice')!
  if (lesson.kind !== 'train-tracks') throw Error('Expected Train Tracks')
  localStorage.setItem('daily-progress-sentinel', 'unchanged')
  await act(async () => root.render(<MemoryRouter initialEntries={[`/learn/train-tracks/${lesson.id}`]}><Routes>
    <Route path="/learn/train-tracks/:lessonId" element={<GridLessonPage kind="train-tracks" />} />
  </Routes></MemoryRouter>))
  expect(container.querySelectorAll('[data-hint], [data-selected]')).toHaveLength(0)
  const answer = lesson.answers.at(-1)!
  await act(async () => container.querySelector<HTMLElement>(`[data-cell="${answer.cell}"]`)!.click())
  const check = [...container.querySelectorAll('button')].find(button => button.textContent === 'Check answer')!
  await act(async () => check.click())
  expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  expect(container.querySelector(`[data-cell="${answer.cell}"]`)?.getAttribute('aria-label')).toContain(answer.brush === 8 ? 'direction not decided' : answer.brush === 7 ? 'marked out' : 'track')
  expect(JSON.parse(localStorage.getItem('daily-puzzles:train-tracks-lessons:v1')!)).toEqual([lesson.id])
  expect(localStorage.getItem('daily-progress-sentinel')).toBe('unchanged')
})

// Ground-truth forcedness for a markable non-answer cell, computed
// independently from the domain engines: marking the cell with either candidate
// value must produce a visible contradiction for the cell to be provably
// forced ("alternate"); when neither value contradicts, the cell is genuinely
// unforced. This mirrors the public-rule check the lesson page performs, so
// the UI feedback can be asserted against deterministic ground truth.
function classifyCell(lesson: GridLesson, cell: number): 'answer' | 'alternate' | 'unforced' | 'unmarkable' {
  if (lesson.answers.some(answer => answer.cell === cell)) return 'answer'
  if (lesson.kind === 'nurikabe') {
    if (lesson.state[cell] !== 0 || lesson.board.clues[cell] !== 0) return 'unmarkable'
    for (const value of [1, 2] as const) {
      const modified = editNurikabeCell(lesson.board, lesson.state, cell, value)
      if (modified !== lesson.state && findNurikabeHint(lesson.board, modified, { limit: 0, spent: 0 }).kind === 'conflict') return 'alternate'
    }
    return 'unforced'
  }
  if (lesson.kind === 'tents') {
    if (lesson.state[cell] !== 0 || lesson.board.trees.includes(cell)) return 'unmarkable'
    for (const value of [1, 2] as const) {
      const modified = editTent(lesson.board, lesson.state, cell, value)
      if (modified !== lesson.state && findTentsHint(lesson.board, modified).kind === 'contradiction') return 'alternate'
    }
    return 'unforced'
  }
  if (lesson.state.pieces[cell] !== 0 || lesson.board.givens[cell] !== 0) return 'unmarkable'
  for (const brush of [CROSS, MAYBE]) {
    const modified = paintBrush(lesson.state, cell, brush)
    if (modified !== lesson.state && findTrackHint(modified).kind === 'contradiction') return 'alternate'
  }
  return 'unforced'
}

const beginnerTechniques = [
  ['nurikabe', 'island-complete'],
  ['nurikabe', 'sea-square'],
  ['tents', 'forced-tent'],
  ['tents', 'line-complete'],
  ['train-tracks', 'piece-connection'],
  ['train-tracks', 'line-full'],
] as const

it.each(beginnerTechniques)('beginner %s %s: alternate forced cells acknowledged, unforced rejected, answers save', async (kind, technique) => {
  const lesson = GRID_LESSONS.find(item => item.kind === kind && item.technique === technique && item.guidance === 'practice')!
  const cellCount = lesson.kind === 'train-tracks' ? lesson.board.cellCount : lesson.board.size ** 2
  const classes = Array.from({ length: cellCount }, (_, cell) => classifyCell(lesson, cell))
  const alternate = classes.findIndex(c => c === 'alternate')
  const unforced = classes.findIndex(c => c === 'unforced')
  localStorage.setItem('daily-progress-sentinel', 'unchanged')
  await act(async () => root.render(<MemoryRouter initialEntries={[`/learn/${kind}/${lesson.id}`]}><Routes>
    <Route path={`/learn/${kind}/:lessonId`} element={<GridLessonPage kind={kind} />} />
  </Routes></MemoryRouter>))
  expect(container.querySelectorAll('[data-hint], [data-selected]')).toHaveLength(0)
  expect(container.querySelectorAll('.lesson-siblings a')).toHaveLength(3)
  const check = [...container.querySelectorAll('button')].find(button => button.textContent === 'Check answer')!
  const feedback = () => container.querySelector('[role="status"]')?.textContent ?? ''
  const stored = () => localStorage.getItem(`daily-puzzles:${kind}-lessons:v1`)
  // A cell provably forced by the public rules but not an accepted answer is
  // acknowledged as a valid forced cell outside the requested deduction —
  // never called wrong, never saved as completion.
  if (alternate >= 0) {
    await act(async () => container.querySelector<HTMLElement>(`[data-cell="${alternate}"]`)!.click())
    await act(async () => check.click())
    expect(feedback()).toContain('valid forced cell')
    expect(feedback()).toContain('outside the deduction')
    expect(stored()).toBeNull()
  }
  // A genuinely unforced cell is rejected as not quite.
  if (unforced >= 0) {
    await act(async () => container.querySelector<HTMLElement>(`[data-cell="${unforced}"]`)!.click())
    await act(async () => check.click())
    expect(feedback()).toContain('Not quite')
    expect(stored()).toBeNull()
  }
  // Every fixture has at least one alternate or unforced non-answer cell, so
  // the rejection paths above are exercised rather than vacuously skipped.
  expect(alternate >= 0 || unforced >= 0).toBe(true)
  // The accepted answer completes and saves the lesson.
  const answerCell = lesson.answers[0]!.cell
  await act(async () => container.querySelector<HTMLElement>(`[data-cell="${answerCell}"]`)!.click())
  await act(async () => check.click())
  expect(feedback()).toContain('Lesson complete')
  expect(JSON.parse(stored()!)).toEqual([lesson.id])
  expect(localStorage.getItem('daily-progress-sentinel')).toBe('unchanged')
})

it.each(beginnerTechniques)('practice clue for %s %s shows evidence but never any answer cell', async (kind, technique) => {
  const lesson = GRID_LESSONS.find(item => item.kind === kind && item.technique === technique && item.guidance === 'practice')!
  await act(async () => root.render(<MemoryRouter initialEntries={[`/learn/${kind}/${lesson.id}`]}><Routes>
    <Route path={`/learn/${kind}/:lessonId`} element={<GridLessonPage kind={kind} />} />
  </Routes></MemoryRouter>))
  expect(container.querySelectorAll('[data-hint]').length).toBe(0)
  const clueButton = [...container.querySelectorAll('button')].find(button => button.textContent === 'Show a clue')!
  await act(async () => clueButton.click())
  // No cell may carry the target highlight, and no accepted answer cell may
  // appear even as dashed support — the clue shows evidence only.
  expect(container.querySelectorAll('[data-hint="target"]')).toHaveLength(0)
  for (const answer of lesson.answers) {
    expect(container.querySelector(`[data-cell="${answer.cell}"]`)?.getAttribute('data-hint')).toBeNull()
  }
  expect(container.querySelectorAll('[data-hint="support"]').length).toBeGreaterThan(0)
})

// The browser spec e2e/grid-beginner-learn.spec.ts hardcodes these cells;
// this test keeps that table honest against the domain engines.
it('e2e spec cells match ground truth', () => {
  const expected = [
    ['nurikabe-sea-square-2', 22, 9, 18],
    ['tents-forced-tent-2', 3, 4, 24],
    ['tracks-piece-connection-2', 1, 2, null],
  ] as const
  for (const [id, answer, alternate, unforced] of expected) {
    const lesson = GRID_LESSONS.find(l => l.id === id)!
    expect(lesson.guidance).toBe('practice')
    expect(classifyCell(lesson, answer)).toBe('answer')
    expect(classifyCell(lesson, alternate)).toBe('alternate')
    if (unforced !== null) expect(classifyCell(lesson, unforced)).toBe('unforced')
  }
})

// The alternate-forced-cell acknowledgement is gated to Beginner-stage
// techniques; Core and Advanced exercises keep their original feedback even
// when the selected cell is provably forced by the public rules.
it.each([
  ['nurikabe', 'island-shapes'],
  ['tents', 'protect'],
  ['train-tracks', 'contradiction'],
] as const)('advanced %s %s keeps reject-only feedback for forced non-answer cells', async (kind, technique) => {
  const lesson = GRID_LESSONS.find(item => item.kind === kind && item.technique === technique && item.guidance === 'practice')!
  const cellCount = lesson.kind === 'train-tracks' ? lesson.board.cellCount : lesson.board.size ** 2
  const forced = Array.from({ length: cellCount }, (_, cell) => cell).find(cell => classifyCell(lesson, cell) === 'alternate')
  expect(forced, 'fixture has a provably forced non-answer cell').toBeGreaterThanOrEqual(0)
  if (forced === undefined) throw Error('Expected a forced non-answer cell')
  await act(async () => root.render(<MemoryRouter initialEntries={[`/learn/${kind}/${lesson.id}`]}><Routes>
    <Route path={`/learn/${kind}/:lessonId`} element={<GridLessonPage kind={kind} />} />
  </Routes></MemoryRouter>))
  await act(async () => container.querySelector<HTMLElement>(`[data-cell="${forced}"]`)!.click())
  const check = [...container.querySelectorAll('button')].find(button => button.textContent === 'Check answer')!
  await act(async () => check.click())
  const feedback = container.querySelector('[role="status"]')?.textContent ?? ''
  expect(feedback).toContain('Not quite')
  expect(feedback).not.toContain('valid forced cell')
  expect(localStorage.getItem(`daily-puzzles:${kind}-lessons:v1`)).toBeNull()
})
