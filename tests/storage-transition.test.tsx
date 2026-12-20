// @vitest-environment happy-dom
import { act } from 'react'
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { message, open, save as destination } from '@tauri-apps/plugin-dialog'
import { createProject } from '../src/project/model'
import type { WriteRequest } from '../src/project/storage'
import { idlePose, mountEditor, selectArmAt12 } from './storage-harness'

vi.mock('../src/stage/Stage', () => ({ Stage: () => null }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: () => true }))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: async () => '0.3.0' }))
vi.mock('@tauri-apps/api/path', () => ({
  documentDir: async () => '/docs',
  join: async (...parts: string[]) => parts.join('/'),
}))
vi.mock('@tauri-apps/plugin-dialog', () => ({
  message: vi.fn(async () => '취소'),
  open: vi.fn(async () => 'other.mks'),
  save: vi.fn(async () => 'original.mks'),
}))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => appWindow }))

type CloseListener = (event: {preventDefault(): void}) => void
let listener: CloseListener | undefined
const appWindow = {
  async onCloseRequested(callback: CloseListener) {
    listener = callback
    return () => { listener = undefined }
  },
  destroy: vi.fn(async () => {}),
}

async function closeWindow(prevented = true) {
  const preventDefault = vi.fn()
  await act(async () => {
    listener!({ preventDefault })
    // Tauri needs the decision before awaiting the dialog or disk.
    expect(preventDefault).toHaveBeenCalledTimes(prevented ? 1 : 0)
  })
}

function gate() {
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  return { pending, release }
}

async function editorAt12({ saved = true, recovery }: { saved?: boolean, recovery?: Promise<void> } = {}) {
  const writes: WriteRequest[] = []
  const write = vi.fn(async (request: WriteRequest) => request.revision)
  const other = { project: { ...createProject(), name: '다른 작업' }, assets: {}, masks: {} }
  const read = vi.fn(async () => other)
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    switch (cmd) {
      case 'updates_available': return false
      case 'recovery_ids': return recovery ? recovery.then(() => [other.project.id]) : []
      case 'recover_project': return [{ ...other, modified: 1000 }]
      case 'read_project': return read()
      case 'write_project': {
        const { request } = args as { request: WriteRequest }
        writes.push(request)
        return write(request)
      }
      default: throw new Error(cmd)
    }
  })
  const editor = await mountEditor()
  onTestFinished(async () => {
    await editor.dispose()
    vi.resetAllMocks()
  })
  await selectArmAt12(editor.host)
  if (saved) {
    await editor.save()
    expect(writes.map(w => w.path)).toEqual(['original.mks'])
    writes.length = 0
  }
  async function menu(title: string) {
    const summary = editor.host.querySelector<HTMLElement>('.menus summary')!
    await act(async () => {
      summary.focus()
      summary.click()
    })
    await editor.click(title)
  }
  async function delayWrite(action: () => Promise<void>) {
    const { pending, release } = gate()
    write.mockImplementationOnce(async request => {
      await pending
      return request.revision
    })
    try {
      await action()
    } finally {
      await act(async () => release())
    }
  }
  const shortcut = (code: string) => editor.press(code, { ctrlKey: true })
  return { ...editor, menu, shortcut, delayWrite, writes, write, read }
}

function expectRotation(writes: WriteRequest[], revision = 1) {
  expect(writes.map(w => [w.path, w.revision])).toEqual([['original.mks', revision]])
  expect(idlePose(writes[0]).bones.armB.local.r).toBeCloseTo(-35, 5)
}

describe.each(['Ctrl+N', 'New menu', 'Close'])('%s after typing in a saved document', route => {
  it.each(['취소', '버리기', '저장'])('respects %s and writes only on save', async answer => {
    const { name, menu, shortcut, type, save, writes } = await editorAt12()
    const before = name()
    await type('-35')
    vi.mocked(message).mockResolvedValueOnce(answer)
    if (route === 'Close') await closeWindow()
    else if (route === 'New menu') await menu('새 프로젝트')
    else await shortcut('KeyN')

    expect(message).toHaveBeenCalledTimes(1)
    expect(appWindow.destroy).toHaveBeenCalledTimes(route === 'Close' && answer !== '취소' ? 1 : 0)
    if (answer === '저장') expectRotation(writes)
    else expect(writes).toHaveLength(0)
    if (answer === '취소') {
      expect(name()).toBe(before)
      await save()
      expectRotation(writes)
    } else if (route !== 'Close') expect(name()).toBe('새 캐릭터')
  })
})

it('saves the focused value even when another edit already required a prompt', async () => {
  const { rename, shortcut, type, writes, name } = await editorAt12()
  await rename(1)
  await type('-35')
  vi.mocked(message).mockResolvedValueOnce('저장')
  await shortcut('KeyN')
  expectRotation(writes, 2)
  expect(writes[0].project.name).toBe('작업 1')
  expect(name()).toBe('새 캐릭터')
})

describe.each(['Ctrl+O', 'Open menu'])('%s', route => {
  it('waits for the original save before reading the selected document', async () => {
    const { menu, shortcut, type, name, delayWrite, writes, read } = await editorAt12()
    const before = name()
    await type('-35')
    vi.mocked(message).mockResolvedValueOnce('저장')
    await delayWrite(async () => {
      if (route === 'Ctrl+O') await shortcut('KeyO')
      else await menu('프로젝트 열기')
      expectRotation(writes)
      expect(name()).toBe(before)
      expect(read).not.toHaveBeenCalled()
    })
    expect(open).toHaveBeenCalledTimes(1)
    expect(message).toHaveBeenCalledTimes(1)
    expect(writes).toHaveLength(1)
    expect(read).toHaveBeenCalledTimes(1)
    expect(invoke).toHaveBeenCalledWith('read_project', { path: 'other.mks' })
    expect(name()).toBe('다른 작업')
  })

  it.each(['cancel picker', 'cancel prompt', 'fail read'])('retains the original on %s', async outcome => {
    const { host, menu, shortcut, type, writes, name, save, read } = await editorAt12()
    const before = name()
    await type('-35')
    if (outcome === 'cancel picker') vi.mocked(open).mockResolvedValueOnce(null)
    if (outcome === 'fail read') {
      vi.mocked(message).mockResolvedValueOnce('버리기')
      read.mockRejectedValueOnce(new Error('bad data'))
    }
    if (route === 'Ctrl+O') await shortcut('KeyO')
    else await menu('프로젝트 열기')
    expect(open).toHaveBeenCalledTimes(1)
    expect(message).toHaveBeenCalledTimes(outcome === 'cancel picker' ? 0 : 1)
    expect(read).toHaveBeenCalledTimes(outcome === 'fail read' ? 1 : 0)
    if (outcome === 'fail read') expect(host.querySelector('[role="alert"]')?.textContent).toMatch(/other.mks.*bad data/)
    expect(name()).toBe(before)
    expect(writes).toHaveLength(0)
    await save()
    expectRotation(writes)
  })
})

it('saves once on blur before loading the example', async () => {
  const { menu, name, rename, writes, type } = await editorAt12()
  const example = name()
  await rename(1)
  await type('-35')
  vi.mocked(message).mockResolvedValueOnce('저장')
  await menu('루미 예제 열기')
  expectRotation(writes, 2)
  expect(name()).toBe(example)
})

it('opens the selected recovery copy after approval from the recovery dialog', async () => {
  const { pending, release } = gate()
  const { host, type, name, writes } = await editorAt12({ recovery: pending })
  const before = name()
  await type('-35')
  await act(async () => release())
  const recover = () => act(async () => host.querySelector<HTMLButtonElement>('dialog[open] .copies button')!.click())
  await recover()
  expect(name()).toBe(before)
  expect(writes).toHaveLength(0)
  vi.mocked(message).mockResolvedValueOnce('저장')
  await recover()
  expectRotation(writes)
  expect(name()).toBe('다른 작업 (복구본)')
  expect(host.querySelector('[role="status"]')?.textContent).toContain('미저장')
  expect(host.querySelector('dialog[open]')).toBeNull()
})

describe.each(['Ctrl+N', 'Close'])('%s with unsaved changes', route => {
  it.each(['cancel path', 'fail write'])('allows retry after %s', async failure => {
    const { host, name, type, shortcut, save, writes, write } = await editorAt12({ saved: false })
    const before = name()
    await type('-35')
    vi.mocked(message).mockResolvedValueOnce('저장')
    if (failure === 'cancel path') vi.mocked(destination).mockResolvedValueOnce(null)
    else write.mockRejectedValueOnce(new Error('disk full'))
    if (route === 'Close') await closeWindow()
    else await shortcut('KeyN')
    expect(name()).toBe(before)
    expect(appWindow.destroy).not.toHaveBeenCalled()
    expect(destination).toHaveBeenCalledTimes(1)
    if (failure === 'fail write') {
      expect(host.querySelector('[role="alert"]')?.textContent).toContain('disk full')
      expectRotation(writes)
      writes.length = 0
    } else expect(writes).toHaveLength(0)
    await save()
    expectRotation(writes)
  })

  it('stops if newer edits arrive during the requested save', async () => {
    const { name, rename, type, shortcut, writes, delayWrite, host } = await editorAt12()
    await type('-35')
    vi.mocked(message).mockResolvedValueOnce('저장')
    await delayWrite(async () => {
      if (route === 'Close') await closeWindow()
      else await shortcut('KeyN')
      expectRotation(writes)
      await rename(2)
    })
    expect(name()).toBe('작업 2')
    expect(host.querySelector('[role="status"]')?.textContent).toContain('미저장')
    expect(appWindow.destroy).not.toHaveBeenCalled()
  })

  it('keeps a rig comparison started while saving', async () => {
    const { name, type, shortcut, click, host, delayWrite, writes } = await editorAt12()
    const before = name()
    await type('-35')
    vi.mocked(message).mockResolvedValueOnce('저장')
    await delayWrite(async () => {
      if (route === 'Close') await closeWindow()
      else await shortcut('KeyN')
      expectRotation(writes)
      await click('뼈대 설정')
      await act(async () => {
        const parent = host.querySelector<HTMLSelectElement>('[aria-label="부모 뼈"]')!
        parent.value = ''
        parent.dispatchEvent(new Event('change', { bubbles: true }))
      })
      expect(host.querySelector('[role="status"]')?.textContent).toContain('변경 비교')
    })
    expect(name()).toBe(before)
    expect(host.querySelector('[role="status"]')?.textContent).toContain('변경 비교')
    expect(appWindow.destroy).not.toHaveBeenCalled()
  })
})

it.each(['S', 'N'])('locks rig fields only during document replacement (Ctrl+%s)', async key => {
  const { click, field, shortcut, rename, delayWrite, writes } = await editorAt12()
  await click('뼈대 설정')
  await rename(1)
  vi.mocked(message).mockResolvedValueOnce('저장')
  await delayWrite(async () => {
    await shortcut('Key' + key)
    expect(writes).toHaveLength(1)
    expect(field().disabled).toBe(key === 'N')
  })
})

it('waits for the close save to finish and destroys only once despite repeated requests', async () => {
  const { type, shortcut, delayWrite, writes } = await editorAt12()
  await type('-35')
  vi.mocked(message).mockResolvedValueOnce('저장')
  await delayWrite(async () => {
    await closeWindow()
    await closeWindow()
    await shortcut('KeyN')
    expect(appWindow.destroy).not.toHaveBeenCalled()
  })
  expect(message).toHaveBeenCalledTimes(1)
  expectRotation(writes)
  expect(appWindow.destroy).toHaveBeenCalledTimes(1)
})

it('ignores new and close requests during Ctrl+S without applying the next field early', async () => {
  const { type, field, save, shortcut, delayWrite, writes, name } = await editorAt12()
  const before = name()
  await delayWrite(async () => {
    await save()
    await type('-35')
    await shortcut('KeyN')
    await closeWindow()
    expect(document.activeElement).toBe(field())
  })
  expect(name()).toBe(before)
  expect(message).not.toHaveBeenCalled()
  expect(appWindow.destroy).not.toHaveBeenCalled()
  expect(writes.map(w => w.revision)).toEqual([0])
  await save()
  expectRotation(writes.slice(1))
})

it('keeps edits made during a file read', async () => {
  const { rename, name, read, shortcut, host } = await editorAt12()
  const { pending, release } = gate()
  read.mockImplementationOnce(async () => {
    await pending
    return { project: createProject(), assets: {}, masks: {} }
  })
  try {
    await shortcut('KeyO')
    await rename(3)
  } finally {
    await act(async () => release())
  }
  expect(name()).toBe('작업 3')
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('열기를 중단')
})

it('allows normal close for an unchanged field without prompting', async () => {
  const { type, field, writes } = await editorAt12()
  await type(field().value)
  await closeWindow(false)
  expect(message).not.toHaveBeenCalled()
  expect(writes).toHaveLength(0)
  expect(appWindow.destroy).not.toHaveBeenCalled()
})

it('undoes a rotation once after Enter and cancelling the menu action', async () => {
  const { type, field, click, menu, press } = await editorAt12()
  const original = field().value
  await type('-35')
  await press('Enter')
  await menu('새 프로젝트')
  expect(message).toHaveBeenCalledTimes(1)
  expect(field().valueAsNumber).toBe(-35)
  await click('실행 취소')
  expect(field().value).toBe(original)
})

it('blocks close on invalid scale and accepts a correction', async () => {
  const { type, field, writes } = await editorAt12()
  await type('0', 'sx')
  await closeWindow()
  expect(field('sx').validationMessage).toBeTruthy()
  expect(message).not.toHaveBeenCalled()
  expect(writes).toHaveLength(0)
  await type('1.2', 'sx')
  vi.mocked(message).mockResolvedValueOnce('저장')
  await closeWindow()
  expect(idlePose(writes[0]).bones.armB.local.sx).toBe(1.2)
  expect(appWindow.destroy).toHaveBeenCalledTimes(1)
})

it.each(['pose', 'rig'])('protects a new and an existing %s draft until explicitly accepted', async draft => {
  const { type, shortcut, click, writes, host } = await editorAt12()
  const pose = draft === 'pose'
  await click(pose ? '자동 키' : '뼈대 설정')
  await type('-35')
  if (pose) await shortcut('KeyN')
  else await closeWindow()
  expect(host.querySelector('[role="status"]')?.textContent).toContain(pose ? '임시 자세' : '변경 비교')
  await shortcut('KeyO')
  await closeWindow()
  expect(open).not.toHaveBeenCalled()
  expect(message).not.toHaveBeenCalled()
  expect(writes).toHaveLength(0)
  expect(appWindow.destroy).not.toHaveBeenCalled()
  await click(pose ? '키 기록' : '변경 적용')
  vi.mocked(message).mockResolvedValueOnce('저장')
  await closeWindow()
  if (pose) expectRotation(writes)
  else expect(writes[0].project.bones.find(b => b.id === 'armB')!.r).toBe(-35)
  expect(appWindow.destroy).toHaveBeenCalledTimes(1)
})

it('waits for composition to end before opening or closing', async () => {
  const { field, type, shortcut, writes } = await editorAt12()
  await type('-35')
  const input = field()
  const composition = (event: string) => act(async () => {
    input.dispatchEvent(new CompositionEvent(event, { bubbles: true }))
  })
  await composition('compositionstart')
  await shortcut('KeyO')
  await closeWindow()
  expect(open).not.toHaveBeenCalled()
  expect(message).not.toHaveBeenCalled()
  expect(input.validationMessage).toBe('')
  expect(writes).toHaveLength(0)
  await composition('compositionend')
  vi.mocked(message).mockResolvedValueOnce('저장')
  await closeWindow()
  expectRotation(writes)
})
