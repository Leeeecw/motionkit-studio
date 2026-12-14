import { expect, it } from 'vitest'
import lumi from '../fixtures/lumi.motion.json'
import { sample } from '../src/animation/pose'
import { createProject, type Keyframe } from '../src/project/model'
import { importLegacy } from '../src/project/legacy'
import { validate } from '../src/project/storage'
import { clipBounds } from '../src/stage/preview'
import { copyKeys, editClip, exportEnabled } from '../src/timeline/edit'

const key = (frame: number, value = 0): Keyframe => ({frame, value, curve: 'ease'})
const selection = [{track:'arm.x', frame:4}, {track:'arm.r', frame:4}]
function setup() {
  const project = createProject()
  project.bones.push({...project.bones[0], id:'arm', x:10, r:20, sx:2})
  project.clips = [{
    id:'a', name:'팔', endFrame:20, gameName:'idle_loop',
    tracks:{ 'arm.x':[key(4,1),key(8,2)], 'arm.r':[key(4,5),key(12,10)] },
    events:[{id:'vfx', time:0.55, name:'clear_vfx'}],
  }]
  return project
}

it('rejects the entire colliding selection', () => {
  const p = setup()
  const before = structuredClone(p)
  const result = editClip(p,'a',{type:'move', selection, delta:8})
  expect(result.project).toEqual(before)
  expect(result.conflicts).toContainEqual({track:'arm.r',frame:12})
  expect(result.conflicts).toHaveLength(1)
  expect(editClip(p,'a',{type:'paste', keys:copyKeys(p.clips[0],selection), frame:12}).project).toBe(p)
  expect(editClip(p,'a',{type:'move', selection, delta:-5}).project).toBe(p)
  expect(editClip(p,'a',{type:'delete',selection:[selection[0],{track:'arm.x',frame:8},selection[0]]}).project).toBe(p)
  expect(p).toEqual(before)
})

it('bounds camera work for long edits and still samples the exact end frame', () => {
  const p = setup()
  p.clips[0].endFrame = 2101
  p.clips[0].tracks = {'arm.x':[key(0),key(2101,20)]}
  p.slots.push({kind:'art', id:'art', name:'팔', boneId:'arm', assetId:'art',
    locked:false, hidden:false, excluded:false, width:10,height:10,px:0,py:0})
  p.bones.at(-1)!.r = 0
  let reads = 0
  const bones = p.bones
  const project = {...p,get bones() {reads++; return bones}}
  expect(clipBounds(project,'a')).toMatchObject({x:10,width:40})
  expect(reads).toBeLessThan(3000)
})

it('preserves keys and fractional events when a trim or rounded stretch fails', () => {
  const p = setup()
  const before = structuredClone(p)
  const trim = editClip(p,'a',{type:'length', mode:'trim', endFrame:16})
  expect(trim.project).toBe(p)
  expect(trim.conflicts).toContainEqual({track:'event.vfx',frame:16.5})
  const stretch = editClip(p,'a',{type:'length', mode:'stretch', endFrame:1})
  expect(stretch.project).toBe(p)
  expect(stretch.conflicts).toContainEqual({track:'arm.x',frame:0})
  expect(p).toEqual(before)
  const longer = editClip(p,'a',{type:'length', mode:'stretch', endFrame:30}).project.clips[0]
  expect(longer.tracks['arm.x']).toEqual([key(6,1),key(12,2)])
  expect(longer.events[0].time).toBeCloseTo(0.825)
  const padded = editClip(p,'a',{type:'length', mode:'trim', endFrame:30}).project.clips[0]
  expect(padded.endFrame).toBe(30)
  expect(padded.events[0].time).toBe(0.55)
  expect(padded.tracks['arm.x']).toEqual([key(4,1),key(8,2)])
})

it('stretches exact event frames without accumulating fractional drift', () => {
  const p = setup()
  p.clips[0].endFrame = 30
  p.clips[0].events = [
    {id:'hit',time:0.4,name:'attack_slash_start'},
    {id:'stop',time:0.45,name:'clear_vfx'},
  ]
  const stretched = editClip(p,'a',{type:'length',mode:'stretch',endFrame:45}).project
  expect(stretched.clips[0].events.map(e => e.time)).toEqual([0.6,0.675])
  const trimmed = editClip({...stretched,clips:[{...stretched.clips[0],events:stretched.clips[0].events.slice(0,1)}]},
    'a',{type:'length',mode:'trim',endFrame:18})
  expect(trimmed.error).toBeUndefined()
})

it('isolates animation edits', () => {
  const p = setup()
  const setupBefore = structuredClone(p.bones)
  const added = editClip(p,'a',{type:'duplicate'}).project
  const duplicate = added.clips[1]
  expect(duplicate.exportEnabled).toBe(false)
  expect(duplicate.id).not.toBe('a')
  expect(duplicate.name).not.toBe('팔')
  const result = editClip(added,duplicate.id,{type:'record', boneId:'arm', frame:4, values:{r:740,sx:3}})
  const setupAfter = result.project.bones
  expect(setupAfter).toEqual(setupBefore)
  expect(result.project.clips[0].tracks['arm.r'][0]).toEqual(key(4,5))
  expect(result.project.clips[1].tracks['arm.r'][0]).toEqual(key(4,720))
  expect(result.project.clips[1].tracks['arm.sx'][0].value).toBe(1.5)
  expect(result.project.clips[1].tracks['arm.sy']).toBeUndefined()
  expect(sample(result.project,duplicate.id,4).bones.arm.local).toEqual({x:11,y:0,r:740,sx:3,sy:1})
  for (const sy of [0,-1,NaN,Infinity]) {
    expect(editClip(p,'a',{type:'record',boneId:'arm',frame:0,values:{x:8,sy}}).project).toBe(p)
  }
})

it('moves through vacated keys, copies offsets and curves across clips, and deletes only selected keys', () => {
  const p = setup()
  const keys = [...selection,{track:'arm.x',frame:8}]
  const moved = editClip(p,'a',{type:'move',selection:keys,delta:4}).project
  expect(moved.clips[0].tracks['arm.x']).toEqual([key(8,1),key(12,2)])
  expect(moved.clips[0].tracks['arm.r']).toEqual([key(8,5),key(12,10)])
  const added = editClip(p,'a',{type:'add'}).project
  const id = added.clips[1].id
  expect(added.clips[1].tracks).toEqual({})
  const pasted = editClip(added,id,{type:'paste',keys:copyKeys(p.clips[0],keys),frame:1}).project
  expect(pasted.clips[1].tracks['arm.x']).toEqual([key(1,1),key(5,2)])
  expect(pasted.clips[1].tracks['arm.r']).toEqual([key(1,5)])
  const deleted = editClip(p,'a',{type:'delete',selection}).project.clips[0]
  expect(deleted.tracks).toEqual({'arm.x':[key(8,2)],'arm.r':[key(12,10)]})
})

it('loops the sampled start pose and blocks edits affecting a locked bone', () => {
  const p = setup()
  p.clips[0].tracks['arm.x'].push(key(20,-2))
  const looped = editClip(p,'a',{type:'loop'}).project
  expect(looped.clips[0].tracks['arm.x'].at(-1)).toEqual(key(20,1))
  expect(sample(looped,'a',20)).toEqual(sample(looped,'a',0))
  p.bones.at(-1)!.locked = true
  const mixed = [...selection, {track:'eye_anchor.x',frame:0}]
  p.clips[0].tracks['eye_anchor.x'] = [key(0)]
  for (const action of [
    {type:'record',boneId:'arm',frame:0,values:{y:4}},
    {type:'move',selection:mixed,delta:1}, {type:'delete',selection:mixed},
    {type:'paste',keys:copyKeys(p.clips[0],mixed),frame:1},
    {type:'length',mode:'stretch',endFrame:40}, {type:'loop'},
  ] as const) expect(editClip(p,'a',action).project).toBe(p)
})

it('keeps legacy exports enabled, separates display and game names, and protects the last clip', () => {
  const p = setup()
  expect(exportEnabled(p.clips[0])).toBe(true)
  const changed = editClip(p,'a',{type:'settings',name:'손',gameName:'hand',exportEnabled:false}).project
  expect(changed.clips[0]).toMatchObject({id:'a',name:'손',gameName:'hand',exportEnabled:false})
  expect(editClip(p,'a',{type:'remove'}).project).toBe(p)
  const added = editClip(p,'a',{type:'add'}).project
  expect(editClip(added,'a',{type:'remove'}).project.clips).toEqual([added.clips[1]])
  const legacy = importLegacy(lumi)
  expect(() => validate(legacy)).not.toThrow()
  Object.assign(legacy.project.clips[0],{ exportEnabled:'false' })
  expect(() => validate(legacy)).toThrow()
})

it('retains Lumi attack timing on cancellation and scales end events without overshoot', () => {
  const snapshot = importLegacy(lumi)
  const p = snapshot.project
  const before = structuredClone(p.clips[1])
  const trim = editClip(p,'attack',{type:'length',mode:'trim',endFrame:20})
  expect(trim.conflicts).toContainEqual({track:'head.r',frame:26})
  expect(trim.project.clips[1]).toEqual(before)
  p.clips[1].events.push({id:'last',name:'clear_vfx',time:26/30})
  const longer = editClip(p,'attack',{type:'length',mode:'stretch',endFrame:59}).project
  expect(longer.clips[1].events.at(-1)?.time).toBe(59/30)
  validate({...snapshot,project:longer})
})

it('records draw order keys, upgrades project version to 2, and leaves slots and other clips intact', () => {
  const snapshot = importLegacy(lumi)
  const p = snapshot.project
  const base = p.slots.map(s => s.id)
  const front = [...base.slice(1), base[0]]
  const otherBefore = structuredClone(p.clips[1])
  const first = editClip(p, 'idle_loop', { type: 'setOrder', frame: 12, ids: front })
  expect(first.error).toBeUndefined()
  expect(first.project.version).toBe(2)
  expect(first.project.slots).toEqual(p.slots)
  expect(first.project.clips[1]).toEqual(otherBefore)
  const second = editClip(first.project, 'idle_loop', { type: 'setOrder', frame: 24, ids: base })
  expect(second.project.version).toBe(2)
  expect(second.project.clips[0].drawOrder).toEqual([
    { frame: 12, ids: front },
    { frame: 24, ids: base },
  ])
})

it('moves, removes, duplicates, loops, and validates draw order conflicts on trim or stretch', () => {
  const p = setup()
  p.clips[0].endFrame = 30
  const base = p.slots.map(s => s.id)
  const swapped = [...base].reverse()

  const k1 = editClip(p, 'a', { type: 'setOrder', frame: 12, ids: swapped }).project
  const k2 = editClip(k1, 'a', { type: 'setOrder', frame: 13, ids: base }).project
  expect(editClip(k2, 'a', { type: 'setOrder', frame: 12, ids: base }).project.clips[0].drawOrder)
    .toEqual([{ frame: 12, ids: base }, { frame: 13, ids: base }])

  expect(editClip(k2, 'a', { type: 'setOrder', frame: 31, ids: swapped }).project).toBe(k2)
  expect(editClip(k2, 'a', { type: 'setOrder', frame: 5, ids: [base[0]] }).project).toBe(k2)

  const moveCollision = editClip(k2, 'a', { type: 'moveOrder', from: 12, frame: 13 })
  expect(moveCollision.project).toBe(k2)
  expect(moveCollision.conflicts).toContainEqual({ track: '그리기 순서', frame: 13 })
  expect(editClip(k2, 'a', { type: 'moveOrder', from: 99, frame: 15 }).project).toBe(k2)
  expect(editClip(k2, 'a', { type: 'moveOrder', from: 12, frame: 31 }).project).toBe(k2)

  const moved = editClip(k2, 'a', { type: 'moveOrder', from: 12, frame: 20 })
  expect(moved.error).toBeUndefined()
  expect(moved.project.clips[0].drawOrder).toEqual([{ frame: 13, ids: base }, { frame: 20, ids: swapped }])

  const stretchCollision = editClip(k2, 'a', { type: 'length', mode: 'stretch', endFrame: 10 })
  expect(stretchCollision.project).toBe(k2)
  expect(stretchCollision.conflicts).toContainEqual({ track: '그리기 순서', frame: 4 })

  const trimCollision = editClip(k2, 'a', { type: 'length', mode: 'trim', endFrame: 12 })
  expect(trimCollision.project).toBe(k2)
  expect(trimCollision.conflicts).toContainEqual({ track: '그리기 순서', frame: 13 })

  const stretched = editClip(moved.project, 'a', { type: 'length', mode: 'stretch', endFrame: 60 })
  expect(stretched.project.clips[0].drawOrder).toEqual([{ frame: 26, ids: base }, { frame: 40, ids: swapped }])

  const looped = editClip(moved.project, 'a', { type: 'loop' }).project
  expect(looped.clips[0].drawOrder?.at(-1)).toEqual({ frame: 30, ids: base })
  const zeroKey = editClip(looped, 'a', { type: 'setOrder', frame: 0, ids: swapped }).project
  const relooped = editClip(zeroKey, 'a', { type: 'loop' }).project
  expect(relooped.clips[0].drawOrder?.at(-1)).toEqual({ frame: 30, ids: swapped })

  const duped = editClip(moved.project, 'a', { type: 'duplicate' }).project
  expect(duped.clips[1].drawOrder).toEqual(moved.project.clips[0].drawOrder)
  expect(duped.clips[1].drawOrder).not.toBe(moved.project.clips[0].drawOrder)
  const fresh = editClip(moved.project, 'a', { type: 'add' }).project
  expect(fresh.clips[1].drawOrder).toBeUndefined()

  expect(editClip(moved.project, 'a', { type: 'removeOrder', frame: 99 }).project).toBe(moved.project)
  const removedOne = editClip(moved.project, 'a', { type: 'removeOrder', frame: 13 }).project
  const removedAll = editClip(removedOne, 'a', { type: 'removeOrder', frame: 20 }).project
  expect(removedAll.version).toBe(2)
  expect(removedAll.clips[0].drawOrder).toEqual([])
})

it('updates drawOrder ids on moveOrder, rejects collisions cleanly, and treats identical same-frame moves as no-ops', () => {
  const p = setup()
  p.clips[0].endFrame = 30
  const base = p.slots.map(s => s.id)
  const swapped = [...base].reverse()
  const rotated = [...base.slice(1), base[0]]

  const k1 = editClip(p, 'a', { type: 'setOrder', frame: 12, ids: swapped }).project
  const project = editClip(k1, 'a', { type: 'setOrder', frame: 24, ids: base }).project
  const snapshot = structuredClone(project)

  const movedWithIds = editClip(project, 'a', { type: 'moveOrder', from: 12, frame: 18, ids: rotated })
  expect(movedWithIds.error).toBeUndefined()
  expect(movedWithIds.project.clips[0].drawOrder).toEqual([
    { frame: 18, ids: rotated },
    { frame: 24, ids: base },
  ])

  const collision = editClip(project, 'a', { type: 'moveOrder', from: 12, frame: 24, ids: rotated })
  expect(collision.error).toBeTruthy()
  expect(collision.conflicts).toContainEqual({ track: '그리기 순서', frame: 24 })
  expect(collision.project).toBe(project)
  expect(project).toEqual(snapshot)

  const noop = editClip(project, 'a', { type: 'moveOrder', from: 12, frame: 12, ids: [...swapped] })
  expect(noop.error).toBeUndefined()
  expect(noop.project).toBe(project)

  const invalidTarget = editClip(project, 'a', { type: 'moveOrder', from: 12, frame: NaN, ids: rotated })
  expect(invalidTarget.error).toBeTruthy()
  expect(invalidTarget.conflicts).toContainEqual({ track: '그리기 순서', frame: NaN })
  expect(invalidTarget.project).toBe(project)

  const sameFrameEdit = editClip(project, 'a', { type: 'moveOrder', from: 12, frame: 12, ids: base })
  expect(sameFrameEdit.error).toBeUndefined()
  expect(sameFrameEdit.project).not.toBe(project)
  expect(sameFrameEdit.project.clips[0].drawOrder).toEqual([
    { frame: 12, ids: base },
    { frame: 24, ids: base },
  ])
})
