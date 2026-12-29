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

/** Find an editable edge that is not in the given set of edge IDs. */
function findEditableEdge(exclude: Set<string>): string {
  const buttons = [...container.querySelectorAll<HTMLButtonElement>('button[data-galaxy-edge]')]
  const edge = buttons.find(b => !exclude.has(b.getAttribute('data-galaxy-edge')!))
  if (!edge) throw Error('No editable edge found outside exclusion set')
  return edge.getAttribute('data-galaxy-edge')!
}

/** All edge IDs that are accepted (technique + other-technique) for a lesson. */
function acceptedEdgeIds(lesson: (typeof GALAXY_LESSONS)[number]): Set<string> {
  return new Set([
    ...lesson.techniqueEdges.map(e => e.edge),
    ...lesson.otherTechniqueEdges.map(e => e.edge),
  ])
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
  })

  it('footer text matches actual backup behavior', async () => {
    await mount('/learn')
    expect(container.textContent).toContain('travels with Stats backup export and import')
    expect(container.textContent).not.toContain('not included in Stats backups')
  })
})

describe('GalaxyCoursePage', () => {
  it('lists all 4 techniques with 3 exercises each', async () => {
    await mount('/learn/galaxies')
    expect(container.querySelectorAll('.lesson-cards > li')).toHaveLength(4)
    expect(container.querySelectorAll('.lesson-exercise-links a')).toHaveLength(12)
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
})

describe('GalaxyLessonPage navigation', () => {
  it('shows lesson not found for unknown ids', async () => {
    await mount('/learn/galaxies/nonexistent')
    expect(container.textContent).toContain('Lesson not found')
  })

  it('renders the technique title and exercise metadata', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    expect(container.querySelector('h1')?.textContent).toBe('Circle footprint')
    expect(container.textContent).toContain(`Exercise ${lesson.exerciseNumber} of 3`)
  })

  it('next exercise link appears after a correct answer', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.techniqueEdges[0]!.edge)
    await click('Check answer')
    expect(container.querySelector('.lesson-feedback')?.textContent).toContain('Lesson complete')
    expect(container.querySelector('a[aria-label="Next exercise"]')).not.toBeNull()
  })
})

describe('guided exercise display', () => {
  it('shows the guided edge cue and evidence from the start', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'guided')!
    await mount(`/learn/galaxies/${lesson.id}`)
    expect(container.querySelector('.lesson-cue')?.textContent).toBe(lesson.guidedEdge!.cue)
    expect(container.querySelectorAll('.galaxy-lesson-cell-highlight').length).toBeGreaterThan(0)
    expect(container.querySelectorAll('.galaxy-edge.galaxy-lesson-highlight').length).toBeGreaterThan(0)
  })

  it('guided edge highlight is on the guidedEdge', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'guided')!
    await mount(`/learn/galaxies/${lesson.id}`)
    const highlighted = container.querySelector('.galaxy-edge.galaxy-lesson-highlight')
    expect(highlighted?.getAttribute('data-galaxy-edge')).toBe(lesson.guidedEdge!.edge)
  })

  it('pre-drawn walls are locked and not editable', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.initialWalls.length > 0)!
    await mount(`/learn/galaxies/${lesson.id}`)
    for (const wall of lesson.initialWalls) {
      expect(edgeEl(wall).tagName).toBe('SPAN')
    }
  })
})

describe('multi-edge acceptance', () => {
  it('accepts any technique-matching edge, not just the guided edge', async () => {
    // Find a guided lesson with multiple technique edges
    const lesson = GALAXY_LESSONS.find(
      l => l.guidance === 'guided' && l.techniqueEdges.length > 1,
    )!
    const alternative = lesson.techniqueEdges.find(e => e.edge !== lesson.guidedEdge!.edge)!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(alternative.edge)
    await click('Check answer')
    expect(container.querySelector('.lesson-feedback')?.textContent).toContain('Lesson complete')
    // The explanation shown is for the ALTERNATIVE edge, not the guided edge
    expect(container.querySelector('.lesson-explanation')?.textContent).toContain(alternative.explanation)
    // Completion is saved
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    expect(stored).toContain(lesson.id)
  })

  it('shows the actual chosen edge proof and highlights, not a different target', async () => {
    const lesson = GALAXY_LESSONS.find(
      l => l.guidance === 'guided' && l.techniqueEdges.length > 1,
    )!
    const alternative = lesson.techniqueEdges.find(e => e.edge !== lesson.guidedEdge!.edge)!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(alternative.edge)
    await click('Check answer')
    // The highlighted edge after correct answer is the one the learner drew
    const highlighted = container.querySelector('.galaxy-edge.galaxy-lesson-highlight')
    expect(highlighted?.getAttribute('data-galaxy-edge')).toBe(alternative.edge)
    // The cue matches the alternative edge's cue
    expect(container.querySelector('.lesson-cue')?.textContent).toBe(alternative.cue)
  })

  it('practice accepts any technique-matching edge', async () => {
    const lesson = GALAXY_LESSONS.find(
      l => l.guidance === 'practice' && l.techniqueEdges.length > 1,
    )!
    // Try each technique edge — all should be accepted
    for (const edge of lesson.techniqueEdges) {
      await mount(`/learn/galaxies/${lesson.id}`)
      await clickEdge(edge.edge)
      await click('Check answer')
      expect(container.querySelector('.lesson-feedback')?.textContent).toContain('Lesson complete')
      expect(container.querySelector('.lesson-explanation')?.textContent).toContain(edge.explanation)
      await act(async () => root.unmount())
      root = createRoot(container)
      localStorage.clear()
    }
  })
})

describe('other-technique edge acknowledgement', () => {
  it('acknowledges publicly-forced edges from other techniques as valid but not counted', async () => {
    // footprint-guided has other-technique edges (half-turn/connectivity proofs)
    const lesson = GALAXY_LESSONS.find(
      l => l.id === 'galaxies-footprint-guided' && l.otherTechniqueEdges.length > 0,
    )!
    const otherEdge = lesson.otherTechniqueEdges[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(otherEdge.edge)
    await click('Check answer')
    const feedback = container.querySelector('.lesson-feedback')?.textContent ?? ''
    expect(feedback).toContain('also forced')
    expect(feedback).not.toContain('Not quite')
    // Not saved as completion
    expect(localStorage.getItem(KEY)).toBeNull()
    // Explanation shows the other edge's proof
    expect(container.querySelector('.lesson-explanation')?.textContent).toContain(otherEdge.explanation)
    // Has a try again button
    expect(container.textContent).toContain('Try again')
  })

  it('other-technique feedback names the correct alternative technique', async () => {
    const lesson = GALAXY_LESSONS.find(
      l => l.id === 'galaxies-footprint-guided' && l.otherTechniqueEdges.length > 0,
    )!
    const otherEdge = lesson.otherTechniqueEdges[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(otherEdge.edge)
    await click('Check answer')
    const feedback = container.querySelector('.lesson-feedback')?.textContent ?? ''
    // The other edge's proof uses outside/mirror (half-turn) or blocked (connectivity)
    // So the feedback should mention one of those technique names
    expect(feedback).toMatch(/Half-turn partners|Blocked partners/)
  })

  it('try again after other-technique resets the board', async () => {
    const lesson = GALAXY_LESSONS.find(
      l => l.id === 'galaxies-footprint-guided' && l.otherTechniqueEdges.length > 0,
    )!
    const otherEdge = lesson.otherTechniqueEdges[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(otherEdge.edge)
    await click('Check answer')
    await click('Try again')
    expect(container.querySelector('.lesson-feedback')?.textContent).toBe('')
    expect(control('Check answer').hasAttribute('disabled')).toBe(true)
  })
})

describe('invalid edge rejection', () => {
  it('rejects edges with no public proof', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const accepted = acceptedEdgeIds(lesson)
    const invalid = findEditableEdge(accepted)
    await clickEdge(invalid)
    await click('Check answer')
    expect(container.querySelector('.lesson-feedback')?.textContent).toContain('Not quite')
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('invalid edge does not affect other localStorage keys', async () => {
    localStorage.setItem('daily-progress-sentinel', 'untouched')
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const accepted = acceptedEdgeIds(lesson)
    const invalid = findEditableEdge(accepted)
    await clickEdge(invalid)
    await click('Check answer')
    expect(localStorage.getItem('daily-progress-sentinel')).toBe('untouched')
    expect(localStorage.getItem(KEY)).toBeNull()
  })
})

describe('show explanation behavior', () => {
  it('reveal discards wrong draw and shows only the revealed edge', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const accepted = acceptedEdgeIds(lesson)
    const invalid = findEditableEdge(accepted)
    await clickEdge(invalid)
    await click('Check answer')
    expect(container.querySelector('.lesson-feedback')?.textContent).toContain('Not quite')
    await click('Show explanation')
    // Wrong edge is NOT drawn
    expect(edgeEl(invalid).classList.contains('drawn')).toBe(false)
    // Revealed edge IS drawn
    const revealed = lesson.guidedEdge ?? lesson.techniqueEdges[0]!
    expect(edgeEl(revealed.edge).classList.contains('drawn')).toBe(true)
    // Nothing saved
    expect(localStorage.getItem(KEY)).toBeNull()
  })

  it('reveal shows the shortest-proof technique edge for practice', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'practice')!
    await mount(`/learn/galaxies/${lesson.id}`)
    await click('Show explanation')
    const revealed = lesson.techniqueEdges[0]!
    expect(edgeEl(revealed.edge).classList.contains('drawn')).toBe(true)
    expect(container.querySelector('.lesson-explanation')?.textContent).toContain(revealed.explanation)
  })

  it('reveal does not save completion', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await click('Show explanation')
    expect(localStorage.getItem(KEY)).toBeNull()
  })
})

describe('practice clue behavior', () => {
  it('hides cue and highlights before clue is requested', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'practice')!
    await mount(`/learn/galaxies/${lesson.id}`)
    expect(container.querySelector('.lesson-cue')).toBeNull()
    expect(container.querySelectorAll('.galaxy-lesson-cell-highlight')).toHaveLength(0)
    expect(container.querySelectorAll('.galaxy-edge.galaxy-lesson-highlight')).toHaveLength(0)
  })

  it('show a clue reveals evidence but not the target edge', async () => {
    const lesson = GALAXY_LESSONS.find(l => l.guidance === 'practice')!
    await mount(`/learn/galaxies/${lesson.id}`)
    await click('Show a clue')
    expect(container.querySelector('.lesson-cue')).not.toBeNull()
    expect(container.querySelectorAll('.galaxy-lesson-cell-highlight').length).toBeGreaterThan(0)
    // Target edge is NOT highlighted after just a clue
    expect(container.querySelectorAll('.galaxy-edge.galaxy-lesson-highlight')).toHaveLength(0)
  })
})

describe('cross-tab completion and clear', () => {
  it('uses fresh stored IDs, not stale captured state, when saving', async () => {
    const lesson = GALAXY_LESSONS[0]!
    // Simulate: another tab cleared storage after this page loaded
    await mount(`/learn/galaxies/${lesson.id}`)
    // Cross-tab clear happens here (simulated by direct localStorage manipulation)
    localStorage.clear()
    // Now complete the lesson — should NOT resurrect any stale IDs
    await clickEdge(lesson.techniqueEdges[0]!.edge)
    await click('Check answer')
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    // Only this lesson's ID should be stored, nothing resurrected
    expect(stored).toEqual([lesson.id])
  })

  it('preserves completions from other tabs when saving', async () => {
    const lesson = GALAXY_LESSONS[0]!
    const otherLesson = GALAXY_LESSONS[1]!
    await mount(`/learn/galaxies/${lesson.id}`)
    // Another tab completed a different lesson
    localStorage.setItem(KEY, JSON.stringify([otherLesson.id]))
    // Now complete this lesson
    await clickEdge(lesson.techniqueEdges[0]!.edge)
    await click('Check answer')
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    // Both IDs should be present (fresh read merges correctly)
    expect(stored).toContain(lesson.id)
    expect(stored).toContain(otherLesson.id)
  })

  it('does not resurrect cleared completions on save', async () => {
    const lesson = GALAXY_LESSONS[0]!
    const clearedLesson = GALAXY_LESSONS[1]!
    // Pre-existing completion that will be "cleared" by another tab
    localStorage.setItem(KEY, JSON.stringify([clearedLesson.id]))
    await mount(`/learn/galaxies/${lesson.id}`)
    // Cross-tab clear: another tab removes the key
    localStorage.removeItem(KEY)
    // Now complete this lesson
    await clickEdge(lesson.techniqueEdges[0]!.edge)
    await click('Check answer')
    const stored = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    // The cleared lesson should NOT reappear
    expect(stored).not.toContain(clearedLesson.id)
    expect(stored).toEqual([lesson.id])
  })
})

describe('progress persistence and isolation', () => {
  it('completion survives remount', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.techniqueEdges[0]!.edge)
    await click('Check answer')
    await act(async () => root.unmount())
    root = createRoot(container)
    await mount('/learn/galaxies')
    expect(container.textContent).toContain('1 of 12 completed')
  })

  it('does not create ranked or daily state', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    await clickEdge(lesson.techniqueEdges[0]!.edge)
    await click('Check answer')
    const keys = Object.keys(localStorage)
    expect(keys).toEqual([KEY])
  })

  it('shows technique celebration when completing a full technique', async () => {
    const technique = GALAXY_TECHNIQUES[0]!
    localStorage.setItem(KEY, JSON.stringify([
      technique.exercises[0]!.id,
      technique.exercises[1]!.id,
    ]))
    const last = technique.exercises[2]!
    await mount(`/learn/galaxies/${last.id}`)
    await clickEdge(last.techniqueEdges[0]!.edge)
    await click('Check answer')
    expect(container.textContent).toContain('practiced!')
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

  it('feedback uses a live region', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    const status = container.querySelector('.lesson-feedback[role="status"][aria-live="polite"]')
    expect(status).not.toBeNull()
  })

  it('heading receives focus on mount', async () => {
    const lesson = GALAXY_LESSONS[0]!
    await mount(`/learn/galaxies/${lesson.id}`)
    expect(document.activeElement).toBe(container.querySelector('h1'))
  })
})
