// @vitest-environment jsdom
import { act, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { PlayClockPausedContext, usePlayClock } from './usePlayClock'

it('stops accumulating while the pause context is set and resumes cleanly after', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const container = document.createElement('div'), root = createRoot(container), save = vi.fn()
  let clock: ReturnType<typeof usePlayClock> | undefined
  function Consumer() {
    const value = usePlayClock({ elapsedMs: 0 }, save)
    useLayoutEffect(() => { clock = value })
    return null
  }
  function Tree({ paused }: { readonly paused: boolean }) {
    return <PlayClockPausedContext.Provider value={paused}><Consumer /></PlayClockPausedContext.Provider>
  }
  const current = () => { if (!clock) throw Error('Clock not mounted'); return clock }
  try {
    await act(async () => { root.render(<Tree paused={false} />) })
    now = 1000
    expect(current().settle().elapsedMs).toBe(1000)

    // Onboarding appears: the clock freezes at the settled value.
    await act(async () => { root.render(<Tree paused={true} />) })
    now = 6000
    expect(current().settle().elapsedMs).toBe(1000)
    now = 12000
    expect(current().settle().elapsedMs).toBe(1000)

    // Dismissed: the paused interval is not charged, and play resumes from here.
    await act(async () => { root.render(<Tree paused={false} />) })
    now = 13000
    expect(current().settle().elapsedMs).toBe(1000) // first active tick only re-arms the baseline
    now = 15000
    expect(current().settle().elapsedMs).toBe(3000)
  } finally {
    await act(async () => root.unmount())
    vi.restoreAllMocks(); vi.unstubAllGlobals()
  }
})
