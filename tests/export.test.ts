import { expect, it } from 'vitest'
import { AtlasAttachmentLoader, MixBlend, MixDirection, Physics, RegionAttachment, Skeleton,
  SkeletonBinary, SkeletonJson, TextureAtlas, type Event as SpineEvent } from '@esotericsoftware/spine-core'
import lumi from '../fixtures/lumi.motion.json'
import { importLegacy } from '../src/project/legacy'
import { sample } from '../src/animation/pose'
import { validate } from '../src/project/storage'
import { previewRig } from '../src/rig/edit'
import type { Project, Keyframe } from '../src/project/model'
import { checkExport } from '../src/export/check'
import { toSpine } from '../src/export/spine'
import { encode42 } from '../src/export/binary'
import { pngRequest } from '../src/export/request'

function readBoth(project:Project, scale:number) {
  const data = toSpine(project,scale)
  // Synthetic untrimmed regions. Pixel dimensions need not match display units.
  const atlas = 'ironclad.png\nsize:16,16\n' + project.slots
    .filter(s => !s.excluded && s.kind === 'art').map(s => s.id + '\nbounds:2,2,8,8\n').join('')
  const loader = () => new AtlasAttachmentLoader(new TextureAtlas(atlas))
  return [new SkeletonJson(loader()).readSkeletonData(JSON.stringify(data)),
    new SkeletonBinary(loader()).readSkeletonData(encode42(data))]
}

it('roundtrips both formats', () => {
  const { project:p } = importLegacy(lumi)
  const scale = 1.85
  const attack = p.clips.find(c => c.id === 'attack')!
  Object.assign(p.bones.find(b => b.id === 'body')!, {sx:1.7, sy:0.65})
  p.bones.reverse()
  p.slots.reverse()
  const keys = (end:number, value:number, curve:Keyframe['curve']='linear'):Keyframe[] =>
    [{frame:0,value:0,curve},{frame:end,value,curve:'linear'}]
  Object.assign(attack.tracks,{
    'head.r':keys(2,720), 'head.x':keys(12,24,'hold'), 'head.y':keys(12,48),
    'body.sx':[{frame:0,value:1,curve:'ease'},{frame:12,value:1.3,curve:'linear'}],
    'body.sy':[{frame:0,value:1,curve:'hold'},{frame:12,value:0.7,curve:'linear'}],
    'eye_anchor.x':keys(18,-42,'ease'), 'slash_anchor.y':keys(18,89),
  })
  attack.events = [
    {id:'a',time:0.4,name:'attack_slash_start'}, {id:'b',time:0.4,name:'clear_vfx'},
    {id:'c',time:0.721,name:'clear_vfx'},
  ]
  for (const data of readBoth(p,scale)) {
    expect(data.animations).toHaveLength(8)
    const skeleton = new Skeleton(data)
    let maxCornerAndSlotError = 0
    for (const clip of p.clips) {
      const anim = data.findAnimation(clip.gameName!)!
      expect(anim.duration).toBeCloseTo(clip.endFrame/30,5)
      function at(frame:number, events:SpineEvent[] = []) {
        skeleton.setToSetupPose()
        anim.apply(skeleton,-1,frame/30,false,events,1,MixBlend.replace,MixDirection.mixIn)
        skeleton.updateWorldTransform(Physics.update)
      }
      for (let frame=0; frame<=clip.endFrame; frame++) {
        at(frame)
        const expected = sample(p,clip.id,frame)
        for (const slot of p.slots) {
          const loaded = skeleton.findSlot(slot.id)!
          const { anchor, corners } = expected.slots[slot.id]
          const error = (x:number,y:number,v:typeof anchor) => Math.hypot(x/scale-v.x,-y/scale-v.y)
          maxCornerAndSlotError = Math.max(maxCornerAndSlotError,error(loaded.bone.worldX,loaded.bone.worldY,anchor))
          if (slot.kind !== 'art') continue
          const vertices = new Float32Array(8)
          ;(loaded.getAttachment() as RegionAttachment).computeWorldVertices(loaded,vertices,0,2)
          corners.forEach((v,i) => {
            const j = (i+1)%4*2
            maxCornerAndSlotError = Math.max(maxCornerAndSlotError,error(vertices[j],vertices[j+1],v))
          })
        }
      }
      if (clip !== attack) continue
      let turns = 0, last = 0
      for (let i=0; i<=16; i++) {
        at(i/8)
        const angle = -skeleton.findBone('head')!.rotation
        if (i) {
          const delta = (angle-last+540)%360-180
          expect(delta).toBeGreaterThan(0)
          turns += delta
        }
        last = angle
      }
      expect(turns).toBeCloseTo(720,2)
      const rotation = anim.timelines.find(t => 'boneIndex' in t && t.boneIndex === data.findBone('head')!.index
        && t.constructor.name === 'RotateTimeline')!
      for (let i=3;i<rotation.frames.length;i+=2)
        expect(Math.abs(rotation.frames[i]-rotation.frames[i-2])).toBeLessThan(180)
      at(11.9)
      expect(skeleton.findBone('head')!.x).toBeCloseTo(data.findBone('head')!.x,4)
      expect(skeleton.findBone('body')!.scaleY).toBeCloseTo(0.65,4)
      const events:SpineEvent[] = []
      at(clip.endFrame,events)
      expect(events.map(e => e.data.name)).toEqual(['clear_vfx','attack_slash_start','clear_vfx'])
      const eventTime = events[1].time
      expect(eventTime).toBeCloseTo(0.4,5)
      expect(events[2].time).toBeCloseTo(0.721,5)
    }
    expect(maxCornerAndSlotError).toBeLessThanOrEqual(0.1)
  }
})

it('isolates package checks', () => {
  const snapshot = importLegacy(lumi)
  const p = snapshot.project
  p.clips[0].gameName = p.clips[1].gameName
  p.clips[2].exportEnabled = false
  const slot = p.slots.find(s => s.id === 'slash_mesh')!
  slot.boneId = 'gone'
  const issues = checkExport(p).filter(i => i.severity === 'error')
  const canPackage = !issues.length
  const canSave = validate(snapshot) === undefined
  const canRenderPng = pngRequest(snapshot,p.clips[1].id,12).layers.length === 10
  expect([canPackage,canSave,canRenderPng]).toEqual([false,true,true])
  expect(issues.some(i => i.description.includes('idle_loop'))).toBe(true)
  expect(issues.some(i => i.clipId === p.clips[2].id)).toBe(true)
  expect(issues.some(i => i.description.includes('중복'))).toBe(true)
  expect(issues.some(i => i.slotId === 'slash_mesh')).toBe(true)
  expect(() => toSpine(p,1)).toThrow()
  const rebound = previewRig(snapshot,{type:'bind',id:slot.id,boneId:'armB'})
  expect(rebound.after.slots.slash_mesh.anchor).toEqual(rebound.after.slots.part_armB.anchor)
})

it('includes hidden art and unique names, excludes opt-outs and warns about setup-only clips', () => {
  const { project:p } = importLegacy(lumi)
  p.slots[0].hidden = true
  p.slots[1].excluded = true
  p.clips.push({...p.clips[0], id:'copy', exportEnabled:false},
    {id:'extra',name:'추가',gameName:'새 동작',tracks:{},events:[],endFrame:33})
  expect(checkExport(p)).toContainEqual(expect.objectContaining({severity:'warning',clipId:'extra'}))
  for (const data of readBoth(p,1)) {
    expect(data.animations).toHaveLength(9)
    expect(data.findAnimation('새 동작')!.duration).toBeCloseTo(1.1,5)
    expect(data.findSlot(p.slots[0].id)).toBeTruthy()
    expect(data.findSlot(p.slots[1].id)).toBeNull()
  }
  p.clips.at(-1)!.gameName = ' '
  expect(checkExport(p).some(i => i.severity === 'error' && i.clipId === 'extra')).toBe(true)
  p.slots.find(s => s.id === 'eye_attach_slot')!.excluded = true
  expect(checkExport(p).some(i => i.slotId === 'eye_attach_slot')).toBe(true)
})
