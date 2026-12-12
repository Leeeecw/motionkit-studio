import { expect, it } from 'vitest'
import lumi from '../fixtures/lumi.motion.json'
import reference from '../fixtures/poses.json'
import { importLegacy } from '../src/project/legacy'
import { createProject } from '../src/project/model'
import { sample } from '../src/animation/pose'
import { clipBounds, loopFrame } from '../src/stage/preview'

it('loops at 2 seconds without duplicating the last pose and resumes from a paused frame', () => {
  expect(loopFrame(1.999, 0, 60)).toBe(59)
  expect(loopFrame(2, 0, 60)).toBe(0)
  expect(loopFrame(12.5, 45, 60)).toBe(0)
  expect(loopFrame(0.1, 8, 26)).toBe(11)
})

it('fits the whole motion including the fall and ignores empty effect slots', () => {
  const { project } = importLegacy(lumi)
  const bounds = clipBounds(project, 'die')
  expect(bounds.x).toBeCloseTo(-435.42)
  expect(bounds.y + bounds.height).toBeCloseTo(198.43)
  const empty = clipBounds(createProject(), null)
  expect(empty.width).toBeGreaterThan(0)
  expect(empty.height).toBeGreaterThan(0)
})

it('matches all Lumi frames', () => {
  const { project } = importLegacy(lumi)
  let samples = 0, maxPositionError = 0, maxAngleError = 0
  for (const { clipId, frame, bones } of reference) {
    const pose = sample(project, clipId, frame)
    for (const [id, expected] of Object.entries(bones)) {
      const { world, rotation } = pose.bones[id]
      maxPositionError = Math.max(maxPositionError, Math.hypot(world.tx - expected.x, world.ty - expected.y))
      maxAngleError = Math.max(maxAngleError, Math.abs(rotation - expected.r))
      samples++
    }
  }
  expect(samples).toBe(3780)
  expect(maxPositionError).toBeLessThanOrEqual(0.1)
  expect(maxAngleError).toBeLessThanOrEqual(0.1)
})

it('preserves setup, holds end keys and interpolates continuous rotations and scale multipliers', () => {
  const p = createProject()
  Object.assign(p.bones[0], { x: 2, r: 5, sy: 2 })
  p.clips[0].tracks = {
    'eye_anchor.x': [{ frame: 2, value: -6, curve: 'hold' }, { frame: 10, value: 4, curve: 'linear' }],
    'eye_anchor.r': [{ frame: 2, value: 0, curve: 'linear' }, { frame: 10, value: 720, curve: 'linear' }],
    'eye_anchor.sy': [{ frame: 2, value: 3, curve: 'linear' }, { frame: 10, value: 1, curve: 'linear' }],
  }
  const at = (frame: number) => sample(p, p.clips[0].id, frame).bones.eye_anchor.local
  expect(at(0)).toEqual({ x: -4, y: 0, r: 5, sx: 1, sy: 6 })
  expect(at(6)).toEqual({ x: -4, y: 0, r: 365, sx: 1, sy: 4 })
  expect(at(10).x).toBe(6)
  expect(at(30).r).toBe(725)
  expect(sample(p, null, 6).bones.eye_anchor.local).toEqual({ x: 2, y: 0, r: 5, sx: 1, sy: 2 })
})

it('transforms all corners and anchors through a nonuniform parent listed after its child', () => {
  const p = createProject()
  Object.assign(p.bones[1], { x: 3, y: 5, sx: 2, sy: 3 })
  Object.assign(p.bones[0], { parentId: p.bones[1].id, x: 1, y: 2, r: 90 })
  p.slots.push({ ...p.slots[0], kind: 'art', assetId: 'a', id: 'art', px: 1, py: 2, width: 8, height: 4 })
  const { slots } = sample(p, null, 0)
  expect(slots.eye_attach_slot.anchor).toEqual({ x: 5, y: 11 })
  const corners = slots.art.corners
  expect(corners).toHaveLength(4)
  for (const [i, [x, y]] of [[9, 8], [9, 32], [1, 32], [1, 8]].entries()) {
    expect(corners[i].x).toBeCloseTo(x, 8)
    expect(corners[i].y).toBeCloseTo(y, 8)
  }
})

it('rejects nonpositive scale and a cyclic hierarchy', () => {
  const p = createProject()
  p.clips[0].tracks['eye_anchor.sx'] = [{ frame: 0, value: 0, curve: 'linear' }]
  expect(() => sample(p, p.clips[0].id, 0)).toThrow(/크기/)
  p.bones[0].parentId = p.bones[0].id
  expect(() => sample(p, null, 0)).toThrow(/순환/)
})
