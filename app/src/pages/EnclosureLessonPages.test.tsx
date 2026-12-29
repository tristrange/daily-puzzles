// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ENCLOSURE_LESSONS, ENCLOSURE_TECHNIQUES } from '../domain/enclosureLessons'
import { EnclosureCoursePage } from './EnclosureCoursePage'
import { EnclosureLessonPage } from './EnclosureLessonPage'
import { LearnPage } from './LearnPage'

let container: HTMLDivElement, root: Root
beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function mount(path: string) {
  await act(async () => root.render(<MemoryRouter key={path} initialEntries={[path]}><Routes>
    <Route path="/learn" element={<LearnPage />} />
    <Route path="/learn/enclosure" element={<EnclosureCoursePage />} />
    <Route path="/learn/enclosure/:lessonId" element={<EnclosureLessonPage />} />
  </Routes></MemoryRouter>))
}

async function click(name: string) {
  const element = [...container.querySelectorAll<HTMLElement>('button, a')]
    .find(item => item.textContent?.trim() === name || item.getAttribute('aria-label') === name)
  expect(element, name).toBeDefined()
  await act(async () => element!.click())
}

async function tapCell(cell: number) {
  const element = container.querySelector<HTMLElement>(`[data-cell="${cell}"]`)
  expect(element, `cell ${cell}`).not.toBeNull()
  await act(async () => element!.click())
}

const feedback = () => container.querySelector('.lesson-feedback')?.textContent ?? ''
const lessonKey = 'daily-puzzles:enclosure-lessons:v1'
const saved = () => JSON.parse(localStorage.getItem(lessonKey) ?? '[]') as string[]
const cellAttr = (cell: number, attr: string) => container.querySelector(`[data-cell="${cell}"]`)?.getAttribute(attr)

describe('EnclosureCoursePage', () => {
  it('lists four techniques with three exercise links each and saved progress', async () => {
    localStorage.setItem(lessonKey, JSON.stringify([ENCLOSURE_LESSONS[0]!.id, ENCLOSURE_LESSONS[1]!.id]))
    await mount('/learn/enclosure')
    const cards = container.querySelectorAll('ol.lesson-cards > li')
    expect(cards).toHaveLength(4)
    expect(container.querySelectorAll('.lesson-exercise-links a')).toHaveLength(12)
    expect(container.textContent).toContain('2 of 12 completed')
    expect(container.querySelectorAll('.lesson-completed')).toHaveLength(2)
    expect(container.querySelector('a[href="/learn/enclosure/escape-routes-1"]')).not.toBeNull()
  })

  it('shows a practiced technique once all its exercises are saved', async () => {
    localStorage.setItem(lessonKey, JSON.stringify(ENCLOSURE_TECHNIQUES[0]!.exercises.map(exercise => exercise.id)))
    await mount('/learn/enclosure')
    expect(container.querySelectorAll('.technique-practiced')).toHaveLength(1)
  })
})

describe('guided exercise (escape-routes-1)', () => {
  it('shows the escape path by default, suggests a legal wall and compares sample plans', async () => {
    await mount('/learn/enclosure/escape-routes-1')
    // Guided default: the escape route is visible with step badges.
    expect(container.querySelectorAll('[data-escape-step]').length).toBeGreaterThanOrEqual(2)
    expect(container.querySelectorAll('[data-escape-exit="true"]')).toHaveLength(1)
    // Sample plans are evaluated with the real rules.
    const alternatives = [...container.querySelectorAll('.enclosure-alternatives li')].map(item => item.textContent)
    expect(alternatives).toHaveLength(3)
    expect(alternatives[0]).toContain('escapes')
    expect(alternatives[2]).toContain('score 6')
    // Suggest highlights one legal wall cell on the route.
    await click('Suggest a wall')
    const suggested = container.querySelector('[data-suggested="true"]')
    expect(suggested).not.toBeNull()
    expect(feedback()).toContain('Consider walling')
    expect(feedback()).toContain('may still find another way')
    // Hiding the path clears the badges.
    await click('Hide escape path')
    expect(container.querySelectorAll('[data-escape-step]')).toHaveLength(0)
  })

  it('keeps water and the horse inert and reports the wall budget', async () => {
    await mount('/learn/enclosure/escape-routes-1')
    await tapCell(2) // water
    expect(cellAttr(2, 'data-wall')).toBe('false')
    await tapCell(7) // horse
    expect(cellAttr(7, 'data-wall')).toBe('false')
    for (const cell of [0, 4, 6]) await tapCell(cell)
    expect(container.querySelectorAll('[data-wall="true"]')).toHaveLength(3)
    await tapCell(9) // fourth wall exceeds the budget of 3
    expect(container.querySelectorAll('[data-wall="true"]')).toHaveLength(3)
    expect(container.textContent).toContain('No walls remaining')
  })

  it('checks the actual walls: escape evidence first, then completion on any enclosing layout', async () => {
    await mount('/learn/enclosure/escape-routes-1')
    await click('Check enclosure')
    expect(feedback()).toContain('can still escape')
    expect(feedback()).toContain('row 1, column 2')
    expect(saved()).toEqual([])
    // Any enclosing layout counts — here the guided example [1, 14] placed by hand.
    await tapCell(1)
    await tapCell(14)
    await click('Check enclosure')
    expect(feedback()).toContain('Goal met')
    expect(feedback()).toContain('score 6')
    expect(saved()).toEqual(['escape-routes-1'])
  })

  it('accepts a different enclosing layout than the example', async () => {
    await mount('/learn/enclosure/escape-routes-1')
    // [0, 1, 12] is another attaining layout found by enumeration.
    for (const cell of [0, 1, 12]) await tapCell(cell)
    await click('Check enclosure')
    expect(feedback()).toContain('Goal met')
    expect(saved()).toEqual(['escape-routes-1'])
  })

  it('supports undo, redo and reset walls', async () => {
    await mount('/learn/enclosure/escape-routes-1')
    await tapCell(1)
    await tapCell(14)
    expect(container.querySelectorAll('[data-wall="true"]')).toHaveLength(2)
    await click('Undo')
    expect(container.querySelectorAll('[data-wall="true"]')).toHaveLength(1)
    await click('Redo')
    expect(container.querySelectorAll('[data-wall="true"]')).toHaveLength(2)
    await click('Reset walls')
    expect(container.querySelectorAll('[data-wall="true"]')).toHaveLength(0)
    await click('Undo')
    expect(container.querySelectorAll('[data-wall="true"]')).toHaveLength(2)
  })

  it('reveals one example read-only without marking the exercise complete', async () => {
    await mount('/learn/enclosure/escape-routes-1')
    await click('Show one example')
    expect(feedback()).toContain('One example solution')
    expect(feedback()).toContain('does not mark the exercise complete')
    expect(saved()).toEqual([])
    // The board is read-only while the example is shown.
    expect(container.querySelector('.enclosure-board')?.getAttribute('data-readonly')).toBe('true')
    await tapCell(0)
    expect(cellAttr(0, 'data-wall')).toBe('false')
    expect([...container.querySelectorAll('button')].some(button => button.textContent === 'Check enclosure')).toBe(false)
    await click('Try again')
    expect(container.querySelectorAll('[data-wall="true"]')).toHaveLength(0)
    expect(container.querySelector('.enclosure-board')?.getAttribute('data-readonly')).not.toBe('true')
  })
})

describe('practice exercise (escape-routes-2)', () => {
  it('offers a clue with real evidence but no suggestion or example', async () => {
    await mount('/learn/enclosure/escape-routes-2')
    expect([...container.querySelectorAll('button')].some(button => button.textContent === 'Suggest a wall')).toBe(false)
    expect([...container.querySelectorAll('button')].some(button => button.textContent === 'Show one example')).toBe(false)
    // Practice starts with the escape path hidden.
    expect(container.querySelectorAll('[data-escape-step]')).toHaveLength(0)
    await click('Show a clue')
    expect(feedback()).toContain('can still escape')
    await click('Show escape path')
    expect(container.querySelectorAll('[data-escape-step]').length).toBeGreaterThanOrEqual(2)
  })

  it('rejects a below-target enclosure with the score breakdown and accepts an attaining layout', async () => {
    await mount('/learn/enclosure/escape-routes-2')
    // Box the horse (cell 27) in tightly: enclosed but far below the target of 5.
    for (const cell of [21, 26, 28]) await tapCell(cell)
    await click('Check enclosure')
    const tight = feedback()
    expect(tight).toContain('Enclosed')
    expect(tight).toContain('below the goal of 5')
    expect(saved()).toEqual([])
    // An attaining layout from enumeration: [2, 15, 28] scores at least 5.
    await click('Reset walls')
    for (const cell of [2, 15, 28]) await tapCell(cell)
    await click('Check enclosure')
    expect(feedback()).toContain('Goal met')
    expect(saved()).toEqual(['escape-routes-2'])
  })
})

describe('weighted exercise (weighted-tiles-1)', () => {
  it('shows the live score breakdown with area, bonus and penalty', async () => {
    await mount('/learn/enclosure/weighted-tiles-1')
    for (const cell of [2, 14, 22]) await tapCell(cell)
    const breakdown = container.querySelector('.enclosure-breakdown')?.textContent ?? ''
    expect(breakdown).toContain('Area')
    expect(breakdown).toContain('5')
    expect(breakdown).toContain('Bonus')
    expect(breakdown).toContain('+3')
    expect(breakdown).toContain('Penalty')
    expect(breakdown).toContain('-3')
    await click('Check enclosure')
    expect(feedback()).toContain('Goal met')
    expect(saved()).toEqual(['weighted-tiles-1'])
  })

  it('evaluates the sample plans with their real penalties', async () => {
    await mount('/learn/enclosure/weighted-tiles-1')
    const alternatives = [...container.querySelectorAll('.enclosure-alternatives li')].map(item => item.textContent ?? '')
    expect(alternatives[0]).toContain('score 5')
    expect(alternatives[0]).toContain('penalty -3')
    expect(alternatives[1]).toContain('score 7')
    expect(alternatives[2]).toContain('score 0')
  })
})

describe('portal exercise (portals-1)', () => {
  it('protects portal endpoints and marks the portal crossing on the escape route', async () => {
    await mount('/learn/enclosure/portals-1')
    await tapCell(6) // portal endpoint A
    expect(cellAttr(6, 'data-wall')).toBe('false')
    expect(cellAttr(6, 'data-portal-source')).toBe('true')
    await tapCell(17) // portal endpoint B
    expect(cellAttr(17, 'data-wall')).toBe('false')
    // The guided escape path crosses the portal: both endpoints carry the crossing mark.
    expect(container.querySelectorAll('[data-escape-portal="true"]')).toHaveLength(2)
    // Enclose with the guided example placed by hand.
    await tapCell(8)
    await tapCell(18)
    await click('Check enclosure')
    expect(feedback()).toContain('Goal met')
    expect(saved()).toEqual(['portals-1'])
  })
})

describe('technique achievement and Learn page integration', () => {
  it('celebrates only when the final exercise of a technique is completed', async () => {
    const technique = ENCLOSURE_TECHNIQUES[0]!
    localStorage.setItem(lessonKey, JSON.stringify(technique.exercises.slice(1).map(exercise => exercise.id)))
    await mount('/learn/enclosure/escape-routes-1')
    await tapCell(1)
    await tapCell(14)
    await click('Check enclosure')
    expect(feedback()).toContain(`${technique.title} practiced!`)
    // Re-checking an already saved exercise does not re-celebrate.
    await click('Check enclosure')
    expect(feedback()).not.toContain('practiced!')
  })

  it('does not announce an achievement when saving fails, and says so instead of claiming a save', async () => {
    const technique = ENCLOSURE_TECHNIQUES[0]!
    localStorage.setItem(lessonKey, JSON.stringify(technique.exercises.slice(1).map(exercise => exercise.id)))
    await mount('/learn/enclosure/escape-routes-1')
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    await tapCell(1)
    await tapCell(14)
    await click('Check enclosure')
    expect(feedback()).toContain('Goal met')
    expect(feedback()).toContain('could not save')
    expect(feedback()).not.toContain('Saved in this browser')
    expect(feedback()).not.toContain('practiced!')
    // The completion is still shown on this exercise until leaving, per the copy.
    expect(container.querySelector('.eyebrow')?.textContent).toContain('Completed')
    expect(saved()).toEqual(technique.exercises.slice(1).map(exercise => exercise.id))
    // A storage read-back (focus/pageshow/storage refresh) must not drop the unsaved badge.
    await act(async () => window.dispatchEvent(new Event('storage')))
    expect(container.querySelector('.eyebrow')?.textContent).toContain('Completed')
    expect(feedback()).toContain('could not save')
    // Leaving the exercise (navigate away and back) drops the unsaved marker entirely.
    await mount('/learn/enclosure')
    await mount('/learn/enclosure/escape-routes-1')
    expect(container.querySelector('.eyebrow')?.textContent).not.toContain('Completed')
  })

  it('reports the actual achieved score after completion, never the board optimum', async () => {
    // wall-efficiency-1: target 4, certified optimum 6. Complete with the score-4 plan.
    await mount('/learn/enclosure/wall-efficiency-1')
    for (const cell of [8, 11]) await tapCell(cell)
    await click('Check enclosure')
    expect(feedback()).toContain('Goal met')
    expect(feedback()).toContain('score 4')
    expect(feedback()).not.toContain('score 6')
  })

  it('shows the escape route when a suggestion is requested after hiding it', async () => {
    await mount('/learn/enclosure/escape-routes-1')
    await click('Hide escape path')
    expect(container.querySelectorAll('[data-escape-step]')).toHaveLength(0)
    await click('Suggest a wall')
    // The notice refers to the shown route, so the route is shown again.
    const steps = container.querySelectorAll('[data-escape-step]')
    expect(steps.length).toBeGreaterThanOrEqual(2)
    const suggested = container.querySelector('[data-suggested="true"]')
    expect(suggested).not.toBeNull()
    // The suggested cell is on the displayed witness.
    expect(suggested!.hasAttribute('data-escape-step')).toBe(true)
    expect(feedback()).toContain('shown escape route')
  })

  it('shows the Horse Enclosure card and updated totals on the Learn page', async () => {
    await mount('/learn')
    const link = container.querySelector('a[href="/learn/enclosure"]')
    expect(link).not.toBeNull()
    expect(link?.textContent).toContain('Learn Horse Enclosure')
    expect(container.textContent).toContain('0 of 46 techniques practiced')
    localStorage.setItem(lessonKey, JSON.stringify(ENCLOSURE_TECHNIQUES[0]!.exercises.map(exercise => exercise.id)))
    await act(async () => window.dispatchEvent(new Event('pageshow')))
    expect(container.textContent).toContain('1 of 46 techniques practiced')
    expect(container.textContent).toContain('3/12 completed')
  })

  it('refreshes completed markers when progress changes in another tab', async () => {
    await mount('/learn/enclosure')
    expect(container.querySelectorAll('.lesson-completed')).toHaveLength(0)
    localStorage.setItem(lessonKey, JSON.stringify([ENCLOSURE_LESSONS[0]!.id]))
    await act(async () => window.dispatchEvent(new Event('storage')))
    // The course page reads progress on mount; the lesson page refreshes live.
    await mount('/learn/enclosure/escape-routes-1')
    expect(container.textContent).toContain('Completed')
  })
})
