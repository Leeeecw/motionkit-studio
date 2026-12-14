import { invoke, isTauri } from '@tauri-apps/api/core'
import { withSlots } from '../animation/slotOrder'
import type { ArtSlot, Bone, Snapshot } from '../project/model'
import { editable } from './mask'

async function readImage(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let width: number, height: number
  if (typeof window !== 'undefined' && isTauri()) {
    [width, height] = await invoke<[number, number]>('image_dimensions', bytes)
  } else {
    if (bytes[0] !== 137 && bytes[0] !== 255 && bytes[0] !== 82) {
      throw new Error('PNG, JPEG 또는 WebP 그림을 선택하세요.')
    }
    const bitmap = await createImageBitmap(file)
    width = bitmap.width
    height = bitmap.height
    bitmap.close()
  }
  return { width, height, bytes, assetId: crypto.randomUUID() }
}

export async function addImage(s: Snapshot, file: File): Promise<Snapshot> {
  const { width, height, assetId, bytes } = await readImage(file)
  const name = file.name.replace(/\.[^.]+$/, '') || '새 그림'
  const bone: Bone = { id: crypto.randomUUID(), name, parentId: null,
    x: 0, y: 0, r: 0, sx: 1, sy: 1, locked: false, hidden: false }
  const slot: ArtSlot = { kind: 'art', id: crypto.randomUUID(), name, boneId: bone.id,
    assetId, width, height, sourceSize: { width, height }, px: width / 2, py: height / 2,
    hidden: false, locked: false, excluded: false }
  return { ...s, assets: new Map(s.assets).set(assetId, bytes),
    project: withSlots({ ...s.project, bones: [...s.project.bones, bone] }, [...s.project.slots, slot]) }
}

export async function replaceImage(s: Snapshot, slotId: string, file: File): Promise<Snapshot> {
  const original = editable(s, slotId)
  const { width, height, assetId, bytes } = await readImage(file)
  const replacement: ArtSlot = { ...original, width, height, assetId, maskId: undefined, splitFrom: undefined,
    sourceSize: { width, height },
    px: original.px / original.width * width, py: original.py / original.height * height }
  const slots = s.project.slots.map(slot => slot === original ? replacement : slot)
  const assets = new Map(s.assets).set(assetId, bytes)
  const masks = new Map(s.masks)
  if (!slots.some(slot => slot.kind === 'art' && slot.assetId === original.assetId)) assets.delete(original.assetId)
  if (original.maskId && !slots.some(slot => slot.kind === 'art' && slot.maskId === original.maskId)) {
    masks.delete(original.maskId)
  }
  return { assets, masks, project: { ...s.project, slots } }
}
