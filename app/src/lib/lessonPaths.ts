import type { PuzzleType } from '../domain/board'

/**
 * Where each family's guided lesson course lives, keyed by family so the
 * gameplay Learn link and the first-run onboarding's lesson link
 * read the same table. Every family has a course, so both links always
 * point at a page that exists; `null` would keep a link hidden.
 */
export const PUZZLE_LESSON_PATHS = {
  queens: '/learn/queens',
  'star-battle': '/learn/star-battle',
  'train-tracks': '/learn/train-tracks',
  'word-paths': '/learn/word-paths',
  trio: '/learn/trio',
  tents: '/learn/tents',
  sudoku: '/learn/sudoku',
  nurikabe: '/learn/nurikabe',
  galaxies: '/learn/galaxies',
  enclosure: '/learn/enclosure',
  'killer-sudoku': '/learn/killer-sudoku',
} satisfies Record<PuzzleType, string | null>
