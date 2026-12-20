// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, onTestFinished, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { save as choosePath } from '@tauri-apps/plugin-dialog'
import App from '../src/App'
import { sample } from '../src/animation/pose'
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
  const field = (channel = 'r') => host.querySelector<HTMLInputElement>(`input[data-channel="${channel}"]`)!
  const type = (value: string, channel = 'r') => act(async () => {
    const el = field(channel)
    el.focus()
    set.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const press = (code: string, options: KeyboardEventInit = {}) => act(async () => {
    document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', {
      bubbles: true, cancelable: true, code, key: code, ctrlKey: code === 'KeyS', ...options,
    }))
  })
  const click = (title: string) => act(async () => {
    const button = host.querySelector<HTMLButtonElement>(`button[title^="${title}"]`)!
    expect(button.disabled, title).toBe(false)
    button.click()
  })
  async function dispose() {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
  return { host, rename, save, dispose, field, type, press, click }
}

async function armAt12() {
  const editor = await mountEditor()
  const { host, dispose } = editor
  const writes: WriteRequest[] = []
  onTestFinished(async () => {
    vi.mocked(choosePath).mockReset()
    await dispose()
  })
  vi.mocked(choosePath).mockResolvedValueOnce('A.mks').mockResolvedValueOnce('B.mks')
  vi.mocked(invoke).mockImplementation(async (name, args) => {
    if (name !== 'write_project') throw new Error(name)
    const { request } = args as { request: WriteRequest }
    writes.push(request)
    return request.revision
  })
  await act(async () => {
    const bone = host.querySelector<HTMLSelectElement>('[aria-label="애니메이션 뼈"]')!
    bone.value = 'armB'
    bone.dispatchEvent(new Event('change', { bubbles: true }))
    const lane = host.querySelector<HTMLDivElement>('.ruler .lane')!
    const end = Number(host.querySelector('.readout')?.textContent?.match(/\/\s*(\d+)/)?.[1])
    lane.getBoundingClientRect = () => ({ left: 0, width: end } as DOMRect)
    for (const event of ['pointerdown', 'pointerup']) {
      lane.dispatchEvent(new PointerEvent(event, { bubbles: true, pointerId: 1, clientX: 12 }))
    }
  })
  expect(host.querySelector('.readout b')?.textContent).toBe('12')
  return { ...editor, writes }
}

function idlePose({ project }: WriteRequest) {
  const clipId = project.clips.find(clip => clip.name === '대기')!.id
  return sample(project, clipId, 12)
}

async function pressTimeline(host: HTMLElement, track: string, delta = 0) {
  const lane = host.querySelector<HTMLDivElement>(track === 'ruler' ? '.ruler .lane' : `[data-track="${track}"] .lane`)!
  const key = lane.querySelector<HTMLButtonElement>('.key-dot[data-frame="30"]')
  const target = key ?? lane
  const start = track === 'ruler' ? 13 : 30
  const end = Number(host.querySelector('.readout')?.textContent?.match(/\/\s*(\d+)/)?.[1])
  lane.getBoundingClientRect = () => ({ left: 0, width: end } as DOMRect)
  const pointer = (type: string, clientX: number) => act(async () => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 2, clientX }))
  })
  await pointer('pointerdown', start)
  // The browser moves focus after pointerdown, once its render has completed.
  await act(async () => {
    if (key) key.focus()
    else (document.activeElement as HTMLElement).blur()
  })
  if (delta) await pointer('pointermove', start + delta)
  await pointer('pointerup', start + delta)
  if (key && !key.disabled) await act(async () => {
    key.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
  })
}

function expectScaleAt12(request: WriteRequest) {
  const idle = request.project.clips.find(clip => clip.name === '대기')!
  // Sampling alone would also pass if the only key were on a later frame.
  expect(idle.tracks['armB.sx']?.map(k => k.frame)).toEqual([12])
  expect(idlePose(request).bones.armB.local.sx).toBe(1.2)
}

it.each(['ruler', 'armB.r', 'body.r'])('records focused scale at its original frame before pressing %s', async target => {
  const { type, save, host, writes } = await armAt12()
  await type('1.2', 'sx')
  await pressTimeline(host, target)
  expect(host.querySelector('.readout b')?.textContent).toBe(target === 'ruler' ? '13' : '30')
  if (target !== 'ruler') {
    expect(host.querySelector(`[data-track="${target}"] .key-dot[aria-pressed="true"]`)?.getAttribute('data-frame')).toBe('30')
  }
  await save()
  expectScaleAt12(writes[0])
  expect(writes[0].revision).toBe(1)
})

it.each(['armB.r', 'body.r'])('drags %s on the clip updated by the focused scale edit', async target => {
  const { type, save, host, writes } = await armAt12()
  await type('1.2', 'sx')
  await pressTimeline(host, target, 2)
  expect(host.querySelector('.readout b')?.textContent).toBe('32')
  expect(host.querySelector(`[data-track="${target}"] [data-frame="32"]`)?.getAttribute('aria-pressed')).toBe('true')
  await save()
  expectScaleAt12(writes[0])
  expect(writes[0].revision).toBe(2)
})

it('discards focused invalid scale after pressing the next frame on the ruler', async () => {
  const { type, field, host, save, writes } = await armAt12()
  await type('0', 'sx')
  await pressTimeline(host, 'ruler')
  expect(host.querySelector('.readout b')?.textContent).toBe('13')
  await save()
  expect.soft(field('sx').valueAsNumber).toBe(1)
  expect.soft(field('sx').hasAttribute('aria-invalid')).toBe(false)
  expect(writes.map(request => request.revision)).toEqual([0])
})

it.each(['ruler', 'body.r'])('stays at the draft bone and frame when pressing %s with auto-key off', async target => {
  const { click, type, field, host, save, writes } = await armAt12()
  await click('자동 키')
  await type('1.2', 'sx')
  await pressTimeline(host, target)
  expect(host.querySelector('.readout b')?.textContent).toBe('12')
  expect(host.querySelector<HTMLSelectElement>('[aria-label="애니메이션 뼈"]')?.value).toBe('armB')
  expect(field('sx').valueAsNumber).toBe(1.2)
  await save()
  expect(writes).toHaveLength(0)
  await click('키 기록')
  await save()
  expectScaleAt12(writes[0])
})

it('keeps tiny positive scale valid when untouched or restored with Escape', async () => {
  const { type, press, field, writes } = await armAt12()
  await type('0.000001', 'sx')
  await press('Enter')
  expect.soft(field('sx').valueAsNumber).toBe(0.000001)
  await act(async () => field('sx').focus())
  await press('KeyS')
  await type('0', 'sx')
  await press('Escape')
  expect.soft(field('sx').valueAsNumber).toBe(0.000001)
  await press('KeyS')
  expect(writes.map(request => request.revision)).toEqual([1, 1])
  expect(idlePose(writes[1]).bones.armB.local.sx).toBe(0.000001)
})

it.each([false, true])('saves the focused rotation once before choosing a path (Shift %s)', async shiftKey => {
  const { type, press, click, field, writes } = await armAt12()
  await type('-18')
  await press('Enter')
  await press('KeyS')
  expect(idlePose(writes[0]).bones.armB.local.r).toBeCloseTo(-18, 5)

  await type('-35')
  expect(document.activeElement).toBe(field())
  expect(field().value).toBe('-35')
  await press('KeyS', { shiftKey })
  expect(writes.map(request => request.path)).toEqual(['A.mks', shiftKey ? 'B.mks' : 'A.mks'])
  const pose = idlePose(writes.at(-1)!)
  expect(pose.bones.armB.local.r).toBeCloseTo(-35, 5)
  expect(writes[1].revision).toBe(writes[0].revision + 1)
  await act(async () => field().blur())
  await click('실행 취소')
  expect(field().valueAsNumber).toBe(-18)
})

it('queues the exact decimal edit requested and leaves later changes unsaved', async () => {
  const { type, press, host, writes } = await armAt12()
  let release!: () => void
  const gate = new Promise<void>(resolve => { release = resolve })
  vi.mocked(choosePath).mockReset().mockImplementationOnce(async () => {
    await gate
    return 'pending.mks'
  })
  await type('-18')
  await press('KeyS', { shiftKey: true })
  await type('-35.125')
  await press('KeyS')
  await type('-41')
  await press('Enter')
  await act(async () => release())
  expect(writes.map(request => [request.path, request.revision])).toEqual([
    ['pending.mks', 1], ['pending.mks', 2],
  ])
  expect(idlePose(writes[0]).bones.armB.local.r).toBeCloseTo(-18, 5)
  expect(idlePose(writes[1]).bones.armB.local.r).toBeCloseTo(-35.125, 5)
  expect(host.querySelector('[role="status"]')?.textContent).toContain('미저장')
})

it('holds manual input for an explicit choice without recording a key', async () => {
  const { click, type, press, field, host, writes } = await armAt12()
  const original = field().value
  await click('자동 키')
  await type('-35')
  await press('KeyS')
  expect(writes).toHaveLength(0)
  expect(field().valueAsNumber).toBe(-35)
  expect(host.querySelector('[role="status"]')?.textContent).toMatch(/임시 자세.*기록.*취소/)
  await click('임시 자세 취소')
  expect(field().value).toBe(original)
  await press('KeyS')
  expect(writes[0].revision).toBe(0)
})

it('does not save between a manual edit losing focus and the draft rendering', async () => {
  const { click, type, host, writes } = await armAt12()
  await click('자동 키')
  await type('-35')
  await act(async () => {
    const save = host.querySelector<HTMLButtonElement>('button[title="저장 (Ctrl+S)"]')!
    save.focus()
    save.click()
  })
  expect(writes).toHaveLength(0)
  expect(host.querySelector('[role="status"]')?.textContent).toContain('임시 자세')
})

it('waits for rig comparison approval before saving a setup change', async () => {
  const { click, type, press, host, writes, save } = await armAt12()
  await click('뼈대 설정')
  await type('-35')
  await press('KeyS', { shiftKey: true })
  expect(host.querySelector('[role="status"]')?.textContent).toContain('변경 비교')
  await save()
  expect(writes).toHaveLength(0)
  await click('변경 적용')
  await save()
  expect(writes[0].project.bones.find(b => b.id === 'armB')!.r).toBe(-35)
})

it.each([['r', ''], ['r', '1e999'], ['sx', '0'], ['sy', '-1']])(
  'blocks invalid %s input "%s" until Escape without adding history', async (channel, value) => {
    const { type, press, field, writes } = await armAt12()
    const original = field(channel).value
    await type(value, channel)
    await press('KeyS')
    expect(writes).toHaveLength(0)
    expect(field(channel).validationMessage).toBeTruthy()
    await press('Escape')
    expect(field(channel).value).toBe(original)
    await press('KeyS')
    expect(writes).toHaveLength(1)
    expect(writes[0].revision).toBe(0)
  })

it.each(['저장 (Ctrl+S)', '다른 이름으로 저장'])('protects invalid input after blur before %s', async title => {
  const { type, field, host, writes } = await armAt12()
  async function pointerClick(target: HTMLElement) {
    await act(async () => {
      target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))
      target.focus()
    })
    await act(async () => target.click())
  }
  async function store() {
    if (title === '다른 이름으로 저장') await pointerClick(host.querySelector<HTMLElement>('.menus summary')!)
    await pointerClick(host.querySelector<HTMLButtonElement>(`button[title^="${title}"]`)!)
  }
  await type('')
  await store()
  expect(writes).toHaveLength(0)
  expect(field().validationMessage).toBeTruthy()
  await type('-35.25')
  await store()
  expect(writes).toHaveLength(1)
  expect(idlePose(writes[0]).bones.armB.local.r).toBeCloseTo(-35.25, 5)
  expect(writes[0].revision).toBe(1)
})

it('leaves composing input untouched and ignores repeats and modal shortcuts', async () => {
  const { type, field, press, host, writes, click } = await armAt12()
  await type('-35')
  await press('KeyS', { repeat: true })
  await press('KeyS', { isComposing: true })
  await act(async () => {
    field().dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  })
  await press('KeyS')
  await click('저장 (Ctrl+S)')
  expect(writes).toHaveLength(0)
  await act(async () => {
    field().dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  })
  await press('Escape')
  await click('그리기 순서')
  expect(host.querySelector('dialog[open]')).toBeTruthy()
  await press('KeyS')
  expect(writes).toHaveLength(0)
  await click('순서 편집 취소')
  await press('KeyS')
  expect(writes[0].revision).toBe(0)
})

it('does not commit partially composed text on blur to the save button', async () => {
  const { type, field, host, writes, save } = await armAt12()
  const input = field()
  await type('-35')
  await act(async () => {
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  })
  const button = host.querySelector<HTMLButtonElement>('button[title="저장 (Ctrl+S)"]')!
  await act(async () => button.focus())
  await act(async () => button.click())
  expect(writes).toHaveLength(0)
  expect(host.querySelector('[role="status"]')?.textContent).not.toContain('미저장')
  await act(async () => {
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    input.focus()
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  await save()
  expect(writes).toHaveLength(1)
  expect(writes[0].revision).toBe(0)
})

it('discards a rejected field when opening another document on the same bone', async () => {
  const { type, press, field, click, writes, save } = await armAt12()
  await click('루미 예제 열기')
  await type('0', 'sx')
  await press('KeyS')
  expect(writes).toHaveLength(0)
  await click('루미 예제 열기')
  await save()
  expect(writes).toHaveLength(1)
  expect(field('sx').valueAsNumber).toBe(1)
})

it.each(['frame', 'clip'])('discards invalid scale when switching to another %s with the same scale', async target => {
  const { type, press, field, click, writes, save, host } = await armAt12()
  if (target === 'clip') await click('처음으로') // Isolate a clip change at frame zero.
  await type('0', 'sx')
  await press('KeyS')
  expect(writes).toHaveLength(0)
  expect(field('sx').validity.customError).toBe(true)
  await act(async () => field('sx').blur())
  await click(target === 'frame' ? '다음 프레임' : '기본 공격 ·')
  expect(host.querySelector('.readout b')?.textContent).toBe(target === 'frame' ? '13' : '0')
  await save()
  expect.soft(field('sx').valueAsNumber).toBe(1)
  expect.soft(field('sx').validity.customError).toBe(false)
  expect.soft(field('sx').hasAttribute('aria-invalid')).toBe(false)
  expect(writes.map(request => request.revision)).toEqual([0])
})

it('allows saving a rig lock after invalid input is disabled', async () => {
  const { type, press, field, click, writes, save } = await armAt12()
  await click('뼈대 설정')
  await type('0', 'sy')
  await press('KeyS')
  expect(writes).toHaveLength(0)
  await click('뼈 잠금')
  await save()
  expect(writes).toHaveLength(1)
  expect(field('sy').valueAsNumber).toBe(1)
  expect(writes[0].project.bones.find(b => b.id === 'armB')!.locked).toBe(true)
})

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
