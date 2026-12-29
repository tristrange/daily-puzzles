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

function edgeEl(edgeId: string): HTMLElement {
  const el = container.querySelector<HTMLElement>(`[data-galaxy-edge="${edgeId}"]`)
  if (!el) throw Error(`Missing edge: ${edgeId}`)
  return el
}

async function clickEdge(edgeId: string) {
  await act(async () => edgeEl(edgeId).click())
}

/** Find an edge that is NOT the target, NOT an initial wall, and IS an editable button. */
function wrongEdgeFor(lesson: (typeof GALAXY_LESSONS)[number]): string {
  const size = lesson.board.size
  const allEdges: string[] = []
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const a = r * size + c
      if (c + 1 < size) allEdges.push(`${a}:${a + 1}`)
      if (r + 1 < size) allEdges.push(`${a}:${a + size}`)
    }
  }
  // Filter to edges that render as editable buttons (not spans locked by
  // centre geometry or initial walls).
  const wrong = allEdges.find(e => {
    if (e === lesson.targetEdge || lesson.initialWalls.includes(e)) return false
    const el = container.querySelector(`[data-galaxy-edge="${e}"]`)
    return el?.tagName === 'BUTTON'
  })
  if (!wrong) throw Error(`No wrong editable edge available for ${lesson.id}`)
  return wrong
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
    expect(container.querySelector('a[aria-label="Next exercise"]')).not.toBeNull()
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
  it('shows cue and evidence highlights from the start', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'guided')!
    await mount(`/learn/galaxies/${lesson.id}`)
    expect(container.querySelector('.lesson-cue')?.textContent).toBe(lesson.cue)
    expect(container.querySelectorAll('.galaxy-lesson-cell-highlight').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.galaxy-edge.galaxy-lesson-highlight').length).toBeGreaterThan(0)
  })

  it('guided cue text matches the proof-derived cue', async () => {
    for (const lesson of GALAXY_LESSONS.filter(l => l.guidance === 'guided')) {
      await mount(`/learn/galaxies/${lesson.id}`)
      expect(container.querySelector('.lesson-cue')?.textContent).toBe(lesson.cue)
      await act(async () => root.unmount())
      root = createRoot(container)
    }
  })

  it('pre-drawn walls are locked and not editable', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.initialWalls.length > 0)!
    await mount(`/learn/galaxies/${lesson.id}`)
    for (const wall of lesson.initialWalls) {
      expect(edgeEl(wall).tagName).toBe('SPAN')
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
    const wrong = wrongEdgeFor(lesson)
    await clickEdge(wrong)
    expect(edgeEl(wrong).getAttribute('aria-pressed')).toBe('true')
    await clickEdge(lesson.targetEdge)
    expect(edgeEl(wrong).getAttribute('aria-pressed')).toBe('false')
    expect(edgeEl(lesson.targetEdge).getAttribute('aria-pressed')).toBe('true')
  })

  it('tapping the same edge again deselects it', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    expect(edgeEl(lesson.targetEdge).getAttribute('aria-pressed')).toBe('true')
    await clickEdge(lesson.targetEdge)
    expect(edgeEl(lesson.targetEdge).getAttribute('aria-pressed')).toBe('false')
  })
})

describe('wrong move handling', () => {
  it('rejects a wrong wall with feedback and does not save', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const wrong = wrongEdgeFor(lesson)
    await clickEdge(wrong)
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('wrong move does not affect other localStorage keys', async () => {
    localStorage.setItem('daily-progress-sentinel', 'untouched')
    localStorage.setItem('daily-puzzles:sudoku-lessons:v1', '["pairs"]')
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const wrong = wrongEdgeFor(lesson)
    await clickEdge(wrong)
    await click('Check answer')
    expect(localStorage.getItem('daily-progress-sentinel')).toBe('untouched')
    expect(localStorage.getItem('daily-puzzles:sudoku-lessons:v1')).toBe('["pairs"]')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('can recover from wrong answer by drawing the target edge', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const wrong = wrongEdgeFor(lesson)
    await clickEdge(wrong)
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Lesson complete')
  })
})

describe('show explanation discards wrong walls', () => {
  it('reveal after wrong draw shows only the target wall, not the wrong one', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const wrong = wrongEdgeFor(lesson)
    await clickEdge(wrong)
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
    // Now reveal — the wrong wall must be discarded
    await click('Show explanation')
    // The wrong edge should NOT be drawn
    expect(edgeEl(wrong).classList.contains('drawn')).toBe(false)
    // The target edge SHOULD be drawn
    expect(edgeEl(lesson.targetEdge).classList.contains('drawn')).toBe(true)
  })

  it('reveal without any prior draw shows only the target wall', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'practice')!
    await mount(`/learn/galaxies/${lesson.id}`)
    await click('Show explanation')
    expect(edgeEl(lesson.targetEdge).classList.contains('drawn')).toBe(true)
    // No other edge should be drawn (except initial walls)
    const drawnEdges = [...container.querySelectorAll('.galaxy-edge.drawn')]
      .map(el => el.getAttribute('data-galaxy-edge'))
      .filter(id => id !== null && !lesson.initialWalls.includes(id))
    expect(drawnEdges).toEqual([lesson.targetEdge])
  })

  it('reveal does not save completion', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await click('Show explanation')
    expect(localStorage.getItem(KEY)).toBeNull()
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

  it('shows the proof-derived explanation after a correct answer', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    expect(container.querySelector('.lesson-explanation')?.textContent).toContain(lesson.explanation)
  })

  it('explanation text matches the presentation summary exactly', async () => {
    for (const lesson of GALAXY_LESSONS.slice(0, 3)) {
      await mount(`/learn/galaxies/${lesson.id}`)
      await clickEdge(lesson.targetEdge)
      await click('Check answer')
      const explanationEl = container.querySelector('.lesson-explanation p')
      expect(explanationEl?.textContent).toBe(lesson.explanation)
      await act(async () => root.unmount())
      root = createRoot(container)
    }
  })

  it('shows proof steps in a details element after completion', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    const details = container.querySelector('.lesson-explanation details')
    expect(details).not.toBeNull()
    expect(details?.textContent).toContain('Proof steps')
    // Each proof reason text should appear
    for (const reason of lesson.proof) {
      expect(details?.textContent).toContain(reason.text)
    }
  })

  it('locks the board after a correct answer', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    const buttons = container.querySelectorAll('button[data-galaxy-edge]')
    expect(buttons).toHaveLength(0)
  })

  it('highlights the target edge after a correct answer', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'practice')!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.targetEdge)
    await click('Check answer')
    expect(edgeEl(lesson.targetEdge).classList.contains('galaxy-lesson-highlight')).toBe(true)
  })

  it('shows technique celebration when completing a full technique', async () => {
    const technique = GALAXY_TECHNIQUES[0]!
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
  it('does not show cue or highlights before a clue is requested', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'practice')!
    await mount(`/learn/galaxies/${lesson.id}`)
    expect(container.querySelector('.lesson-cue')).toBeNull()
    expect(container.querySelectorAll('.galaxy-lesson-cell-highlight')).toHaveLength(0)
    expect(container.querySelectorAll('.galaxy-edge.galaxy-lesson-highlight')).toHaveLength(0)
  })

  it('show a clue reveals the proof-derived cue and evidence, not the target edge', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'practice')!
    await mount(`/learn/galaxies/${lesson.id}`)
    await click('Show a clue')
    expect(container.querySelector('.lesson-cue')?.textContent).toBe(lesson.cue)
    // Evidence cells are highlighted
    expect(container.querySelectorAll('.galaxy-lesson-cell-highlight').length).toBeGreaterThan(0)
    // But the target edge is NOT highlighted
    expect(container.querySelectorAll('.galaxy-edge.galaxy-lesson-highlight')).toHaveLength(0)
  })

  it('show explanation reveals the target wall and proof-derived explanation', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'practice')!
    await mount(`/learn/galaxies/${lesson.id}`)
    await click('Show explanation')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('shown on the board')
    expect(edgeEl(lesson.targetEdge).classList.contains('drawn')).toBe(true)
    expect(container.querySelector('.lesson-explanation')?.textContent).toContain(lesson.explanation)
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('only the target edge is accepted, not other provable edges', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'practice')!
    await mount(`/learn/galaxies/${lesson.id}`)
    const wrong = wrongEdgeFor(lesson)
    await clickEdge(wrong)
    await click('Check answer')
    expect(container.querySelector('[role="status"]')?.textContent).toContain('Not quite')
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

describe('progress persistence and isolation', () => {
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
