import { expect, it } from 'vitest'
import { orderAt, validOrderKeys } from '../src/animation/slotOrder'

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
