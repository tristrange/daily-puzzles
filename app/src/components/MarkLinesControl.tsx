import { useId, useRef, useState } from 'react'

export interface MarkLineOption<T> {
  /** Stable identity for the option's key. */
  key: string
  /** What selecting the option hands back to the board. */
  value: T
  /** Short visible text, e.g. "Row 3 · 2/2". */
  text: string
  /** Full accessible name, matching the gutter clue button's label. */
  label: string
  /**
   * Optional CSS colour for a small swatch drawn before the text, giving a
   * visible correspondence to a coloured region on the board. Absent for
   * row/column options and for families whose lines carry no colour.
   */
  swatch?: string
}

interface MarkLinesControlProps<T> {
  options: MarkLineOption<T>[]
  onSelect: (value: T) => void
  /** Accessible name for the chooser group. */
  groupLabel: string
}

/**
 * The deliberate, full-size alternative to the compact gutter clue buttons.
 *
 * The gutter clues keep their small footprint so a line becoming met never
 * moves the board, which on a narrow phone leaves them well under the 44x44
 * CSS pixel target the specs ask for. This control carries the same action at
 * a compliant size: a stable toggle below the board opens a chooser listing
 * only the lines whose mark transition would actually change something, each
 * option at least 44x44 and non-overlapping. Selecting an option runs the
 * exact same transition as activating its clue — the board hands over the
 * same callback — and closes the chooser, so a choice is never a no-op and
 * never adds a stray history entry.
 *
 * The control lives inside the board's root element, so the root's history
 * key handler covers it: Ctrl/Command+Z undoes immediately while the toggle
 * or an option holds focus. The panel stays mounted with `hidden` so
 * `aria-controls` always resolves; the stylesheet re-asserts `display: none`
 * for `[hidden]` because the panel's flex display would otherwise override
 * the attribute.
 */
export function MarkLinesControl<T>({ options, onSelect, groupLabel }: MarkLinesControlProps<T>) {
  const [open, setOpen] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  /** One text node, so static markup and accessible names stay predictable. */
  const toggleLabel = `Mark completed lines${options.length > 0 ? ` (${options.length})` : ''}`

  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) toggleRef.current?.focus({ preventScroll: true })
  }

  return (
    <div
      className="mark-lines"
      onKeyDown={(event) => {
        // Escape closes from the toggle or from anywhere inside the chooser.
        if (event.key === 'Escape' && open) {
          event.preventDefault()
          close(true)
        }
      }}
    >
      <button
        ref={toggleRef}
        type="button"
        className="tool-button mark-lines-toggle"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        {toggleLabel}
      </button>
      <div
        id={panelId}
        role="group"
        aria-label={groupLabel}
        className="mark-lines-panel"
        hidden={!open}
      >
        {options.length === 0 ? (
          <p className="mark-lines-empty">No completed lines with cells left to mark.</p>
        ) : (
          options.map((option) => (
            <button
              key={option.key}
              type="button"
              className="tool-button mark-line-option"
              aria-label={option.label}
              onClick={() => {
                onSelect(option.value)
                close(true)
              }}
            >
              {option.swatch !== undefined && (
                <span
                  className="mark-line-swatch"
                  aria-hidden="true"
                  style={{ backgroundColor: option.swatch }}
                />
              )}
              {option.text}
            </button>
          ))
        )}
      </div>
    </div>
  )
}
