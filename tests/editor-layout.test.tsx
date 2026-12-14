// @vitest-environment happy-dom
import { act, useState } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToolButton } from '../src/ui/ToolButton'

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

async function renderButton(element: ReactNode) {
  await act(async () => root.render(element))
  return host.querySelector('button')!
}

it('names an icon-only tool button', async () => {
  const button = await renderButton(<ToolButton label="격자"><svg aria-hidden="true" /></ToolButton>)
  expect(button.getAttribute('aria-label')).toBe('격자')
})

it('exposes both pressed and unpressed toggle states', async () => {
  const button = await renderButton(<ToolButton label="격자" aria-pressed={false} />)
  expect(button.getAttribute('aria-pressed')).toBe('false')
  await renderButton(<ToolButton label="격자" aria-pressed />)
  expect(button.getAttribute('aria-pressed')).toBe('true')
})

it('disables the native button and blocks its action', async () => {
  const onClick = vi.fn()
  const button = await renderButton(<ToolButton label="격자" disabled onClick={onClick} />)
  expect(button.disabled).toBe(true)
  await act(async () => button.click())
  expect(onClick).not.toHaveBeenCalled()
})

it.each([
  { key: 'Enter', phase: 'keydown' },
  { key: ' ', phase: 'keyup' },
])('supports native keyboard activation on $phase for "$key"', async ({ key, phase }) => {
  function Toggle() {
    const [pressed, setPressed] = useState(false)
    return <ToolButton label="격자" aria-pressed={pressed} onClick={() => setPressed(value => !value)} />
  }

  const button = await renderButton(<Toggle />)
  button.focus()
  expect(document.activeElement).toBe(button)
  expect(button.tabIndex).toBe(0)
  await act(async () => {
    expect(button.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))).toBe(true)
    // Happy DOM does not emit the click that a browser dispatches for these keys on a button.
    if (phase === 'keydown') button.click()
    expect(button.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true, cancelable: true }))).toBe(true)
    if (phase === 'keyup') button.click()
  })
  expect(button.getAttribute('aria-pressed')).toBe('true')
})

it('uses the native button type by default and accepts an explicit form type', async () => {
  const button = await renderButton(<ToolButton label="격자" />)
  expect(button.type).toBe('button')
  await renderButton(<ToolButton label="적용" type="submit" />)
  expect(button.type).toBe('submit')
})
