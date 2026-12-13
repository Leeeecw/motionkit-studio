// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { save as choosePath } from '@tauri-apps/plugin-dialog'
import App from '../src/App'
import type { WriteRequest } from '../src/project/storage'

vi.mock('../src/stage/Stage', () => ({ Stage: () => null }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => false }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: vi.fn(async () => '편집.mks') }))

async function mountEditor() {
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
  async function dispose() {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
  return { host, rename, save, dispose }
}

it('queues a second editor Ctrl+S with the clicked revision and the chosen path', async () => {
  const { host, rename, save, dispose } = await mountEditor()
  const written: [number, string, string | null][] = []
  let release!: () => void
  const first = new Promise<void>(resolve => { release = resolve })
  vi.mocked(invoke).mockImplementation(async (name, args) => {
    if (name !== 'write_project') throw new Error(name)
    const {request} = args as {request: WriteRequest}
    written.push([request.revision, request.project.name, request.path])
    if (request.revision === 7) await first
    return request.revision
  })
  try {
    for (let n = 1; n <= 7; n++) await rename(n)
    await save()
    expect(written).toEqual([[7, '작업 7', '편집.mks']])
    await rename(8)
    await save()
    await rename(9)
    expect(written).toHaveLength(1)
    await act(async () => release())
    expect(written).toEqual([[7, '작업 7', '편집.mks'], [8, '작업 8', '편집.mks']])
    expect(host.querySelector('[role="status"]')?.textContent).toContain('미저장')
    await save()
    expect(host.querySelector('[role="status"]')?.textContent).toContain('저장됨')
  } finally {
    release()
    await dispose()
  }
})

it.each(['failed', 'cancelled'])('protects the original after a %s Save As with queued saves', async mode => {
  const { host, rename, save, dispose } = await mountEditor()
  const disk = new Map<string, string>()
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  vi.mocked(choosePath).mockResolvedValueOnce('A.mks').mockImplementationOnce(async () => {
    if (mode === 'cancelled') {
      await gate
      return null
    }
    return 'B.mks'
  }).mockResolvedValueOnce('C.mks')
  vi.mocked(invoke).mockImplementation(async (name, args) => {
    if (name !== 'write_project') throw new Error(name)
    const {request} = args as {request: WriteRequest}
    if (request.path === 'B.mks') {
      await gate
      throw new Error('disk full')
    }
    disk.set(request.path!, request.project.name)
    return request.revision
  })
  try {
    await rename(1)
    await save()
    await rename(2)
    await save(true)
    await rename(3)
    await save()
    await save()
    await act(async () => release())
    expect([...disk]).toEqual([['A.mks', '작업 1']])
    expect(host.querySelector('[role="status"]')?.textContent).toContain('미저장')
    if (mode === 'failed') {
      expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/B.mks.*disk full/)
    }
    await save(true)
    expect([...disk]).toEqual([['A.mks', '작업 1'], ['C.mks', '작업 3']])
    expect(host.querySelector('[role="status"]')?.textContent).toContain('저장됨')
  } finally {
    release()
    vi.mocked(choosePath).mockReset()
    await dispose()
  }
})
