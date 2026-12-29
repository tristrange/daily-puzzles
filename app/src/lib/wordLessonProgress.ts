import { WORD_PATHS_LESSONS } from '../domain/wordLessons'

const key = 'daily-puzzles:word-paths-lessons:v1'

export function readWordLessons(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return Array.isArray(value) ? WORD_PATHS_LESSONS.filter((lesson) => value.includes(lesson.id)).map((lesson) => lesson.id) : []
  } catch { return [] }
}

export function completeWordLesson(id: string): boolean {
  try {
    const completed = new Set([...readWordLessons(), id])
    localStorage.setItem(key, JSON.stringify(WORD_PATHS_LESSONS.filter((lesson) => completed.has(lesson.id)).map((lesson) => lesson.id)))
    return true
  } catch { return false }
}
