import { expect, it } from 'vitest'
import lumi from '../fixtures/lumi.motion.json'
import { importLegacy } from '../src/project/legacy'
import { createProject } from '../src/project/model'

it('preserves legacy identities', () => {
  const { project, assets } = importLegacy(lumi)
  const { clips } = project
  const artSlots = project.slots.filter(s => s.kind === 'art')
  expect([artSlots.length, clips.length, assets.size]).toEqual([10, 8, 10])
  expect(project.name).toBe('바람 우체부 · 루미')
  expect(artSlots.map(s => s.boneId)).toEqual(lumi.project.parts.map(p => p.id))
  for (const [i, p] of lumi.project.parts.entries()) {
    expect(artSlots[i]).toMatchObject({
      name: p.name, width: p.w, height: p.h, px: p.px, py: p.py, assetId: p.src,
      hidden: false, excluded: false,
    })
    expect(project.bones.find(b => b.id === p.id)).toMatchObject({
      parentId: p.parent || null, x: p.x, y: p.y, r: p.r, sx: 1, sy: 1,
    })
    const encoded = Buffer.from(assets.get(p.src)!).toString('base64')
    expect('data:image/png;base64,' + encoded).toEqual(lumi.images[p.src as keyof typeof lumi.images])
  }
})

it('starts independent projects with eight matching presets and two effect slots', () => {
  const project = createProject()
  expect(project.id).not.toEqual(createProject().id)
  expect(project.fps).toBe(30)
  expect(project.clips.map(c => [c.gameName, c.name, c.endFrame]))
    .toEqual(lumi.project.clips.map(c => [c.name, c.label, c.n]))
  expect(project.slots.map(s => s.id)).toEqual(['eye_attach_slot', 'slash_mesh'])
  expect(project.bones.map(b => [b.parentId, b.sx, b.sy])).toEqual([[null, 1, 1], [null, 1, 1]])
})

it('keeps hidden artwork in the rig while excluding it from preview and export', () => {
  const source = structuredClone(lumi)
  Object.assign(source.project.parts[0], { hide: true })
  source.project.parts[1].src = source.project.parts[0].src
  const { project, assets } = importLegacy(source)
  expect(project.slots[0]).toMatchObject({ hidden: true, excluded: true, boneId: 'tail' })
  expect(project.slots[1]).toMatchObject({ hidden: false, excluded: false, assetId: 'demo1' })
  expect(assets.size).toBe(9)
})

it.each(['ease', 'hold', 'linear'])('splits independent outgoing %s keys without editing the input', curve => {
  const source = structuredClone(lumi)
  source.project.clips[1].curve = curve
  const before = structuredClone(source)
  const { clips } = importLegacy(source).project
  const attack = clips[1]
  expect(attack.tracks['body.x'][2]).toEqual({ frame: 17, value: 36, curve })
  expect(attack.tracks['body.y'][2]).toEqual({ frame: 17, value: -5, curve })
  expect(attack.tracks['body.r'][2]).toEqual({ frame: 17, value: 10, curve })
  attack.tracks['body.r'][2].value = 58
  expect(source).toEqual(before)
  expect(attack.tracks['body.x'][2].value).toEqual(36)
})

it('binds separate effect bones and imports subframe events once using the original duration', () => {
  const source = structuredClone(lumi)
  source.project.clips[1].n = 27
  const { bones, slots, clips } = importLegacy(source).project
  expect(bones).toHaveLength(12)
  const effects = slots.filter(s => s.kind === 'effect')
  expect(effects.map(s => bones.find(b => b.id === s.boneId)?.parentId)).toEqual(['head', 'armB'])
  expect(clips.map(c => c.events.map(e => e.name))).toEqual([
    ['clear_vfx'], ['clear_vfx', 'attack_slash_start', 'clear_vfx'],
    ['clear_vfx', 'heavy_slash_start', 'clear_vfx'], ['clear_vfx', 'cast_eyes_start', 'clear_vfx'],
    ['clear_vfx'], ['clear_vfx'], ['clear_vfx'], ['clear_vfx'],
  ])
  expect(clips[1].endFrame).toBe(27)
  expect(clips[1].events.map(e => e.time)).toEqual([0, 0.45, 0.81])
})

it('uses the root when the original effect part was deleted', () => {
  const source = structuredClone(lumi)
  source.project.eye = 'p999'
  const { bones, slots } = importLegacy(source).project
  const eye = slots.find(s => s.id === 'eye_attach_slot')!
  expect(bones.find(b => b.id === eye.boneId)?.parentId).toBeNull()
})

it('rejects unsupported versions and invalid parent chains', () => {
  expect(() => importLegacy({ ...lumi, version: 'motionkit2' })).toThrow(/버전/)
  const source = structuredClone(lumi)
  source.project.parts.find(p => p.id === 'body')!.parent = 'head'
  expect(() => importLegacy(source)).toThrow(/순환/)
  source.project.parts[0].parent = 'p999'
  expect(() => importLegacy(source)).toThrow(/부모/)
})

it('rejects missing image bytes and out-of-range keys', () => {
  expect(() => importLegacy({ ...lumi, images: {} })).toThrow(/그림/)
  const source = structuredClone(lumi)
  source.project.clips[0].keys.body[0].f = -1
  expect(() => importLegacy(source)).toThrow(/프레임/)
})
