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
// independently from the domain engines and value-aware like the lesson page:
// - 'alternate': the REQUESTED mark is forced (the opposite mark contradicts)
//   and consistent (the requested mark does not contradict) — a valid
//   same-value deduction outside the accepted answers.
// - 'opposite': the cell is forced to the OPPOSITE of the requested mark — a
//   wrong action that must be rejected as 'Not quite', never acknowledged.
// - 'unforced': neither mark contradicts — genuinely undecided.
// - 'contradictory': both marks contradict — an inconsistent fixture state
//   that must also be rejected; no current fixture has one (pinned below).
// This mirrors the public-rule check the lesson page performs, so the UI
// feedback can be asserted against deterministic ground truth.
function contradictsMark(lesson: GridLesson, cell: number, mark: number): boolean {
  if (lesson.kind === 'nurikabe') {
    const modified = editNurikabeCell(lesson.board, lesson.state, cell, mark as 1 | 2)
    return modified !== lesson.state && findNurikabeHint(lesson.board, modified, { limit: 0, spent: 0 }).kind === 'conflict'
  }
  if (lesson.kind === 'tents') {
    const modified = editTent(lesson.board, lesson.state, cell, mark as 1 | 2)
    return modified !== lesson.state && findTentsHint(lesson.board, modified).kind === 'contradiction'
  }
  const modified = paintBrush(lesson.state, cell, mark)
  return modified !== lesson.state && findTrackHint(modified).kind === 'contradiction'
}

function classifyCell(lesson: GridLesson, cell: number): 'answer' | 'alternate' | 'opposite' | 'unforced' | 'contradictory' | 'unmarkable' {
  if (lesson.answers.some(answer => answer.cell === cell)) return 'answer'
  if (lesson.kind === 'nurikabe') {
    if (lesson.state[cell] !== 0 || lesson.board.clues[cell] !== 0) return 'unmarkable'
    const opposite = lesson.value === 1 ? 2 : 1
    const opp = contradictsMark(lesson, cell, opposite), req = contradictsMark(lesson, cell, lesson.value)
    return opp && !req ? 'alternate' : req && !opp ? 'opposite' : opp && req ? 'contradictory' : 'unforced'
  }
  if (lesson.kind === 'tents') {
    if (lesson.state[cell] !== 0 || lesson.board.trees.includes(cell)) return 'unmarkable'
    const opposite = lesson.value === 1 ? 2 : 1
    const opp = contradictsMark(lesson, cell, opposite), req = contradictsMark(lesson, cell, lesson.value)
    return opp && !req ? 'alternate' : req && !opp ? 'opposite' : opp && req ? 'contradictory' : 'unforced'
  }
  if (lesson.state.pieces[cell] !== 0 || lesson.board.givens[cell] !== 0) return 'unmarkable'
  const brushes = new Set(lesson.answers.map(answer => answer.brush))
  if (brushes.size !== 1) return 'unmarkable'
  const brush = lesson.answers[0]!.brush
  if (brush !== CROSS && brush !== MAYBE) return 'unmarkable' // exact piece: never acknowledged without orientation proof
  const opp = contradictsMark(lesson, cell, brush === CROSS ? MAYBE : CROSS)
  const req = contradictsMark(lesson, cell, brush)
  return opp && !req ? 'alternate' : req && !opp ? 'opposite' : opp && req ? 'contradictory' : 'unforced'
}

function partitionOf(lesson: GridLesson) {
  const cellCount = lesson.kind === 'train-tracks' ? lesson.board.cellCount : lesson.board.size ** 2
  const classes = Array.from({ length: cellCount }, (_, cell) => classifyCell(lesson, cell))
  const of = (category: string) => classes.map((c, cell) => ({ c, cell })).filter(x => x.c === category).map(x => x.cell)
  return { alternate: of('alternate'), opposite: of('opposite'), unforced: of('unforced'), contradictory: of('contradictory'), classes }
}

const beginnerTechniques = [
  ['nurikabe', 'island-complete'],
  ['nurikabe', 'sea-square'],
  ['tents', 'forced-tent'],
  ['tents', 'line-complete'],
  ['train-tracks', 'piece-connection'],
  ['train-tracks', 'line-full'],
] as const

it.each(beginnerTechniques)('beginner %s %s: same-value alternates acknowledged, opposite-forced and unforced rejected, answers save', async (kind, technique) => {
  const lessons = GRID_LESSONS.filter(item => item.kind === kind && item.technique === technique && item.guidance === 'practice')
  expect(lessons).toHaveLength(2)
  for (const lesson of lessons) {
    const { alternate, opposite, unforced, contradictory } = partitionOf(lesson)
    localStorage.clear()
    localStorage.setItem('daily-progress-sentinel', 'unchanged')
    await act(async () => root.render(<MemoryRouter key={lesson.id} initialEntries={[`/learn/${kind}/${lesson.id}`]}><Routes>
      <Route path={`/learn/${kind}/:lessonId`} element={<GridLessonPage kind={kind} />} />
    </Routes></MemoryRouter>))
    expect(container.querySelectorAll('[data-hint], [data-selected]')).toHaveLength(0)
    const check = [...container.querySelectorAll('button')].find(button => button.textContent === 'Check answer')!
    const feedback = () => container.querySelector('[role="status"]')?.textContent ?? ''
    const stored = () => localStorage.getItem(`daily-puzzles:${kind}-lessons:v1`)
    const drive = async (cell: number) => {
      await act(async () => container.querySelector<HTMLElement>(`[data-cell="${cell}"]`)!.click())
      await act(async () => check.click())
    }
    // A cell forced to the REQUESTED mark but outside the accepted answers is
    // acknowledged as a valid forced cell outside the requested deduction —
    // never called wrong, never saved as completion.
    if (alternate.length > 0) {
      await drive(alternate[0]!)
      expect(feedback()).toContain('valid forced cell')
      expect(feedback()).toContain('outside the deduction')
      expect(stored()).toBeNull()
    }
    // A cell forced to the OPPOSITE mark is a wrong action for this exercise
    // and must be rejected as not quite — a grass lesson never acknowledges a
    // cell forced to hold a tent, or vice versa.
    if (opposite.length > 0) {
      await drive(opposite[0]!)
      expect(feedback()).toContain('Not quite')
      expect(feedback()).not.toContain('valid forced cell')
      expect(stored()).toBeNull()
    }
    // A genuinely unforced cell is rejected as not quite.
    if (unforced.length > 0) {
      await drive(unforced[0]!)
      expect(feedback()).toContain('Not quite')
      expect(stored()).toBeNull()
    }
    // An inconsistent cell (both marks contradict) is likewise rejected; no
    // current fixture has one, pinned honestly below.
    if (contradictory.length > 0) {
      await drive(contradictory[0]!)
      expect(feedback()).toContain('Not quite')
      expect(feedback()).not.toContain('valid forced cell')
      expect(stored()).toBeNull()
    }
    // No fixture may contain an inconsistent cell (both marks contradict) —
    // asserted unconditionally so a fixture change fails loudly.
    expect(contradictory, `${lesson.id} has no inconsistent cells`).toHaveLength(0)
    // The accepted answer completes and saves the lesson.
    await drive(lesson.answers[0]!.cell)
    expect(feedback()).toContain('Lesson complete')
    expect(JSON.parse(stored()!)).toEqual([lesson.id])
    expect(localStorage.getItem('daily-progress-sentinel')).toBe('unchanged')
  }
})

// Pinned ground truth for fixtures whose practice boards leave no markable
// non-answer cells at all: the only unmarked cell is the answer itself, so no
// alternate, opposite or unforced cell exists to drive. Asserted honestly
// rather than manufacturing a wrong cell to exercise the paths.
it('nurikabe island-complete-3 has no markable non-answer cells', () => {
  const lesson = GRID_LESSONS.find(l => l.id === 'nurikabe-island-complete-3')!
  const { alternate, opposite, unforced, classes } = partitionOf(lesson)
  expect(classes.filter(c => c === 'unmarkable' || c === 'answer')).toHaveLength(classes.length)
  expect(alternate).toHaveLength(0)
  expect(opposite).toHaveLength(0)
  expect(unforced).toHaveLength(0)
})

// Honest absence pins: fixtures that genuinely have no cells in a category are
// listed explicitly, so a fixture change that gains such cells fails here and
// forces a deliberate update — the UI test above never manufactures a wrong
// cell to exercise a path. Categories not listed for a fixture are present.
const knownAbsences: Record<string, ('alternate' | 'opposite' | 'unforced')[]> = {
  'nurikabe-island-complete-2': ['opposite', 'unforced'],
  'nurikabe-island-complete-3': ['alternate', 'opposite', 'unforced'],
  'nurikabe-sea-square-3': ['unforced'],
  'tracks-piece-connection-2': ['unforced'],
  'tracks-piece-connection-3': ['unforced'],
  'tracks-line-full-2': ['unforced'],
  'tracks-line-full-3': ['unforced'],
}
it('beginner fixtures honestly pin which forcedness categories are absent', () => {
  for (const [id, categories] of Object.entries(knownAbsences)) {
    const lesson = GRID_LESSONS.find(l => l.id === id)!
    const partition = partitionOf(lesson)
    for (const category of categories) {
      expect(partition[category], `${id} has no ${category} cells`).toHaveLength(0)
    }
  }
})

// Every technique keeps at least one fixture with a same-value alternate, so
// the acknowledgement path is always exercised somewhere rather than vacuously
// skipped across the whole batch. Opposite-forced coverage is asserted per
// family: the island-complete fixtures are nearly full boards where no cell is
// forced to land (the opposite of the requested sea), so that family's
// opposite-forced path is covered by its sea-square fixtures instead — asserted
// honestly rather than manufacturing a wrong cell.
it('every technique has a same-value alternate and every family an opposite-forced cell', () => {
  for (const [kind, technique] of beginnerTechniques) {
    const lessons = GRID_LESSONS.filter(item => item.kind === kind && item.technique === technique && item.guidance === 'practice')
    const partitions = lessons.map(partitionOf)
    expect(partitions.some(p => p.alternate.length > 0), `${kind}/${technique} has a same-value alternate somewhere`).toBe(true)
  }
  for (const kind of ['nurikabe', 'tents', 'train-tracks'] as const) {
    const lessons = GRID_LESSONS.filter(item => item.kind === kind && beginnerTechniques.some(([, technique]) => technique === item.technique) && item.guidance === 'practice')
    const partitions = lessons.map(partitionOf)
    expect(partitions.some(p => p.opposite.length > 0), `${kind} family has an opposite-forced cell somewhere`).toBe(true)
  }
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
// this test keeps that table honest against the domain engines. Columns:
// lesson id, accepted answer, same-value alternate, opposite-forced cell,
// genuinely unforced cell (null when the fixture has none).
it('e2e spec cells match ground truth', () => {
  const expected = [
    ['nurikabe-sea-square-2', 22, 9, 25, 18],
    ['tents-forced-tent-2', 6, 3, 7, 24],
    ['tracks-piece-connection-2', 1, 2, 5, null],
  ] as const
  for (const [id, answer, alternate, opposite, unforced] of expected) {
    const lesson = GRID_LESSONS.find(l => l.id === id)!
    expect(lesson.guidance).toBe('practice')
    expect(classifyCell(lesson, answer)).toBe('answer')
    expect(classifyCell(lesson, alternate)).toBe('alternate')
    expect(classifyCell(lesson, opposite)).toBe('opposite')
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
  // Any provably forced non-answer cell — forced to the requested mark or to
  // its opposite — proves the Beginner-only acknowledgement gate stays shut.
  const forced = Array.from({ length: cellCount }, (_, cell) => cell).find(cell => ['alternate', 'opposite'].includes(classifyCell(lesson, cell)))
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
