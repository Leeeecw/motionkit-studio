import { sample, type Pose, type Point } from '../animation/pose'
import { orderAt } from '../animation/slotOrder'
import type { Bone, Clip, Snapshot, Transform } from '../project/model'

export type RigEdit =
  | { type: 'create', name: string, x: number, y: number }
  | { type: 'parent', id: string, parentId: string | null }
  | { type: 'transform', id: string, values: Partial<Transform> }
  | { type: 'pivot', id: string, x: number, y: number }
  | { type: 'bind', id: string, boneId: string }
  | { type: 'order', id: string, direction: 1 | -1 }
  | { type: 'lock' | 'hide', id: string, target: 'bone' | 'slot' }
  | { type: 'exclude', id: string }

export interface RigPreview {
  before: Pose
  after: Pose
  next: Snapshot
  affected: string[]
  frames: Map<string, number>
}

// Invert only the linear part. Positions also need the origin subtracted.
function inverse(pose: Pose, id: string | null) {
  const { a, b, c, d, tx, ty } = id === null
    ? { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 } : pose.bones[id].world
  const det = a*d - b*c
  if (!Number.isFinite(det) || det <= 0) throw new Error('뼈의 배율을 확인하세요.')
  const vector = (x: number, y: number) => ({ x: (x*d - y*c)/det, y: (y*a - x*b)/det })
  return { vector, position: (x: number, y: number) => vector(x - tx, y - ty) }
}

// Return absolute local values. Animation tools can record offsets relative to setup.
export function dragTransform(bone: Bone, pose: Pose, mode: 'move' | 'rotate', start: Point, end: Point): Partial<Transform> {
  const { local, world } = pose.bones[bone.id]
  const { vector } = inverse(pose, bone.parentId)
  if (mode === 'move') {
    const delta = vector(end.x - start.x, end.y - start.y)
    return { x: local.x + delta.x, y: local.y + delta.y }
  }
  const a = vector(start.x - world.tx, start.y - world.ty)
  const b = vector(end.x - world.tx, end.y - world.ty)
  return { r: local.r + Math.atan2(a.x*b.y - a.y*b.x, a.x*b.x + a.y*b.y) * 180 / Math.PI }
}

function reparent(pose: Pose, bone: Bone, parentId: string | null): Bone {
  if (parentId !== null && !pose.bones[parentId]) throw new Error('부모 뼈를 찾을 수 없습니다.')
  const { world: m, rotation } = pose.bones[bone.id]
  const { vector, position } = inverse(pose, parentId)
  const u = vector(m.a, m.b), v = vector(m.c, m.d)
  const sx = Math.hypot(u.x, u.y), sy = Math.hypot(v.x, v.y)
  if (Math.abs(u.x*v.x + u.y*v.y) > 1e-9 * sx * sy) {
    throw new Error('가로·세로 배율 차이로 기울기가 생깁니다. 부모 뼈의 배율을 맞춰 주세요.')
  }
  const angle = Math.atan2(u.y, u.x) * 180 / Math.PI
  const previous = rotation - (parentId === null ? 0 : pose.bones[parentId].rotation)
  const r = angle + 360 * Math.round((previous - angle) / 360)
  return { ...bone, parentId, ...position(m.tx, m.ty), r, sx, sy }
}

export function draftRig(s: Snapshot, edit: RigEdit, pose: Pose): Snapshot {
  const { project } = s
  let { bones, slots } = project
  if (edit.type === 'create') {
    const name = edit.name.trim()
    if (!name) throw new Error('뼈 이름을 입력하세요.')
    bones = [...bones, { id: crypto.randomUUID(), name, x: edit.x, y: edit.y, r: 0, sx: 1, sy: 1,
      locked: false, hidden: false, parentId: null }]
  } else if (edit.type === 'bind' || edit.type === 'order' || edit.type === 'exclude'
      || ('target' in edit && edit.target === 'slot')) {
    const i = slots.findIndex(slot => slot.id === edit.id)
    const slot = slots[i]
    if (!slot) throw new Error('슬롯을 찾을 수 없습니다.')
    if (slot.locked && edit.type !== 'lock' && edit.type !== 'hide') throw new Error('잠긴 슬롯입니다.')
    slots = [...slots]
    switch (edit.type) {
      case 'bind':
        if (!bones.some(b => b.id === edit.boneId)) throw new Error('연결할 뼈를 찾을 수 없습니다.')
        slots[i] = { ...slot, boneId: edit.boneId }; break
      case 'lock': slots[i] = { ...slot, locked: !slot.locked }; break
      case 'hide': slots[i] = { ...slot, hidden: !slot.hidden }; break
      case 'exclude': slots[i] = { ...slot, excluded: !slot.excluded }; break
      case 'order': {
        const j = i + edit.direction
        if (!slots[j]) return s
        slots[i] = slots[j]
        slots[j] = slot
        break
      }
    }
  } else {
    const i = bones.findIndex(b => b.id === edit.id)
    const bone = bones[i]
    if (!bone) throw new Error('뼈를 찾을 수 없습니다.')
    if (bone.locked && edit.type !== 'lock' && edit.type !== 'hide') throw new Error('잠긴 뼈입니다.')
    bones = [...bones]
    switch (edit.type) {
      case 'lock': bones[i] = { ...bone, locked: !bone.locked }; break
      case 'hide': bones[i] = { ...bone, hidden: !bone.hidden }; break
      case 'parent': bones[i] = reparent(pose, bone, edit.parentId); break
      case 'transform': bones[i] = { ...bone, ...edit.values }; break
      case 'pivot': {
        const parent = bone.parentId === null ? null : pose.bones[bone.parentId].world
        const dx = edit.x - bone.x, dy = edit.y - bone.y
        if ((dx || dy) && slots.some(slot => slot.kind === 'effect' && slot.boneId === bone.id)) {
          throw new Error('효과 슬롯은 뼈의 중심에 고정됩니다. 효과 위치를 옮기려면 변형 도구를 사용하세요.')
        }
        const offset = inverse(pose, bone.id).vector(
          parent ? parent.a*dx + parent.c*dy : dx, parent ? parent.b*dx + parent.d*dy : dy)
        bones[i] = { ...bone, x: edit.x, y: edit.y }
        bones = bones.map(child => child.parentId !== bone.id ? child : {
          ...child, x: child.x - offset.x, y: child.y - offset.y,
        })
        slots = slots.map(slot => slot.boneId !== bone.id || slot.kind !== 'art' ? slot : {
          ...slot, px: slot.px + offset.x, py: slot.py + offset.y,
        })
        break
      }
    }
  }
  for (const b of bones) {
    if (![b.x,b.y,b.r,b.sx,b.sy].every(Number.isFinite) || b.sx <= 0 || b.sy <= 0) {
      throw new Error('유효한 숫자를 입력하세요. 가로·세로 크기는 양수여야 합니다.')
    }
  }
  return { ...s, project: { ...project, bones, slots } }
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function changed(before: Pose, after: Pose, edit: RigEdit) {
  if (edit.type === 'bind' && !before.slots[edit.id]) return true
  // The pivot itself moves by design. Descendants can change paths even without slots.
  for (const id of Object.keys(before.bones)) {
    if (edit.type === 'pivot' && id === edit.id) continue
    const a = before.bones[id].world, b = after.bones[id].world
    if (Math.hypot(a.tx-b.tx, a.ty-b.ty, a.a-b.a, a.b-b.b, a.c-b.c, a.d-b.d) > 1e-7) return true
  }
  return Object.entries(before.slots).some(([id, slot]) => {
    const next = after.slots[id]
    return slot.corners.length
      ? slot.corners.some((p,i) => distance(p,next.corners[i]) > 1e-7)
      : distance(slot.anchor,next.anchor) > 1e-7
  })
}

function orderChanged(beforeBase: string[], afterBase: string[], clip: Clip, frame: number) {
  const a = orderAt(beforeBase, clip.drawOrder ?? [], frame)
  const b = orderAt(afterBase, clip.drawOrder ?? [], frame)
  return a.some((id, i) => id !== b[i])
}

export function previewRig(s: Snapshot, edit: RigEdit): RigPreview {
  const before = sample(s.project, null, 0)
  const next = draftRig(s, edit, before)
  const after = sample(next.project, null, 0)
  for (const b of Object.values(after.bones)) {
    if (!Object.values(b.world).every(Number.isFinite)) throw new Error('뼈 변환 범위를 초과했습니다.')
  }
  if (edit.type === 'parent' || edit.type === 'pivot') {
    for (const [id, slot] of Object.entries(before.slots)) {
      if (!slot.corners.length && !(distance(slot.anchor,after.slots[id].anchor) <= 0.1)) {
        throw new Error('효과 위치를 유지할 수 없습니다. 뼈의 배율을 확인하세요.')
      }
      if (slot.corners.some((p,i) => !(distance(p,after.slots[id].corners[i]) <= 0.1))) {
        throw new Error('그림 위치를 유지할 수 없습니다. 뼈의 배율을 확인하세요.')
      }
    }
  }
  const frames = new Map<string, number>()
  if (next !== s) {
    if (edit.type === 'order') {
      const beforeBase = s.project.slots.map(slot => slot.id)
      const afterBase = next.project.slots.map(slot => slot.id)
      // shortcut: assumes every drawOrder key stores full slot order, re-check if partial/inherit keys are added
      for (const clip of s.project.clips) {
        if (!Object.values(clip.tracks).some(keys => keys.length) && !clip.events.length && !clip.drawOrder?.length) continue
        if (orderChanged(beforeBase, afterBase, clip, 0)) frames.set(clip.id, 0)
      }
    } else if (['transform', 'pivot', 'parent', 'bind'].includes(edit.type)) {
      for (const clip of s.project.clips) {
        if (!Object.values(clip.tracks).some(keys => keys.length)) {
          if ((clip.events.length || clip.drawOrder?.length) && changed(before, after, edit)) frames.set(clip.id, 0)
          continue
        }
        for (let frame = 0; frame <= clip.endFrame; frame++) {
          if (!changed(sample(s.project, clip.id, frame), sample(next.project, clip.id, frame), edit)) continue
          frames.set(clip.id, frame)
          break
        }
      }
    }
  }
  return { before, after, next, affected: [...frames.keys()], frames }
}
