// @vitest-environment happy-dom
import { act, useState } from 'react'
import type { ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ToolButton } from '../src/ui/ToolButton'
import App from '../src/App'
import { createCanvas, loadImage } from '@napi-rs/canvas'

vi.mock('pixi.js', async importOriginal => ({
  ...await importOriginal<typeof import('pixi.js')>(),
  autoDetectRenderer: async () => ({
    canvas: document.createElement('canvas'), resize() {}, render() {}, destroy() {},
  }),
}))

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

const button = (title: string) => host.querySelector<HTMLButtonElement>(`button[title^="${title}"]`)!

it('reveals matching bones with ancestors and restores folds without undo entries', async () => {
  await act(async () => root.render(<App />))
  const click = (title: string) => act(async () => button(title).click())
  await click('뼈대 목록')
  await click('몸통 접기')
  expect(button('뼈 선택 · 머리')).toBeNull()
  const search = host.querySelector<HTMLInputElement>('[aria-label="뼈대 검색"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '왼쪽 귀')
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(button('뼈 선택 · 몸통')).toBeTruthy()
  expect(button('뼈 선택 · 머리')).toBeTruthy()
  expect(button('뼈 선택 · 오른쪽 귀')).toBeNull()
  await click('뼈 선택 · 왼쪽 귀')
  await click('검색 지우기')
  expect(button('뼈 선택 · 머리')).toBeNull()
  await click('파츠 목록')
  expect(host.querySelector('.parts .list [aria-pressed="true"]')?.textContent).toContain('왼쪽 귀')
  expect(button('실행 취소').disabled).toBe(true)
})

it.each([
  ['track name', '[data-track="body.r"] > button'],
  ['transform key', '[data-track="body.r"] button[data-frame="30"]'],
])('keeps the selected part when clicking its shared bone’s %s', async (_, target) => {
  await act(async () => root.render(<App />))
  const click = (title: string) => act(async () => button(title).click())
  await click('파츠 선택 · 오른팔')
  await click('선택 항목 설정')
  const bind = host.querySelector<HTMLSelectElement>('select[aria-label="연결 뼈"]')!
  expect(bind.value).toBe('armB')
  await act(async () => {
    bind.value = 'body'
    bind.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await click('변경 적용')
  await click('애니메이션')
  function expectPart(bone: string, part: string) {
    expect(host.querySelector<HTMLSelectElement>('[aria-label="애니메이션 뼈"]')!.value).toBe(bone)
    const rows = host.querySelectorAll('.parts .list [aria-pressed="true"]')
    expect(Array.from(rows, row => row.textContent)).toEqual([part])
    expect(host.querySelector('.part-actions strong')?.textContent).toBe(part)
  }
  // In project order part_armB precedes part_body, the reverse of the visible list.
  await click('파츠 선택 · 몸통')
  expectPart('body', '몸통')
  await act(async () => host.querySelector<HTMLButtonElement>(target)!.click())
  expectPart('body', '몸통')
  await click('파츠 선택 · 오른팔')
  expectPart('body', '오른팔')
  await act(async () => host.querySelector<HTMLButtonElement>('[data-track="head.r"] > button')!.click())
  expectPart('head', '머리')
  await click('오른팔 · 회전 · 0프레임')
  expect(host.querySelector('.parts .list [aria-pressed="true"]')).toBeNull()
  expect(button('파츠 그림 교체').disabled).toBe(true)
})

it('offers ordinary Save in File and directly in the header', async () => {
  await act(async () => root.render(<App />))
  const save = host.querySelector<HTMLButtonElement>('nav[aria-label="프로젝트"] button[aria-label="저장"]')
  expect(save?.disabled).toBe(false)
  expect(button('저장 (').closest('details')).toBeNull()
})

it('drops timeline selection when pasting a PNG selects a new bone', async () => {
  await act(async () => root.render(<App />))
  await act(async () => button('머리 · 회전 · 0프레임').click())
  expect(button('곡선 편집').disabled).toBe(false)
  let ready!: () => void
  const decoded = new Promise<void>(resolve => { ready = resolve })
  vi.stubGlobal('createImageBitmap', async (file: File) => {
    const img = await loadImage(Buffer.from(await file.arrayBuffer()))
    return { width: img.width, height: img.height, close: ready }
  })
  const png = createCanvas(20,20).toBuffer('image/png')
  const image = new File([new Uint8Array(png)], '추가.png', { type: 'image/png' })
  await act(async () => {
    const event = new Event('paste')
    Object.defineProperty(event, 'clipboardData', { value: { files: [image] } })
    window.dispatchEvent(event)
    await decoded
  })
  expect(host.querySelector('.parts .list [aria-pressed="true"]')?.textContent).toContain('추가')
  expect(button('선택 키 삭제').disabled).toBe(true)
  expect(button('곡선 편집').disabled).toBe(true)
})

it('allows Escape after choosing a tool while leaving summary activation native', async () => {
  await act(async () => root.render(<App />))
  const menu = host.querySelector<HTMLDetailsElement>('details.part-actions')!
  menu.open = true
  await act(async () => button('올가미').click())
  expect(host.querySelector('.art-overlay.lasso')).toBeTruthy()
  const summary = menu.querySelector('summary')!
  expect(document.activeElement === summary).toBe(true)
  for (const code of ['Space', 'Enter', 'Escape']) {
    const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true })
    await act(async () => { summary.dispatchEvent(event) })
    if (code !== 'Escape') expect(event.defaultPrevented).toBe(false)
  }
  expect(host.querySelector('.art-overlay.lasso')).toBeNull()
})

it('allows Ctrl+Z after Undo returns focus to the Edit menu', async () => {
  await act(async () => root.render(<App />))
  await act(async () => button('동작 추가').click())
  await act(async () => button('동작 추가').click())
  const menu = button('Ctrl+Z').closest('details')!
  menu.open = true
  await act(async () => button('Ctrl+Z').click())
  expect(document.activeElement === menu.querySelector('summary')).toBe(true)
  expect(button('실행 취소').disabled).toBe(false)
  await act(async () => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true, bubbles: true }))
  })
  expect(button('실행 취소').disabled).toBe(true)
})

async function compareRig() {
  await act(async () => root.render(<App />))
  await act(async () => button('뼈대 설정').click())
  const input = host.querySelector<HTMLInputElement>('[aria-label="위치 X"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '25')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expect(button('변경 취소')).toBeTruthy()
}

it('reports the comparison clip duration until cancel', async () => {
  await compareRig()
  const footer = host.querySelector('.status-bar')!
  await act(async () => button('기본 공격').click())
  expect(footer.textContent).toContain('0.87 s')
  await act(async () => button('변경 취소').click())
  expect(footer.textContent).toContain('2.00 s')
})

it('consumes Escape inside Help before it can cancel a comparison', async () => {
  await compareRig()
  const help = host.querySelector<HTMLDetailsElement>('details.shortcuts')!
  await act(async () => {
    help.open = true
    help.querySelector('button')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }))
  })
  expect(help.open).toBe(false)
  expect(button('변경 취소')).toBeTruthy()
  expect(document.activeElement === help.querySelector('summary')).toBe(true)
})

it('locks mode and history through a rig handle drag until cancel or release', async () => {
  await act(async () => root.render(<App />))
  const click = (title: string) => act(async () => button(title).click())
  await click('뼈대 설정')
  await click('슬롯 잠금')
  await click('슬롯 잠금 해제')
  await click('실행 취소')
  const handle = host.querySelector('.rig-handles circle:last-child')!
  const pointer = (type: string, clientX: number) => act(async () => {
    handle.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX, clientY: 10 }))
  })
  const controls = ['애니메이션', '실행 취소', '다시 실행']
  const disabled = () => controls.map(title => button(title).disabled)
  expect(disabled()).toEqual([false, false, false])
  await pointer('pointerdown', 10)
  await pointer('pointermove', 12)
  expect(disabled()).toEqual([true, true, true])
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyZ', ctrlKey: true }))
  })
  expect(button('슬롯 잠금 해제')).toBeTruthy()
  await pointer('pointercancel', 12)
  expect(disabled()).toEqual([false, false, false])
  await pointer('pointerdown', 10)
  await pointer('pointermove', 12)
  await pointer('pointerup', 10)
  expect(disabled()).toEqual([false, false, false])
})

it('cancels a live rig handle preview on window blur before pointer release', async () => {
  await act(async () => root.render(<App />))
  await act(async () => button('뼈대 설정').click())
  const handle = host.querySelector('.rig-handles circle:last-child')!
  const settings = host.querySelector('.rig-settings')!
  const initialX = handle.getAttribute('cx')
  const pointer = (type: string, clientX: number) => act(async () => {
    handle.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX, clientY: 10 }))
  })
  await pointer('pointerdown', 10)
  await pointer('pointermove', 12)
  expect(handle.getAttribute('cx')).not.toBe(initialX)
  expect(settings.hasAttribute('inert')).toBe(true)
  expect(button('애니메이션').disabled).toBe(true)
  await act(async () => window.dispatchEvent(new Event('blur')))
  expect(button('애니메이션').disabled).toBe(false)
  expect(settings.hasAttribute('inert')).toBe(false)
  expect(handle.getAttribute('cx')).toBe(initialX)
  await pointer('pointerup', 12)
  expect(button('변경 취소')).toBeNull()
  expect(handle.getAttribute('cx')).toBe(initialX)
})

it('keeps one mode switch and save action across animation, setup and comparison', async () => {
  await act(async () => root.render(<App />))
  expect(host.querySelectorAll('button[title="뼈대 설정"]')).toHaveLength(1)
  expect(host.querySelector('header')?.contains(button('뼈대 설정'))).toBe(true)
  await act(async () => button('뼈대 설정').click())
  expect(button('애니메이션').getAttribute('aria-pressed')).toBe('false')
  expect(button('저장 (').disabled).toBe(false)
  const input = host.querySelector<HTMLInputElement>('[aria-label="위치 X"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '25')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expect(host.querySelector('footer')?.textContent).toContain('변경 비교')
  expect(button('애니메이션').disabled).toBe(true)
  expect(button('저장 (').disabled).toBe(true)
  expect(button('내보내기 ·').disabled).toBe(true)
  await act(async () => button('변경 취소').click())
  await act(async () => button('애니메이션').click())
  expect(button('애니메이션').getAttribute('aria-pressed')).toBe('true')
})

it('counts transform and order keys separately from events and updates on undo', async () => {
  await act(async () => root.render(<App />))
  const status = () => host.querySelector('footer')?.textContent
  expect(status()).toContain('파츠 10개')
  expect(status()).toContain('뼈대 12개')
  expect(status()).toContain('30 FPS')
  expect(status()).toContain('키프레임 69개')
  expect(status()).toContain('이벤트 1개')
  await act(async () => button('그리기 순서 추가').click())
  await act(async () => button('순서 기록').click())
  expect(status()).toContain('키프레임 70개')
  expect(status()).toContain('미저장')
  await act(async () => button('실행 취소').click())
  expect(status()).toContain('키프레임 69개')
})

it('reserves Space on a focused button for native activation', async () => {
  await act(async () => root.render(<App />))
  const save = button('저장 (')
  save.focus()
  const event = new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true })
  await act(async () => { save.dispatchEvent(event) })
  expect(event.defaultPrevented).toBe(false)
})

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
