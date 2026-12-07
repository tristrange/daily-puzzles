// @vitest-environment jsdom
import { act, useLayoutEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { PlayClockPausedContext, usePlayClock } from './usePlayClock'

async function mountClock() {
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
  const render = async (paused: boolean) => { await act(async () => { root.render(<Tree paused={paused} />) }) }
  const advance = (ms: number) => { now += ms }
  const cleanup = async () => {
    await act(async () => root.unmount())
    vi.restoreAllMocks(); vi.unstubAllGlobals()
  }
  return { render, current, advance, cleanup, setNow: (value: number) => { now = value } }
}

it('stops accumulating while the pause context is set and resumes cleanly after', async () => {
  const { render, current, advance, setNow, cleanup } = await mountClock()
  try {
    await render(false)
    setNow(1000)
    expect(current().settle().elapsedMs).toBe(1000)

    // Onboarding appears: the clock freezes at the settled value.
    await render(true)
    setNow(6000)
    expect(current().settle().elapsedMs).toBe(1000)
    setNow(12000)
    expect(current().settle().elapsedMs).toBe(1000)

    // Dismissed: the paused interval is not charged, and the active baseline
    // was re-armed at the moment of dismissal, so play charges from there.
    await render(false)
    expect(current().settle().elapsedMs).toBe(1000) // nothing charged yet, baseline already set
    advance(1000)
    expect(current().settle().elapsedMs).toBe(2000)
    advance(2000)
    expect(current().settle().elapsedMs).toBe(4000)
  } finally {
    await cleanup()
  }
})

it('re-arms the active baseline the moment the pause lifts, not at the next interval tick', async () => {
  const { render, current, advance, setNow, cleanup } = await mountClock()
  try {
    await render(false)
    setNow(1000)
    expect(current().settle().elapsedMs).toBe(1000)

    await render(true)
    advance(8000) // paused: 1000 → 9000 adds nothing
    expect(current().settle().elapsedMs).toBe(1000)

    // Resume at t=9000: the baseline is 9000 immediately, so a settle 600ms
    // later has already charged 600ms — before any interval tick could fire.
    await render(false)
    advance(600)
    expect(current().settle().elapsedMs).toBe(1600)
    advance(400)
    expect(current().settle().elapsedMs).toBe(2000)
  } finally {
    await cleanup()
  }
})

it('keeps the visibility rules across a pause: a blurred page charges nothing after resume until it refocuses', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let now = 0, focused = true
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')
  vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel')
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.spyOn(document, 'hasFocus').mockImplementation(() => focused)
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
  const render = async (paused: boolean) => { await act(async () => { root.render(<Tree paused={paused} />) }) }
  const dispatch = async (name: string) => { await act(async () => { window.dispatchEvent(new Event(name)) }) }
  try {
    await render(false)
    now = 1000
    expect(current().settle().elapsedMs).toBe(1000)
    // Desktop blur pauses the clock (non-iPhone handling preserved).
    focused = false
    await dispatch('blur')
    now = 5000
    expect(current().settle().elapsedMs).toBe(1000)
    // Pause lifts while still blurred: no charge, and no baseline shift that
    // would later bill the blurred gap.
    await render(true)
    await render(false)
    now = 6000
    expect(current().settle().elapsedMs).toBe(1000)
    // Refocus re-arms; from here the clock charges again.
    focused = true
    await dispatch('focus')
    now = 7000
    expect(current().settle().elapsedMs).toBe(2000)
  } finally {
    await act(async () => root.unmount())
    vi.restoreAllMocks(); vi.unstubAllGlobals()
  }
})
