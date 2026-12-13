// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import App from '../src/App'
import type { WriteRequest } from '../src/project/storage'

vi.mock('../src/stage/Stage', () => ({ Stage: () => null }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => false }))
vi.mock('@tauri-apps/plugin-dialog', () => ({ save: async () => '편집.mks' }))

it('queues a second editor Ctrl+S with the clicked revision and the chosen path', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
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
    await act(async () => root.render(<App />))
    const input = host.querySelector<HTMLInputElement>('[aria-label="프로젝트 이름"]')!
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    const rename = (n: number) => act(async () => {
      set.call(input, '작업 ' + n)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const save = () => act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyS', ctrlKey: true }))
    })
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
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
