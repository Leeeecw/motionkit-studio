// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { expect, it, vi } from 'vitest'
import App from '../src/App'
import type { StageProps } from '../src/stage/Stage'
import { ArtOverlay } from '../src/art/ArtPanel'

vi.mock('../src/stage/Stage', () => ({
  Stage: ({ art, pose }: StageProps) => art && <ArtOverlay art={art} pose={pose} x={10} y={10} scale={1} />
}))

it('pastes art, splits on release, paints one undo step per drag, and resets history on new', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  let decoded!: () => void
  const imageReady = new Promise<void>(resolve => { decoded = resolve })
  vi.stubGlobal('createImageBitmap', async (file: File) => {
    const img = await loadImage(Buffer.from(await file.arrayBuffer()))
    return { width: img.width, height: img.height, close: decoded }
  })
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  const click = (title: string) => act(async () => {
    const button = host.querySelector<HTMLButtonElement>('button[title^="' + title + '"]')
    expect(button?.disabled).toBe(false)
    button!.click()
  })
  const rows = () => host.querySelectorAll('.parts .list button').length
  const pointer = (type: string, x: number, y: number) => act(async () => {
    host.querySelector('.art-overlay')!.dispatchEvent(
      new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: x, clientY: y }))
  })
  try {
    await act(async () => root.render(<App />))
    await click('새 프로젝트')
    expect(host.querySelector('.parts .list')?.textContent).toContain('그림이 없습니다')
    const name = '원본' + ' 긴 이름'.repeat(12)
    const context = createCanvas(20,20).getContext('2d')
    context.fillRect(0,0,20,20)
    const image = new File([new Uint8Array(context.canvas.toBuffer('image/png'))], name + '.png', { type: 'image/png' })
    await act(async () => {
      const event = new Event('paste')
      Object.defineProperty(event, 'clipboardData', { value: {files: [image]} })
      window.dispatchEvent(event)
      await imageReady
    })
    expect(rows()).toBe(1)
    expect(host.querySelector('.parts .list')?.textContent).toContain('원본')
    expect(host.querySelector('.parts .list button')?.getAttribute('title')).toContain(name)
    await click('올가미')
    await pointer('pointerdown',0,0)
    await pointer('pointermove',10,0)
    await pointer('pointermove',10,20)
    expect(rows()).toBe(1)
    await pointer('pointerup',0,20)
    expect(rows()).toBe(2)
    await pointer('pointerdown',1,2)
    await pointer('pointermove',12,2)
    await pointer('pointercancel',12,2)
    await pointer('pointerup',13,2)
    await click('브러시')
    await pointer('pointerdown',11,3)
    await pointer('pointermove',11,10)
    await pointer('pointerup',11,13)
    await click('실행 취소')
    expect(rows()).toBe(2)
    await click('실행 취소')
    expect(rows()).toBe(1)
    await click('다시 실행')
    expect(rows()).toBe(2)
    vi.stubGlobal('confirm', () => true)
    await click('새 프로젝트')
    expect(rows()).toBe(0)
    expect(host.querySelector<HTMLButtonElement>('button[title^="실행 취소"]')?.disabled).toBe(true)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }
})
