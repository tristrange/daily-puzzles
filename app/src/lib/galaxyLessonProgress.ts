import { GALAXY_LESSONS } from '../domain/galaxyLessons'

const KEY = 'daily-puzzles:galaxies-lessons:v1'

export function readCompletedGalaxyLessons(): readonly string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return Array.isArray(value)
      ? GALAXY_LESSONS.filter(lesson => value.includes(lesson.id)).map(lesson => lesson.id)
      : []
  } catch { return [] }
}

export function storeCompletedGalaxyLessons(ids: readonly string[]): boolean {
  try {
    const known = GALAXY_LESSONS.filter(lesson => ids.includes(lesson.id)).map(lesson => lesson.id)
    localStorage.setItem(KEY, JSON.stringify(known))
    return true
  } catch { return false }
}
