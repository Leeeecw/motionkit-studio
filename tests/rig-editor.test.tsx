// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import App from '../src/App'

// WebGL isn't available in happy-dom. Keep stage selection and gesture handlers live.
vi.mock('pixi.js', async importOriginal => {
  const pixi = await importOriginal<typeof import('pixi.js')>()
  return { ...pixi, autoDetectRenderer: async () => ({
    canvas: document.createElement('canvas'), resize() {}, render() {}, destroy() {},
  }) }
})

it('separates setup from playback, compares changes, cancels, commits and undoes', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const click = (title: string) => act(async () => {
    const button = host.querySelector<HTMLButtonElement>('button[title^="' + title + '"]')
    expect(button?.disabled, title).toBe(false)
    button!.click()
  })
  const x = () => host.querySelector<HTMLInputElement>('input[aria-label="위치 X"]')!
  const change = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(x(), value)
    x().dispatchEvent(new Event('input',{ bubbles: true }))
    x().dispatchEvent(new KeyboardEvent('keydown',{ code:'Enter', key:'Enter', bubbles: true }))
  })
  try {
    await act(async () => root.render(<App />))
    const pointer = (target: string, type: string, x: number) => act(async () => {
      host.querySelector(target)!.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerId: 1, clientX: x, clientY: 10,
      }))
    })
    await click('파츠 이동')
    expect(host.querySelector('.art-tip')?.textContent).toContain('기본 자세')
    await pointer('.art-overlay','pointerdown',10)
    await pointer('.art-overlay','pointerup',11)
    await click('변경 취소')
    expect(x().value).toBe('5')
    const handle = '.rig-handles circle:last-child'
    await pointer(handle,'pointerdown',10)
    await pointer(handle,'pointermove',12)
    expect(x().value).not.toBe('5')
    await pointer(handle,'pointercancel',12)
    expect(x().value).toBe('5')
    await pointer(handle,'pointerdown',10)
    await pointer(handle,'pointerup',14)
    await click('변경 취소')
    await click('애니메이션')
    await click('다음 프레임')
    await click('뼈대 설정')
    expect(x().value).toBe('5')
    await change('15')
    expect(host.querySelector('[aria-label="영향받는 동작"]')?.textContent).toContain('기본 공격')
    await click('변경 전')
    expect(x().value).toBe('5')
    await click('변경 후')
    expect(x().value).toBe('15')
    await click('변경 취소')
    expect(x().value).toBe('5')
    await change('18')
    await click('변경 적용')
    expect(x().value).toBe('18')
    await click('실행 취소')
    expect(x().value).toBe('5')
    await click('뼈 잠금')
    expect(x().disabled).toBe(true)
    await click('애니메이션')
    expect(host.querySelector('.readout b')?.textContent).toBe('1')
    expect(host.querySelector<HTMLButtonElement>('[title="파츠 이동"]')?.disabled).toBe(true)
    await click('뼈대 설정')
    await click('뼈 추가')
    const bind = () => host.querySelector<HTMLSelectElement>('select[aria-label="연결 뼈"]')!
    await click('슬롯 선택 · 머리')
    const id = bind().options[bind().length-1].value
    await act(async () => {
      bind().value = id
      bind().dispatchEvent(new Event('change',{ bubbles: true }))
    })
    await click('변경 적용')
    expect(bind().value).toBe(id)
    await click('실행 취소')
    expect(bind().value).toBe('head')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
