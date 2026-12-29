import { GamePlate } from '../components/GameArtwork'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { SUDOKU_LESSONS, SUDOKU_TECHNIQUES } from '../domain/sudokuLessons'
import { STAR_BATTLE_LESSONS, STAR_BATTLE_TECHNIQUES } from '../domain/starBattleLessons'
import { STAR_BATTLE_CHAINS } from '../domain/starBattleChains'
import { TRIO_LESSONS, TRIO_TECHNIQUES } from '../domain/trioLessons'
import { readCompletedTrioLessons } from '../lib/trioLessonProgress'
import { readCompletedLessons } from '../lib/lessonProgress'
import { readCompletedStarBattleLessons } from '../lib/starBattleLessonProgress'
import { readGridLessons } from '../lib/gridLessonProgress'
import { GRID_LESSONS, GRID_TECHNIQUES, type GridLesson } from '../domain/gridLessons'
import { QUEENS_LESSONS, QUEENS_TECHNIQUES } from '../domain/queensLessons'
import { readQueensLessons } from '../lib/queensLessonProgress'
import { KILLER_LESSONS } from '../domain/killerLessons'
import { KILLER_FORTY_FIVE_LESSONS } from '../domain/killerFortyFiveLessons'
import { KILLER_LAST_DIGIT_LESSONS, KILLER_SINGLE_FEASIBLE_LESSONS } from '../domain/killerBeginnerLessons'
import { readKillerLessons } from '../lib/killerLessonProgress'
import { GALAXY_LESSONS, GALAXY_TECHNIQUES } from '../domain/galaxyLessons'
import { readCompletedGalaxyLessons } from '../lib/galaxyLessonProgress'
import { WORD_PATHS_LESSONS, WORD_PATHS_TECHNIQUES } from '../domain/wordLessons'
import { readWordLessons } from '../lib/wordLessonProgress'
import { ENCLOSURE_LESSONS, ENCLOSURE_TECHNIQUES } from '../domain/enclosureLessons'
import { readEnclosureLessons } from '../lib/enclosureLessonProgress'
import { techniqueProgress } from '../lib/learningAchievements'

function readLearningProgress() {
  return {
    trio: readCompletedTrioLessons(), sudoku: readCompletedLessons(), killer: readKillerLessons(),
    star: readCompletedStarBattleLessons(), nurikabe: readGridLessons('nurikabe'),
    tents: readGridLessons('tents'), tracks: readGridLessons('train-tracks'), queens: readQueensLessons(),
    galaxies: readCompletedGalaxyLessons(),
    wordPaths: readWordLessons(),
    enclosure: readEnclosureLessons(),
  }
}

function countPracticed(groups: readonly (readonly { id: string }[])[], completed: readonly string[]) {
  return { practiced: groups.filter(group => techniqueProgress(group, completed).practiced).length, total: groups.length }
}

function gridGroups(kind: GridLesson['kind']) {
  return GRID_TECHNIQUES[kind].map(technique => GRID_LESSONS.filter(lesson => lesson.kind === kind && lesson.technique === technique.id))
}

export function LearnPage() {
  const [completed, setCompleted] = useState(readLearningProgress)
  useEffect(() => {
    const refresh = () => setCompleted(readLearningProgress())
    const onVisibility = () => { if (!document.hidden) refresh() }
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', refresh)
    window.addEventListener('storage', refresh)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', refresh)
      window.removeEventListener('storage', refresh)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])
  const counts = {
    queens: countPracticed(QUEENS_TECHNIQUES.map(technique => QUEENS_LESSONS.filter(lesson => lesson.technique === technique.id)), completed.queens),
    sudoku: countPracticed(SUDOKU_TECHNIQUES.map(technique => technique.exercises), completed.sudoku),
    killer: countPracticed([KILLER_LAST_DIGIT_LESSONS, KILLER_SINGLE_FEASIBLE_LESSONS, KILLER_LESSONS, KILLER_FORTY_FIVE_LESSONS], completed.killer),
    star: countPracticed([...STAR_BATTLE_TECHNIQUES.map(technique => technique.exercises), STAR_BATTLE_CHAINS], completed.star),
    trio: countPracticed(TRIO_TECHNIQUES.map(technique => technique.exercises), completed.trio),
    nurikabe: countPracticed(gridGroups('nurikabe'), completed.nurikabe),
    tents: countPracticed(gridGroups('tents'), completed.tents),
    tracks: countPracticed(gridGroups('train-tracks'), completed.tracks),
    galaxies: countPracticed(GALAXY_TECHNIQUES.map(technique => technique.exercises), completed.galaxies),
    wordPaths: countPracticed(WORD_PATHS_TECHNIQUES.map(technique => WORD_PATHS_LESSONS.filter(lesson => lesson.technique === technique.id)), completed.wordPaths),
    enclosure: countPracticed(ENCLOSURE_TECHNIQUES.map(technique => technique.exercises), completed.enclosure),
  }
  const practiced = Object.values(counts).reduce((sum, count) => sum + count.practiced, 0)
  const total = Object.values(counts).reduce((sum, count) => sum + count.total, 0)
  return <section className="learn-page">
    <h1 className="page-title">Learn to solve</h1>
    <p className="page-intro">Choose a game, then practice one deduction at a time.</p>
    <div className="learning-overview">
      <strong>Learning achievements</strong>
      <span>{practiced} of {total} techniques practiced</span>
      <p>Complete every exercise in a technique to earn it.</p>
    </div>
    <ul className="lesson-cards learn-game-cards">
      <li className="lesson-card-featured"><GamePlate type="queens" /><div className="lesson-card-copy">
        <p className="eyebrow">Start here</p>
        <h2>Queens</h2><p>Start with the rules a queen enforces, then combine region reservations, lines and the no-touch rule.</p>
        <p className="lesson-meta">{completed.queens.length}/{QUEENS_LESSONS.length} completed · {counts.queens.practiced}/{counts.queens.total} techniques</p>
        <Link className="lesson-link" to="/learn/queens">Learn Queens →</Link></div></li>
      <li><GamePlate type="sudoku" /><div className="lesson-card-copy"><h2>Sudoku</h2>
        <p>{SUDOKU_TECHNIQUES.length} techniques · {SUDOKU_LESSONS.length} exercises. Start with naked and hidden singles, then work through locked candidates, pairs, triples, X-Wing and beyond.</p>
        <p className="lesson-meta">{completed.sudoku.length}/{SUDOKU_LESSONS.length} completed · {counts.sudoku.practiced}/{counts.sudoku.total} techniques</p>
        <Link className="lesson-link" to="/learn/sudoku">Learn Sudoku →</Link></div></li>
      <li><GamePlate type="killer-sudoku" /><div className="lesson-card-copy"><h2>Killer Sudoku</h2><p>Start with cage sums and single digits, then compare combinations and use the 45 rule to narrow down possibilities.</p>
        <p className="lesson-meta">{completed.killer.length}/{KILLER_LAST_DIGIT_LESSONS.length + KILLER_SINGLE_FEASIBLE_LESSONS.length + KILLER_LESSONS.length + KILLER_FORTY_FIVE_LESSONS.length} completed · {counts.killer.practiced}/{counts.killer.total} techniques</p>
        <Link className="lesson-link" to="/learn/killer-sudoku">Learn Killer Sudoku →</Link></div></li>
      <li><GamePlate type="star-battle" /><div className="lesson-card-copy"><h2>Star Battle</h2>
        <p>{STAR_BATTLE_TECHNIQUES.length + 1} techniques · {STAR_BATTLE_LESSONS.length + STAR_BATTLE_CHAINS.length} exercises. Begin with counting spaces, then combine reservations with other deductions.</p>
        <p className="lesson-meta">{completed.star.length}/{STAR_BATTLE_LESSONS.length + STAR_BATTLE_CHAINS.length} completed · {counts.star.practiced}/{counts.star.total} techniques</p>
        <Link className="lesson-link" to="/learn/star-battle">Learn Star Battle →</Link></div></li>
      <li><GamePlate type="trio" /><div className="lesson-card-copy"><h2>Trio</h2>
        <p>{TRIO_TECHNIQUES.length} techniques · {TRIO_LESSONS.length} exercises. Start with line quotas, no-three runs and link clues, then combine rules, propagate linked restrictions and follow candidate chains.</p>
        <p className="lesson-meta">{completed.trio.length}/{TRIO_LESSONS.length} completed · {counts.trio.practiced}/{counts.trio.total} techniques</p>
        <Link className="lesson-link" to="/learn/trio">Learn Trio →</Link></div></li>
      <li><GamePlate type="nurikabe" /><div className="lesson-card-copy"><h2>Nurikabe</h2><p>Surround finished islands, prevent 2×2 sea pools, connect the sea and compare island shapes.</p>
        <p className="lesson-meta">{completed.nurikabe.length}/{GRID_LESSONS.filter(lesson => lesson.kind === 'nurikabe').length} completed · {counts.nurikabe.practiced}/{counts.nurikabe.total} techniques</p>
        <Link className="lesson-link" to="/learn/nurikabe">Learn Nurikabe →</Link></div></li>
      <li><GamePlate type="tents" /><div className="lesson-card-copy"><h2>Tents</h2><p>Place forced tents, grass completed lines, compare tree pairings and line arrangements.</p>
        <p className="lesson-meta">{completed.tents.length}/{GRID_LESSONS.filter(lesson => lesson.kind === 'tents').length} completed · {counts.tents.practiced}/{counts.tents.total} techniques</p>
        <Link className="lesson-link" to="/learn/tents">Learn Tents →</Link></div></li>
      <li><GamePlate type="train-tracks" /><div className="lesson-card-copy"><h2>Train Tracks</h2><p>Connect placed pieces, cross out full lines, find necessary routes and rule out impossible arrangements.</p>
        <p className="lesson-meta">{completed.tracks.length}/{GRID_LESSONS.filter(lesson => lesson.kind === 'train-tracks').length} completed · {counts.tracks.practiced}/{counts.tracks.total} techniques</p>
        <Link className="lesson-link" to="/learn/train-tracks">Learn Train Tracks →</Link></div></li>
      <li><GamePlate type="galaxies" /><div className="lesson-card-copy"><h2>Galaxies</h2>
        <p>{GALAXY_TECHNIQUES.length} techniques · {GALAXY_LESSONS.length} exercises. Start with circle footprints, then half-turn partners, forced ownership and connectivity.</p>
        <p className="lesson-meta">{completed.galaxies.length}/{GALAXY_LESSONS.length} completed · {counts.galaxies.practiced}/{counts.galaxies.total} techniques</p>
        <Link className="lesson-link" to="/learn/galaxies">Learn Galaxies →</Link></div></li>
      <li><GamePlate type="word-paths" /><div className="lesson-card-copy"><h2>Word Paths</h2>
        <p>{WORD_PATHS_TECHNIQUES.length} techniques · {WORD_PATHS_LESSONS.length} exercises. Follow corridors and blockers, compare competing words, then combine what remains.</p>
        <p className="lesson-meta">{completed.wordPaths.length}/{WORD_PATHS_LESSONS.length} completed · {counts.wordPaths.practiced}/{counts.wordPaths.total} techniques</p>
        <Link className="lesson-link" to="/learn/word-paths">Learn Word Paths →</Link></div></li>
      <li><GamePlate type="enclosure" /><div className="lesson-card-copy"><h2>Horse Enclosure</h2>
        <p>{ENCLOSURE_TECHNIQUES.length} techniques · {ENCLOSURE_LESSONS.length} exercises. Read escape routes, spend walls efficiently, weigh cherries and bees, then plan around portals.</p>
        <p className="lesson-meta">{completed.enclosure.length}/{ENCLOSURE_LESSONS.length} completed · {counts.enclosure.practiced}/{counts.enclosure.total} techniques</p>
        <Link className="lesson-link" to="/learn/enclosure">Learn Horse Enclosure →</Link></div></li>
    </ul>
    <p className="status">Learning progress stays in this browser and travels with Stats backup export and import.</p>
  </section>
}
