// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { ThemePicker } from './ThemePicker'
import { storeTheme } from '../lib/theme'

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

it('follows a theme stored elsewhere in this tab, as after a backup import', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.clear()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(<ThemePicker />))
  const pressed = () => [...container.querySelectorAll('button')]
    .find(button => button.getAttribute('aria-pressed') === 'true')!.textContent
  expect(pressed()).toBe('Auto')
  await act(async () => storeTheme('dark'))
  expect(pressed()).toBe('Dark')
  await act(async () => root.unmount())
  container.remove()
})
