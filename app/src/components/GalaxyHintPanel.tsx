import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { GalaxyBoard } from '../domain/galaxies'
import type { GalaxyLogicHint } from '../domain/galaxyLogicHints'
import {
  presentGalaxyLogicHint,
  type GalaxyHighlight,
  type GalaxyHintPresentation,
  type GalaxyProofGroup,
} from '../domain/galaxyHintPresentation'
import { revealGalaxyProofHighlights } from './galaxyHintFocus'
import { focusHintPanel } from './hintFocus'
import './GalaxyHintPanel.css'

export type GalaxyHintSelection = GalaxyHighlight & { readonly key: string }

function reasonList(group: GalaxyProofGroup, activeKey: string | null, select: (selection: GalaxyHintSelection | null) => void) {
  return group.reasons.map(reason => {
    const key = `${group.key}:reason:${reason.index}`
    const selection = { key, cells: reason.cells, centres: reason.centres }
    return <li key={reason.index} data-step-index={reason.index}>
      <p>{reason.text}</p>
      <button type="button" className="tool-button galaxy-proof-highlight"
        aria-pressed={activeKey === key} onClick={() => select(activeKey === key ? null : selection)}>
        {activeKey === key ? 'Clear highlight' : 'Highlight this step'}
      </button>
    </li>
  })
}

function ProofGroup({ group, index, activeKey, select }: {
  group: GalaxyProofGroup
  index: number
  activeKey: string | null
  select: (selection: GalaxyHintSelection | null) => void
}) {
  const selection = { key: group.key, cells: group.cells, centres: group.centres }
  const multiple = group.reasons.length > 1
  return <li className="galaxy-proof-group" data-proof-group={group.key}>
    <div className="galaxy-proof-group-heading">
      <span className="galaxy-proof-order" aria-hidden="true">{index + 1}</span>
      <div className="galaxy-proof-group-title">
        <h3>{group.title}</h3>
        {multiple && <p>{group.summary}</p>}
      </div>
      <button type="button" className="tool-button galaxy-proof-highlight"
        aria-pressed={activeKey === group.key} onClick={() => select(activeKey === group.key ? null : selection)}>
        {activeKey === group.key ? 'Clear highlight' : 'Highlight'}
      </button>
    </div>
    {multiple ? <details className="galaxy-proof-exclusions">
      <summary>Show {group.reasons.length} individual exclusions</summary>
      <ol>{reasonList(group, activeKey, select)}</ol>
    </details> : <div className="galaxy-proof-single">
      <p>{group.reasons[0]!.text}</p>
    </div>}
  </li>
}

/** A public-clue lesson, not an answer-key reveal. */
export function GalaxyHintPanel({ id, board, hint, onApply, onDismiss, onShowTarget, onHighlight, activeKey, counted = false }: {
  id: string
  board: GalaxyBoard
  hint: GalaxyLogicHint
  onApply?: (() => void) | undefined
  onDismiss: () => void
  onShowTarget?: (() => void) | undefined
  onHighlight: (selection: GalaxyHintSelection | null) => void
  activeKey: string | null
  counted?: boolean
}) {
  const panel = useRef<HTMLElement>(null)
  const pendingHighlight = useRef(false)
  const panelScroll = useRef(0)
  const [boardView, setBoardView] = useState(false)
  const [needsBoardView, setNeedsBoardView] = useState(false)
  const presentation: GalaxyHintPresentation = useMemo(() => presentGalaxyLogicHint(board, hint), [board, hint])
  useEffect(() => {
    focusHintPanel(panel.current)
    pendingHighlight.current = false
  }, [hint])
  useEffect(() => {
    if (!activeKey) {
      pendingHighlight.current = false
      return
    }
    if (!pendingHighlight.current) return
    pendingHighlight.current = false
    const node = panel.current
    panelScroll.current = node?.scrollTop ?? panelScroll.current
    const visibility = revealGalaxyProofHighlights(node)
    if (node) node.scrollTop = panelScroll.current
    setNeedsBoardView(visibility === 'needs-board-view')
  }, [activeKey])
  useLayoutEffect(() => {
    const node = panel.current
    if (!node) return
    node.scrollTop = panelScroll.current
    if (boardView) revealGalaxyProofHighlights(node)
  }, [activeKey, boardView, needsBoardView])
  const select = (selection: GalaxyHintSelection | null) => {
    panelScroll.current = panel.current?.scrollTop ?? 0
    pendingHighlight.current = selection !== null
    setNeedsBoardView(false)
    if (!selection) setBoardView(false)
    onHighlight(selection)
  }
  const toggleBoardView = () => {
    panelScroll.current = panel.current?.scrollTop ?? 0
    setBoardView(current => !current)
  }
  const hasProof = presentation.groups.length > 0
  const boardToggle = (needsBoardView || boardView) && <button type="button"
    className="tool-button galaxy-hint-board-toggle" aria-pressed={boardView} aria-controls={`${id}-body`}
    aria-label={boardView ? 'Return to the proof' : 'View highlighted evidence on the board'}
    onClick={toggleBoardView}>{boardView ? 'Review proof' : 'View board'}</button>
  return <section className={`hint-panel galaxy-hint-panel galaxy-hint-${presentation.kind}${boardView ? ' galaxy-hint-board-view' : ''}`}
    ref={panel} tabIndex={-1} id={id} aria-labelledby={`${id}-title`} aria-describedby={`${id}-summary`}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); onDismiss() } }}>
    <div className="hint-heading">
      <div>
        <p className="eyebrow">{presentation.kind === 'action' ? 'Public-clue hint' : presentation.kind === 'conflict' ? 'Public-clue conflict' : 'Public-clue hint'}
          {presentation.location && onShowTarget && <> · <button type="button" className="hint-location" onClick={onShowTarget}
            aria-label={`Show hint target at ${presentation.location}`}>{presentation.location}</button></>}
        </p>
        <h2 id={`${id}-title`}>{presentation.title}</h2>
      </div>
      <div className="galaxy-hint-heading-actions">
        {boardToggle}
        <button type="button" className="tool-button galaxy-hint-dismiss" onClick={onDismiss} aria-label="Dismiss hint">X</button>
      </div>
    </div>
    <p className="sr-only" role="status">{boardView
      ? 'Board view open. The proof and hint count are preserved.'
      : needsBoardView ? 'The highlighted evidence needs more room. View board is available.' : ''}</p>
    <div className="galaxy-hint-body" id={`${id}-body`} inert={boardView} aria-hidden={boardView || undefined}>
      <p className="hint-key">{presentation.kind === 'conflict'
        ? 'Dashed red walls are the blocked cut. No single wall is blamed.'
        : presentation.kind === 'none' ? 'No board change is offered without a proof.'
          : 'Solid: target wall · Dashed: support · Rings: circles'}</p>
      <p className="galaxy-hint-summary" id={`${id}-summary`}>{presentation.summary}</p>
      {presentation.kind === 'action' && <p className="hint-effect">Public clues only. No solution asset is used.</p>}
      {onApply && presentation.action && <button type="button" className="tool-button apply-hint" onClick={onApply}>Apply move</button>}
      {hasProof && <details className="galaxy-proof-details">
        <summary>Review the proof ({presentation.groups.length} grouped steps, {presentation.reasonCount} deductions)</summary>
        <p className="galaxy-proof-intro">Only this conclusion&rsquo;s dependency chain is shown. Walls select the action, not ownership. Premises appear before the deductions that use them. Select any step to inspect its cells and circles.</p>
        <ol className="galaxy-proof-list">
          {presentation.groups.map((group, index) => <ProofGroup key={group.key} group={group} index={index}
            activeKey={activeKey} select={select} />)}
        </ol>
      </details>}
      <span className="hint-undo">{presentation.action
        ? counted ? 'One hint counted. Undo is available until solved.' : 'Undo is available until solved.'
        : 'No hint was counted. No move will be applied.'}</span>
    </div>
  </section>
}
