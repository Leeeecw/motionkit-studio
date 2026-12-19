// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Container, Sprite } from 'pixi.js'
import App from '../src/App'

let scene:Container
vi.mock('pixi.js', async importOriginal => {
  const pixi = await importOriginal<typeof import('pixi.js')>()
  return {
    ...pixi,
    Texture: new Proxy(pixi.Texture, {
      get(target, prop, receiver) {
        if (prop === 'from') return () => pixi.Texture.from(document.createElement('canvas'))
        return Reflect.get(target, prop, receiver)
      },
    }),
    autoDetectRenderer: async () => ({
      canvas: document.createElement('canvas'), resize() {}, render(value:Container) { scene = value }, destroy() {},
    }),
  }
})
const host = document.createElement('div')
let root:ReturnType<typeof createRoot>
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root.render(<App />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const find = (selector:string) => host.querySelector<HTMLButtonElement>(selector)
const button = (title:string) => find('button[title^="' + title + '"]')
const click = (title:string) => act(async () => {
  expect(button(title)?.disabled,title).toBe(false)
  button(title)!.click()
})
const input = (label:string) => host.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!
const enter = (label:string,value:string) => act(async () => {
  const el = input(label)
  expect(el,label).toBeTruthy()
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value)
  el.dispatchEvent(new Event('input',{bubbles:true}))
  el.dispatchEvent(new KeyboardEvent('keydown',{code:'Enter',key:'Enter',bubbles:true}))
})
const choose = (label:string,value:string) => act(async () => {
  const el = host.querySelector<HTMLSelectElement>('select[aria-label="' + label + '"]')!
  expect(el,label).toBeTruthy()
  el.value = value
  el.dispatchEvent(new Event('change',{bubbles:true}))
})
const frame = () => find('.readout b')?.textContent
const goto = async (target:number) => {
  const lane = host.querySelector<HTMLDivElement>('.ruler .lane')!
  const end = Number(host.querySelector('.readout')?.textContent?.match(/\/\s*(\d+)/)?.[1])
  lane.getBoundingClientRect = () => ({left:0,width:end} as DOMRect)
  await act(async () => {
    lane.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerId:1,clientX:target}))
    lane.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0,pointerId:1,clientX:target}))
  })
  expect(frame()).toBe(String(target))
}

it.each(['mode', 'project'])('clears key selection, curve, conflict and track filter after a %s switch', async target => {
  const filter = () => button('선택한 뼈의 트랙만')?.getAttribute('aria-pressed')
  await click('선택한 뼈의 트랙만')
  expect(filter()).toBe('true')
  await act(async () => find('[data-track="head.r"] button[data-frame="0"]')!.click())
  await click('키 복사')
  await click('키 붙여넣기')
  expect(find('.art-error')).toBeTruthy()
  expect(find('.curve-preview svg[role="img"]')).toBeTruthy()
  if (target === 'mode') {
    await click('뼈대 설정')
    await click('애니메이션')
  } else {
    await click('새 프로젝트')
    expect(find('.parts .list')?.textContent).toContain('그림이 없습니다')
  }
  expect(find('.art-error')).toBeNull()
  expect(find('.curve-preview svg[role="img"]')).toBeNull()
  expect(button('선택 키 삭제')?.disabled).toBe(true)
  expect(filter()).toBe('false')
})

it('reveals the selected layer on selection and mode changes without scrolling on seek', async () => {
  const reveal = vi.spyOn(HTMLElement.prototype, 'scrollIntoView')
  await choose('애니메이션 뼈', 'armB')
  expect(reveal.mock.contexts).toContain(button('파츠 선택 · 오른팔'))
  reveal.mockClear()
  await click('다음 프레임')
  expect(reveal.mock.contexts).not.toContain(button('파츠 선택 · 오른팔'))
  await click('뼈대 설정')
  expect(reveal.mock.contexts).toContain(button('뼈 선택 · 오른팔'))
  expect(reveal.mock.contexts).toContain(button('슬롯 선택 · 오른팔'))
})

it('shows the applied Bezier control points in the read-only preview', async () => {
  await act(async () => find('[data-track="head.r"] button[data-frame="0"]')!.click())
  await click('곡선 편집')
  await click('베지어')
  await enter('X1','0.5')
  await enter('Y2','0.5')
  await click('곡선 적용')
  const lines = host.querySelectorAll('.curve-preview line')
  expect(Array.from(lines, line => [line.getAttribute('x2'),line.getAttribute('y2')]))
    .toEqual([['160','150'],['231','87']])
  expect(host.querySelectorAll('.curve-preview svg[role="img"] circle')).toHaveLength(4)
})

it('keeps the playhead legible when scrubbing through a ruler label', async () => {
  const labels = () => Array.from(host.querySelectorAll('.ruler .lane span'), el => el.textContent)
  await goto(1)
  expect(find('.ruler b')?.textContent).toBe('1')
  expect(labels()).not.toContain('0')
  await goto(15)
  expect(labels()).toContain('0')
  expect(find('.ruler b')?.textContent).toBe('15')
})

it('previews the selected interval, keeps its curve on cancel and clears selection across clips', async () => {
  const message = () => find('.right .curve-preview')?.textContent
  const graph = () => find('.right .curve-preview svg[role="img"]')
  expect(message()).toContain('키를 선택')
  await act(async () => find('[data-track="head.r"] button[data-frame="0"]')!.click())
  expect(message()).toContain('회전 · 0 → 30')
  expect(graph()).toBeTruthy()
  await click('곡선 편집')
  await click('유지')
  await click('곡선 취소')
  expect(message()).not.toContain('유지')
  await click('곡선 편집')
  await click('유지')
  await click('곡선 적용')
  expect(message()).toContain('유지')
  await click('기본 공격 ·')
  await click('대기 ·')
  expect(graph()).toBeNull()
  expect(button('선택 키 삭제')?.disabled).toBe(true)
})

it('clears the preview when selecting a different bone and explains unavailable intervals', async () => {
  const message = () => find('.curve-preview')?.textContent
  const key = (frame:number) => find('[data-track="head.r"] button[data-frame="'+frame+'"]')!
  await act(async () => key(60).click())
  expect(message()).toContain('마지막 키')
  await act(async () => { key(0).dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true})) })
  expect(message()).toContain('하나만')
  await act(async () => key(0).click())
  await choose('애니메이션 뼈','body')
  expect(button('곡선 편집')?.disabled).toBe(true)
  expect(message()).toContain('키를 선택')
  await choose('애니메이션 뼈','head')
  await click('뼈대 설정')
  await click('뼈 잠금')
  await click('애니메이션')
  await act(async () => key(0).click())
  expect(message()).toContain('잠긴 뼈')
  expect(button('곡선 편집')?.disabled).toBe(true)
})

it('keeps the inspector on the remaining key after toggling a second bone out of a group', async () => {
  await act(async () => find('[data-track="head.r"] button[data-frame="0"]')!.click())
  const toggleBody = () => act(async () => {
    find('[data-track="body.r"] button[data-frame="0"]')!.dispatchEvent(new MouseEvent('click',{bubbles:true,ctrlKey:true}))
  })
  await toggleBody()
  expect(find('.key-count')?.textContent).toBe('2개')
  await toggleBody()
  expect(host.querySelector<HTMLSelectElement>('[aria-label="애니메이션 뼈"]')?.value).toBe('head')
  expect(find('.curve-preview')?.textContent).toContain('회전 · 0 → 30')
})

it('opens the transport clip picker without seeking and duplicates the active clip', async () => {
  await goto(12)
  expect(find('.transport .clips')).toBeTruthy()
  await click('동작 선택')
  await click('동작 선택')
  expect(frame()).toBe('12')
  const count = host.querySelectorAll('.clips button').length
  await click('동작 선택')
  await click('동작 복제')
  expect(host.querySelectorAll('.clips button')).toHaveLength(count + 1)
  expect(find('[data-track="head.r"] button[data-frame="30"]')).toBeTruthy()
})

it('validates Bezier handles, updates the sampled rotation and undoes together', async () => {
  await act(async () => find('[data-track="head.r"] button[data-frame="0"]')!.click())
  await click('곡선 편집')
  await click('베지어')
  await enter('X1','0.9')
  expect(button('곡선 적용')?.disabled).toBe(true)
  await enter('X1','0')
  await enter('X2','0')
  await enter('Y1','1')
  await enter('Y2','1')
  await click('곡선 적용')
  await click('다음 프레임')
  expect(+input('회전 °').value).toBeLessThan(-3)
  await click('실행 취소')
  expect(+input('회전 °').value).toBeCloseTo(-0.0163,4)
})

const cancelDialog = () => act(async () => {
  const buttons = host.querySelectorAll<HTMLButtonElement>('dialog[open] button')
  Array.from(buttons).find(b => b.textContent === '취소')!.click()
})

it('keeps transform keys unselected after cancelling an event marker edit', async () => {
  await click('효과 이벤트')
  await enter('이벤트 프레임', '18')
  await click('이벤트 적용')
  await click('오른팔 · 회전 · 0프레임')
  expect(find('.key-count')?.textContent).toBe('1개')
  expect(find('.curve-preview svg[role="img"]')).toBeTruthy()
  await click('키 복사')

  await click('일반 공격 · 18프레임')
  expect(input('이벤트 프레임').value).toBe('18')
  await cancelDialog()
  expect(find('dialog[open]')).toBeNull()
  expect(frame()).toBe('18')
  expect(find('.key-count')?.textContent).toBe('0개')
  for (const t of [0, 30]) {
    expect(button('오른팔 · 회전 · ' + t + '프레임')?.getAttribute('aria-pressed')).toBe('false')
  }
  for (const title of ['선택 키 삭제', '선택 키 왼쪽', '선택 키 오른쪽', '키 복사', '곡선 편집 ·']) {
    expect(button(title)?.disabled, title).toBe(true)
  }
  expect(find('.curve-preview button')?.disabled).toBe(true)
  expect(find('.curve-preview svg[role="img"]')).toBeNull()
  expect(button('키 붙여넣기')?.disabled).toBe(false)
  expect(button('일반 공격 · 18프레임')).toBeTruthy()
  expect(find('[data-effect="attack_slash_start"]')).toBeTruthy()
  await click('실행 취소')
  expect(button('일반 공격 · 18프레임')).toBeNull()
})

it.each(['그리기 순서', '효과 이벤트'])('clears a Ctrl selection when opening %s without editing the clip', async lane => {
  await click('오른팔 · 회전 · 0프레임')
  await act(async () => {
    button('오른팔 · 회전 · 30프레임')!.dispatchEvent(new MouseEvent('click', {bubbles:true, ctrlKey:true}))
  })
  expect(find('.key-count')?.textContent).toBe('2개')
  await click(lane)
  await cancelDialog()
  expect(frame()).toBe('30')
  expect(find('.key-count')?.textContent).toBe('0개')
  expect(button('선택 키 삭제')?.disabled).toBe(true)
  expect(find('.save-state.dirty')).toBeNull()
  expect(button('실행 취소')?.disabled).toBe(true)
})

it('edits and deletes events, previews their positions and keys the helper independently', async () => {
  await click('기본 공격 ·')
  await click('일반 공격 · 13프레임')
  await enter('이벤트 프레임','12')
  await click('이벤트 적용')
  expect(frame()).toBe('12')
  expect(button('일반 공격 · 12프레임')?.title).toContain('0.4초')
  const marker = () => find('[data-effect="attack_slash_start"]')
  expect(marker()).toBeTruthy()
  const previous = marker()!.getAttribute('transform')
  await click('이전 프레임')
  expect(marker()).toBeNull()
  await click('다음 프레임')
  await click('효과 이벤트')
  await click('공격 효과 위치')
  await enter('위치 X','45')
  expect(find('[data-track="slash_anchor.x"] button[data-frame="12"]')).toBeTruthy()
  expect(marker()!.getAttribute('transform')).not.toBe(previous)
  await click('효과 이벤트')
  await choose('이벤트 종류','cast_eyes_start')
  await click('이벤트 적용')
  expect(find('[data-effect="cast_eyes_start"]')).toBeTruthy()
  await click('눈 효과 · 12프레임')
  await click('이벤트 삭제')
  expect(find('[data-effect="cast_eyes_start"]')).toBeNull()
  expect(marker()).toBeTruthy()
  await click('실행 취소')
  expect(find('[data-effect="cast_eyes_start"]')).toBeTruthy()
})

it('seeks an exact integer event without rounding its seconds up to the next frame', async () => {
  await click('효과 이벤트')
  await enter('이벤트 프레임','31')
  await click('이벤트 적용')
  await click('이전 프레임')
  await click('일반 공격 · 31프레임')
  expect(frame()).toBe('31')
  expect(input('이벤트 프레임').value).toBe('31')
})

it('seeks and activates stretched frame 18 and starts a new effect after the simultaneous clear', async () => {
  await click('동작 추가')
  for (const name of ['attack_slash_start','clear_vfx']) {
    await click('효과 이벤트')
    await choose('이벤트 종류',name)
    await enter('이벤트 프레임','12')
    await click('이벤트 적용')
  }
  await click('동작 설정')
  await enter('종료 프레임','45')
  await choose('길이 변경','stretch')
  await click('동작 변경 적용')
  await click('일반 공격 · 18프레임')
  expect(frame()).toBe('18')
  expect(input('이벤트 프레임').value).toBe('18')
  expect(find('[data-effect="attack_slash_start"]')).toBeTruthy()
  await click('이벤트 적용')
  await click('효과 이벤트')
  await choose('이벤트 종류','cast_eyes_start')
  await click('이벤트 적용')
  expect(find('[data-effect="cast_eyes_start"]')).toBeTruthy()
  await click('다음 프레임')
  expect(find('[data-effect="cast_eyes_start"]')).toBeTruthy()
})

it('loops the preview at half speed, compares both poses, and leaves setup and file clean', async () => {
  await choose('재생 속도','0.5')
  await click('반복과 표시')
  await enter('반복 시작','10')
  await enter('반복 끝','20')
  for (const name of ['이전 자세','다음 자세','바닥선','발 위치']) await act(async () => input(name).click())
  await enter('자세 간격','2')
  await enter('자세 불투명도','35')
  await click('미리보기 적용')
  expect(find('.ground-line')).toBeTruthy()
  expect(host.querySelectorAll('.foot-marker')).toHaveLength(2)
  expect(scene.children.filter(layer => layer.alpha === 0.35)).toHaveLength(2)
  let tick:FrameRequestCallback
  vi.spyOn(performance,'now').mockReturnValue(1000)
  vi.stubGlobal('requestAnimationFrame',(callback:FrameRequestCallback) => { tick = callback; return 1 })
  await click('재생 (')
  await act(async () => tick(2000))
  expect(frame()).toBe('15')
  await act(async () => tick(3000))
  expect(frame()).toBe('10')
  await click('끝으로')
  expect(frame()).toBe('60')
  expect(find('.save-state.dirty')).toBeNull()
  await click('뼈대 설정')
  expect(find('.ground-line')).toBeNull()
  expect(scene.children.filter(layer => layer.alpha === 0.35)).toHaveLength(0)
})

it('preserves ghost gap across key mode and leaves document clean on cancel', async () => {
  await click('반복과 표시')
  await enter('자세 간격', '4')
  await click('미리보기 적용')

  await click('반복과 표시')
  await choose('자세 기준', 'keys')
  expect(input('자세 간격').disabled).toBe(true)
  await click('미리보기 적용')

  await click('반복과 표시')
  const mode = () => host.querySelector<HTMLSelectElement>('select[aria-label="자세 기준"]')!
  expect(mode().value).toBe('keys')
  expect(input('자세 간격').disabled).toBe(true)

  await choose('자세 기준', 'interval')
  const gap = input('자세 간격')
  expect(gap.disabled).toBe(false)
  expect(gap.value).toBe('4')

  await act(async () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === '취소')!.click())
  await click('반복과 표시')
  expect(mode().value).toBe('keys')
  expect(input('자세 간격').disabled).toBe(true)
  expect(find('.save-state.dirty')).toBeNull()
  expect(button('실행 취소')?.disabled).toBe(true)
})

it('renders neighboring key poses in key mode and hides missing directions or empty clips', async () => {
  const poses = () => scene.children[2].children.map(s => ({ x: s.x, y: s.y }))
  const layerPoses = (index: number) => scene.children[index].children.map(s => ({ x: s.x, y: s.y }))

  await click('동작 추가')
  await enter('위치 X', '10')
  await goto(8)
  await enter('위치 X', '25')
  const pose8 = poses()
  await goto(23)
  await enter('위치 X', '40')
  const pose23 = poses()
  await goto(0)
  const pose0 = poses()

  expect(pose8.length).toBeGreaterThan(0)
  expect(pose8).not.toEqual(pose0)
  expect(pose23).not.toEqual(pose8)

  await goto(10)
  await click('반복과 표시')
  for (const name of ['이전 자세', '다음 자세']) await act(async () => input(name).click())
  await choose('자세 기준', 'keys')
  await enter('자세 불투명도', '35')
  await click('미리보기 적용')

  const ghosts = () => scene.children.filter(g => g.visible && g.alpha === 0.35)
  expect(ghosts()).toHaveLength(2)
  expect(layerPoses(0)).toEqual(pose8)
  expect(layerPoses(1)).toEqual(pose23)

  await goto(8)
  await click('반복과 표시')
  await act(async () => input('다음 자세').click())
  await click('미리보기 적용')
  expect(ghosts()).toHaveLength(1)
  expect(scene.children[0].visible).toBe(true)
  expect(scene.children[1].visible).toBe(false)
  expect(layerPoses(0)).toEqual(pose0)

  await goto(9)
  expect(layerPoses(0)).toEqual(pose8)
  await act(async () => find('[data-track="head.x"] button[data-frame="8"]')!.click())
  await click('선택 키 오른쪽으로 한 프레임')
  await goto(9)
  expect(layerPoses(0)).toEqual(pose0)
  await click('실행 취소')
  await goto(9)
  expect(layerPoses(0)).toEqual(pose8)

  await click('동작 추가')
  expect(ghosts()).toHaveLength(0)

  await click('효과 이벤트')
  await click('이벤트 적용')
  expect(ghosts()).toHaveLength(0)
})

it('previews keyed draw order independently across main and ghost layers without recreating sprites', async () => {
  await click('동작 추가')
  const layers = [0, 1, 2].map(index => ({
    arm: scene.children[index].children[3],
    body: scene.children[index].children[4],
  }))
  const orderOf = (index: number) => {
    const children = scene.children[index].children
    return children.indexOf(layers[index].arm) > children.indexOf(layers[index].body) ? 'front' : 'behind'
  }
  const initialSprites = new Set(scene.children[2].children)

  await goto(8)
  await enter('위치 X', '25')
  await goto(23)
  await enter('위치 X', '40')

  await goto(12)
  await click('그리기 순서')
  await click('오른팔 앞으로')
  await click('순서 기록')
  await goto(24)
  await click('그리기 순서')
  await click('기본 순서')
  await click('순서 기록')

  // Key ghost mode at frame 10: current (10) & prev (8) have arm behind body; next (23) has arm in front.
  await goto(10)
  await click('반복과 표시')
  for (const name of ['이전 자세', '다음 자세']) await act(async () => input(name).click())
  await choose('자세 기준', 'keys')
  await click('미리보기 적용')
  expect(orderOf(2)).toBe('behind')
  expect(orderOf(0)).toBe('behind')
  expect(orderOf(1)).toBe('front')

  // Interval mode with gap 13 at frame 10: next layer samples frame 23 (arm in front).
  await click('반복과 표시')
  await choose('자세 기준', 'interval')
  await enter('자세 간격', '13')
  await act(async () => input('이전 자세').click())
  await click('미리보기 적용')
  expect(orderOf(2)).toBe('behind')
  expect(orderOf(1)).toBe('front')

  // Forward to 24 (base order) and reverse scrub 24 -> 12 -> 11.
  await goto(24)
  expect(orderOf(2)).toBe('behind')
  await goto(12)
  expect(orderOf(2)).toBe('front')
  await goto(11)
  expect(orderOf(2)).toBe('behind')
  expect(new Set(scene.children[2].children)).toEqual(initialSprites)

  // Undo & redo update rendered order; clip switch uses each clip's own order; setup uses base order.
  await goto(12)
  expect(orderOf(2)).toBe('front')
  await click('실행 취소')
  await click('실행 취소')
  expect(orderOf(2)).toBe('behind')
  await click('다시 실행')
  expect(orderOf(2)).toBe('front')

  await click('대기 ·')
  await goto(12)
  expect(orderOf(2)).toBe('behind')
  await click('새 동작 ·')
  await goto(12)
  expect(orderOf(2)).toBe('front')

  await click('뼈대 설정')
  expect(orderOf(2)).toBe('behind')
  await click('슬롯 선택 · 오른팔')
  await click('슬롯 잠금')
  await click('애니메이션')
  await click('그리기 순서')
  expect(button('오른팔 앞으로')?.disabled).toBe(true)
  expect(button('오른팔 뒤로')?.disabled).toBe(true)
  await click('순서 편집 취소')
})

it('pauses playback on opening order editor and separates animation order from setup order', async () => {
  let rafId = 0
  let pendingRaf: { id: number, cb: FrameRequestCallback } | null = null
  vi.spyOn(performance, 'now').mockReturnValue(1000)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    const id = ++rafId
    pendingRaf = { id, cb }
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (id: number) => {
    if (pendingRaf?.id === id) pendingRaf = null
  })

  const orderOf = () => {
    const children = scene.children[2].children as Sprite[]
    const arm = children.find(s => Math.abs(s.anchor.x - 44 / 92) < 1e-4)!
    const body = children.find(s => Math.abs(s.anchor.x - 94 / 191) < 1e-4)!
    return children.indexOf(arm) > children.indexOf(body) ? 'front' : 'behind'
  }

  await click('재생 (')
  await act(async () => pendingRaf?.cb(1400))
  expect(frame()).toBe('12')

  await click('그리기 순서')
  expect(button('재생 (')).toBeTruthy()
  expect(pendingRaf).toBeNull()
  await act(async () => pendingRaf?.cb(1800))
  expect(frame()).toBe('12')

  await click('오른팔 앞으로')
  await click('순서 기록')
  expect(orderOf()).toBe('front')

  await click('뼈대 설정')
  expect(orderOf()).toBe('behind')
  await click('애니메이션')
  expect(frame()).toBe('12')
  expect(orderOf()).toBe('front')
  expect(button('재생 (')).toBeTruthy()
})
