import type { ReactNode } from 'react'
import type { PlayTime } from '../lib/playTime'
import { PlayTimer } from './PlayTimer'
import { ResetButton } from './ResetButton'

type Props = {
  time: PlayTime
  hints?: number | undefined
  undo: () => void
  redo: () => void
  undoDisabled: boolean
  redoDisabled: boolean
  reset: () => void
  resetDisabled: boolean
  children?: ReactNode
}

export function GameplayToolbar({ time, hints, undo, redo, undoDisabled, redoDisabled, reset, resetDisabled, children }: Props) {
  return <div className="game-toolbar" role="group" aria-label="Gameplay">
    <div className="game-actions">
      <div className="game-status">
        <PlayTimer time={time} />
        {hints !== undefined && <small>Hints<span className="sr-only"> used</span>: {hints}</small>}
      </div>
      <div className="game-buttons">
        <button type="button" className="tool-button" title="Undo last move" aria-label="Undo last move" disabled={undoDisabled} onClick={undo}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 4 3 10l6 6M3 10h10q8 0 8 9" />
          </svg><span className="sr-only">Undo</span>
        </button>
        <button type="button" className="tool-button" title="Redo last move" aria-label="Redo last move" disabled={redoDisabled} onClick={redo}>
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m15 4 6 6-6 6m6-6H11q-8 0-8 9" />
          </svg><span className="sr-only">Redo</span>
        </button>
        <ResetButton disabled={resetDisabled} onReset={reset} />
        {children}
      </div>
    </div>
  </div>
}

export function GameTools({ children }: { children: ReactNode }) {
  return <div className="game-tools">{children}</div>
}

export function CheckResult({ visible, message, onReveal }: {
  visible: boolean
  message: string
  onReveal: (() => void) | undefined
}) {
  return <div className={`game-check-result${visible ? '' : ' sr-only'}`}>
    <p role="status" aria-live="polite">{message}</p>
    {onReveal && <>
      <button type="button" className="tool-button" onClick={onReveal}>Show the mistake</button>
      <span>Revealing the mistake counts as one hint.</span>
    </>}
  </div>
}
