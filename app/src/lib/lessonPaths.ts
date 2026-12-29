import type { PuzzleType } from '../domain/board'

/**
 * Where each family's guided lesson course lives, keyed by family so the
 * gameplay Learn link and the first-run onboarding's lesson link
 * read the same table. `null` means the family has no course yet — Horse
 * Enclosure — and both links stay hidden rather than pointing at a page
 * that does not exist. Its course is being built in a parallel branch;
 * when that merges, the entry becomes '/learn/enclosure' and every link
 * (onboarding, gameplay, Learn catalog) lights up through this one table.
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
  enclosure: null,
  'killer-sudoku': '/learn/killer-sudoku',
} satisfies Record<PuzzleType, string | null>
