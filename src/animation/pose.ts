import type { Channel, Keyframe, Project, Transform } from '../project/model'
import { ease } from './curve'

export interface Point { x: number, y: number }
// Column vectors. The rows are [a c tx] and [b d ty] (same convention as Pixi).
export interface Affine { a: number, b: number, c: number, d: number, tx: number, ty: number }

export interface Pose {
  bones: Record<string, { local: Transform, world: Affine, rotation: number }>
  slots: Record<string, { anchor: Point, corners: Point[] }>
}

export function transform(m: Affine, x: number, y: number): Point {
  return { x: m.a * x + m.c * y + m.tx, y: m.b * x + m.d * y + m.ty }
}

function compose(parent: Affine, local: Transform): Affine {
  const rad = local.r * Math.PI / 180
  const c = Math.cos(rad), s = Math.sin(rad)
  const offset = transform(parent, local.x, local.y)
  return {
    a: (parent.a * c + parent.c * s) * local.sx,
    b: (parent.b * c + parent.d * s) * local.sx,
    c: (parent.c * c - parent.a * s) * local.sy,
    d: (parent.d * c - parent.b * s) * local.sy,
    tx: offset.x, ty: offset.y,
  }
}

function value(keys: Keyframe[] | undefined, frame: number, fallback: number): number {
  if (!keys?.length) return fallback
  const i = keys.findIndex(k => k.frame >= frame)
  if (i === -1) return keys[keys.length - 1].value
  const right = keys[i]
  if (!i || right.frame === frame) return right.value
  const left = keys[i - 1]
  const t = (frame - left.frame) / (right.frame - left.frame)
  const fraction = ease(left.curve,t)
  return (1-fraction)*left.value + fraction*right.value
}

const identity: Affine = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }

export function sample(project: Project, clipId: string | null, frame: number): Pose {
  const clip = clipId === null ? undefined : project.clips.find(c => c.id === clipId)
  if (clipId !== null && !clip) throw new Error('동작을 찾을 수 없습니다.')
  const byId = new Map(project.bones.map(b => [b.id, b]))
  const visiting = new Set<string>()
  const bones: Pose['bones'] = Object.create(null)
  const slots: Pose['slots'] = Object.create(null)

  function visit(id: string): Pose['bones'][string] {
    if (bones[id]) return bones[id]
    const bone = byId.get(id)
    if (!bone) throw new Error('연결된 뼈를 찾을 수 없습니다.')
    if (visiting.has(id)) throw new Error('부모 뼈가 순환합니다.')
    visiting.add(id)
    const parent = bone.parentId === null ? null : visit(bone.parentId)
    const read = (channel: Channel, fallback = 0) =>
      value(clip?.tracks[id + '.' + channel], frame, fallback)
    const local = {
      x: bone.x + read('x'), y: bone.y + read('y'), r: bone.r + read('r'),
      sx: bone.sx * read('sx', 1), sy: bone.sy * read('sy', 1),
    }
    if (!(local.sx > 0 && local.sy > 0)) throw new Error('뼈의 크기는 양수여야 합니다.')
    visiting.delete(id)
    // Sum authored degrees separately so no complete turn is lost to atan2.
    return bones[id] = {
      local, world: compose(parent?.world ?? identity, local),
      rotation: (parent?.rotation ?? 0) + local.r,
    }
  }

  for (const bone of project.bones) visit(bone.id)
  for (const slot of project.slots) {
    // An unbound effect is repairable in setup and only blocks game output.
    if (slot.kind === 'effect' && !byId.has(slot.boneId)) continue
    const { world } = visit(slot.boneId)
    const anchor = { x: world.tx, y: world.ty }
    const corners: Point[] = []
    if (slot.kind === 'art') {
      const l = -slot.px, t = -slot.py, r = l + slot.width, b = t + slot.height
      corners.push(transform(world, l, t), transform(world, r, t), transform(world, r, b), transform(world, l, b))
    }
    slots[slot.id] = { anchor, corners }
  }
  return { bones, slots }
}
