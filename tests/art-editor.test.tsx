// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import App from '../src/App'
import type { WriteRequest } from '../src/project/storage'
import type { StageProps } from '../src/stage/Stage'
import { ArtOverlay } from '../src/art/ArtPanel'

vi.mock('../src/stage/Stage', () => ({
  Stage: ({ art, pose }: StageProps) => art && <ArtOverlay art={art} pose={pose} x={10} y={10} scale={1} />
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => false }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: async () => '파츠.mks' }))

const click = (title: string) => act(async () => {
  const button = document.querySelector<HTMLButtonElement>('button[title^="' + title + '"]')
  expect(button?.disabled, title).toBe(false)
  button!.click()
})

async function editor(run: (host: HTMLDivElement, imageReady: Promise<void>) => Promise<void>) {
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
  try {
    await act(async () => root.render(<App />))
    await run(host, imageReady)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  }
}

it('replaces only the selected shared-bone part after a key click and restores both originals on undo', () =>
  editor(async (host, imageReady) => {
    const writes: WriteRequest[] = []
    vi.mocked(invoke).mockImplementation(async (name, args) => {
      if (name !== 'write_project') throw new Error(name)
      const { request } = args as { request: WriteRequest }
      writes.push(request)
      return request.revision
    })
    async function save() {
      await click('저장 (')
      const { project, assets } = writes.shift()!
      const slots = Object.fromEntries(project.slots.flatMap(slot =>
        slot.kind === 'art' && slot.boneId === 'body' ? [[slot.id, slot.assetId] as const] : []))
      return { slots, assets }
    }

    await click('파츠 선택 · 오른팔')
    await click('선택 항목 설정')
    const bind = host.querySelector<HTMLSelectElement>('select[aria-label="연결 뼈"]')!
    await act(async () => {
      bind.value = 'body'
      bind.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await click('변경 적용')
    await click('애니메이션')
    await click('파츠 선택 · 몸통')
    const before = await save()
    expect(before.slots).toEqual({ part_armB: 'demo4', part_body: 'demo5' })
    expect(before.assets.demo5).toMatch(/^iVBORw0KGgo.+/) // Base64 PNG signature and payload.

    await click('몸통 · 회전 · 30프레임')
    await click('파츠 그림 교체')
    const png = createCanvas(20, 20).toBuffer('image/png')
    const image = new File([new Uint8Array(png)], '교체.png', { type: 'image/png' })
    await act(async () => {
      const input = host.querySelector('.art-tools input[type="file"]')!
      Object.defineProperty(input, 'files', { value: [image] })
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await imageReady
    })
    const after = await save()
    expect(after.slots.part_armB).toBe('demo4')
    expect(after.slots.part_body).not.toBe('demo5')
    expect(after.assets[after.slots.part_body]).toBe(png.toString('base64'))

    await click('실행 취소')
    const undone = await save()
    expect(undone.slots).toEqual(before.slots)
    expect(undone.assets.demo5).toBe(before.assets.demo5)
  }))

it('pastes art, splits on release, paints one undo step per drag, and resets history on new', () =>
  editor(async (host, imageReady) => {
    const rows = () => host.querySelectorAll('.parts .list button').length
    const pointer = (type: string, x: number, y: number) => act(async () => {
      host.querySelector('.art-overlay')!.dispatchEvent(
        new PointerEvent(type, { bubbles: true, pointerId: 1, clientX: x, clientY: y }))
    })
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
  }))
