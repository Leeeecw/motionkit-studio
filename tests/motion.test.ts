import { expect, it, vi } from 'vitest'
import lumi from '../fixtures/lumi.motion.json'
import { importLegacy } from '../src/project/legacy'
import { createProject, type Curve } from '../src/project/model'
import { createStorage, validate } from '../src/project/storage'
import { ease } from '../src/animation/curve'
import { sample } from '../src/animation/pose'
import { boneKeyFrames, frameAt, keyNeighbors, neighborFrame } from '../src/animation/playback'
import { eventsAt, effectSpans } from '../src/animation/events'
import { editClip } from '../src/timeline/edit'

const disk = new Map<string, string>()
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (name: string, {path}: {path:string}) => {
    if (name !== 'read_project') throw new Error(name)
    return JSON.parse(disk.get(path)!)
  },
}))

const curve: Curve = { type:'bezier', x1:0, x2:0, y1:1, y2:1 }

it('edits one interval only', () => {
  const {project} = importLegacy(lumi)
  const clip = project.clips[0]
  const before = structuredClone(clip.tracks)
  const action = { type:'curve', track:'head.r', frame:0, curve } as const
  const next = editClip(project, clip.id, action).project
  const otherTracks = structuredClone(next.clips[0].tracks)
  expect(otherTracks['head.r'][0].curve).toEqual(curve)
  otherTracks['head.r'][0].curve = before['head.r'][0].curve
  expect(otherTracks).toEqual(before)
  expect(clip.tracks).toEqual(before)
  expect(sample(next, null, 0)).toEqual(sample(project, null, 0))
  expect(sample(next,clip.id,3.75).bones.head.local.r - sample(project,null,0).bones.head.local.r).toBeCloseTo(-4.375)
  expect(editClip(project, clip.id, {...action, frame:60}).error).toBeTruthy()
  project.bones.find(b => b.id === 'head')!.locked = true
  expect(editClip(project, clip.id, action).error).toMatch(/잠/)
})

it('inverts flat Bezier time axes and retains preset endpoints', () => {
  expect(ease(curve, 0.125)).toBeCloseTo(0.875, 8)
  expect(ease(curve, 0)).toBe(0)
  expect(ease(curve, 1)).toBe(1)
  expect(ease('linear', 0.25)).toBe(0.25)
  expect(ease('ease', 0.25)).toBe(0.15625)
  expect(ease('hold', 0.99)).toBe(0)
  expect(ease('hold', 1)).toBe(1)
})

it('rejects reversed time and prevents unsafe scale interpolation on edit or reopen', () => {
  const project = createProject()
  const clip = project.clips[0]
  clip.tracks['eye_anchor.sx'] = [{frame:0, value:1, curve:'linear'},{frame:10, value:5, curve:'linear'}]
  for (const invalid of [{...curve,x1:-1}, {...curve,x1:0.5}, {...curve,x2:2}, {...curve,y1:-8}]) {
    const result = editClip(project, clip.id, {type:'curve', track:'eye_anchor.sx',frame:0,curve:invalid})
    expect(result.error).toBeTruthy()
    expect(result.project).toBe(project)
    clip.tracks['eye_anchor.sx'][0].curve = invalid
    expect(() => validate({project,assets:new Map(),masks:new Map()})).toThrow()
  }
  expect(() => ease({...curve,x1:0.7},0.5)).toThrow()
})

it('loops at the exclusive end at all speeds, resuming within the chosen range', () => {
  expect(frameAt(2,0,60,1)).toBe(0)
  expect(frameAt(1,0,60,0.5)).toBe(15)
  expect(frameAt(1,10,30,0.25)).toBe(17)
  expect(frameAt(1,10,30,2)).toBe(10)
  expect(frameAt(0.1,10,30,1,28)).toBe(11)
  expect(frameAt(0,10,30,1,30)).toBe(10)
  expect(frameAt(4.1,0,123,1)).toBe(0)
  expect(neighborFrame(10,-1,10,30)).toBe(30)
  expect(neighborFrame(30,1,10,30)).toBe(10)
})

it('현재 시점과 범위 밖을 건너뛴다', () => {
  const clip = createProject().clips[0]
  clip.tracks['head.x'] = [
    { frame: 23, value: 10, curve: 'linear' },
    { frame: 8, value: 5, curve: 'linear' },
  ]
  clip.tracks['head.y'] = [
    { frame: 0, value: 0, curve: 'linear' },
    { frame: 8, value: 2, curve: 'linear' },
  ]
  expect(boneKeyFrames(clip.tracks)).toEqual([0, 8, 23])

  const keys = [0, 8, 8, 23]
  expect(keyNeighbors(keys, 10, 0, 23)).toEqual([8, 23])
  expect(keyNeighbors(keys, 8, 5, 23)).toEqual([null, 23])
  expect(keyNeighbors(keys, 23, 8, 23)).toEqual([8, null])
  expect(keyNeighbors(keys, 10, 9, 22)).toEqual([null, null])
  expect(keyNeighbors([], 0, 0, 23)).toEqual([null, null])
  expect(keyNeighbors([0, 8, 23], 0, 0, 23)).toEqual([null, 8])
  expect(keyNeighbors([5, 10], 2, 0, 23)).toEqual([null, 5])
  expect(keyNeighbors([5, 10], 15, 0, 23)).toEqual([10, null])
})

it('clears before starting', () => {
  const clip = createProject().clips[0]
  clip.events = [
    {id:'a',name:'attack_slash_start',time:0.4},
    {id:'b',name:'clear_vfx',time:0.4},
    {id:'c',name:'clear_vfx',time:0.71},
    {id:'d',name:'cast_eyes_start',time:0.5},
  ]
  expect(eventsAt(clip,12)).toEqual(['attack_slash_start'])
  expect(eventsAt(clip,11)).toEqual([])
  expect(eventsAt(clip,21)).toEqual(['attack_slash_start','cast_eyes_start'])
  expect(eventsAt(clip,22)).toEqual([])
  expect(effectSpans(clip)).toEqual([
    {name:'attack_slash_start',start:0.4,end:0.71},
    {name:'cast_eyes_start',start:0.5,end:0.71},
  ])
})

it('normalizes saved stretch roundoff for activation and simultaneous clear before new starts', () => {
  const project = createProject()
  const clip = project.clips[0]
  clip.events = [
    {id:'previous',name:'heavy_slash_start',time:0.2},
    {id:'clear',name:'clear_vfx',time:0.6000000000000001},
    {id:'attack',name:'attack_slash_start',time:0.6000000000000001},
    {id:'later',name:'clear_vfx',time:0.600000001},
  ]
  expect(eventsAt(clip,17)).toEqual(['heavy_slash_start'])
  expect(eventsAt(clip,18)).toEqual(['attack_slash_start'])
  const edited = editClip(project,clip.id,{type:'event',frame:18,name:'cast_eyes_start'}).project.clips[0]
  expect(eventsAt(edited,18)).toEqual(['attack_slash_start','cast_eyes_start'])
  expect(eventsAt(edited,19)).toEqual([])
  expect(effectSpans(edited)).toContainEqual({name:'cast_eyes_start',start:0.6,end:0.600000001})
})

it('saves and reopens frame 12 at 0.4 seconds, preserving fractional clear times', async () => {
  const snapshot = importLegacy(lumi)
  const project = snapshot.project
  const result = editClip(project,'attack',{type:'event',id:'start',name:'attack_slash_start',frame:12})
  const storage = createStorage(async request => {
    disk.set(request.path!,JSON.stringify(request))
    return request.revision
  })
  await storage.save({...snapshot,project:result.project},1,'attack.mks')
  const reopened = await storage.open('attack.mks')
  const attack = reopened.project.clips.find(c => c.id === 'attack')!
  expect(attack.events.find(e => e.id === 'start')?.time).toBe(0.4)
  expect(attack.events.find(e => e.id === 'end')?.time).toBeCloseTo(0.78)
  expect(eventsAt(attack,12)).toEqual(['attack_slash_start'])
  expect(editClip(project,'attack',{type:'event',frame:27,name:'clear_vfx'}).error).toBeTruthy()
})
