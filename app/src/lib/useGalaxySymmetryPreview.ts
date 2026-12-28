import { useState } from 'react'

/**
 * Shared symmetric-area preview interaction for the Galaxies board, used by
 * both the daily stage and the practice preview so the two never drift.
 *
 * Separate concerns live here:
 *
 * - `selected` is the functional selection: wall mirroring and ownership
 *   notes follow it. Only circle activation toggles it, and board edits
 *   never clear it, so assigning notes to one circle across several cell
 *   taps keeps working.
 * - `pinned` is the visual pin for the symmetry guide. Circle activation
 *   pins the guide to the newly selected circle (or releases it when the
 *   same circle is activated again); activating a cell or edge outside the
 *   circles releases the pin while the functional selection survives.
 * - `hovered` and `focused` are transient previews: a resting mouse pointer
 *   or keyboard focus previews that circle's guide, and leaving or blurring
 *   clears it immediately. Touch pointerenter is ignored, and pointer-induced
 *   focus (mouse click, touch tap) never previews — it does not match
 *   :focus-visible — so a tap never leaves a sticky synthetic hover behind;
 *   touch toggles the pin only.
 *
 * The guide on screen follows `hovered ?? focused ?? pinned`: previewing
 * another circle while pinned shows that circle without overwriting the
 * pin, and the pinned guide resumes when the pointer leaves or focus moves
 * away. The guide itself is pure public geometry (galaxySymmetryBounds),
 * never solution data.
 */
export function useGalaxySymmetryPreview() {
  const [centre, setCentre] = useState<{ selected: number | null; pinned: number | null }>({
    selected: null,
    pinned: null,
  })
  const [hovered, setHovered] = useState<number | null>(null)
  const [focused, setFocused] = useState<number | null>(null)

  /** Circle activation (click, tap, Enter/Space): toggle the selection; the pin follows it. */
  const toggleCentre = (index: number) => {
    setCentre(current => {
      const next = current.selected === index ? null : index
      return { selected: next, pinned: next }
    })
  }

  /** Cell or edge activation outside the circles: release the pin, keep the selection. */
  const clearPin = () => {
    setCentre(current => (current.pinned === null ? current : { ...current, pinned: null }))
  }

  /** Withdraw selection and pin together (the practice Hint button does this). */
  const clearSelection = () => {
    setCentre(current =>
      current.selected === null && current.pinned === null
        ? current
        : { selected: null, pinned: null },
    )
  }

  /** Pointer resting on a circle: transient preview. Non-mouse pointers never hover. */
  const hoverCentre = (index: number, pointerType: string) => {
    if (pointerType === 'mouse') setHovered(index)
  }

  const unhoverCentre = (index: number) => {
    setHovered(current => (current === index ? null : current))
  }

  /**
   * Keyboard focus previews like a resting pointer. Pointer-induced focus
   * (mouse click, touch tap) does not match :focus-visible, so it never
   * leaves a sticky synthetic hover behind.
   */
  const focusCentre = (index: number, target: Element) => {
    if (target.matches(':focus-visible')) setFocused(index)
  }

  const blurCentre = (index: number) => {
    setFocused(current => (current === index ? null : current))
  }

  /** The circle whose symmetry guide is on screen: previews win over the pin. */
  const guideCentre = hovered ?? focused ?? centre.pinned

  return {
    selected: centre.selected,
    guideCentre,
    toggleCentre,
    clearPin,
    clearSelection,
    hoverCentre,
    unhoverCentre,
    focusCentre,
    blurCentre,
  }
}
