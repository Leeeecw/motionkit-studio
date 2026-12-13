// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { save as pickSave } from '@tauri-apps/plugin-dialog'
import App from '../src/App'
import { checkStable, disposeCandidate, download, isCurrent, type Candidate } from '../src/update/client'
import type { WriteRequest } from '../src/project/storage'

vi.mock('../src/stage/Stage', () => ({ Stage: () => null }))

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
  isTauri: vi.fn(() => true),
}))

vi.mock('@tauri-apps/api/app', () => ({
  getVersion: vi.fn(async () => '0.2.0'),
}))

vi.mock('@tauri-apps/api/path', () => ({
  documentDir: vi.fn(async () => 'C:\\Docs'),
  join: vi.fn(async (...parts: string[]) => parts.join('\\')),
}))

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    onCloseRequested: vi.fn(async () => () => {}),
    destroy: vi.fn(async () => {}),
  }),
}))

vi.mock('@tauri-apps/plugin-dialog', () => ({
  save: vi.fn(async () => '업데이트저장.mks'),
  open: vi.fn(async () => null),
  message: vi.fn(async () => '취소'),
}))

vi.mock('../src/update/client', () => ({
  checkStable: vi.fn(),
  download: vi.fn(),
  isCurrent: vi.fn(),
  disposeCandidate: vi.fn(async () => {}),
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

function makeCandidate(overrides: Partial<Candidate> = {}): Candidate & {
  installMock: ReturnType<typeof vi.fn>
  closeMock: ReturnType<typeof vi.fn>
} {
  const installMock = vi.fn(async () => {})
  const closeMock = vi.fn(async () => {})
  const update = {
    version: overrides.version ?? '0.2.1',
    currentVersion: '0.2.0',
    install: installMock,
    close: closeMock,
    download: vi.fn(),
    downloadAndInstall: vi.fn(),
    rid: 1,
    available: true,
    rawJson: {},
  } as unknown as Candidate['update']
  return {
    update,
    version: '0.2.1',
    url: 'https://github.com/Leeeecw/motionkit-studio/releases/download/v0.2.1/MotionKit-Studio-0.2.1-x64-setup.exe',
    signature: 'sig-0.2.1',
    notes: '효과 이벤트 편집과 저장 안정성을 개선했습니다.',
    ...overrides,
    installMock,
    closeMock,
  }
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

function createStorageMock(): Storage {
  const store = new Map<string, string>()
  return {
    get length() { return store.size },
    clear() { store.clear() },
    getItem(key: string) { return store.get(key) ?? null },
    key(index: number) { return Array.from(store.keys())[index] ?? null },
    removeItem(key: string) { store.delete(key) },
    setItem(key: string, value: string) { store.set(key, String(value)) },
  }
}

let storageMock: Storage

beforeEach(() => {
  storageMock = createStorageMock()
  vi.stubGlobal('localStorage', storageMock)
  Object.defineProperty(window, 'localStorage', { value: storageMock, configurable: true })
  vi.mocked(invoke).mockReset()
  vi.mocked(pickSave).mockReset().mockResolvedValue('업데이트저장.mks')
  vi.mocked(checkStable).mockReset().mockResolvedValue(null)
  vi.mocked(download).mockReset().mockResolvedValue(undefined)
  vi.mocked(isCurrent).mockReset().mockResolvedValue(true)
  vi.mocked(disposeCandidate).mockReset().mockResolvedValue(undefined)
})

afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  root = undefined
  host?.remove()
  host = undefined
  storageMock.clear()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it.each(['recheck', 'save'])('cancels a pending install during %s when continuing to edit', async phase => {
  const candidate = makeCandidate()
  const gate = deferred<void>()
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === 'recovery_ids') return []
    if (cmd === 'updates_available') return true
    if (cmd === 'write_project') {
      await gate.promise
      return (args as { request: WriteRequest }).request.revision
    }
    if (cmd === 'begin_update') return
    throw new Error(cmd)
  })
  vi.mocked(checkStable).mockResolvedValueOnce(candidate)
  if (phase === 'recheck') vi.mocked(isCurrent).mockImplementationOnce(async () => {
    await gate.promise
    return true
  })
  const container = await mountApp()
  const button = (label: string) => Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes(label))!
  await act(async () => button('다운로드').click())
  if (phase === 'save') {
    const input = container.querySelector<HTMLInputElement>('[aria-label="프로젝트 이름"]')!
    await act(async () => setInputValue(input, '저장 중 설치 취소'))
  }
  await act(async () => button('설치하고 다시 시작').click())
  expect(isCurrent).toHaveBeenCalledTimes(1)
  if (phase === 'save') expect(invoke).toHaveBeenCalledWith('write_project', expect.anything())
  await act(async () => button('계속 편집').click())
  expect(container.querySelector('.update-banner')).toBeNull()
  await act(async () => gate.resolve())
  expect(invoke).not.toHaveBeenCalledWith('begin_update')
  expect(candidate.installMock).not.toHaveBeenCalled()
})

it('checks once after recovery without stealing focus', async () => {
  const recGate = deferred<string[]>()
  const checkGate = deferred<Candidate | null>()
  vi.mocked(invoke).mockImplementation(async cmd => {
    if (cmd === 'recovery_ids') return recGate.promise
    if (cmd === 'updates_available') return true
    throw new Error(cmd)
  })
  vi.mocked(checkStable).mockImplementationOnce(() => checkGate.promise)

  const container = await mountApp()
  const nameInput = container.querySelector<HTMLInputElement>('[aria-label="프로젝트 이름"]')!
  await act(async () => nameInput.focus())
  expect(document.activeElement).toBe(nameInput)

  // Before recovery completes: 0 update checks
  expect(checkStable).not.toHaveBeenCalled()

  // Complete recovery and re-render several times -> exactly 1 auto check, focus preserved
  await act(async () => recGate.resolve([]))
  expect(checkStable).toHaveBeenCalledTimes(1)
  expect(document.activeElement).toBe(nameInput)

  await act(async () => setInputValue(nameInput, '초점 유지 편집'))
  expect(checkStable).toHaveBeenCalledTimes(1)
  expect(document.activeElement).toBe(nameInput)

  // User turns off auto-check while in-flight -> late response is ignored and focus stays intact
  const autoCheckbox = container.querySelector<HTMLInputElement>('input[aria-label="자동 업데이트 확인"]')!
  expect(autoCheckbox.checked).toBe(true)
  await act(async () => {
    autoCheckbox.click()
  })
  expect(autoCheckbox.checked).toBe(false)
  expect(localStorage.getItem('motionkit.updates.auto')).toBe('false')

  const lateCandidate = makeCandidate({ notes: '<script>alert(1)</script>늦은 알림' })
  await act(async () => checkGate.resolve(lateCandidate))
  expect(disposeCandidate).toHaveBeenCalledWith(lateCandidate)
  expect(container.textContent).not.toContain('새 버전 0.2.1')
  expect(document.activeElement).toBe(nameInput)

  // Auto-check off on fresh launch -> 0 requests until manual check; auto errors silent, manual errors shown
  await act(async () => root!.unmount())
  root = undefined
  host?.remove()
  vi.mocked(checkStable).mockReset()
  vi.mocked(invoke).mockImplementation(async cmd => {
    if (cmd === 'recovery_ids') throw new Error('recovery failed')
    if (cmd === 'updates_available') return true
    throw new Error(cmd)
  })

  const container2 = await mountApp()
  expect(checkStable).not.toHaveBeenCalled()
  expect(container2.textContent).toContain('0.2.0')

  vi.mocked(checkStable).mockRejectedValueOnce(new Error('네트워크 오류'))
  const checkNowBtn = Array.from(container2.querySelectorAll('button')).find(b => b.textContent?.includes('지금 확인'))!
  await act(async () => checkNowBtn.click())
  expect(checkStable).toHaveBeenCalledTimes(1)
  expect(container2.textContent).toContain('네트워크 오류')
  expect(Array.from(container2.querySelectorAll('button')).some(b => b.textContent?.includes('다시 확인'))).toBe(true)

  // Coalesce concurrent auto + manual checks into 1 request and render notes as plain text (no HTML)
  await act(async () => root!.unmount())
  root = undefined
  host?.remove()
  localStorage.setItem('motionkit.updates.auto', 'true')
  const coalesceGate = deferred<Candidate | null>()
  vi.mocked(checkStable).mockReset().mockImplementation(() => coalesceGate.promise)
  vi.mocked(invoke).mockImplementation(async cmd => {
    if (cmd === 'recovery_ids') return []
    if (cmd === 'updates_available') return true
    throw new Error(cmd)
  })

  const container3 = await mountApp()
  expect(checkStable).toHaveBeenCalledTimes(1)
  const manualBtn3 = Array.from(container3.querySelectorAll('button')).find(b => b.textContent?.includes('지금 확인'))!
  await act(async () => manualBtn3.click())
  expect(checkStable).toHaveBeenCalledTimes(1)

  const xssCandidate = makeCandidate({ notes: '<script>window.__xss=1</script><img src=x onerror="alert(1)">' })
  await act(async () => coalesceGate.resolve(xssCandidate))
  expect(container3.querySelector('.update-banner script')).toBeNull()
  expect(container3.querySelector('.update-banner img')).toBeNull()
  expect(container3.querySelector('.update-banner')?.textContent).toContain('<script>window.__xss=1</script>')
})

it('requires two separate decisions', async () => {
  const candidate = makeCandidate()
  const order: string[] = []

  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === 'recovery_ids') return []
    if (cmd === 'updates_available') return true
    if (cmd === 'write_project') {
      const req = (args as { request: WriteRequest }).request
      order.push('save:' + req.revision)
      return req.revision
    }
    if (cmd === 'begin_update') {
      order.push('begin_update')
      return
    }
    if (cmd === 'cancel_update') {
      order.push('cancel_update')
      return
    }
    throw new Error(cmd)
  })
  vi.mocked(checkStable).mockResolvedValueOnce(candidate)

  const container = await mountApp()
  expect(container.textContent).toContain('새 버전 0.2.1')
  expect(download).not.toHaveBeenCalled()
  expect(candidate.installMock).not.toHaveBeenCalled()

  // Test "나중에" suppresses re-alert during this run
  const laterBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('나중에'))!
  await act(async () => laterBtn.click())
  expect(container.querySelector('.update-banner')).toBeNull()
  expect(disposeCandidate).toHaveBeenCalledWith(candidate)

  // Manual check brings back candidate
  const candidate2 = makeCandidate()
  vi.mocked(checkStable).mockResolvedValueOnce(candidate2)
  const checkNowBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('지금 확인'))!
  await act(async () => checkNowBtn.click())
  expect(container.textContent).toContain('새 버전 0.2.1')
  expect(download).not.toHaveBeenCalled()

  // Decision 1: Download (shows unknown-total bytes, then %, allows editing during download, 0 install calls)
  const dlGate = deferred<void>()
  vi.mocked(download).mockImplementationOnce(async (_cand, onProgress) => {
    onProgress(512 * 1024, undefined)
    await dlGate.promise
  })
  const downloadBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('다운로드'))!
  await act(async () => downloadBtn.click())
  expect(download).toHaveBeenCalledTimes(1)
  expect(container.querySelector('.update-banner')?.textContent).toContain('512.0 KiB')
  expect(container.querySelector('.update-banner')?.textContent).not.toContain('%')

  // Editing works during download
  const nameInput = container.querySelector<HTMLInputElement>('[aria-label="프로젝트 이름"]')!
  await act(async () => setInputValue(nameInput, '다운로드 중 편집'))
  expect(container.querySelector('[role="status"]')?.textContent).toContain('미저장')

  await act(async () => dlGate.resolve())
  expect(candidate2.installMock).not.toHaveBeenCalled()
  expect(container.textContent).toContain('저장 후 설치하고 다시 시작')

  // Offline recheck holds install (0 install calls)
  vi.mocked(isCurrent).mockRejectedValueOnce(new Error('offline'))
  const installBtn = () => Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('설치하고 다시 시작'))!
  await act(async () => installBtn().click())
  expect(candidate2.installMock).not.toHaveBeenCalled()
  expect(container.textContent).toContain('저장 후 설치하고 다시 시작')

  // Another editor open (begin_update rejects) holds install (0 install calls)
  vi.mocked(isCurrent).mockImplementation(async () => {
    order.push('recheck')
    return true
  })
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === 'recovery_ids') return []
    if (cmd === 'updates_available') return true
    if (cmd === 'write_project') {
      const req = (args as { request: WriteRequest }).request
      order.push('save:' + req.revision)
      return req.revision
    }
    if (cmd === 'begin_update') throw new Error('다른 MotionKit Studio 창이 열려 있습니다.')
    if (cmd === 'cancel_update') {
      order.push('cancel_update')
      return
    }
    throw new Error(cmd)
  })
  await act(async () => installBtn().click())
  expect(candidate2.installMock).not.toHaveBeenCalled()
  expect(container.textContent).toContain('다른 MotionKit Studio 창')

  // Active text input blocks install
  await act(async () => nameInput.focus())
  await act(async () => installBtn().click())
  expect(candidate2.installMock).not.toHaveBeenCalled()
  await act(async () => nameInput.blur())

  // Replaced/withdrawn on recheck disposes old candidate and blocks install
  vi.mocked(isCurrent).mockResolvedValueOnce(false)
  await act(async () => installBtn().click())
  expect(disposeCandidate).toHaveBeenCalledWith(candidate2)
  expect(candidate2.installMock).not.toHaveBeenCalled()

  // Fresh check + download + Decision 2: install with duplicate click protection and ordered recheck -> save -> begin_update -> install
  const candidate3 = makeCandidate()
  vi.mocked(checkStable).mockResolvedValueOnce(candidate3)
  const dlGate3 = deferred<void>()
  vi.mocked(download).mockImplementationOnce(async (_c, onProgress) => {
    onProgress(50, 100)
    await dlGate3.promise
  })
  const checkNowBtn2 = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('지금 확인'))!
  await act(async () => checkNowBtn2.click())
  const downloadBtn2 = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('다운로드'))!
  await act(async () => downloadBtn2.click())
  expect(container.querySelector('.update-banner')?.textContent).toContain('50%')
  await act(async () => dlGate3.resolve())

  // "계속 편집" suppresses re-alerting for the run, and manual check brings it back
  const keepEditingBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('계속 편집'))!
  await act(async () => keepEditingBtn.click())
  expect(container.querySelector('.update-banner')).toBeNull()

  vi.mocked(checkStable).mockResolvedValueOnce(candidate3)
  await act(async () => checkNowBtn2.click())
  expect(container.querySelector('.update-banner')?.textContent).toContain('설치하고 다시 시작')

  // install() failure calls cancel_update to release Rust lock
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === 'write_project') return (args as { request: WriteRequest }).request.revision
    if (cmd === 'begin_update') {
      order.push('begin_update')
      return
    }
    if (cmd === 'cancel_update') {
      order.push('cancel_update')
      return
    }
    throw new Error(cmd)
  })
  candidate3.installMock.mockRejectedValueOnce(new Error('nsis failed'))
  vi.mocked(isCurrent).mockResolvedValueOnce(true)
  order.length = 0
  await act(async () => installBtn().click())
  expect(order).toEqual(['begin_update', 'cancel_update'])
  expect(container.textContent).toContain('nsis failed')

  // Re-download & succeed on final install with duplicate click guard and ordered execution
  const candidate4 = makeCandidate()
  vi.mocked(checkStable).mockResolvedValueOnce(candidate4)
  vi.mocked(download).mockResolvedValueOnce(undefined)
  const retryBtn = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('다시 확인'))!
  await act(async () => retryBtn.click())
  const downloadBtn3 = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.includes('다운로드'))!
  await act(async () => downloadBtn3.click())

  // Make dirty again, then test full ordered install + duplicate click guard
  await act(async () => setInputValue(nameInput, '설치 전 편집'))
  order.length = 0
  const installGate = deferred<void>()
  candidate4.installMock.mockImplementationOnce(() => {
    order.push('install')
    return installGate.promise
  })
  vi.mocked(isCurrent).mockImplementationOnce(async () => {
    order.push('recheck')
    return true
  })
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === 'write_project') {
      const req = (args as { request: WriteRequest }).request
      order.push('save:' + req.revision)
      return req.revision
    }
    if (cmd === 'begin_update') {
      order.push('begin_update')
      return
    }
    if (cmd === 'cancel_update') {
      order.push('cancel_update')
      return
    }
    throw new Error(cmd)
  })

  await act(async () => {
    installBtn().click()
    installBtn().click()
  })
  await act(async () => installGate.resolve())

  expect(candidate4.installMock).toHaveBeenCalledTimes(1)
  expect(candidate4.installMock).toHaveBeenCalledWith({ restartAfterInstall: true })
  expect(order).toEqual(['recheck', 'save:2', 'begin_update', 'install'])
})
