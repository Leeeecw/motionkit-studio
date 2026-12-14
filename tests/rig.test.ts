import { expect, it, vi } from 'vitest'
import { sample } from '../src/animation/pose'
import { orderAt } from '../src/animation/slotOrder'
import { createProject, type Snapshot } from '../src/project/model'
import { History } from '../src/project/history'
import { dragTransform, previewRig, type RigEdit } from '../src/rig/edit'

vi.mock('../src/animation/slotOrder', async importOriginal => {
  const actual = await importOriginal<typeof import('../src/animation/slotOrder')>()
  return { ...actual, orderAt: vi.fn(actual.orderAt) }
})

function scene(): Snapshot {
  const project = createProject()
  const base = { parentId: null, x: 0, y: 0, r: 0, sx: 1, sy: 1, locked: false, hidden: false }
  project.bones = [
    { ...base, id: 'p', name: '부모', x: 15, r: 90, sx: 2, sy: 2 },
    { ...base, id: 'c', name: '자식', x: 25, y: 10, r: 750, sx: 3 },
    { ...base, id: 'g', name: '손', parentId: 'c', x: 20, y: 30 },
  ]
  project.slots = ['c','c','g'].map((boneId,i) => ({
    id: String(i), name: String(i), kind: 'art', boneId, assetId: 'a',
    width: 30, height: 80, px: 4*i, py: 3*i, locked: false, hidden: false, excluded: false,
  }))
  project.clips[0].tracks['p.x'] = [
    { frame: 0, value: 0, curve: 'linear' }, { frame: 60, value: 30, curve: 'linear' },
  ]
  project.clips[1].tracks['g.r'] = [{ frame: 0, value: 90, curve: 'linear' }]
  return { project, assets: new Map(), masks: new Map() }
}

it('preserves setup corners', () => {
  const s = scene()
  const initial = sample(s.project, null, 0)
  const parent = previewRig(s, { type: 'parent', id: 'c', parentId: 'p' })
  const pivot = previewRig(parent.next, { type: 'pivot', id: 'c', x: 13, y: 12 })
  expect(parent.after.bones.c.local.x).toBeCloseTo(5)
  expect(parent.after.bones.c.local.y).toBeCloseTo(-5)
  expect(parent.after.bones.c.rotation).toBeCloseTo(750)
  expect(pivot.after.bones.c.local).toMatchObject({ x: 13, y: 12 })
  for (const result of [parent, pivot]) {
    const actual = sample(result.next.project, null, 0)
    const maxCornerError = Math.max(...s.project.slots.flatMap(({ id }) =>
      initial.slots[id].corners.map(({x,y}, i) => {
        const p = actual.slots[id].corners[i]
        return Math.hypot(p.x - x, p.y - y)
      })))
    expect(maxCornerError).toBeLessThanOrEqual(0.1)
  }
})

it('rejects a pivot edit that would shift a default effect anchor', () => {
  const s = { project: createProject(), assets: new Map(), masks: new Map() }
  const saved = structuredClone(s.project)
  expect(() => previewRig(s, { type: 'pivot', id: 'eye_anchor', x: 7, y: 2 })).toThrow(/효과/)
  expect(s.project).toEqual(saved)
})

it('compares animated paths of drawing-free descendants after a pivot edit', () => {
  const s = scene()
  s.project.slots = []
  s.project.clips[2].tracks['c.r'] = [
    { frame: 0, value: 0, curve: 'hold' }, { frame: 12, value: 90, curve: 'linear' },
  ]
  const result = previewRig(s, { type: 'pivot', id: 'c', x: 35, y: 10 })
  expect(result.after.bones.g.world.tx).toBeCloseTo(result.before.bones.g.world.tx)
  expect(result.affected).toEqual(['attack_heavy'])
  expect(result.frames.get('attack_heavy')).toBe(12)
})

it('includes an event-only clip when moving its effect anchor', () => {
  const s = { project: createProject(), assets: new Map(), masks: new Map() }
  s.project.clips[3].events.push({ id: 'eyes', name: 'cast_eyes_start', time: 0.3 })
  const result = previewRig(s, { type: 'transform', id: 'eye_anchor', values: { x: 33 } })
  expect(result.after.slots.eye_attach_slot.anchor.x).toBe(33)
  expect(result.affected).toEqual(['cast'])
})

it('previews changed keyed motion, including later frames, without writing keys or setup', () => {
  const s = scene(), saved = structuredClone(s.project)
  const result = previewRig(s, { type: 'parent', id: 'c', parentId: 'p' })
  expect(result.affected).toEqual(['idle_loop'])
  expect(result.frames.get('idle_loop')).toBeGreaterThan(0)
  expect(result.before.bones.c.world.tx).toBe(25)
  expect(sample(result.next.project,'idle_loop',60).bones.c.world.tx).toBeCloseTo(55)
  expect(result.next.project.clips).toEqual(saved.clips)
  expect(s.project).toEqual(saved)
})

it('rejects cycles, shear, and invalid scales without partial changes', () => {
  const s = scene()
  s.project.bones[0].sy = 1
  const saved = structuredClone(s.project)
  const cycle: RigEdit = { type: 'parent', id: 'c', parentId: 'g' }
  expect(() => previewRig(s,cycle)).toThrow(/순환/)
  expect(() => previewRig(s,{ type: 'parent', id: 'c', parentId: 'p' })).toThrow(/기울/)
  for (const sx of [0, -1, Infinity, NaN]) {
    expect(() => previewRig(s,{ type: 'transform', id: 'c', values: { sx } })).toThrow()
  }
  expect(s.project).toEqual(saved)
})

it('blocks direct locked edits but follows a parent and keeps hide separate from export', () => {
  const s = scene()
  const locked = previewRig(s,{ type: 'lock', target: 'bone', id: 'g' }).next
  expect(() => previewRig(locked,{ type: 'transform', id: 'g', values: { r: 5 } })).toThrow(/잠/)
  const move = previewRig(locked,{ type: 'transform', id: 'c', values: { x: 35 } })
  expect(move.after.bones.g.world.tx - move.before.bones.g.world.tx).toBeCloseTo(10)
  const hidden = previewRig(s,{ type: 'hide', target: 'slot', id: '1' }).next
  expect(hidden.project.slots[1]).toMatchObject({ hidden: true, excluded: false })
  const excluded = previewRig(hidden,{ type: 'exclude', id: '0' }).next
  expect(excluded.project.slots[0]).toMatchObject({ hidden: false, excluded: true })
  const frozen = previewRig(excluded,{ type: 'lock', target: 'slot', id: '0' }).next
  expect(() => previewRig(frozen,{ type: 'order', id: '0', direction: 1 })).toThrow(/잠/)
  expect(() => previewRig(frozen,{ type: 'bind', id: '0', boneId: 'g' })).toThrow(/잠/)
})

it('creates an empty bone, binds art, reparents it and undoes only that edit', () => {
  const s = scene(), history = new History(s)
  const added = previewRig(s,{ type: 'create', name: '팔', x: 25, y: 10 }).next
  history.commit(added)
  const id = added.project.bones.at(-1)!.id
  expect(added.project.slots).toEqual(s.project.slots)
  const bound = previewRig(added,{ type: 'bind', id: '1', boneId: id }).next
  history.commit(bound)
  history.commit(previewRig(bound,{ type: 'parent', id, parentId: 'p' }).next)
  expect(history.current.project.bones.at(-1)?.parentId).toBe('p')
  expect(history.undo().project.bones.at(-1)?.parentId).toBeNull()
  expect(history.current.project.slots[1].boneId).toBe(id)
  const ordered = previewRig(bound,{ type: 'order', id: '1', direction: 1 }).next
  expect(ordered.project.slots.map(s => s.id)).toEqual(['0','2','1'])
  expect(ordered.project.bones).toEqual(bound.project.bones)
})

it('drags in parent space through non-uniform scaling and continues multi-turn rotation', () => {
  const { project } = scene()
  project.bones[0].sy = 3
  const bone = project.bones[1]
  bone.parentId = 'p'
  const pose = sample(project,null,0)
  const start = { x: -15, y: 70 }
  const moved = dragTransform(bone, pose, 'move', start, {x: -12,y: 74})
  expect(moved.x).toBeCloseTo(27)
  expect(moved.y).toBeCloseTo(9)
  const turned = dragTransform(bone, pose, 'rotate', start, {x: -45,y: 50})
  expect(turned.r).toBeCloseTo(840)
})

it('checks drawOrder-only clips and respects frame 0 drawOrder overrides on base order edits', () => {
  const s = scene()
  s.project.clips[2].drawOrder = [{ frame: 12, ids: ['1', '0', '2'] }]
  s.project.clips[3].drawOrder = [{ frame: 0, ids: ['1', '0', '2'] }]

  const boneEdit = previewRig(s, { type: 'transform', id: 'c', values: { x: 35 } })
  expect(boneEdit.affected).toContain('attack_heavy')
  expect(boneEdit.frames.get('attack_heavy')).toBe(0)

  const orderEdit = previewRig(s, { type: 'order', id: '1', direction: -1 })
  expect(orderEdit.affected).toContain('attack_heavy')
  expect(orderEdit.frames.get('attack_heavy')).toBe(0)
  expect(orderEdit.affected).not.toContain('cast')
})

it('checks drawOrder on base order edits in O(1) without scanning all frames', () => {
  const s = scene()
  s.project.clips = [{
    ...s.project.clips[0],
    endFrame: 10000,
    drawOrder: [{ frame: 0, ids: ['1', '0', '2'] }],
  }]

  vi.mocked(orderAt).mockClear()
  const result = previewRig(s, { type: 'order', id: '1', direction: -1 })

  expect(result.affected).toEqual([])
  expect(vi.mocked(orderAt).mock.calls.length).toBeLessThanOrEqual(2)
})

it('detects affected clips at frame 0 for all base order edit cases', () => {
  const s = scene()
  // clips[0] (idle_loop): bone keys, no drawOrder -> affected at frame 0
  // clips[1] (attack): bone keys + frame 0 drawOrder -> NOT affected
  s.project.clips[1].drawOrder = [{ frame: 0, ids: ['1', '0', '2'] }]
  // clips[2] (attack_heavy): bone keys + frame 12 drawOrder -> affected at frame 0
  s.project.clips[2].tracks['c.r'] = [{ frame: 0, value: 0, curve: 'linear' }]
  s.project.clips[2].drawOrder = [{ frame: 12, ids: ['1', '0', '2'] }]
  // clips[3] (cast): drawOrder-only, frame 0 -> NOT affected
  s.project.clips[3].drawOrder = [{ frame: 0, ids: ['1', '0', '2'] }]
  // clips[4] (hurt): drawOrder-only, frame 12 -> affected at frame 0
  s.project.clips[4].drawOrder = [{ frame: 12, ids: ['1', '0', '2'] }]
  // clips[5] (die): event-only -> affected at frame 0
  s.project.clips[5].events.push({ id: 'ev', name: 'clear_vfx', time: 0.2 })
  // clips[6] (low_health_loop), clips[7] (relaxed_loop): empty -> NOT affected

  const moved = previewRig(s, { type: 'order', id: '1', direction: -1 })
  expect(moved.affected).toEqual(['idle_loop', 'attack_heavy', 'hurt', 'die'])
  for (const id of moved.affected) expect(moved.frames.get(id)).toBe(0)

  const unchanged = previewRig(s, { type: 'order', id: '0', direction: -1 })
  expect(unchanged.next).toBe(s)
  expect(unchanged.affected).toEqual([])
})
