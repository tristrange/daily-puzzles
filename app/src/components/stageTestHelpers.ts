import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { CheckResult, GameplayToolbar } from './GameplayToolbar'

// The hook harness inspects JSX directly. Expand the stateless toolbar and
// check-result components so tests exercise the same callbacks and messages
// as the rendered UI.
export function children(node: ReactNode): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(node)) return node.flatMap(children)
  if (!isValidElement<Record<string, unknown>>(node)) return []
  if (node.type === GameplayToolbar) return children(GameplayToolbar(node.props as Parameters<typeof GameplayToolbar>[0]))
  if (node.type === CheckResult) return children(CheckResult(node.props as Parameters<typeof CheckResult>[0]))
  return [node, ...children(node.props['children'] as ReactNode)]
}

export function matchesButton(element: ReactElement<Record<string, unknown>>, name: string) {
  return element.type === 'button' && (element.props['children'] === name ||
    element.props['aria-label'] === `${name} last move`)
}
