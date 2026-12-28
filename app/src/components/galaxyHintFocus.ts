const VIEWPORT_GAP = 8

type Box = {
  top: number
  bottom: number
  left: number
  right: number
  width: number
  height: number
}

function highlightedBounds(scope: ParentNode): Box | null {
  const rects = [...scope.querySelectorAll<HTMLElement>(
    '[data-galaxy-hint-cell][data-hint="support"], .galaxy-centre.hint-centre',
  )].map(element => element.getBoundingClientRect()).filter(rect =>
    rect.bottom > rect.top && rect.right > rect.left)
  if (!rects.length) return null
  const top = Math.min(...rects.map(rect => rect.top))
  const bottom = Math.max(...rects.map(rect => rect.bottom))
  const left = Math.min(...rects.map(rect => rect.left))
  const right = Math.max(...rects.map(rect => rect.right))
  return { top, bottom, left, right, width: right - left, height: bottom - top }
}

/**
 * Reveal explicitly selected proof evidence without moving focus or scrolling
 * the lesson itself. A fixed bottom sheet gets the remaining space above it;
 * when that space cannot hold the evidence, the caller offers board view.
 */
export function revealGalaxyProofHighlights(panel: HTMLElement | null): 'visible' | 'needs-board-view' {
  if (!panel) return 'visible'
  const scope = panel.closest<HTMLElement>('.galaxies-game, .galaxy-preview') ?? panel.parentElement
  if (!scope) return 'visible'
  const bottomSheet = getComputedStyle(panel).position === 'fixed'
  const panelRect = panel.getBoundingClientRect()
  const readBounds = () => highlightedBounds(scope)
  let bounds = readBounds()
  if (!bounds) return 'visible'

  const headerBottom = document.querySelector<HTMLElement>('.site-header')?.getBoundingClientRect().bottom ?? 0
  const top = Math.max(VIEWPORT_GAP, headerBottom + VIEWPORT_GAP)
  const bottom = (bottomSheet ? Math.min(window.innerHeight, panelRect.top) : window.innerHeight) - VIEWPORT_GAP
  const availableHeight = bottom - top
  if (bottomSheet && bounds.height > availableHeight) return 'needs-board-view'

  const desiredTop = top + Math.max(0, (availableHeight - bounds.height) / 2)
  const delta = bounds.top - desiredTop
  if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: 'auto' })
  bounds = readBounds()
  if (!bounds || !bottomSheet) return 'visible'

  const fits = bounds.top >= top - 2 && bounds.bottom <= bottom + 2 &&
    bounds.left >= -2 && bounds.right <= window.innerWidth + 2
  return fits ? 'visible' : 'needs-board-view'
}
