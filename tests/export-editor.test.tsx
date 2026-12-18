// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import type { WriteRequest } from '../src/project/storage'
import App from '../src/App'
import { createProject } from '../src/project/model'

vi.mock('../src/stage/Stage', () => ({Stage:()=>null}))
vi.mock('@tauri-apps/api/core', () => ({invoke:vi.fn(),isTauri:()=>false}))
vi.mock('@tauri-apps/plugin-dialog', () => ({save:vi.fn(), open:async () => '복구 대상.mks'}))

const host = document.createElement('div')
let root:ReturnType<typeof createRoot>
const button = (title:string) => host.querySelector<HTMLButtonElement>('button[title^="'+title+'"]')
async function click(title:string) {
  expect(button(title)?.disabled,title).toBe(false)
  await act(async () => button(title)!.click())
}
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<App />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

it('wraps Tab both ways inside export and restores focus after cancel', async () => {
  const opener = button('내보내기')!
  await act(async () => { opener.focus() })
  await click('내보내기')
  const dialog = host.querySelector('.export-dialog')!
  const controls = dialog.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled])')
  const first = controls[0], last = controls[controls.length - 1]
  await act(async () => { last.focus() })
  await act(async () => { last.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true})) })
  expect(document.activeElement === first).toBe(true)
  await act(async () => { first.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true})) })
  expect(document.activeElement === last).toBe(true)
  await act(async () => { dialog.dispatchEvent(new Event('cancel',{cancelable:true})) })
  expect(document.activeElement === opener).toBe(true)
})

it('persists game scale, sends native ZIP and PNG jobs without resending unchanged images or marking the project saved', async () => {
  const writes:WriteRequest[] = []
  vi.mocked(invoke).mockImplementation(async (name,args) => {
    if (name !== 'write_project') throw new Error(name)
    const {request} = args as {request:WriteRequest}
    writes.push(request)
    return request.revision
  })
  vi.mocked(save).mockResolvedValueOnce('내 작업.zip').mockResolvedValueOnce('그림.png').mockResolvedValueOnce('작업.mks')
  await click('내보내기')
  const scale = host.querySelector<HTMLInputElement>('[aria-label="게임용 배율"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(scale,'1.25')
    scale.dispatchEvent(new Event('input',{bubbles:true}))
  })
  await click('ZIP 저장')
  expect(writes[0].output?.kind).toBe('zip')
  expect(writes[0].path).toBe('내 작업.zip')
  expect(Object.keys(writes[0].assets)).toHaveLength(10)
  expect(host.querySelector('.save-state.dirty')).toBeTruthy()
  await click('PNG 저장')
  expect(writes[1].output?.kind).toBe('png')
  expect(writes[1].assets).toEqual({})
  await click('내보내기 닫기')
  await click('저장 (')
  expect(writes[2].project.exportSettings.scale).toBe(1.25)
  expect(writes[2].output).toBeUndefined()
  expect(writes[2].assets).toEqual({})
})

it('keeps PNG available and jumps from a ZIP error to the excluded clip', async () => {
  await click('기본 공격 ·')
  await click('동작 설정')
  await act(async () => host.querySelector<HTMLInputElement>('[name=exportEnabled]')!.click())
  await click('동작 변경 적용')
  await click('대기 ·')
  await click('내보내기')
  expect(button('ZIP 저장')!.disabled).toBe(true)
  expect(button('PNG 저장')!.disabled).toBe(false)
  await click('기본 공격 · 필수 동작')
  expect(button('기본 공격 ·')!.getAttribute('aria-pressed')).toBe('true')
  expect(host.querySelector('dialog[open]')).toBeNull()
})

it('offers to restore a missing game clip without modifying the project on navigation', async () => {
  await click('기본 공격 ·')
  await click('동작 삭제')
  await click('동작 변경 적용')
  await click('내보내기')
  await click('기본 공격 · 필수 동작')
  expect(button('기본 공격 ·')).toBeNull()
  await click('기본 공격 동작 추가')
  expect(button('기본 공격 · attack')?.getAttribute('aria-pressed')).toBe('true')
  await click('내보내기')
  expect(button('ZIP 저장')!.disabled).toBe(false)
  expect(button('기본 공격 · 키가 없어')).toBeTruthy()
})

it('targets unbound effect slots in setup and offers missing effect slots', async () => {
  const project = createProject()
  project.slots.pop()
  project.slots[0].boneId = 'gone'
  vi.mocked(invoke).mockResolvedValueOnce({project,assets:{},masks:{}})
  await click('프로젝트 열기')
  await click('내보내기')
  await click('눈 효과 · 연결할 뼈')
  const bind = host.querySelector<HTMLSelectElement>('[aria-label="연결 뼈"]')!
  expect(bind.value).toBe('gone')
  await act(async () => {
    bind.value = 'eye_anchor'
    bind.dispatchEvent(new Event('change',{bubbles:true}))
  })
  await click('내보내기')
  expect(button('눈 효과 · 연결할 뼈')).toBeNull()
  await click('필수 효과 슬롯을 포함하세요 · slash_mesh')
  await click('공격 효과 슬롯 추가')
  expect(button('슬롯 선택 · 공격 효과')?.getAttribute('aria-pressed')).toBe('true')
})

it('updates drawOrder keys when restoring a missing effect slot', async () => {
  vi.mocked(invoke).mockClear()
  const project = createProject()
  project.slots.pop()
  project.version = 2
  project.clips[0].drawOrder = [{ frame: 12, ids: project.slots.map(s => s.id) }]
  vi.mocked(invoke).mockImplementation(async (name, args) => {
    if (name === 'read_project') return {project,assets:{},masks:{}}
    if (name !== 'write_project') throw new Error(name)
    return (args as {request:WriteRequest}).request.revision
  })
  vi.mocked(save).mockResolvedValueOnce('복구.mks')
  await click('프로젝트 열기')
  await click('내보내기')
  await click('필수 효과 슬롯을 포함하세요 · slash_mesh')
  await click('공격 효과 슬롯 추가')
  await click('저장 (')
  const writeCall = vi.mocked(invoke).mock.calls.find(([name]) => name === 'write_project')
  const savedProject = (writeCall?.[1] as {request:WriteRequest}).request.project
  expect(savedProject.clips[0].drawOrder?.[0].ids).toEqual(['eye_attach_slot', 'slash_mesh'])
})
