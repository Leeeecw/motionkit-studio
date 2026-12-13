// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { win32 } from 'node:path'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { clearMocks, mockIPC, mockWindows } from '@tauri-apps/api/mocks'
import { emit, TauriEvent } from '@tauri-apps/api/event'
import { afterEach, expect, it, vi } from 'vitest'
import App from '../src/App'
import type { WriteRequest } from '../src/project/storage'
import { app, bundle } from '../src-tauri/tauri.conf.json'

it('bundles offline WebView2', () => {
  expect(bundle.targets).toContain('nsis')
  expect(bundle).toHaveProperty('windows.webviewInstallMode')
  expect(bundle.windows.webviewInstallMode.type).toBe('offlineInstaller')
  expect(bundle.windows.nsis.installMode).toBe('currentUser')
  expect(bundle.windows.nsis.languages).toContain('Korean')
})

it('uses local icons, Windows fonts and local-only resource origins', () => {
  for (const icon of bundle.icon) expect(readFileSync('src-tauri/' + icon).length).toBeGreaterThan(0)
  const styles = readFileSync('src/editor.css', 'utf8')
  expect(styles).toContain('Malgun Gothic')
  expect(styles + readFileSync('index.html', 'utf8')).not.toMatch(/https?:\/\//)
  expect(app.security.csp).toContain("default-src 'self'")
  expect(app.security.csp.replace('http://ipc.localhost', '')).not.toMatch(/https?:|\*/)
})

vi.mock('pixi.js', async importOriginal => ({
  ...await importOriginal<typeof import('pixi.js')>(),
  autoDetectRenderer: async () => ({
    canvas: document.createElement('canvas'), resize() {}, render() {}, destroy() {},
  }),
}))

const documents = 'C:\\한글 사용자\\Documents'
const close = () => act(async () => emit(TauriEvent.WINDOW_CLOSE_REQUESTED))
let editor: ReturnType<typeof createRoot> | undefined
afterEach(async () => {
  if (editor) await act(async () => editor?.unmount())
  editor = undefined
  document.body.replaceChildren()
  clearMocks()
  vi.unstubAllGlobals()
})

async function launch(answer: string, write = async (request: WriteRequest) => request.revision) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('isTauri', true)
  mockWindows('main')
  const actions: string[] = []
  const prompts: unknown[] = []
  mockIPC(async (cmd, payload) => {
    const args = payload as Record<string, unknown>
    switch (cmd) {
      case 'recovery_ids': return []
      case 'updates_available': return false
      case 'plugin:dialog|message':
        prompts.push(args)
        return answer
      case 'plugin:path|resolve_directory': return documents
      case 'plugin:path|join': return win32.join(...args.paths as string[])
      case 'plugin:dialog|save': return (args.options as { defaultPath: string }).defaultPath
      case 'write_project': {
        const request = args.request as WriteRequest
        actions.push(request.path!)
        return write(request)
      }
      case 'plugin:window|destroy': actions.push('close'); return
      default: throw new Error(cmd)
    }
  }, { shouldMockEvents: true })
  editor = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => editor!.render(createElement(App)))
  return { actions, prompts }
}

const input = (label: string, value: string) => act(async () => {
  const field = document.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
})

it('opens the bundled Lumi artwork and closes an unchanged example without prompting', async () => {
  const { actions, prompts } = await launch('취소')
  expect(document.querySelectorAll('.thumbnail img[src^="blob:"]')).toHaveLength(10)
  expect(document.querySelectorAll('.clips button')).toHaveLength(8)
  expect(document.querySelector('h1 img')?.getAttribute('src')).toBe('/mark.svg')
  expect(readFileSync('public/mark.svg', 'utf8')).toContain('<svg')
  await close()
  expect(prompts).toEqual([])
  expect(actions).toEqual(['close'])
})

it.each([
  ['저장', [documents + '\\내 작업.mks', 'close']],
  ['버리기', ['close']],
  ['취소', []],
  ['Cancel', []],
] as const)('honours %s on close without silently dropping changes', async (answer, expected) => {
  const { actions, prompts } = await launch(answer)
  await input('프로젝트 이름', '내 작업')
  await close()
  expect(actions).toEqual(expected)
  expect(prompts).toMatchObject([{
    message: expect.stringContaining('내 작업'),
    buttons: { YesNoCancelCustom: ['저장', '버리기', '취소'] },
  }])
})

it('keeps the window open if the save receipt is for a different revision', async () => {
  const { actions } = await launch('저장', async request => request.revision - 1)
  await input('프로젝트 이름', '내 작업')
  await close()
  expect(actions).toEqual([documents + '\\내 작업.mks'])
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('저장 실패')
  expect(document.querySelector('[role="status"]')?.textContent).toContain('미저장')
})

it('preserves edits made while saving on close and ignores duplicate close requests', async () => {
  let finish!: (revision: number) => void
  const saving = new Promise<number>(resolve => { finish = resolve })
  const { actions, prompts } = await launch('저장', () => saving)
  await input('프로젝트 이름', '처음')
  await close()
  await input('프로젝트 이름', '나중')
  await close()
  await act(async () => finish(1))
  expect(actions).toEqual([documents + '\\처음.mks'])
  expect(prompts).toHaveLength(1)
  expect(document.querySelector('[role="status"]')?.textContent).toContain('미저장')
})

it('requires a rig comparison to be applied or cancelled before closing', async () => {
  const { actions } = await launch('버리기')
  await act(async () => document.querySelector<HTMLButtonElement>('[title^="뼈대 설정"]')!.click())
  await input('위치 X', '16')
  expect(document.querySelector('[title="변경 적용"]')).toBeTruthy()
  await close()
  expect(actions).toEqual([])
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('뼈대')
})
