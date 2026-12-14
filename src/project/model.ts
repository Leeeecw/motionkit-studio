export const FPS = 30

export interface Transform {
  x: number
  y: number
  r: number // clockwise degrees, including full turns
  sx: number
  sy: number
}

export interface Bone extends Transform {
  id: string
  name: string
  parentId: string | null
  locked: boolean
  hidden: boolean
}

interface SlotBase {
  id: string
  name: string
  boneId: string
  locked: boolean
  hidden: boolean
  excluded: boolean
}

export interface ArtSlot extends SlotBase {
  kind: 'art'
  assetId: string
  maskId?: string
  splitFrom?: string // Original slot for paired mask edits, independent of draw order.
  sourceSize?: { width: number, height: number } // EXIF-oriented pixels, independent of display size.
  // Display dimensions and pivot from the top-left in editor units.
  width: number
  height: number
  px: number
  py: number
}

export interface EffectSlot extends SlotBase {
  kind: 'effect'
}

export type Slot = ArtSlot | EffectSlot
export type Channel = keyof Transform
export type Curve = 'linear' | 'hold' | 'ease'
  | { type: 'bezier', x1: number, y1: number, x2: number, y2: number }

export interface Keyframe {
  frame: number
  value: number
  curve: Curve // interpolation from this key to the next
}

export type EventName = 'attack_slash_start' | 'heavy_slash_start' | 'cast_eyes_start' | 'clear_vfx'
export interface ClipEvent {
  id: string
  name: EventName
  time: number // seconds, including fractional frames
}

export interface OrderKey {
  frame: number
  ids: string[]
}

export interface Clip {
  id: string
  name: string
  gameName?: string
  exportEnabled?: boolean // Older documents enable clips with a game name.
  endFrame: number
  tracks: Record<string, Keyframe[]> // boneId.channel
  events: ClipEvent[]
  drawOrder?: OrderKey[]
}

export interface Project {
  version: 1 | 2
  id: string
  name: string
  fps: typeof FPS
  bones: Bone[]
  slots: Slot[] // back to front, independent of the bone hierarchy
  clips: Clip[]
  exportSettings: { scale: number }
}

export interface Snapshot {
  project: Project
  assets: Map<string, Uint8Array>
  masks: Map<string, Uint8Array>
}

export const presets = [
  ['idle_loop', '대기', 60],
  ['attack', '기본 공격', 26],
  ['attack_heavy', '강한 공격', 38],
  ['cast', '시전', 42],
  ['hurt', '피격', 18],
  ['die', '사망', 48],
  ['low_health_loop', '낮은 체력', 54],
  ['relaxed_loop', '휴식', 84],
] as const

const anchors = [
  ['eye_attach_slot', 'eye_anchor', '눈 효과'],
  ['slash_mesh', 'slash_anchor', '공격 효과'],
] as const

export function createProject(): Project {
  return {
    version: 1,
    id: crypto.randomUUID(),
    name: '새 캐릭터',
    fps: FPS,
    bones: anchors.map(([, id, name]) => ({
      id, name, parentId: null, x: 0, y: 0, r: 0, sx: 1, sy: 1, locked: false, hidden: false,
    })),
    slots: anchors.map(([id, boneId, name]) => ({
      kind: 'effect', id, name, boneId, locked: false, hidden: false, excluded: false,
    })),
    clips: presets.map(([gameName, name, endFrame]) => ({
      id: gameName, name, gameName, endFrame, tracks: {}, events: [],
    })),
    exportSettings: { scale: 1 },
  }
}
