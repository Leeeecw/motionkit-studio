// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { open as pickOpen, save as pickSave } from '@tauri-apps/plugin-dialog'
import { clearMocks, mockWindows } from '@tauri-apps/api/mocks'
import App from '../src/App'
import { ArtOverlay } from '../src/art/ArtPanel'
import { createProject } from '../src/project/model'
import { createStorage, type WriteRequest } from '../src/project/storage'
import type { StageProps } from '../src/stage/Stage'
import type { useDocument as UseDocumentType } from '../src/project/useDocument'

let latestFile!: ReturnType<typeof UseDocumentType>

vi.mock('../src/project/useDocument', async importOriginal => {
  const mod = await importOriginal<typeof import('../src/project/useDocument')>()
  return {
    ...mod,
    useDocument: (...args: Parameters<typeof mod.useDocument>) => {
      latestFile = mod.useDocument(...args)
      return latestFile
    },
  }
})

vi.mock('../src/stage/Stage', () => ({
  Stage: ({ art, pose, controls, switchMode }: StageProps) => (
    <div className="stage">
      <div className="viewport" data-testid="stage-viewport">
        {switchMode && <button title="뼈대 설정" onClick={switchMode}>뼈대 설정</button>}
        {controls && (
          <button
            data-testid="stage-pose-drag"
            onClick={() => controls.preview({ x: controls.pose.bones[controls.bone.id].local.x + 25 })}
          />
        )}
        {controls && (
          <button
            data-testid="stage-pose-commit"
            onClick={() => controls.change({ x: controls.pose.bones[controls.bone.id].local.x + 25 })}
          />
        )}
        {art && <ArtOverlay art={art} pose={pose} x={10} y={10} scale={1} />}
      </div>
    </div>
  ),
}))

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  isTauri: vi.fn(() => false),
}))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onCloseRequested: vi.fn(async () => () => {}),
    destroy: vi.fn(async () => {}),
  }),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: vi.fn(async () => '저장됨.mks'),
  open: vi.fn(async () => '다른사본.mks'),
  message: vi.fn(async () => '취소'),
}))

function deferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

let host: HTMLDivElement | undefined
let root: ReturnType<typeof createRoot> | undefined

async function mountApp() {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => {
    root!.render(<App />)
  })
  return host
}

function setInputValue(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

beforeEach(async () => {
  const { isTauri } = await import('@tauri-apps/api/core')
  vi.mocked(isTauri).mockReturnValue(false)
  vi.mocked(invoke).mockReset()
  vi.mocked(pickSave).mockReset().mockResolvedValue('저장됨.mks')
  vi.mocked(pickOpen).mockReset().mockResolvedValue('다른사본.mks')
  vi.stubGlobal('isTauri', false)
})

afterEach(async () => {
  if (root) {
    await act(async () => root!.unmount())
  }
  root = undefined
  host?.remove()
  host = undefined
  clearMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('never installs on stale save', async () => {
  const container = await mountApp()
  const nameInput = container.querySelector<HTMLInputElement>('[aria-label="프로젝트 이름"]')!
  const rename = (label: string) => act(async () => {
    setInputValue(nameInput, label)
  })

  // 1. Edit during save: rev 7 requested to save, rev 8 edited mid-save -> dirty stays true, 0 handoffs
  for (let i = 1; i <= 7; i++) await rename('작업 ' + i)
  expect(latestFile.revision).toBe(7)
  expect(latestFile.dirty).toBe(true)

  const saveGate = deferred<number>()
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === 'write_project') {
      const { request } = args as { request: WriteRequest }
      expect(request.revision).toBe(7)
      return saveGate.promise
    }
    throw new Error('Unexpected cmd: ' + cmd)
  })

  const handoff1 = vi.fn(async () => {})
  let result1!: boolean
  const p1 = act(async () => {
    const pending = latestFile.prepareInstall(async () => true, handoff1)
    await new Promise(r => setTimeout(r, 0))
    await rename('작업 8')
    saveGate.resolve(7)
    result1 = await pending
  })
  await p1
  expect(result1).toBe(false)
  expect(handoff1).not.toHaveBeenCalled()
  expect(latestFile.dirty).toBe(true)
  expect(latestFile.revision).toBe(8)

  // 2. Save failed -> abort without handoff
  vi.mocked(invoke).mockRejectedValueOnce(new Error('disk full'))
  const handoffFail = vi.fn(async () => {})
  let resultFail!: boolean
  await act(async () => {
    resultFail = await latestFile.prepareInstall(async () => true, handoffFail)
  })
  expect(resultFail).toBe(false)
  expect(handoffFail).not.toHaveBeenCalled()
  expect(latestFile.dirty).toBe(true)

  // 3. Save cancelled on untitled project -> abort without handoff
  await act(async () => root!.unmount())
  root = undefined
  host?.remove()
  const container2 = await mountApp()
  const nameInput2 = container2.querySelector<HTMLInputElement>('[aria-label="프로젝트 이름"]')!
  await act(async () => setInputValue(nameInput2, '새로 저장'))
  expect(latestFile.path).toBeNull()
  expect(latestFile.dirty).toBe(true)

  vi.mocked(pickSave).mockResolvedValueOnce(null)
  const handoffCancel = vi.fn(async () => {})
  let resultCancel!: boolean
  await act(async () => {
    resultCancel = await latestFile.prepareInstall(async () => true, handoffCancel)
  })
  expect(resultCancel).toBe(false)
  expect(handoffCancel).not.toHaveBeenCalled()
  expect(latestFile.dirty).toBe(true)

  // 4. First-time save creating a path succeeds -> handoff called once
  vi.mocked(pickSave).mockResolvedValueOnce('최초저장.mks')
  vi.mocked(invoke).mockImplementationOnce(async (cmd, args) => {
    if (cmd !== 'write_project') throw new Error(cmd)
    return (args as { request: WriteRequest }).request.revision
  })
  const handoffOk = vi.fn(async () => {})
  let resultOk!: boolean
  await act(async () => {
    resultOk = await latestFile.prepareInstall(async () => true, handoffOk)
  })
  expect(resultOk).toBe(true)
  expect(handoffOk).toHaveBeenCalledTimes(1)
  expect(latestFile.dirty).toBe(false)
  expect(latestFile.path).toBe('최초저장.mks')

  // Reset installing state via fresh mount for same-ID copy switch test during recheck
  await act(async () => root!.unmount())
  root = undefined
  host?.remove()
  await mountApp()

  const sameIdProject = createProject()
  sameIdProject.id = latestFile.snapshot.project.id
  sameIdProject.name = '같은 ID 사본'
  vi.mocked(pickOpen).mockResolvedValueOnce('사본.mks')
  vi.mocked(invoke).mockImplementation(async cmd => {
    if (cmd === 'read_project') return { project: sameIdProject, assets: {}, masks: {} }
    throw new Error(cmd)
  })

  const recheckGate = deferred<boolean>()
  const handoffCopy = vi.fn(async () => {})
  let resultCopy!: boolean
  await act(async () => {
    const pending = latestFile.prepareInstall(() => recheckGate.promise, handoffCopy)
    await latestFile.switchTo('open')
    recheckGate.resolve(true)
    resultCopy = await pending
  })
  expect(resultCopy).toBe(false)
  expect(handoffCopy).not.toHaveBeenCalled()
  expect(latestFile.snapshot.project.name).toBe('같은 ID 사본')
})

it('blocks during drafts and IO', async () => {
  const container = await mountApp()
  const recheck = vi.fn(async () => true)
  const handoff = vi.fn(async () => {})

  async function expectBlocked() {
    let ok = true
    await act(async () => {
      ok = await latestFile.prepareInstall(recheck, handoff)
    })
    expect(ok).toBe(false)
    expect(handoff).not.toHaveBeenCalled()
  }

  // 1. Unconfirmed pose (manual)
  const autoBtn = container.querySelector<HTMLButtonElement>('button[title="자동 키"]')!
  await act(async () => autoBtn.click())
  await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="stage-pose-drag"]')!.click())
  await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="stage-pose-commit"]')!.click())
  expect(latestFile.draft).toBe('pose')
  await expectBlocked()
  await act(async () => container.querySelector<HTMLButtonElement>('button[title^="임시 자세 취소"]')!.click())
  expect(latestFile.draft).toBeUndefined()
  expect(handoff).not.toHaveBeenCalled()

  // 2. Rig comparison (pending)
  await act(async () => container.querySelector<HTMLButtonElement>('button[title="뼈대 설정"]')!.click())
  const xField = container.querySelector<HTMLInputElement>('input[aria-label="위치 X"]')!
  await act(async () => {
    setInputValue(xField, '25')
    xField.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  })
  expect(latestFile.draft).toBe('rig')
  await expectBlocked()
  await act(async () => container.querySelector<HTMLButtonElement>('button[title="변경 취소"]')!.click())
  const backBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('애니메이션으로 돌아가기'))!
  await act(async () => backBtn.click())
  expect(latestFile.draft).toBeUndefined()
  expect(handoff).not.toHaveBeenCalled()

  // 3. Active drag (Stage pose drag & ArtOverlay lasso drag)
  await act(async () => container.querySelector<HTMLButtonElement>('button[title="자동 키"]')!.click())
  await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="stage-pose-drag"]')!.click())
  await expectBlocked()
  await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="stage-pose-commit"]')!.click())
  expect(handoff).not.toHaveBeenCalled()

  await act(async () => container.querySelector<HTMLButtonElement>('button[title^="올가미"]')!.click())
  const overlay = container.querySelector('.art-overlay')!
  await act(async () => {
    overlay.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerId: 1, clientX: 2, clientY: 2 }))
  })
  await expectBlocked()
  await act(async () => {
    overlay.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerId: 1 }))
  })
  await act(async () => container.querySelector<HTMLButtonElement>('button[title^="도구 닫기"]')!.click())
  expect(handoff).not.toHaveBeenCalled()

  // 4. Active text input & IME composition
  const nameInput = container.querySelector<HTMLInputElement>('[aria-label="프로젝트 이름"]')!
  await act(async () => nameInput.focus())
  await expectBlocked()
  await act(async () => nameInput.blur())
  expect(handoff).not.toHaveBeenCalled()

  await act(async () => {
    nameInput.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  })
  await expectBlocked()
  await act(async () => {
    nameInput.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  })
  expect(handoff).not.toHaveBeenCalled()

  // 5. Image import busy
  const imageGate = deferred<void>()
  vi.stubGlobal('createImageBitmap', async (file: File) => {
    const img = await loadImage(Buffer.from(await file.arrayBuffer()))
    await imageGate.promise
    return { width: img.width, height: img.height, close() {} }
  })
  const ctx = createCanvas(16, 16).getContext('2d')
  ctx.fillRect(0, 0, 16, 16)
  const png = new File([new Uint8Array(ctx.canvas.toBuffer('image/png'))], 'import.png', { type: 'image/png' })
  await act(async () => {
    const ev = new Event('paste')
    Object.defineProperty(ev, 'clipboardData', { value: { files: [png] } })
    window.dispatchEvent(ev)
  })
  await expectBlocked()
  await act(async () => {
    imageGate.resolve()
    await new Promise(r => setTimeout(r, 0))
  })
  expect(handoff).not.toHaveBeenCalled()

  // 6. Save / Open IO in progress
  const ioGate = deferred<number>()
  vi.mocked(invoke).mockImplementationOnce(() => ioGate.promise)
  let savePromise: Promise<boolean> | undefined
  await act(async () => {
    savePromise = latestFile.store()
  })
  await expectBlocked()
  await act(async () => {
    ioGate.resolve(latestFile.revision)
    await savePromise
  })
  expect(handoff).not.toHaveBeenCalled()

  // 7. Export dialog open (and writeOutput)
  await act(async () => container.querySelector<HTMLButtonElement>('button.export-open')!.click())
  await expectBlocked()
  const pngGate = deferred<number>()
  vi.mocked(pickSave).mockResolvedValueOnce('출력.png')
  vi.mocked(invoke).mockImplementationOnce(() => pngGate.promise)
  await act(async () => {
    container.querySelector<HTMLButtonElement>('button[title="PNG 저장"]')!.click()
  })
  await expectBlocked()
  await act(async () => {
    pngGate.resolve(0)
  })
  await act(async () => container.querySelector<HTMLButtonElement>('button[title="내보내기 닫기"]')!.click())
  expect(handoff).not.toHaveBeenCalled()

  // 8. Recovery loading, open recovery dialog, recovery_ids failure still completes recoveryReady, and backup write
  await act(async () => root!.unmount())
  root = undefined
  host?.remove()

  const { isTauri } = await import('@tauri-apps/api/core')
  vi.mocked(isTauri).mockReturnValue(true)
  mockWindows('main')

  const recGate = deferred<string[]>()
  const recoveredProj = createProject()
  vi.mocked(invoke).mockImplementation(async cmd => {
    if (cmd === 'recovery_ids') return recGate.promise
    if (cmd === 'recover_project') return [{ project: recoveredProj, assets: {}, masks: {}, modified: Date.now() }]
    throw new Error(cmd)
  })

  await mountApp()
  expect(latestFile.recoveryReady).toBe(false)
  await expectBlocked()

  await act(async () => recGate.resolve([recoveredProj.id]))
  expect(latestFile.recoveryReady).toBe(true)
  expect(latestFile.copies).toHaveLength(1)
  await expectBlocked()

  await act(async () => latestFile.dismiss())
  expect(latestFile.copies).toHaveLength(0)
  expect(handoff).not.toHaveBeenCalled()

  // Recovery failure still sets recoveryReady = true
  await act(async () => root!.unmount())
  root = undefined
  host?.remove()
  vi.useFakeTimers()
  vi.mocked(invoke).mockImplementation(async cmd => {
    if (cmd === 'recovery_ids') throw new Error('recovery broken')
    throw new Error(cmd)
  })
  await mountApp()
  expect(latestFile.recoveryReady).toBe(true)

  // Backup write in flight blocks install
  const backupGate = deferred<number>()
  vi.mocked(invoke).mockImplementation(async cmd => {
    if (cmd === 'write_project') return backupGate.promise
    throw new Error(cmd)
  })
  await act(async () => {
    latestFile.commit({ ...latestFile.snapshot, project: { ...latestFile.snapshot.project, name: '복구대상' } })
  })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000)
  })
  await expectBlocked()
  await act(async () => {
    backupGate.resolve(1)
  })
  expect(handoff).not.toHaveBeenCalled()

  // Verify storage serial queue pending/active tracking directly
  const storageGate = deferred<number>()
  const storage = createStorage(() => storageGate.promise)
  expect(storage.status()).toEqual({ pending: 0, active: 0 })
  const s1 = storage.save(latestFile.snapshot, 1, 'a.mks')
  const b1 = storage.backup(latestFile.snapshot, 1, 'a.mks')
  await Promise.resolve()
  expect(storage.status().pending + storage.status().active).toBe(2)
  storageGate.resolve(1)
  await Promise.all([s1, b1])
  expect(storage.status()).toEqual({ pending: 0, active: 0 })
})

it('locks edits, file requests, recovery backups, and duplicate installs during handoff, and releases on throw', async () => {
  vi.useFakeTimers()
  const { isTauri } = await import('@tauri-apps/api/core')
  vi.mocked(isTauri).mockReturnValue(true)
  mockWindows('main')
  const backupCalls: WriteRequest[] = []
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === 'recovery_ids') return []
    if (cmd === 'write_project') {
      const req = (args as { request: WriteRequest }).request
      if (req.backup) backupCalls.push(req)
      return req.revision
    }
    throw new Error(cmd)
  })

  await mountApp()
  expect(latestFile.recoveryReady).toBe(true)
  expect(latestFile.installing).toBe(false)

  const handoffGate = deferred<void>()
  const handoff = vi.fn(() => handoffGate.promise)
  const duplicateHandoff = vi.fn(async () => {})

  let installPromise!: Promise<boolean>
  await act(async () => {
    installPromise = latestFile.prepareInstall(async () => true, handoff)
  })
  expect(latestFile.installing).toBe(true)
  expect(handoff).toHaveBeenCalledTimes(1)

  // Blocked while installing: edits, file requests, recovery backups, duplicate install
  await act(async () => {
    latestFile.commit({ ...latestFile.snapshot, project: { ...latestFile.snapshot.project, name: '잠긴편집' } })
  })
  expect(latestFile.dirty).toBe(false)
  expect(latestFile.store()).toBeUndefined()
  expect(latestFile.switchTo('new')).toBeUndefined()
  let dupResult = true
  await act(async () => {
    dupResult = await latestFile.prepareInstall(async () => true, duplicateHandoff)
  })
  expect(dupResult).toBe(false)
  expect(duplicateHandoff).not.toHaveBeenCalled()

  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000)
  })
  expect(backupCalls).toHaveLength(0)

  // Handoff failure releases installing lock cleanly
  await act(async () => {
    handoffGate.reject(new Error('installer failed'))
    await expect(installPromise).rejects.toThrow('installer failed')
  })
  expect(latestFile.installing).toBe(false)

  // Edits work again after lock release
  await act(async () => {
    latestFile.commit({ ...latestFile.snapshot, project: { ...latestFile.snapshot.project, name: '해제후편집' } })
  })
  expect(latestFile.dirty).toBe(true)
})
