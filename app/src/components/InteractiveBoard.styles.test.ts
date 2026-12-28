/**
 * Static pins for the marks board's region-outline styles in App.css.
 *
 * The outline lines and the transient cell states share one box-shadow list on
 * `.board.playable .cell`. These assertions pin that structure so a future edit
 * cannot let a state rule override the lines (or vice versa) silently; the
 * browser suite (e2e/region-outlines.spec.ts) re-checks the computed cascade in
 * a real engine. Runs in the default node environment so App.css can be read
 * through import.meta.url, like lib/customization.test.ts reads index.css.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** The CSS block that starts at `marker`, brace-matched so nested rules stay inside. */
function cssBlock(css: string, marker: string): string {
  const start = css.indexOf(marker)
  if (start < 0) throw new Error(`App.css no longer contains ${marker}`)
  const open = css.indexOf('{', start)
  let depth = 0
  for (let index = open; index < css.length; index++) {
    if (css[index] === '{') depth += 1
    else if (css[index] === '}') {
      depth -= 1
      if (depth === 0) return css.slice(start, index + 1)
    }
  }
  throw new Error(`unclosed block at ${marker}`)
}

const css = readFileSync(new URL('../App.css', import.meta.url), 'utf8')
// Anchored to a line start: the solved-wave rule near the top of the file also
// contains `.board.playable .cell` mid-selector.
const cell = cssBlock(css, '\n.board.playable .cell {')

describe('region outline styles compose with the cell states', () => {
  it('composes one shadow list with the state ring first and the edge layers after', () => {
    // Exactly one box-shadow declaration in the whole cell block: the composed
    // list. A state rule setting box-shadow directly would add a second one and
    // override the composition.
    expect(cell.match(/box-shadow:/g) ?? []).toHaveLength(1)
    expect(cell).toContain(
      'box-shadow: var(--cell-ring), var(--edge-top), var(--edge-right), var(--edge-bottom), var(--edge-left);',
    )
    for (const layer of ['--edge-top', '--edge-right', '--edge-bottom', '--edge-left', '--cell-ring']) {
      expect(cell).toContain(`${layer}: 0 0 0 0 transparent;`)
    }
  })

  it('routes the selected and hint-target states through the ring variable, not box-shadow', () => {
    expect(cell).toContain("&[data-selected='true'] { --cell-ring: inset 0 0 0 3px var(--accent); }")
    expect(cell).toContain('--cell-ring: inset 0 0 0 3px var(--bg);')
    expect(cell).toContain('outline-color: var(--hint);')
    // The pre-composition pattern must not come back.
    expect(cell).not.toContain("[data-selected='true'] { box-shadow:")
  })

  it('keeps conflict, hint-support and focus on outline, a property the shadow list cannot override', () => {
    expect(cell).toContain('outline-color: var(--danger);')
    expect(cell).toContain("&[data-hint='support'] { outline: 1px dashed")
    expect(cell).toContain('&:focus-visible { outline: 3px solid var(--accent); outline-offset: 0; }')
  })

  it('gates each edge line on the root attribute and touches only its own edge variable', () => {
    const sides = [
      ['top', '--edge-top: inset 0 2px 0 var(--region-edge-ink);'],
      ['right', '--edge-right: inset -2px 0 0 var(--region-edge-ink);'],
      ['bottom', '--edge-bottom: inset 0 -2px 0 var(--region-edge-ink);'],
      ['left', '--edge-left: inset 2px 0 0 var(--region-edge-ink);'],
    ] as const
    for (const [side, declaration] of sides) {
      const rule = cssBlock(css, `:root[data-region-outlines='true'] .board.playable .cell.region-edge-${side} {`)
      expect(rule).toContain(declaration)
      expect(rule).not.toContain('box-shadow')
      expect(rule).not.toContain('--cell-ring')
    }
  })
})
