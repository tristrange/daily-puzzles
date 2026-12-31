import { lazy, Suspense } from 'react'
import { HashRouter, Route, Routes } from 'react-router-dom'
import './App.css'
import { Shell } from './components/Shell'
import { HomePage } from './pages/HomePage'
import { LeaderboardGate } from './components/LeaderboardGate'
import { LessonLayout } from './components/LessonLayout'

const GalaxiesPreviewPage = import.meta.env.DEV ? lazy(() => import('./pages/GalaxiesPreviewPage')) : null
const GalaxiesPlaytestPage = lazy(() => import('./pages/GalaxiesPlaytestPage'))
const StarBattlePreviewPage = lazy(() => import('./pages/StarBattlePreviewPage'))
const QueensChallengePage = lazy(() => import('./pages/QueensChallengePage'))
const QueensPreviewPage = import.meta.env.DEV ? lazy(() => import('./pages/QueensPreviewPage')) : null
const EnclosurePreviewPage = lazy(() => import('./pages/EnclosurePreviewPage').then(module => ({ default: module.EnclosurePreviewPage })))
const EnclosureTerrainPlaytestPage = lazy(() => import('./pages/EnclosureTerrainPlaytestPage').then(module => ({ default: module.EnclosureTerrainPlaytestPage })))
const EnclosureExperimentalPage = import.meta.env.DEV ? lazy(() => import('./pages/EnclosureExperimentalPage').then(module => ({ default: module.EnclosureExperimentalPage }))) : null

const ChallengeLibraryPage = lazy(() => import('./pages/ChallengeLibraryPage'))
const CustomizationPage = lazy(() => import('./pages/CustomizationPage').then((module) => ({ default: module.CustomizationPage })))
const ArchivePage = lazy(() => import('./pages/ArchivePage').then((module) => ({ default: module.ArchivePage })))
const LeaderboardsPage = lazy(() => import('./pages/LeaderboardsPage').then((module) => ({ default: module.LeaderboardsPage })))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage').then((module) => ({ default: module.NotFoundPage })))
const PuzzlePage = lazy(() => import('./pages/PuzzlePage').then((module) => ({ default: module.PuzzlePage })))
const RulesPage = lazy(() => import('./pages/RulesPage').then((module) => ({ default: module.RulesPage })))
const StarBattlePage = lazy(() => import('./pages/StarBattlePage').then((module) => ({ default: module.StarBattlePage })))
const StatsPage = lazy(() => import('./pages/StatsPage').then((module) => ({ default: module.StatsPage })))
const PassportPage = lazy(() => import('./pages/PassportPage').then((module) => ({ default: module.PassportPage })))
const LearnPage = lazy(() => import('./pages/LearnPage').then((module) => ({ default: module.LearnPage })))
const KillerCoursePage = lazy(() => import('./pages/KillerLessonPages').then(module => ({ default: module.KillerCoursePage })))
const KillerLessonPage = lazy(() => import('./pages/KillerLessonPages').then(module => ({ default: module.KillerLessonPage })))
const SudokuLessonPage = lazy(() => import('./pages/SudokuLessonPage').then((module) => ({ default: module.SudokuLessonPage })))
const SudokuCoursePage = lazy(() => import('./pages/SudokuCoursePage').then(module => ({ default: module.SudokuCoursePage })))
const StarBattleCoursePage = lazy(() => import('./pages/StarBattleCoursePage').then(module => ({ default: module.StarBattleCoursePage })))
const StarBattleLessonPage = lazy(() => import('./pages/StarBattleLessonPage').then(module => ({ default: module.StarBattleLessonPage })))
const TrioCoursePage = lazy(() => import('./pages/TrioCoursePage').then(module => ({ default: module.TrioCoursePage })))
const TrioLessonPage = lazy(() => import('./pages/TrioLessonPage').then(module => ({ default: module.TrioLessonPage })))
const GridCoursePage = lazy(() => import('./pages/GridLessonPages').then(module => ({ default: module.GridCoursePage })))
const GridLessonPage = lazy(() => import('./pages/GridLessonPages').then(module => ({ default: module.GridLessonPage })))
const WordPathsCoursePage = lazy(() => import('./pages/WordPathsLessonPages').then(module => ({ default: module.WordPathsCoursePage })))
const WordPathsLessonPage = lazy(() => import('./pages/WordPathsLessonPages').then(module => ({ default: module.WordPathsLessonPage })))
const QueensCoursePage = lazy(() => import('./pages/QueensLessonPages').then(module => ({ default: module.QueensCoursePage })))
const QueensLessonPage = lazy(() => import('./pages/QueensLessonPages').then(module => ({ default: module.QueensLessonPage })))
const EnclosureCoursePage = lazy(() => import('./pages/EnclosureCoursePage').then(module => ({ default: module.EnclosureCoursePage })))
const EnclosureLessonPage = lazy(() => import('./pages/EnclosureLessonPage').then(module => ({ default: module.EnclosureLessonPage })))
const GalaxyCoursePage = lazy(() => import('./pages/GalaxyLessonPages').then(module => ({ default: module.GalaxyCoursePage })))
const GalaxyLessonPage = lazy(() => import('./pages/GalaxyLessonPages').then(module => ({ default: module.GalaxyLessonPage })))
const TrioPreviewPage = lazy(() => import('./pages/TrioPreviewPage').then((module) => ({ default: module.TrioPreviewPage })))
const NurikabePreviewPage = lazy(() => import('./pages/NurikabePreviewPage').then((module) => ({ default: module.NurikabePreviewPage })))
const TracksPreviewPage = lazy(() => import('./pages/TracksPreviewPage'))
const TentsPreviewPage = lazy(() => import('./pages/TentsPreviewPage').then((module) => ({ default: module.TentsPreviewPage })))
const KillerSudokuPreviewPage = lazy(() => import('./pages/KillerSudokuPreviewPage').then((module) => ({ default: module.KillerSudokuPreviewPage })))
const SudokuPreviewPage = lazy(() => import('./pages/SudokuPreviewPage').then((module) => ({ default: module.SudokuPreviewPage })))
const DeductionPreviewPage = lazy(() => import('./pages/DeductionPreviewPage').then((module) => ({ default: module.DeductionPreviewPage })))
const WordPathsPreviewPage = lazy(() => import('./pages/WordPathsPreviewPage').then((module) => ({ default: module.WordPathsPreviewPage })))

const loading = <p className="status" role="status">Loading…</p>

function App() {
  return (
    <HashRouter>
      <Suspense fallback={loading}>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<HomePage />} />
            <Route path="archive" element={<ArchivePage />} />
            <Route element={<LeaderboardGate />}>
              <Route path="archive/:id" element={<PuzzlePage />} />
              <Route path="star-battle" element={<StarBattlePage />} />
              <Route path="leaderboards" element={<LeaderboardsPage />} />
            </Route>
            {GalaxiesPreviewPage && <Route path="preview/galaxies" element={<GalaxiesPreviewPage />} />}
            <Route path="preview/galaxies/experimental" element={<GalaxiesPlaytestPage />} />
            <Route path="preview/word-paths" element={<WordPathsPreviewPage />} />
            <Route path="preview/enclosure" element={<EnclosurePreviewPage />} />
            <Route path="preview/enclosure/terrain" element={<EnclosureTerrainPlaytestPage />} />
            {EnclosureExperimentalPage && <Route path="preview/enclosure-experimental" element={<EnclosureExperimentalPage />} />}
            <Route path="preview/trio" element={<TrioPreviewPage />} />
            <Route path="preview/nurikabe" element={<NurikabePreviewPage />} />
            <Route path="preview/train-tracks" element={<TracksPreviewPage />} />
            <Route path="preview/tents" element={<TentsPreviewPage />} />
            <Route path="preview/sudoku" element={<SudokuPreviewPage />} />
            <Route path="preview/star-battle" element={<StarBattlePreviewPage />} />
            <Route path="preview/queens/challenges" element={<QueensChallengePage />} />
            {QueensPreviewPage && <Route path="preview/queens" element={<QueensPreviewPage />} />}
            <Route path="preview/deduction" element={<DeductionPreviewPage />} />
            <Route path="preview/killer-sudoku" element={<KillerSudokuPreviewPage />} />
            <Route path="preview/challenges" element={<ChallengeLibraryPage />} />
            <Route path="customization" element={<CustomizationPage />} />
            <Route path="stats" element={<StatsPage />} />
            <Route path="stats/passport" element={<PassportPage />} />
            <Route element={<LessonLayout />}>
              <Route path="learn" element={<LearnPage />} />
              <Route path="learn/queens" element={<QueensCoursePage />} />
              <Route path="learn/queens/:lessonId" element={<QueensLessonPage />} />
              <Route path="learn/galaxies" element={<GalaxyCoursePage />} />
              <Route path="learn/galaxies/:lessonId" element={<GalaxyLessonPage />} />
              <Route path="learn/trio" element={<TrioCoursePage />} />
              <Route path="learn/trio/:lessonId" element={<TrioLessonPage />} />
              <Route path="learn/nurikabe" element={<GridCoursePage kind="nurikabe" />} />
              <Route path="learn/nurikabe/:lessonId" element={<GridLessonPage kind="nurikabe" />} />
              <Route path="learn/tents" element={<GridCoursePage kind="tents" />} />
              <Route path="learn/tents/:lessonId" element={<GridLessonPage kind="tents" />} />
              <Route path="learn/train-tracks" element={<GridCoursePage kind="train-tracks" />} />
              <Route path="learn/train-tracks/:lessonId" element={<GridLessonPage kind="train-tracks" />} />
              <Route path="learn/word-paths" element={<WordPathsCoursePage />} />
              <Route path="learn/word-paths/:lessonId" element={<WordPathsLessonPage />} />
              <Route path="learn/killer-sudoku" element={<KillerCoursePage />} />
              <Route path="learn/killer-sudoku/:lessonId" element={<KillerLessonPage />} />
              <Route path="learn/sudoku" element={<SudokuCoursePage />} />
              <Route path="learn/enclosure" element={<EnclosureCoursePage />} />
              <Route path="learn/enclosure/:lessonId" element={<EnclosureLessonPage />} />
              <Route path="learn/star-battle" element={<StarBattleCoursePage />} />
              <Route path="learn/star-battle/:lessonId" element={<StarBattleLessonPage />} />
              <Route path="learn/sudoku/:lessonId" element={<SudokuLessonPage />} />
            </Route>
            <Route path="how-to-play" element={<RulesPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </HashRouter>
  )
}

export default App
