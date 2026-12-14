import { decode, encode, hasPngSignature } from 'fast-png'
import type { Point, Pose } from '../animation/pose'
import { withSlots } from '../animation/slotOrder'
import type { ArtSlot, Bone, Snapshot } from '../project/model'

export function sourceSize(s: Snapshot, slot: ArtSlot) {
  if (slot.sourceSize) return slot.sourceSize
  const bytes = s.assets.get(slot.assetId)!
  // Legacy PNGs may be displayed at a fractional size. Always cut the original pixels.
  if (hasPngSignature(bytes)) {
    const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    return { width: header.getUint32(16), height: header.getUint32(20) }
  }
  return { width: slot.width, height: slot.height }
}

function png(width: number, height: number, alpha: Uint8Array) {
  const data = new Uint8Array(alpha.length * 2)
  for (let i = 0; i < alpha.length; i++) {
    data[i * 2] = 255
    data[i * 2 + 1] = alpha[i]
  }
  return encode({ width, height, data, channels: 2 }, { zlib: { level: 1 } })
}

export function readMask(s: Snapshot, slot: ArtSlot) {
  const { width, height } = sourceSize(s, slot)
  if (!slot.maskId) return new Uint8Array(width * height).fill(255)
  const image = decode(s.masks.get(slot.maskId)!)
  if (image.width !== width || image.height !== height || image.depth !== 8) {
    throw new Error('원본과 마스크의 크기 또는 색상 깊이가 다릅니다.')
  }
  const alpha = new Uint8Array(width * height)
  for (let i = 0; i < alpha.length; i++) alpha[i] = image.data[(i + 1) * image.channels - 1]
  return alpha
}

export function editable(s: Snapshot, slotId: string): ArtSlot {
  const slot = s.project.slots.find(part => part.id === slotId)
  if (slot?.kind !== 'art' || slot.locked || s.project.bones.find(b => b.id === slot.boneId)?.locked) {
    throw new Error('편집할 수 있는 파츠를 선택하세요.')
  }
  return slot
}

export function split(s: Snapshot, slotId: string, mask: Uint8Array): Snapshot {
  const slot = editable(s, slotId)
  const { width, height } = sourceSize(s, slot)
  const base = readMask(s, slot)
  if (mask.length !== base.length) throw new Error('마스크 크기가 다릅니다.')
  const cut = new Uint8Array(mask.length)
  for (let i = 0; i < mask.length; i++) {
    if (base[i] && mask[i]) {
      cut[i] = 255
      base[i] = 0
    }
  }
  if (!cut.includes(255) || !base.includes(255)) throw new Error('파츠의 일부만 올가미로 감싸세요.')
  const maskId = slot.maskId ?? crypto.randomUUID()
  const nextId = crypto.randomUUID()
  const masks = new Map(s.masks).set(maskId, png(width, height, base)).set(nextId, png(width, height, cut))
  const name = '분리 파츠 ' + (masks.size - 1)
  const bone: Bone = { id: crypto.randomUUID(), name, parentId: slot.boneId,
    x: 0, y: 0, r: 0, sx: 1, sy: 1, locked: false, hidden: false }
  const child: ArtSlot = { ...slot, name, id: crypto.randomUUID(), maskId: nextId, splitFrom: slot.id, boneId: bone.id }
  const slots = [...s.project.slots]
  slots.splice(slots.indexOf(slot), 1, { ...slot, maskId }, child)
  return { ...s, masks, project: withSlots({ ...s.project, bones: [...s.project.bones, bone] }, slots) }
}

export function partner(s: Snapshot, slot: ArtSlot) {
  const art = s.project.slots.filter(p => p.kind === 'art')
  const peers = art.filter(p => p.assetId === slot.assetId && p.maskId && p !== slot)
  return peers.find(p => slot.splitFrom === p.id) ?? peers.find(p => p.splitFrom === slot.id)
}

export function paintMask(s: Snapshot, slotId: string, mask: Uint8Array): Snapshot {
  const slot = editable(s, slotId)
  const other = partner(s, slot)
  if (!slot.maskId || !other?.maskId) throw new Error('분리한 파츠를 선택하세요.')
  editable(s, other.id)
  const { width, height } = sourceSize(s, slot)
  const a = readMask(s, slot), b = readMask(s, other)
  if (mask.length !== a.length) throw new Error('마스크 크기가 다릅니다.')
  let changed = false
  for (let i = 0; i < mask.length; i++) {
    // Pixels owned by a third part or a replaced image stay untouched.
    if (!(a[i] || b[i]) || !!mask[i] === !!a[i]) continue
    a[i] = mask[i] ? 255 : 0
    b[i] = 255 - a[i]
    changed = true
  }
  if (!changed) return s
  return { ...s, masks: new Map(s.masks)
    .set(slot.maskId, png(width, height, a))
    .set(other.maskId, png(width, height, b)) }
}

export function movePart(s: Snapshot, slotId: string, pose: Pose, delta: Point): Snapshot {
  const slot = editable(s, slotId)
  if (!delta.x && !delta.y) return s
  const bones = s.project.bones.map(bone => {
    if (bone.id !== slot.boneId) return bone
    const {a,b,c,d} = bone.parentId ? pose.bones[bone.parentId].world : { a: 1, b: 0, c: 0, d: 1 }
    const det = a*d - b*c
    return { ...bone, x: bone.x + (d*delta.x - c*delta.y)/det, y: bone.y + (a*delta.y - b*delta.x)/det }
  })
  return { ...s, project: { ...s.project, bones } }
}

export function lasso(width: number, height: number, path: Point[]) {
  const mask = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    const edges: number[] = []
    const row = y + 0.5
    for (let i = 0, j = path.length - 1; i < path.length; j = i++) {
      const a = path[j], b = path[i]
      if ((a.y > row) === (b.y > row)) continue
      const x = a.x + (row - a.y) / (b.y - a.y) * (b.x - a.x)
      edges.push(Math.max(0, Math.min(width, Math.ceil(x - 0.5))))
    }
    edges.sort((a, b) => a - b)
    for (let i = 0; i < edges.length; i += 2) mask.fill(255, y * width + edges[i], y * width + edges[i+1])
  }
  return mask
}

export function brush(width: number, height: number, mask: Uint8Array, path: Point[], radius: number, add: boolean) {
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 1)], b = path[i]
    const dx = b.x - a.x, dy = b.y - a.y
    const left = Math.max(0, Math.floor(Math.min(a.x,b.x) - radius))
    const top = Math.max(0, Math.floor(Math.min(a.y,b.y) - radius))
    const right = Math.min(width, Math.ceil(Math.max(a.x,b.x) + radius))
    const bottom = Math.min(height, Math.ceil(Math.max(a.y,b.y) + radius))
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const u = x + 0.5 - a.x, v = y + 0.5 - a.y
        const t = Math.max(0, Math.min(1, (u*dx + v*dy) / (dx*dx + dy*dy || 1)))
        if ((u - t*dx)**2 + (v - t*dy)**2 <= radius**2) mask[y * width + x] = add ? 255 : 0
      }
    }
  }
  return mask
}
