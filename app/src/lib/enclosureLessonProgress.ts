import { ENCLOSURE_LESSONS } from '../domain/enclosureLessons'

const KEY = 'daily-puzzles:enclosure-lessons:v1'

export function readEnclosureLessons(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return Array.isArray(value) ? ENCLOSURE_LESSONS.filter(lesson => value.includes(lesson.id)).map(lesson => lesson.id) : []
  } catch { return [] }
}

/**
 * Records one completion. Reads the latest stored ids at save time and adds
 * only this lesson, so a stale in-memory list from another tab can never
 * resurrect completions that a clear or an older backup import removed.
 */
export function completeEnclosureLesson(id: string): boolean {
  try {
    const completed = new Set([...readEnclosureLessons(), id])
    localStorage.setItem(KEY, JSON.stringify(ENCLOSURE_LESSONS.filter(lesson => completed.has(lesson.id)).map(lesson => lesson.id)))
    return true
  } catch { return false }
}
