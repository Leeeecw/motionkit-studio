import { expect, it } from 'vitest'
import { orderAt, validOrderKeys, withSlots } from '../src/animation/slotOrder'
import { createProject, type Slot } from '../src/project/model'

it('첫 키 전에는 기본 순서, 이후에는 마지막 키를 사용한다', () => {
  const base = ['arm', 'body'], front = ['body', 'arm']
  const keys = [{ frame: 12, ids: front }, { frame: 24, ids: base }]
  expect([11, 12, 23, 24].map(f => orderAt(base, keys, f)))
    .toEqual([base, front, front, base])
  expect(orderAt(base, [], 12)).toEqual(base)
  const at12 = orderAt(base, keys, 12)
  at12.reverse()
  expect(front).toEqual(['body', 'arm'])
})

it('순서 키의 시간과 슬롯 순열을 검증한다', () => {
  const base = ['arm', 'body']
  expect(validOrderKeys(base, [{ frame: 0, ids: base }, { frame: 60, ids: ['body', 'arm'] }], 60)).toBe(true)
  expect(validOrderKeys(base, [], 60)).toBe(true)
  for (const bad of [
    null,
    [null],
    [{ frame: -1, ids: base }],
    [{ frame: 1.5, ids: base }],
    [{ frame: 61, ids: base }],
    [{ frame: 12, ids: base }, { frame: 12, ids: ['body', 'arm'] }],
    [{ frame: 12, ids: base }, { frame: 6, ids: ['body', 'arm'] }],
    [{ frame: 12, ids: ['arm', 'arm'] }],
    [{ frame: 12, ids: ['arm'] }],
    [{ frame: 12, ids: ['arm', 'body', 'extra'] }],
    [{ frame: 12, ids: ['arm', 'missing'] }],
    [{ frame: 12, ids: ['arm', 123] }],
  ]) {
    expect(validOrderKeys(base, bad, 60)).toBe(false)
  }
})

it('슬롯 추가·분할·삭제 시 기존 순서를 보존해 그리기 순서 키를 갱신한다', () => {
  const project = createProject()
  const slot = (id: string): Slot => ({
    kind: 'effect', id, name: id, boneId: 'eye_anchor', locked: false, hidden: false, excluded: false,
  })
  project.version = 2
  project.slots = [slot('a'), slot('b'), slot('c')]
  project.clips[0].drawOrder = [{ frame: 12, ids: ['c', 'b', 'a'] }]
  const untouched = project.clips[1]

  const addedBack = withSlots(project, [slot('front0'), slot('a'), slot('b'), slot('split'), slot('c')])
  expect(addedBack.clips[0].drawOrder).toEqual([
    { frame: 12, ids: ['front0', 'c', 'b', 'split', 'a'] },
  ])
  expect(addedBack.clips[1]).toBe(untouched)

  const removed = withSlots(addedBack, [slot('front0'), slot('a'), slot('c')])
  expect(removed.clips[0].drawOrder).toEqual([
    { frame: 12, ids: ['front0', 'c', 'a'] },
  ])
})
