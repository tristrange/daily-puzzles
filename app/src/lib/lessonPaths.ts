import type { PuzzleType } from '../domain/board'

/**
 * Where each family's guided lesson course lives, keyed by family so the
 * gameplay Learn link and the first-run onboarding's lesson link
 * read the same table. `null` means the family has no course yet — Word Paths
 * and Horse Enclosure — and both links stay hidden rather than pointing at
 * a page that does not exist. Their courses are being built in parallel
 * branches; when those merge, the entries become '/learn/word-paths' and
 * '/learn/enclosure' and every link (onboarding, gameplay, Learn catalog)
 * lights up through this one table — until then the nulls keep all links
 * hidden so nothing points at a route that does not exist yet.
 */
export const PUZZLE_LESSON_PATHS = {
  queens: '/learn/queens',
  'star-battle': '/learn/star-battle',
  'train-tracks': '/learn/train-tracks',
  'word-paths': null,
  trio: '/learn/trio',
  tents: '/learn/tents',
  sudoku: '/learn/sudoku',
  nurikabe: '/learn/nurikabe',
  galaxies: null,
  enclosure: null,
  'killer-sudoku': '/learn/killer-sudoku',
} satisfies Record<PuzzleType, string | null>
