// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import App from '../src/App'
import { editClip } from '../src/timeline/edit'

vi.mock('../src/timeline/edit', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/timeline/edit')>()
  return { ...actual, editClip: vi.fn(actual.editClip) }
})

vi.mock('pixi.js', async importOriginal => ({
  ...await importOriginal<typeof import('pixi.js')>(),
  autoDetectRenderer: async () => ({
    canvas: document.createElement('canvas'), resize() {}, render() {}, destroy() {},
  }),
}))

async function editor(run: () => Promise<void>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () => root.render(<App />))
    await run()
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
}

const button = (title:string) => document.querySelector<HTMLButtonElement>('button[title^="' + title + '"]')
const click = (title:string) => act(async () => {
  expect(button(title)?.disabled,title).toBe(false)
  button(title)!.click()
})
const field = (label:string) => document.querySelector<HTMLInputElement>('input[aria-label="' + label + '"]')!
const enter = (label:string, value:string) => act(async () => {
  const el = field(label)
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(el,value)
  el.dispatchEvent(new Event('input',{bubbles:true}))
  el.dispatchEvent(new KeyboardEvent('keydown',{code:'Enter', key:'Enter', bubbles:true}))
})
const frame = () => document.querySelector('.readout b')?.textContent
it('changes stage tools and absolute scale without replacing the canvas', () => editor(async () => {
  const canvas = document.querySelector('.surface canvas')
  expect(canvas).toBeTruthy()
  await click('위치 도구')
  expect(document.querySelector('.rig-handles circle')).toBeTruthy()
  expect(document.querySelector('.rig-handles .rotate')).toBeNull()
  await click('회전 도구')
  expect(document.querySelector('.rig-handles .rotate')).toBeTruthy()
  await click('화면 이동')
  expect(document.querySelector('.rig-handles, .rig-pick')).toBeNull()
  await click('선택 도구')
  expect(document.querySelector('.rig-pick')).toBeTruthy()
  await click('크기 입력')
  expect(document.activeElement).toBe(field('크기 X'))
  const zoom = document.querySelector<HTMLSelectElement>('select[aria-label="확대율"]')!
  expect(zoom.closest('.viewport')).toBeNull()
  for (const percent of [50,100,200]) {
    await act(async () => {
      zoom.value = String(percent)
      zoom.dispatchEvent(new Event('change',{bubbles:true}))
    })
    expect(document.querySelector('.status-bar')?.textContent).toContain(percent + '%')
  }
  expect(document.querySelector('.surface canvas')).toBe(canvas)
}))
it('keeps zoom monotonic beyond the relative range of a tiny fitted viewport', () => editor(async () => {
  const zoom = document.querySelector<HTMLSelectElement>('select[aria-label="확대율"]')!
  await act(async () => {
    zoom.value = '200'
    zoom.dispatchEvent(new Event('change',{bubbles:true}))
  })
  await click('확대')
  expect(Number(zoom.value)).toBeGreaterThanOrEqual(200)
  await act(async () => {
    document.querySelector('.viewport')!.dispatchEvent(new WheelEvent('wheel',{deltaY:-1,bubbles:true}))
  })
  expect(Number(zoom.value)).toBeGreaterThanOrEqual(200)
  await click('축소')
  expect(Number(zoom.value)).toBe(160)
}))
it('never reverses zoom direction if a resize changes the fit scale', async () => {
  let resize: () => void
  vi.stubGlobal('ResizeObserver', class {
    constructor(private callback: ResizeObserverCallback) {}
    observe(target: Element) {
      if (target.matches('.surface')) resize = () => this.callback([
        { contentRect: new DOMRect(0,0,2,2) } as ResizeObserverEntry,
      ], this)
    }
    unobserve() {}
    disconnect() {}
  })
  await editor(async () => {
    const zoom = document.querySelector<HTMLSelectElement>('select[aria-label="확대율"]')!
    await act(async () => {
      zoom.value = '200'
      zoom.dispatchEvent(new Event('change',{bubbles:true}))
    })
    await act(async () => resize())
    const before = Number(zoom.value)
    await click('확대')
    expect(Number(zoom.value)).toBeGreaterThanOrEqual(before)
  })
})
it('clears the entire viewport for lasso starts while keeping zoom accessible', () => editor(async () => {
  const canvas = document.querySelector('.surface canvas')
  await click('올가미로 파츠 분리')
  expect(document.querySelector('.art-overlay.lasso')).toBeTruthy()
  expect(document.querySelector('.stage-zoom.docked')).toBeTruthy()
  await click('확대')
  await click('도구 닫기')
  expect(document.querySelector('.stage-zoom.docked')).toBeNull()
  expect(document.querySelector('.surface canvas')).toBe(canvas)
}))
const goto = async (target:number) => {
  const lane = document.querySelector<HTMLDivElement>('.ruler .lane')!
  const end = Number(document.querySelector('.readout')?.textContent?.match(/\/\s*(\d+)/)?.[1])
  lane.getBoundingClientRect = () => ({left:0,width:end} as DOMRect)
  await act(async () => {
    lane.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,button:0,pointerId:1,clientX:target}))
    lane.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,button:0,pointerId:1,clientX:target}))
  })
  expect(frame()).toBe(String(target))
}
const mark = (track:string, frame:number) => document.querySelector<HTMLButtonElement>(
  '[data-track="' + track + '"] button[data-frame="' + frame + '"]')

it('holds manual edits until explicitly recorded or cancelled, then undoes the entire pose once', () => editor(async () => {
  await click('자동 키')
  await enter('위치 X','18')
  await enter('회전 °','720')
  expect(field('위치 X').value).toBe('18')
  expect(button('다음 프레임')?.disabled).toBe(true)
  expect(button('뼈대 설정')?.disabled).toBe(true)
  expect(button('저장')?.disabled).toBe(true)
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyN',ctrlKey:true}))
    window.dispatchEvent(new KeyboardEvent('keydown',{code:'End'}))
  })
  expect(frame()).toBe('0')
  expect(field('회전 °').value).toBe('720')
  await click('임시 자세 취소')
  expect(field('위치 X').value).toBe('5')
  await enter('위치 X','30')
  await enter('크기 Y','2')
  await click('키 기록')
  expect(mark('head.sy',0)).toBeTruthy()
  await click('실행 취소')
  expect(mark('head.sy',0)).toBeFalsy()
  expect(field('위치 X').value).toBe('5')
}))

it('auto-keys numeric and direct animation edits without changing setup', () => editor(async () => {
  await click('다음 프레임')
  await enter('회전 °','730')
  expect(mark('head.r',1)).toBeTruthy()
  expect(mark('head.x',1)).toBeFalsy()
  await click('뼈대 표시')
  const pointer = (type:string,x:number) => act(async () => {
    document.querySelector('.rig-handles circle:last-child')!.dispatchEvent(new PointerEvent(type,{
      bubbles:true, pointerId:1, clientX:x, clientY:10,
    }))
  })
  await pointer('pointerdown',0)
  await pointer('pointermove',10)
  await pointer('pointercancel',10)
  expect(mark('head.x',1)).toBeFalsy()
  await pointer('pointerdown',0)
  await pointer('pointermove',12)
  await pointer('pointerup',12)
  expect(mark('head.x',1)).toBeTruthy()
  await click('실행 취소')
  expect(mark('head.x',1)).toBeFalsy()
  expect(field('회전 °').value).toBe('730')
  await click('뼈대 설정')
  expect(field('위치 X').value).toBe('5')
  await click('뼈 잠금')
  await click('애니메이션')
  expect(field('위치 X').disabled).toBe(true)
}))

it('copies through the overflow menu and returns focus without losing the selected key', () => editor(async () => {
  await act(async () => mark('head.x',0)!.click())
  await click('키 편집 더보기')
  const more = button('키 편집 더보기')!
  expect(more.getAttribute('aria-expanded')).toBe('true')
  await click('키 복사')
  expect(more.getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(more)
  expect(mark('head.x',0)?.getAttribute('aria-pressed')).toBe('true')
  await click('다음 프레임')
  await click('키 편집 더보기')
  await click('키 붙여넣기')
  expect(mark('head.x',1)?.getAttribute('aria-pressed')).toBe('true')
}))

it('selects a rectangle, moves, copies, pastes and deletes a group with one undo per action', () => editor(async () => {
  await act(async () => mark('head.x',0)!.click())
  await act(async () => {mark('head.r',30)!.dispatchEvent(new MouseEvent('click',{bubbles:true,shiftKey:true}))})
  await click('선택 키 오른쪽')
  expect(mark('head.x',1)).toBeTruthy()
  expect(mark('head.y',31)).toBeTruthy()
  expect(mark('head.r',1)).toBeTruthy()
  expect(mark('body.r',1)).toBeFalsy()
  await click('키 복사')
  await click('동작 추가')
  await click('키 붙여넣기')
  expect(mark('head.x',0)).toBeTruthy()
  expect(mark('head.r',30)).toBeTruthy()
  await click('선택 키 삭제')
  expect(mark('head.x',0)).toBeFalsy()
  await click('실행 취소')
  expect(mark('head.r',30)).toBeTruthy()
  await click('다음 키')
  expect(frame()).toBe('30')
  await click('이전 키')
  expect(frame()).toBe('0')
}))

it('excludes keys hidden by a single bone filter from edits', () => editor(async () => {
  await click('선택한 뼈의 트랙만')
  await act(async () => mark('head.x',0)!.click())
  await act(async () => {
    const el = document.querySelector<HTMLSelectElement>('select[aria-label="애니메이션 뼈"]')!
    el.value = 'body'
    el.dispatchEvent(new Event('change',{bubbles:true}))
  })
  expect(button('선택 키 삭제')?.disabled).toBe(true)
}))

it('keeps Lumi attack intact after length conflicts, then applies settings in one undo step', () => editor(async () => {
  await act(async () => document.querySelectorAll<HTMLButtonElement>('.clips button')[1].click())
  await click('동작 설정')
  await enter('종료 프레임','20')
  await click('동작 변경 적용')
  expect(document.querySelector('dialog[open] [role="alert"]')?.textContent).toContain('26')
  await click('동작 변경 취소')
  expect(mark('head.r',26)).toBeTruthy()
  await click('동작 설정')
  await enter('표시 이름','검술')
  await enter('종료 프레임','52')
  await click('동작 변경 적용')
  expect(document.querySelector('.clips [aria-pressed="true"]')?.textContent).toContain('검술')
  await click('끝으로')
  expect(frame()).toBe('52')
  await click('실행 취소')
  expect(frame()).toBe('26')
  expect(document.querySelector('.clips [aria-pressed="true"]')?.textContent).toContain('기본 공격')
}))

it('clears transform selection on an order marker while keeping the keys and clipboard', () => editor(async () => {
  await goto(12)
  await click('그리기 순서')
  await click('오른팔 앞으로')
  await click('순서 기록')
  await click('오른팔 · 회전 · 0프레임')
  expect(document.querySelector('.key-count')?.textContent).toBe('1개')
  expect(button('곡선 편집 ·')?.disabled).toBe(false)
  await click('키 복사')

  await click('그리기 순서 · 12프레임')
  expect(frame()).toBe('12')
  expect(document.querySelector('.key-count')?.textContent).toBe('0개')
  for (const t of [0, 30]) expect(mark('armB.r', t)?.getAttribute('aria-pressed')).toBe('false')
  for (const title of ['선택 키 삭제', '선택 키 왼쪽', '선택 키 오른쪽', '키 복사', '곡선 편집 ·']) {
    expect(button(title)?.disabled, title).toBe(true)
  }
  expect(document.querySelector<HTMLButtonElement>('.curve-preview button')?.disabled).toBe(true)
  expect(document.querySelector('.curve-preview svg[role="img"]')).toBeNull()
  expect(mark('그리기 순서', 12)).toBeTruthy()

  await click('키 붙여넣기')
  expect(mark('armB.r', 12)?.getAttribute('aria-pressed')).toBe('true')
  expect(field('회전 °').value).toBe('-25')
  await click('실행 취소')
  expect(mark('armB.r', 12)).toBeNull()
  await click('실행 취소')
  expect(mark('그리기 순서', 12)).toBeNull()
}))

it('records, moves, deletes and undoes draw order keys from the timeline', () => editor(async () => {
  await goto(12)
  await click('그리기 순서')
  expect(document.querySelector('dialog[open]')?.textContent).toContain('순서 키를 저장하면 구버전에서 열 수 없습니다')
  await click('오른팔 앞으로')
  await click('순서 기록')
  expect(mark('그리기 순서', 12)).toBeTruthy()
  expect(button('키 복사')?.disabled).toBe(true)
  expect(button('선택 키 삭제')?.disabled).toBe(true)
  expect(button('곡선 편집')?.disabled).toBe(true)
  expect(document.querySelector('.key-count')?.textContent).toBe('0개')

  await goto(24)
  await click('그리기 순서')
  expect(document.querySelector('dialog[open]')?.textContent).not.toContain('순서 키를 저장하면 구버전에서 열 수 없습니다')
  await click('기본 순서')
  await click('순서 기록')
  expect(mark('그리기 순서', 24)).toBeTruthy()

  // Unsaved draft and dialog are discarded on clip switch without marking clip dirty.
  await goto(6)
  await click('그리기 순서')
  await click('오른팔 앞으로')
  await click('기본 공격 ·')
  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(mark('그리기 순서', 6)).toBeNull()
  await click('대기 ·')

  // Clicking a key dot seeks to its frame; moving onto an existing key surfaces conflictMessage.
  await act(async () => mark('그리기 순서', 12)!.click())
  expect(frame()).toBe('12')
  await click('그리기 순서')
  await enter('이동 프레임', '24')
  await click('순서 키 이동')
  expect(document.querySelector('[role="alert"]')?.textContent).toContain('그리기 순서 · 24프레임')
  expect(mark('그리기 순서', 12)).toBeTruthy()

  await enter('이동 프레임', '15')
  await click('순서 키 이동')
  expect(frame()).toBe('15')
  expect(mark('그리기 순서', 12)).toBeNull()
  expect(mark('그리기 순서', 15)).toBeTruthy()

  await click('그리기 순서')
  await click('순서 키 삭제')
  expect(mark('그리기 순서', 15)).toBeNull()
  await click('실행 취소')
  expect(mark('그리기 순서', 15)).toBeTruthy()
  await click('실행 취소')
  expect(mark('그리기 순서', 12)).toBeTruthy()
  await click('다시 실행')
  expect(mark('그리기 순서', 15)).toBeTruthy()
}))

it('navigates and loops order-only clips and respects slot locks', () => editor(async () => {
  await click('동작 추가')
  expect(button('첫 자세')?.disabled).toBe(true)
  expect(button('이전 키')?.disabled).toBe(true)
  expect(button('다음 키')?.disabled).toBe(true)

  for (let i = 0; i < 5; i++) await click('다음 프레임')
  await click('그리기 순서')
  await click('오른팔 앞으로')
  await click('순서 기록')
  expect(button('첫 자세')?.disabled).toBe(false)

  await click('처음으로')
  expect(frame()).toBe('0')
  await click('다음 키')
  expect(frame()).toBe('5')
  await click('끝으로')
  await click('이전 키')
  expect(frame()).toBe('5')

  await click('첫 자세')
  expect(mark('그리기 순서', 30)).toBeTruthy()

  await click('뼈대 설정')
  await click('슬롯 선택 · 오른팔')
  await click('슬롯 잠금')
  await click('애니메이션')
  await click('그리기 순서')
  expect(button('오른팔 앞으로')?.disabled).toBe(true)
  expect(button('오른팔 뒤로')?.disabled).toBe(true)
  expect(button('몸통 앞으로')?.disabled).toBe(false)
  await click('순서 편집 취소')
}))

it('stops playback and freezes frame when opening order editor', () => editor(async () => {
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

  await click('재생 (')
  expect(button('일시 정지')).toBeTruthy()
  await act(async () => pendingRaf?.cb(1400))
  expect(frame()).toBe('12')

  await click('그리기 순서')
  expect(button('재생 (')).toBeTruthy()
  expect(button('일시 정지')).toBeNull()
  expect(pendingRaf).toBeNull()
  await act(async () => pendingRaf?.cb(1800))
  expect(frame()).toBe('12')
  expect(document.querySelector('dialog[open] h2')?.textContent).toContain('12프레임')

  await click('오른팔 앞으로')
  await click('순서 편집 취소')
  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(mark('그리기 순서', 12)).toBeNull()
  expect(document.querySelector('.save-state.dirty')).toBeNull()
  expect(button('재생 (')).toBeTruthy()

  await click('재생 (')
  expect(button('일시 정지')).toBeTruthy()
  await click('그리기 순서')
  expect(button('재생 (')).toBeTruthy()
  expect(pendingRaf).toBeNull()
  await act(async () => pendingRaf?.cb(1800))
  expect(frame()).toBe('12')
  await click('오른팔 앞으로')
  await click('순서 기록')
  expect(mark('그리기 순서', 12)).toBeTruthy()
  expect(button('재생 (')).toBeTruthy()
}))

it('preserves draft order across moveOrder, shows conflicts inside dialog, and skips no-op undo', () => editor(async () => {
  const orderNames = () => Array.from(document.querySelectorAll('dialog[open] .order-row span')).map(el => el.textContent)
  const armAhead = () => {
    const names = orderNames()
    return names.indexOf('오른팔') < names.indexOf('몸통')
  }

  // Prior step in undo history so we can verify no-op move adds no undo entry.
  await enter('위치 X', '10')

  await goto(12)
  await click('그리기 순서')
  await click('순서 기록')
  expect(mark('그리기 순서', 12)).toBeTruthy()

  // Same frame with unchanged order is a no-op (no extra undo step).
  await click('그리기 순서')
  await click('순서 키 이동')
  expect(document.querySelector('dialog[open]')).toBeNull()
  await click('실행 취소')
  expect(mark('그리기 순서', 12)).toBeNull()
  await goto(0)
  expect(field('위치 X').value).toBe('10')
  await goto(12)

  // Setup keys at 12 (base) and 24 (base).
  await click('그리기 순서')
  await click('순서 기록')
  await goto(24)
  await click('그리기 순서')
  await click('순서 기록')

  // Conflict move preserves edited draft order and renders error inside dialog.
  await act(async () => mark('그리기 순서', 12)!.click())
  await click('그리기 순서')
  expect(armAhead()).toBe(false)
  await click('오른팔 앞으로')
  expect(armAhead()).toBe(true)
  await enter('이동 프레임', '24')
  await click('순서 키 이동')

  const dialogAlert = document.querySelector('dialog[open] [role="alert"]')
  expect(dialogAlert?.textContent).toContain('그리기 순서 · 24프레임')
  expect(document.querySelector('.art-error')).toBeNull()
  expect(armAhead()).toBe(true)

  // Changing target to 18 clears error, moves key, and preserves edited order.
  await enter('이동 프레임', '18')
  expect(document.querySelector('dialog[open] [role="alert"]')).toBeNull()
  await click('순서 키 이동')
  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(frame()).toBe('18')
  expect(mark('그리기 순서', 12)).toBeNull()
  expect(mark('그리기 순서', 18)).toBeTruthy()

  await click('그리기 순서')
  expect(armAhead()).toBe(true)
  await click('순서 편집 취소')

  // Single undo restores both frame 12 and original order; redo restores frame 18 and updated order.
  await click('실행 취소')
  expect(mark('그리기 순서', 18)).toBeNull()
  expect(mark('그리기 순서', 12)).toBeTruthy()
  await act(async () => mark('그리기 순서', 12)!.click())
  await click('그리기 순서')
  expect(armAhead()).toBe(false)
  await click('순서 편집 취소')

  await click('다시 실행')
  expect(mark('그리기 순서', 12)).toBeNull()
  expect(mark('그리기 순서', 18)).toBeTruthy()
  await act(async () => mark('그리기 순서', 18)!.click())
  await click('그리기 순서')
  expect(armAhead()).toBe(true)
  await click('순서 편집 취소')
}))

it('evaluates editClip once per moveOrder action across no-op, conflict, and success', () => editor(async () => {
  const orderNames = () => Array.from(document.querySelectorAll('dialog[open] .order-row span')).map(el => el.textContent)
  const armAhead = () => {
    const names = orderNames()
    return names.indexOf('오른팔') < names.indexOf('몸통')
  }

  // Create prior undo entry and order keys at frames 12 and 24.
  await enter('위치 X', '10')
  await goto(12)
  await click('그리기 순서')
  await click('순서 기록')
  await goto(24)
  await click('그리기 순서')
  await click('순서 기록')

  // 3. Same-frame no-op moveOrder calls editClip once and creates 0 undo history entries.
  await act(async () => mark('그리기 순서', 12)!.click())
  await click('그리기 순서')
  vi.mocked(editClip).mockClear()
  await click('순서 키 이동')
  expect(editClip).toHaveBeenCalledTimes(1)
  expect(document.querySelector('dialog[open]')).toBeNull()
  // Undo removes the key at 24 (the last real edit), leaving frame 12 intact -> confirms 0 undo entries added.
  await click('실행 취소')
  expect(mark('그리기 순서', 24)).toBeNull()
  expect(mark('그리기 순서', 12)).toBeTruthy()
  await click('다시 실행')
  expect(mark('그리기 순서', 24)).toBeTruthy()

  // 2. Conflicting moveOrder to frame 24 calls editClip once, shows dialog alert, preserves draft, leaves .art-error absent.
  await act(async () => mark('그리기 순서', 12)!.click())
  await click('그리기 순서')
  await click('오른팔 앞으로')
  expect(armAhead()).toBe(true)
  await enter('이동 프레임', '24')
  vi.mocked(editClip).mockClear()
  await click('순서 키 이동')
  expect(editClip).toHaveBeenCalledTimes(1)
  expect(document.querySelector('dialog[open] [role="alert"]')?.textContent).toContain('그리기 순서 · 24프레임')
  expect(document.querySelector('.art-error')).toBeNull()
  expect(armAhead()).toBe(true)

  // 1. Successful moveOrder to frame 18 calls editClip once.
  await enter('이동 프레임', '18')
  vi.mocked(editClip).mockClear()
  await click('순서 키 이동')
  expect(editClip).toHaveBeenCalledTimes(1)
  expect(document.querySelector('dialog[open]')).toBeNull()
  expect(frame()).toBe('18')
  expect(mark('그리기 순서', 12)).toBeNull()
  expect(mark('그리기 순서', 18)).toBeTruthy()
}))
