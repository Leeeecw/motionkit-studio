// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { Container, Sprite } from 'pixi.js'
import App from '../src/App'

let scene: Container
// WebGL isn't available in happy-dom. Keep stage selection and gesture handlers live.
vi.mock('pixi.js', async importOriginal => {
  const pixi = await importOriginal<typeof import('pixi.js')>()
  return {
    ...pixi,
    Texture: new Proxy(pixi.Texture, {
      get(target, prop, receiver) {
        if (prop === 'from') return () => pixi.Texture.from(document.createElement('canvas'))
        return Reflect.get(target, prop, receiver)
      },
    }),
    autoDetectRenderer: async () => ({
      canvas: document.createElement('canvas'), resize() {}, render(value: Container) { scene = value }, destroy() {},
    }),
  }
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
    for (const title of ['회전 도구','새 뼈 이름 입력','중심점 도구','화면 맞춤']) {
      expect(host.querySelector<HTMLButtonElement>(`button[title="${title}"]`)?.disabled,title).toBe(true)
    }
    await pointer(handle,'pointercancel',12)
    expect(x().value).toBe('5')
    await pointer(handle,'pointerdown',10)
    await pointer(handle,'pointerup',14)
    await click('변경 취소')
    await click('애니메이션')
    await click('다음 프레임')
    await click('뼈대 설정')
    await click('중심점 도구')
    expect(host.querySelector('.rig-handles .rotate')).toBeNull()
    expect(host.querySelector('[aria-label="중심 X"]')).toBeTruthy()
    await click('선택 도구')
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
    await click('새 뼈 이름 입력')
    expect(document.activeElement?.getAttribute('aria-label')).toBe('새 뼈 이름')
    await click('뼈 추가')
    const bind = () => host.querySelector<HTMLSelectElement>('select[aria-label="연결 뼈"]')!
    await click('슬롯 선택 · 머리')
    await click('연결 뼈 선택')
    expect(document.activeElement).toBe(bind())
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

it('uses animated drawOrder when scrubbing rig comparison frames and respects base order before keys', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const click = (title: string) => act(async () => {
    const button = host.querySelector<HTMLButtonElement>('button[title^="' + title + '"]')
    expect(button?.disabled, title).toBe(false)
    button!.click()
  })
  const frame = () => host.querySelector('.readout b')?.textContent
  const goto = async (target: number) => {
    while (+frame()! < target) await click('다음 프레임')
    while (+frame()! > target) await click('이전 프레임')
  }
  const orderOf = () => {
    const children = scene.children[2].children as Sprite[]
    const arm = children.find(s => Math.abs(s.anchor.x - 44 / 92) < 1e-4)!
    const body = children.find(s => Math.abs(s.anchor.x - 94 / 191) < 1e-4)!
    return children.indexOf(arm) > children.indexOf(body) ? 'front' : 'behind'
  }
  const scrub = (value: number) => act(async () => {
    const slider = host.querySelector<HTMLInputElement>('input[aria-label="비교 프레임"]')!
    expect(slider).toBeTruthy()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, String(value))
    slider.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const x = () => host.querySelector<HTMLInputElement>('input[aria-label="위치 X"]')!
  const change = (value: string) => act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(x(), value)
    x().dispatchEvent(new Event('input', { bubbles: true }))
    x().dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', key: 'Enter', bubbles: true }))
  })

  try {
    await act(async () => root.render(<App />))
    await goto(12)
    await click('그리기 순서')
    await click('오른팔 앞으로')
    await click('순서 기록')

    await goto(24)
    await click('그리기 순서')
    await click('기본 순서')
    await click('순서 기록')

    await click('뼈대 설정')
    await change('15')
    expect(host.querySelector('[aria-label="영향받는 동작"]')?.textContent).toContain('대기')

    await scrub(11)
    expect(orderOf()).toBe('behind')
    await scrub(12)
    expect(orderOf()).toBe('front')
    await scrub(23)
    expect(orderOf()).toBe('front')
    await scrub(24)
    expect(orderOf()).toBe('behind')

    await act(async () => {
      Array.from(host.querySelectorAll('button')).find(b => b.textContent === '기본 자세')!.click()
    })
    expect(orderOf()).toBe('behind')

    await click('변경 취소')
    await click('슬롯 선택 · 오른팔')
    await click('한 칸 앞으로')
    expect(host.querySelector('[aria-label="영향받는 동작"]')?.textContent).toContain('대기')
    await scrub(0)
    expect(orderOf()).toBe('front')
    await click('변경 전')
    expect(orderOf()).toBe('behind')
    await click('변경 후')
    expect(orderOf()).toBe('front')
    await click('변경 취소')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
