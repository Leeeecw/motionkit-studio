import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, vi } from 'vitest'
import App from '../src/App'
import { sample } from '../src/animation/pose'
import type { WriteRequest } from '../src/project/storage'

export async function mountEditor() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => root.render(<App />))
  const input = host.querySelector<HTMLInputElement>('[aria-label="프로젝트 이름"]')!
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  const rename = (n: number) => act(async () => {
    set.call(input, '작업 ' + n)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const save = (shiftKey = false) => act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', ctrlKey: true, shiftKey }))
  })
  const field = (channel = 'r') => host.querySelector<HTMLInputElement>(`input[data-channel="${channel}"]`)!
  const type = (value: string, channel = 'r') => act(async () => {
    const el = field(channel)
    el.focus()
    set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const press = (code: string, options: KeyboardEventInit = {}) => act(async () => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true, cancelable: true, code, key: code, ctrlKey: code === 'KeyS', ...options,
    }))
  })
  const click = (title: string) => act(async () => {
    const button = host.querySelector<HTMLButtonElement>(`button[title^="${title}"]`)!
    expect(button.disabled, title).toBe(false)
    button.click()
  })
  async function dispose() {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
  return { host, name: () => input.value, rename, save, dispose, field, type, press, click }
}

export async function selectArmAt12(host: HTMLElement) {
  await act(async () => {
    const bone = host.querySelector<HTMLSelectElement>('[aria-label="애니메이션 뼈"]')!
    bone.value = 'armB'
    bone.dispatchEvent(new Event('change', { bubbles: true }))
    const lane = host.querySelector<HTMLDivElement>('.ruler .lane')!
    const end = Number(host.querySelector('.readout')?.textContent?.match(/\/\s*(\d+)/)?.[1])
    lane.getBoundingClientRect = () => ({ left: 0, width: end } as DOMRect)
    for (const event of ['pointerdown', 'pointerup']) {
      lane.dispatchEvent(new PointerEvent(event, { bubbles: true, pointerId: 1, clientX: 12 }))
    }
  })
  expect(host.querySelector('.readout b')?.textContent).toBe('12')
}

export function idlePose({ project }: WriteRequest) {
  const clipId = project.clips.find(clip => clip.name === '대기')!.id
  return sample(project, clipId, 12)
}
