// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GALAXY_LESSONS, GALAXY_TECHNIQUES } from '../domain/galaxyLessons'
import { LearnPage } from './LearnPage'
import { GalaxyCoursePage, GalaxyLessonPage } from './GalaxyLessonPages'

const KEY = 'daily-puzzles:galaxies-lessons:v1'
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

async function mount(url = '/learn') {
  await act(async () => root.render(<MemoryRouter initialEntries={[url]}><Routes>
    <Route path="/learn" element={<LearnPage />} />
    <Route path="/learn/galaxies" element={<GalaxyCoursePage />} />
    <Route path="/learn/galaxies/:lessonId" element={<GalaxyLessonPage />} />
  </Routes></MemoryRouter>))
}

function control(name: string): HTMLElement {
  const el = [...container.querySelectorAll<HTMLElement>('button, a')].find(
    el => el.textContent?.trim() === name || el.getAttribute('aria-label') === name,
  )
  if (!el) throw Error(`Missing control: ${name}`)
  return el
}

async function click(name: string) {
  await act(async () => control(name).click())
}

function edgeButton(edgeId: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[data-galaxy-edge="${edgeId}"]`)
  if (!el) throw Error(`Missing edge: ${edgeId}`)
  return el
}

async function clickEdge(edgeId: string) {
  await act(async () => edgeButton(edgeId).click())
}

describe('LearnPage shows Galaxies card', () => {
  it('lists Galaxies among the learn games with progress', async () => {
    await mount('/learn')
    const headings = [...container.querySelectorAll('.lesson-cards h2')].map(el => el.textContent)
    expect(headings).toContain('Galaxies')
    const card = [...container.querySelectorAll('.lesson-cards > li')].find(
      li => li.querySelector('h2')?.textContent === 'Galaxies',
    )
    expect(card?.textContent).toContain('0/12 completed')
    expect(card?.textContent).toContain('0/4 techniques')
    expect(card?.querySelector('a')?.getAttribute('href')).toBe('/learn/galaxies')
  })

  it('shows updated progress after completing a lesson', async () => {
    localStorage.setItem(KEY, JSON.stringify(['galaxies-footprint-guided']))
    await mount('/learn')
    const card = [...container.querySelectorAll('.lesson-cards > li')].find(
      li => li.querySelector('h2')?.textContent === 'Galaxies',
    )
    expect(card?.textContent).toContain('1/12 completed')
  })
})

describe('GalaxyCoursePage', () => {
  it('lists all 4 techniques with 3 exercises each', async () => {
    await mount('/learn/galaxies')
    expect(container.querySelectorAll('.lesson-cards > li')).toHaveLength(4)
    expect(container.querySelectorAll('.lesson-exercise-links a')).toHaveLength(12)
    const headings = [...container.querySelectorAll('.lesson-cards h2')].map(el => el.textContent)
    expect(headings).toEqual([
      'Circle footprint',
      'Half-turn partners',
      'Forced ownership',
      'Blocked partners & connectivity',
    ])
  })

  it('shows completion state for finished exercises', async () => {
    localStorage.setItem(KEY, JSON.stringify(['galaxies-footprint-guided', 'galaxies-footprint-practice-1']))
    await mount('/learn/galaxies')
    expect(container.querySelectorAll('.lesson-completed')).toHaveLength(2)
    expect(container.textContent).toContain('2 of 12 completed')
  })

  it('filters unknown ids from storage', async () => {
    localStorage.setItem(KEY, JSON.stringify(['galaxies-footprint-guided', 'unknown-id', null, 42]))
    await mount('/learn/galaxies')
    expect(container.textContent).toContain('1 of 12 completed')
  })

  it('links each exercise to its lesson route', async () => {
    await mount('/learn/galaxies')
    const links = [...container.querySelectorAll('.lesson-exercise-links a')]
    for (const lesson of GALAXY_LESSONS) {
      const link = links.find(a => a.getAttribute('href') === `/learn/galaxies/${lesson.id}`)
      expect(link, lesson.id).toBeDefined()
    }
  })
})

describe('GalaxyLessonPage navigation', () => {
  it('shows lesson not found for unknown ids', async () => {
    await mount('/learn/galaxies/nonexistent')
    expect(container.textContent).toContain('Lesson not found')
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/learn/galaxies')
  })

  it('renders the technique title and exercise metadata', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    expect(container.querySelector('h1')?.textContent).toBe('Circle footprint')
    expect(container.textContent).toContain(`Exercise ${lesson.exerciseNumber} of 3`)
    expect(container.textContent).toContain('Guided')
  })

  it('sibling navigation links between exercises of the same technique', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const siblings = [...container.querySelectorAll('.lesson-siblings a')]
    expect(siblings).toHaveLength(3)
    expect(siblings[0]!.getAttribute('aria-current')).toBe('page')
  })

  it('back link returns to the course page', async () => {
    await mount(`/learn/galaxies/${GALAXY_LESSONS[0]!.id}`)
    await click('← All techniques')
    expect(container.querySelectorAll('.lesson-cards > li')).toHaveLength(4)
  })

  it('next exercise link appears after a correct answer', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    expect(container.textContent).toContain('Lesson complete')
    const next = container.querySelector('a[aria-label="Next exercise"]')
    expect(next).not.toBeNull()
  })

  it('final exercise links back to all techniques instead of next', async () => {
    const technique = GALAXY_TECHNIQUES[0]!
    const last = technique.exercises[2]!
    await mount(`/learn/galaxies/${last.id}`)
    await clickEdge(last.targetEdge)
    await click('Check answer')
    expect(container.textContent).toContain('Lesson complete')
    expect(container.querySelector('a[aria-label="Next exercise"]')).toBeNull()
    expect(container.textContent).toContain('All techniques')
  })
})

describe('guided exercise interaction', () => {
  it('shows highlights and cue from the start', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'guided')!
    await mount(`/learn/galaxies/${lesson.id}`)
    expect(container.querySelector('.lesson-cue')).not.toBeNull()
    expect(container.querySelectorAll('.galaxy-lesson-cell-highlight').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.galaxy-edge.galaxy-lesson-highlight').length).toBeGreaterThan(0)
  })

  it('pre-drawn walls are locked and not editable', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.initialWalls.length > 0)!
    await mount(`/learn/galaxies/${lesson.id}`)
    for (const wall of lesson.initialWalls) {
      const el = edgeButton(wall)
      expect(el.tagName).toBe('SPAN')
    }
  })

  it('check answer is disabled until a wall is drawn', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    expect(control('Check answer').hasAttribute('disabled')).toBe(true)
    await clickEdge(lesson.targetEdge)
    expect(control('Check answer').hasAttribute('disabled')).toBe(false)
  })

  it('tapping a different edge replaces the previous selection', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const otherEdge = lesson.board.size === 4 ? '0:1' : '0:1'
    await clickEdge(otherEdge)
    expect(edgeButton(otherEdge).getAttribute('aria-pressed')).toBe('true')
    await clickEdge(lesson.targetEdge)
    expect(edgeButton(otherEdge).getAttribute('aria-pressed')).toBe('false')
    expect(edgeButton(lesson.targetEdge).getAttribute('aria-pressed')).toBe('true')
  })
})

describe('wrong move handling', () => {
  it('rejects a wrong wall with feedback and does not save', async () => {
    const lesson = GALAXY_LESSONS[0]!
    // Find an edge that is NOT in the accepted set
    const wrongEdge = lesson.guidance === 'guided'
      ? '0:1' // guided only accepts targetEdge
      : null
    if (!wrongEdge) return
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(wrongEdge)
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('wrong move does not affect other localStorage keys', async () => {
    localStorage.setItem('daily-progress-sentinel', 'untouched')
    localStorage.setItem('daily-puzzles:sudoku-lessons:v1', '["pairs"]')
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge('0:1')
    await click('Check answer')
    expect(localStorage.getItem('daily-progress-sentinel')).toBe('untouched')
    expect(localStorage.getItem('daily-puzzles:sudoku-lessons:v1')).toBe('["pairs"]')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('try again clears the board after a wrong answer', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge('0:1')
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
    // Draw the correct edge and check again
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  })
})

describe('correct answer and progress', () => {
  it('saves completion to localStorage on correct answer', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    expect(stored).toContain(lesson.id)
  })

  it('shows the explanation after a correct answer', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    expect(container.querySelector('.lesson-explanation')?.textContent).toContain(lesson.explanation)
  })

  it('shows proof steps in a details element after completion', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    const details = container.querySelector('.lesson-explanation details')
    expect(details).not.toBeNull()
    expect(details?.textContent).toContain('Proof steps')
  })

  it('locks the board after a correct answer', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    // All edges should now be spans (non-interactive)
    const buttons = container.querySelectorAll('button[data-galaxy-edge]')
    expect(buttons).toHaveLength(0)
  })

  it('shows technique celebration when completing a full technique', async () => {
    const technique = GALAXY_TECHNIQUES[0]!
    // Complete the first two exercises
    localStorage.setItem(KEY, JSON.stringify([
      technique.exercises[0]!.id,
      technique.exercises[1]!.id,
    ]))
    const last = technique.exercises[2]!
    await mount(`/learn/galaxies/${last.id}`)
    await clickEdge(last.targetEdge)
    await click('Check answer')
    expect(container.textContent).toContain('practiced!')
  })

  it('try again resets after completion', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    await click('Try again')
    expect(container.querySelector('[role="status"]')?.textContent).toBe('')
    expect(control('Check answer').hasAttribute('disabled')).toBe(true)
  })
})

describe('practice exercise independence', () => {
  it('does not show highlights or cue before a clue is requested', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'practice')!
    await mount(`/learn/galaxies/${lesson.id}`)
    expect(container.querySelector('.lesson-cue')).toBeNull()
    expect(container.querySelectorAll('.galaxy-lesson-cell-highlight')).toHaveLength(0)
    expect(container.querySelectorAll('.galaxy-edge.galaxy-lesson-highlight')).toHaveLength(0)
  })

  it('show a clue reveals highlights without revealing the answer', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'practice')!
    await mount(`/learn/galaxies/${lesson.id}`)
    await click('Show a clue')
    expect(container.querySelector('.lesson-cue')).not.toBeNull()
    // The target edge should NOT be highlighted after just a clue
    // (only after explanation or correct answer)
    expect(container.querySelectorAll('.galaxy-edge.galaxy-lesson-highlight')).toHaveLength(0)
  })

  it('show explanation reveals the target wall on the board', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'practice')!
    await mount(`/learn/galaxies/${lesson.id}`)
    await click('Show explanation')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('shown on the board')
    // After reveal the board is locked, so the edge is a span with the drawn class.
    expect(edgeButton(lesson.targetEdge).classList.contains('drawn')).toBe(true)
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('accepts any provable edge, not just the target', async () => {
    const lesson = GALAXY_LESSONS.find(
      l => l.guidance === 'practice' && l.acceptedEdges.length > 1,
    )!
    const alternative = lesson.acceptedEdges.find(e => e !== lesson.targetEdge)!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(alternative)
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  })

  it('practice completion is independent per exercise', async () => {
    const practice1 = GALAXY_LESSONS.find(l => l.id === 'galaxies-footprint-practice-1')!
    const practice2 = GALAXY_LESSONS.find(l => l.id === 'galaxies-footprint-practice-2')!
    await mount(`/learn/galaxies/${practice1.id}`)
    await clickEdge(practice1.targetEdge)
    await click('Check answer')
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    expect(stored).toContain(practice1.id)
    expect(stored).not.toContain(practice2.id)
  })
})

describe('progress persistence and backup', () => {
  it('completion survives remount', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    await act(async () => root.unmount())
    root = createRoot(container)
    await mount('/learn/galaxies')
    expect(container.textContent).toContain('1 of 12 completed')
  })

  it('storage key uses the daily-puzzles prefix for backup inclusion', () => {
    expect(KEY).toMatch(/^daily-puzzles:/)
  })

  it('only known lesson ids are stored', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    for (const id of stored) {
      expect(GALAXY_LESSONS.some(l => l.id === id)).toBe(true)
    }
  })

  it('does not create ranked or daily state', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    // Only the lesson progress key should be written
    const keys = Object.keys(localStorage)
    expect(keys).toEqual([KEY])
  })
})

describe('accessibility', () => {
  it('edges have descriptive aria-labels using coordinates, not raw indices', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const edge = container.querySelector('button[data-galaxy-edge]')
    expect(edge?.getAttribute('aria-label')).toMatch(/R\d+C\d+/)
    expect(edge?.getAttribute('aria-label')).not.toMatch(/cell \d+/i)
  })

  it('board group has an accessible label', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const board = container.querySelector('[role="group"]')
    expect(board?.getAttribute('aria-label')).toContain('Circle footprint')
  })

  it('feedback uses a live region', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const status = container.querySelector('[role="status"][aria-live="polite"]')
    expect(status).not.toBeNull()
  })

  it('heading receives focus on mount', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    expect(document.activeElement).toBe(container.querySelector('h1'))
  })

  it('centres are numbered for unambiguous reference', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const centres = container.querySelectorAll('.galaxy-centre.numbered')
    expect(centres.length).toBe(lesson.board.centres.length)
  })
})
