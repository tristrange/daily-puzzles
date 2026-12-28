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
}

// Native radios keep arrow navigation and one tab stop per picker.
export function ToolPicker<T extends string | number>({ className, label, tools, selected, disabled, onPick, name, children }: Props<T>) {
  const group = useId()
  const options = tools.map(value => <label key={value} className="tool-option" title={name(value)}>
    <input className="sr-only" type="radio" name={group} checked={selected === value}
      disabled={disabled} onChange={() => onPick(value)} aria-label={name(value)} />
    <span className="tool-face">{children(value)}</span>
  </label>)
  return <div className={`tool-picker ${className}`} role="radiogroup" aria-label={label}>
    {options}
  </div>
}
