import { createCanvas, loadImage } from '@napi-rs/canvas'
import { beforeEach, expect, it, vi } from 'vitest'
import { addImage, replaceImage } from '../src/art/import'
import { brush, lasso, movePart, paintMask, split } from '../src/art/mask'
import { sample } from '../src/animation/pose'
import { History } from '../src/project/history'
import { createProject, type ArtSlot, type Snapshot } from '../src/project/model'
import { validate } from '../src/project/storage'
import { editClip } from '../src/timeline/edit'

beforeEach(() => {
  vi.stubGlobal('createImageBitmap', async (file: File) => {
    const img = await loadImage(Buffer.from(await file.arrayBuffer()))
    return { width: img.width, height: img.height, close() {} }
  })
  return () => vi.unstubAllGlobals()
})

function picture(width = 2) {
  const ctx = createCanvas(width, 2).getContext('2d')
  ctx.fillStyle = 'red'
  ctx.fillRect(0, 0, width, 1)
  ctx.fillStyle = 'rgba(255,0,0,0.5)'
  ctx.fillRect(0, 1, 1, 1)
  return new File([new Uint8Array(ctx.canvas.toBuffer('image/png'))], '캐릭터.png')
}
const start = () => addImage({ project: createProject(), assets: new Map(), masks: new Map() }, picture())
const parts = (s: Snapshot) => s.project.slots.filter(slot => slot.kind === 'art')
const mask = (...values: number[]) => Uint8Array.from(values)
async function alphas(s: Snapshot, slot: ArtSlot) {
  const ctx = createCanvas(2, 2).getContext('2d')
  const img = await loadImage(Buffer.from(s.masks.get(slot.maskId!)!))
  ctx.drawImage(img, 0, 0)
  return [...ctx.getImageData(0, 0, 2, 2).data].filter((_, i) => i % 4 === 3)
}

it('undo restores both masks', async () => {
  const initial = await start()
  const [base] = parts(initial)
  const originalBytes = initial.assets.get(base.assetId)!
  const before = originalBytes.slice()
  const history = new History(initial)
  const divided = split(initial, base.id, mask(255, 0, 0, 0))
  history.commit(divided)
  const [body, arm] = parts(divided)
  const painted = paintMask(divided, arm.id, mask(0, 255, 0, 0))
  expect(await alphas(painted, arm)).toEqual([0,255,0,0])
  expect(await alphas(painted, body)).toEqual([255,0,255,255])
  history.commit(painted)
  const back = history.undo()
  const [baseAlpha] = await alphas(back, body)
  const [armAlpha] = await alphas(back, arm)
  expect([baseAlpha,armAlpha]).toEqual([0,255])
  expect(originalBytes).toEqual(before)
  expect(history.redo()).toBe(painted)
  expect(history.undo()).toBe(divided)
  expect(history.undo()).toBe(initial)
  history.commit(await replaceImage(initial, base.id, picture(3)))
  expect(history.canRedo).toBe(false)
})

it('preserves semitransparent and transparent pixels across successive cuts and edits', async () => {
  const s = await start()
  const first = split(s, parts(s)[0].id, mask(0,255,255,0))
  const second = split(first, parts(first)[1].id, mask(255,0,255,0))
  const snapshot = structuredClone(second)
  const [base, arm, hand] = parts(snapshot)
  const edited = paintMask(snapshot, hand.id, mask(255,255,0,0))
  expect(await alphas(edited, base)).toEqual([255,0,0,255])
  expect(await alphas(edited, arm)).toEqual([0,0,255,0])
  expect(await alphas(edited, hand)).toEqual([0,255,0,0])
  for (const state of [first, second, edited]) {
    validate(state)
    const composite = createCanvas(2, 2).getContext('2d')
    for (const slot of parts(state)) {
      const c = createCanvas(2, 2).getContext('2d')
      c.drawImage(await loadImage(Buffer.from(state.assets.get(slot.assetId)!)), 0, 0)
      c.globalCompositeOperation = 'destination-in'
      c.drawImage(await loadImage(Buffer.from(state.masks.get(slot.maskId!)!)), 0, 0)
      composite.drawImage(c.canvas, 0, 0)
    }
    expect([...composite.getImageData(0,0,2,2).data]).toEqual(
      [255,0,0,255,255,0,0,255,255,0,0,128,0,0,0,0])
  }
})

it('preserves the animated world corners and moving the cut leaves a hole', async () => {
  const s = await start()
  const [base] = parts(s)
  const bone = s.project.bones.find(b => b.id === base.boneId)!
  Object.assign(bone, {r: 90, sx: 2, sy: 3})
  Object.assign(base, { width: 0.5, height: 0.5 })
  const clip = s.project.clips[0]
  clip.tracks[bone.id + '.x'] = [{frame: 1, value: 15, curve: 'linear'}]
  const divided = split(s, base.id, mask(255, 0, 0, 0))
  const [body, arm] = parts(divided)
  const pose = sample(divided.project, clip.id, 1)
  expect(pose.slots[arm.id].corners).toEqual(pose.slots[body.id].corners)
  const moved = movePart(divided, arm.id, pose, {x: 6, y: 4})
  const after = sample(moved.project, clip.id, 1)
  expect(after.slots[body.id]).toEqual(pose.slots[body.id])
  expect(after.slots[arm.id].anchor).toEqual({x: expect.closeTo(21), y: expect.closeTo(4)})
  expect((await alphas(moved, body))[0]).toBe(0)
})

it('replaces just one part with original dimensions and restores its image with one undo', async () => {
  const s = await start()
  const cut = split(s, parts(s)[0].id, mask(255,0,0,0))
  const [body, arm] = parts(cut)
  const history = new History(cut)
  const next = await replaceImage(cut, arm.id, picture(3))
  history.commit(next)
  const [same, changed] = parts(next)
  expect(same).toEqual(body)
  expect(changed).toMatchObject({ width: 3, height: 2, boneId: arm.boneId })
  expect(changed.maskId).toBeUndefined()
  expect(changed.assetId).not.toBe(arm.assetId)
  validate(next)
  const restored = history.undo()
  expect(parts(restored)[1]).toEqual(arm)
  expect(restored.assets.get(arm.assetId)).toEqual(new Uint8Array(await picture().arrayBuffer()))
})

it('fills the lasso at pixel centres and covers the whole drag between brush events', () => {
  expect(lasso(2, 2, [{x:0,y:0}, {x:1,y:0}, {x:1,y:1}, {x:0,y:1}])).toEqual(mask(255,0,0,0))
  const line = [{x:0.5,y:0.5},{x:3.5,y:0.5}]
  expect(brush(4, 2, new Uint8Array(8), line, 0.5, true)).toEqual(mask(255,255,255,255,0,0,0,0))
  expect(brush(4, 2, new Uint8Array(8).fill(255), line, 0.5, false)).toEqual(mask(0,0,0,0,255,255,255,255))
})

it('keeps locked bones intact and rejects a split outside the source', async () => {
  const s = await start()
  const [slot] = parts(s)
  expect(() => split(s, slot.id, mask(0,0,0,0))).toThrow()
  s.project.bones.find(b => b.id === slot.boneId)!.locked = true
  expect(() => split(s, slot.id, mask(255,0,0,0))).toThrow()
  await expect(replaceImage(s, slot.id, picture(3))).rejects.toThrow()
})

it('keeps every oriented JPEG row when splitting at a different display size', async () => {
  const ctx = createCanvas(3, 2).getContext('2d')
  ctx.fillStyle = 'white'
  ctx.fillRect(2, 0, 1, 2)
  const raw = ctx.canvas.toBuffer('image/jpeg')
  // APP1 Exif orientation 6 rotates the bright right-hand column to the bottom.
  const app1 = Buffer.from('ffe1002245786966000049492a0008000000010012010300010000000600000000000000', 'hex')
  const bytes = new Uint8Array(Buffer.concat([raw.subarray(0, 2), app1, raw.subarray(2)]))
  const s = await addImage({ project: createProject(), assets: new Map(), masks: new Map() },
    new File([bytes], '회전.jpg', { type: 'image/jpeg' }))
  const [base] = parts(s)
  expect([base.width, base.height]).toEqual([2, 3])
  Object.assign(base, { width: 4, height: 6 })
  const cut = split(s, base.id, mask(0,0,0,0,255,255))
  expect(cut.assets.get(base.assetId)).toEqual(bytes)
  const source = await loadImage(Buffer.from(bytes))
  const original = createCanvas(2, 3).getContext('2d')
  original.drawImage(source, 0, 0)
  const composite = createCanvas(2, 3).getContext('2d')
  for (const part of parts(cut)) {
    const png = await loadImage(Buffer.from(cut.masks.get(part.maskId!)!))
    expect([png.width, png.height]).toEqual([2, 3])
    const layer = createCanvas(2, 3).getContext('2d')
    layer.drawImage(source, 0, 0)
    layer.globalCompositeOperation = 'destination-in'
    layer.drawImage(png, 0, 0)
    composite.drawImage(layer.canvas, 0, 0)
  }
  expect(composite.getImageData(0,0,2,3).data).toEqual(original.getImageData(0,0,2,3).data)
  expect(composite.getImageData(0,2,1,1).data[0]).toBeGreaterThan(200)
})

it('reconciles clip draw order keys across addImage and split, and restores both with one undo', async () => {
  const initial = await start()
  const [base] = parts(initial)
  const reversed = [...initial.project.slots.map(s => s.id)].reverse()
  const keyed: Snapshot = {
    ...initial,
    project: editClip(initial.project, initial.project.clips[0].id, {
      type: 'setOrder', frame: 12, ids: reversed,
    }).project,
  }
  const history = new History(keyed)
  const added = await addImage(keyed, picture(3))
  validate(added)
  const newSlot = parts(added).at(-1)!
  expect(added.project.clips[0].drawOrder?.[0].ids).toEqual([base.id, newSlot.id, 'slash_mesh', 'eye_attach_slot'])
  history.commit(added)

  const divided = split(added, base.id, mask(255, 0, 0, 0))
  validate(divided)
  const child = parts(divided).find(s => s.splitFrom === base.id)!
  const ids = divided.project.clips[0].drawOrder?.[0].ids ?? []
  expect(ids.indexOf(child.id)).toBe(ids.indexOf(base.id) + 1)
  history.commit(divided)

  const undoneSplit = history.undo()
  expect(undoneSplit).toBe(added)
  expect(undoneSplit.project.clips[0].drawOrder?.[0].ids).not.toContain(child.id)
  const undoneAdd = history.undo()
  expect(undoneAdd).toBe(keyed)
  expect(undoneAdd.project.clips[0].drawOrder?.[0].ids).toEqual(reversed)
})
