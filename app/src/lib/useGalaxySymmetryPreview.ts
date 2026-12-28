import { useState } from 'react'

/**
 * Shared symmetric-area preview interaction for the Galaxies board, used by
 * both the daily stage and the practice preview so the two never drift.
 *
 * Separate concerns live here:
 *
 * - `selected` is the functional selection: wall mirroring and ownership
 *   notes follow it. Board edits and outside clicks never clear it, so
 *   assigning notes to one circle across several cell taps keeps working;
 *   it is withdrawn only by activating the still-pinned circle again (or the
 *   practice Hint button).
 * - `pinned` is the visual pin for the symmetry guide. Circle activation
 *   pins the guide to the newly selected circle (or releases it when the
 *   same circle is activated again); any pointer click outside the circles
 *   — board background, mode picker, controls, whitespace — releases the
 *   pin via dismissPinOnClick on the game container, while the functional
 *   selection survives. Activating the still-selected circle after such a
 *   dismissal re-pins the guide in one click.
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

  /**
   * Circle activation: select and pin, re-pin a still-selected circle whose
   * pin an outside click dismissed, or toggle selection and pin off when the
   * circle is still pinned. Basing the toggle on the pin (not the selection)
   * is what makes one click re-pin after an outside dismissal while a
   * still-pinned circle keeps the existing deselection behavior.
   */
  const toggleCentre = (index: number) => {
    setCentre(current => {
      const next = current.pinned === index ? null : index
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

  /**
   * Dismiss the visual pin when a pointer click lands outside any circle.
   * Wire to the game container's onClick so clicks on the board background,
   * mode picker, controls or whitespace release the pin ("something else was
   * clicked"), while circle clicks are left to toggleCentre and
   * keyboard-originated clicks (detail 0) keep their existing semantics.
   * The functional selection is never touched, and the handler never
   * prevents default or stops propagation, so button and drag behavior is
   * unchanged.
   */
  const dismissPinOnClick = (event: { target: EventTarget | null; detail: number }) => {
    if (event.detail === 0) return
    const target = event.target
    if (target instanceof Element && target.closest('.galaxy-centre')) return
    clearPin()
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
    dismissPinOnClick,
    hoverCentre,
    unhoverCentre,
    focusCentre,
    blurCentre,
  }
}
