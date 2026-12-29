// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { trioCandidateNames, trioCellName } from '../domain/trioHints'
import { isDirectGuidedTrioLesson, TRIO_TECHNIQUES, TRIO_TECHNIQUE_RULE_PHRASES, type TrioLesson } from '../domain/trioLessons'
import { TrioCoursePage } from './TrioCoursePage'
import { TrioLessonPage } from './TrioLessonPage'

/**
 * Focused deterministic checks for the three beginner Trio technique families:
 * each guided exercise demonstrates one direct named-rule step with visible
 * evidence, practice clues outline evidence without marking or naming the
 * answer, false exclusions are rejected, sound deductions outside the requested
 * scope are acknowledged without completing the exercise, and correct answers
 * complete and persist across reloads.
 */

const KEY = 'daily-puzzles:trio-lessons:v1'
const FAMILIES = ['line-quotas', 'no-three-runs', 'link-clues'] as const
const FAMILY_RULES: Record<string, readonly string[]> = {
  'line-quotas': ['row-count', 'column-count'],
  'no-three-runs': ['no-three'],
  'link-clues': ['same', 'different'],
}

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
async function mount(url: string) {
  await act(async () => root.render(<MemoryRouter initialEntries={[url]}><Routes>
    <Route path="/learn/trio" element={<TrioCoursePage />} />
    <Route path="/learn/trio/:lessonId" element={<TrioLessonPage />} />
  </Routes></MemoryRouter>))
}
async function remount(url: string) {
  await act(async () => root.unmount())
  root = createRoot(container)
  await mount(url)
}
function control(name: string): HTMLElement {
  const element = [...container.querySelectorAll<HTMLElement>('button, a')].find(el => el.getAttribute('aria-label') === name || el.textContent?.trim() === name)
  if (!element) throw Error(`Missing control ${name}`)
  return element
}
async function click(name: string) { await act(async () => control(name).click()) }
function cell(index: number): HTMLButtonElement { return container.querySelector<HTMLButtonElement>(`[data-cell="${index}"]`)! }
async function edit(index: number, symbol: number) {
  await act(async () => cell(index).focus())
  await act(async () => cell(index).dispatchEvent(new KeyboardEvent('keydown', { key: String(symbol), bubbles: true })))
}
function status() { return container.querySelector('.lesson-feedback')?.textContent ?? '' }
function techniqueOf(id: string) { return TRIO_TECHNIQUES.find(technique => technique.id === id)! }
function maskAt(lesson: TrioLesson, cellIndex: number) {
  const value = lesson.game.cells[cellIndex]!
  return value ? 1 << (value - 1) : lesson.game.notes[cellIndex]!
}

for (const family of FAMILIES) {
  const technique = techniqueOf(family)
  const guided = technique.exercises[0]!
  const practice = technique.exercises[1]!
  const phrase = TRIO_TECHNIQUE_RULE_PHRASES[family]!

  it(`${family} guided is one direct named-rule step with visible supporting cells`, () => {
    expect(isDirectGuidedTrioLesson(guided)).toBe(true)
    expect(technique.stage).toContain('Beginner')
    for (const example of guided.examples) {
      expect(example.hint.steps).toHaveLength(1)
      const step = example.hint.steps[0]!
      expect(FAMILY_RULES[family]!).toContain(step.rule)
      expect(step.group.length).toBeGreaterThanOrEqual(2)
      expect(example.reasons).toHaveLength(1)
      expect(example.reasons[0]).toContain(trioCandidateNames(example.candidates))
    }
  })

  it(`${family} guided shows the named rule, target and evidence, then completes and persists`, async () => {
    await mount(`/learn/trio/${guided.id}`)
    expect(container.querySelectorAll('[data-hint="target"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-hint="support"]').length).toBeGreaterThan(0)
    const cue = container.querySelector('.lesson-cue')!.textContent!
    expect(cue).toContain(phrase)
    expect(cue).toContain(trioCellName(guided.examples[0]!.cell))
    const example = guided.examples[0]!
    await edit(example.cell, guided.goal.remove)
    await click('Check answer')
    expect(status()).toContain('Lesson complete')
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([guided.id])
    await remount(`/learn/trio/${guided.id}`)
    expect(container.querySelector('.eyebrow')!.textContent).toContain('· Completed')
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([guided.id])
  })

  it(`${family} practice clue outlines evidence without marking or naming the answer`, async () => {
    await mount(`/learn/trio/${practice.id}`)
    expect(container.querySelectorAll('[data-hint]')).toHaveLength(0)
    expect(container.querySelector('.lesson-cue')).toBeNull()
    await click('Show a clue')
    expect(container.querySelectorAll('[data-hint="target"]')).toHaveLength(0)
    expect(container.querySelectorAll('[data-hint="support"]').length).toBeGreaterThan(0)
    const cue = container.querySelector('.lesson-cue')!.textContent!
    expect(cue).toContain(phrase)
    for (const example of practice.examples) {
      expect(cue).not.toContain(trioCellName(example.cell))
      expect(cell(example.cell).getAttribute('data-hint')).toBeNull()
    }
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it(`${family} practice rejects a false exclusion without saving`, async () => {
    await mount(`/learn/trio/${practice.id}`)
    const example = practice.examples[0]!
    const proven = practice.provenCandidates[example.cell]!
    const symbol = Math.log2(proven) + 1
    expect(symbol).not.toBe(practice.goal.remove)
    await edit(example.cell, symbol)
    await click('Check answer')
    expect(status()).toContain('Not quite')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it(`${family} practice acknowledges a sound deduction outside the requested scope without completing`, async () => {
    await mount(`/learn/trio/${practice.id}`)
    const outside = practice.game.cells.findIndex((value, i) => !value && !practice.examples.some(example => example.cell === i)
      && (maskAt(practice, i) & ~practice.provenCandidates[i]!) !== 0)
    expect(outside).toBeGreaterThanOrEqual(0)
    const proven = practice.provenCandidates[outside]!
    const bit = [1, 2, 3].find(value => maskAt(practice, outside) & (1 << (value - 1)) && (1 << (value - 1)) !== proven)!
    await edit(outside, bit)
    await click('Check answer')
    expect(status()).toContain('outside this exercise')
    expect(status()).not.toContain('Not quite')
    expect(localStorage.getItem(KEY)).toBeNull()
    // the board stays editable and the exercise can still be answered
    const example = practice.examples[0]!
    await edit(example.cell, practice.goal.remove)
    await click('Check answer')
    expect(status()).toContain('Lesson complete')
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([practice.id])
  })

  it(`${family} practice completes on the scoped answer and keeps it after reload`, async () => {
    await mount(`/learn/trio/${practice.id}`)
    const example = practice.examples[0]!
    await edit(example.cell, practice.goal.remove)
    await click('Check answer')
    expect(status()).toContain('Lesson complete')
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([practice.id])
    await remount(`/learn/trio/${practice.id}`)
    expect(container.querySelector('.eyebrow')!.textContent).toContain('· Completed')
    await remount('/learn/trio')
    expect(container.textContent).toContain('1 of 21 completed')
    expect(container.querySelectorAll('.lesson-completed')).toHaveLength(1)
  })
}

it('beginner course cards read Beginner while advanced cards keep their stages', async () => {
  await mount('/learn/trio')
  const cards = [...container.querySelectorAll<HTMLElement>('.lesson-cards > li')]
  expect(cards).toHaveLength(6)
  for (const family of FAMILIES) {
    const technique = techniqueOf(family)
    const card = cards.find(li => li.querySelector('h2')!.textContent === technique.title)!
    expect(card.querySelector('.eyebrow')!.textContent).toContain('Beginner')
  }
  for (const id of ['quota-no-three', 'relation-propagation', 'candidate-chains']) {
    const technique = techniqueOf(id)
    const card = cards.find(li => li.querySelector('h2')!.textContent === technique.title)!
    expect(card.querySelector('.eyebrow')!.textContent).not.toContain('Beginner')
  }
})
