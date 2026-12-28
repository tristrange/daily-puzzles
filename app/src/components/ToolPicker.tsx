import { useId, type ReactNode } from 'react'

type Props<T extends string | number> = {
  className: string
  label: string
  tools: readonly T[]
  selected: T
  disabled: boolean
  onPick: (value: T) => void
  name: (value: T) => string
  children: (value: T) => ReactNode
  /**
   * Optional control rendered as the final cell of the same visual grid,
   * outside the radiogroup. When set, the radio options move into a
   * .tool-picker-options wrapper that carries the radiogroup role, and the
   * adjacent control becomes a sibling grid cell — it keeps its own (e.g.
   * `aria-pressed` toggle) meaning rather than joining the single-select
   * semantics. The wrapper's layout is the consuming picker's responsibility
   * (Tracks styles it as a subgrid so the role sits on a real box that no
   * browser's accessibility tree drops; see App.css). When absent the DOM is
   * exactly what it always was.
   */
  adjacent?: ReactNode
}

// Native radios keep arrow navigation and one tab stop per picker.
export function ToolPicker<T extends string | number>({ className, label, tools, selected, disabled, onPick, name, children, adjacent }: Props<T>) {
  const group = useId()
  const options = tools.map(value => <label key={value} className="tool-option" title={name(value)}>
    <input className="sr-only" type="radio" name={group} checked={selected === value}
      disabled={disabled} onChange={() => onPick(value)} aria-label={name(value)} />
    <span className="tool-face">{children(value)}</span>
  </label>)
  if (adjacent === undefined) {
    return <div className={`tool-picker ${className}`} role="radiogroup" aria-label={label}>
      {options}
    </div>
  }
  return <div className={`tool-picker ${className}`}>
    <div role="radiogroup" aria-label={label} className="tool-picker-options">{options}</div>
    {adjacent}
  </div>
}
