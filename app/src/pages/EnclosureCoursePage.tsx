import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ENCLOSURE_LESSONS, ENCLOSURE_TECHNIQUES } from '../domain/enclosureLessons'
import { readEnclosureLessons } from '../lib/enclosureLessonProgress'
import { TechniqueProgress } from '../components/TechniqueProgress'

export function EnclosureCoursePage() {
  const [completed] = useState(readEnclosureLessons)
  return <section className="learn-page">
    <Link to="/learn" className="lesson-back">← All games</Link>
    <h1 className="page-title">Horse Enclosure techniques</h1>
    <p className="page-intro">Wall off the horse before it reaches an edge cell, and keep as much reachable grass — plus cherry bonuses minus bee penalties — as you can.</p>
    <p className="status">Read escape routes, spend walls efficiently, weigh cherries and bees, then plan around portals.</p>
    <p className="status">{completed.length} of {ENCLOSURE_LESSONS.length} completed · Saved in this browser.</p>
    <ol className="lesson-cards">
      {ENCLOSURE_TECHNIQUES.map((technique, index) => <li key={technique.id}>
        <p className="eyebrow">Technique {index + 1} · {technique.stage}</p>
        <h2>{technique.title}</h2><p>{technique.introduction}</p>
        <TechniqueProgress exercises={technique.exercises} completed={completed} />
        <div className="lesson-exercise-links">
          {technique.exercises.map(exercise => <Link key={exercise.id} className="tool-button" to={`/learn/enclosure/${exercise.id}`}>
            <span>Exercise {exercise.exerciseNumber} · {exercise.guidance === 'guided' ? 'Guided' : 'Practice'}</span>
            <span className={completed.includes(exercise.id) ? 'lesson-completed' : undefined}>{completed.includes(exercise.id) ? 'Completed' : '→'}</span>
          </Link>)}
        </div>
      </li>)}
    </ol>
    <p className="status">Each technique has one guided exercise and two practices on small dedicated boards. Every layout that meets the posed goal counts — there is no single answer key.</p>
  </section>
}
