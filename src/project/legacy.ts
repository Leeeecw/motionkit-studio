import { createProject, FPS, type ArtSlot, type Bone, type Clip, type ClipEvent, type Snapshot } from './model'

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('프로젝트 데이터가 올바르지 않습니다.')
  }
  return value as Record<string, unknown>
}

function finite(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('숫자 값이 올바르지 않습니다.')
  return value
}

function picture(url: unknown): Uint8Array {
  const prefix = 'data:image/png;base64,'
  if (typeof url !== 'string' || !url.startsWith(prefix)) throw new Error('원본 그림을 찾을 수 없습니다.')
  let binary: string
  try {
    binary = atob(url.slice(prefix.length))
  } catch {
    throw new Error('그림 데이터가 손상되었습니다.')
  }
  if (!binary.startsWith('\x89PNG\r\n\x1a\n')) throw new Error('PNG 그림이 아닙니다.')
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function checkParents(bones: Map<string, Bone>) {
  for (const bone of bones.values()) {
    const seen = new Set<string>()
    let current = bone
    while (current.parentId) {
      if (seen.has(current.id)) throw new Error('부모 뼈가 순환합니다.')
      seen.add(current.id)
      const parent = bones.get(current.parentId)
      if (!parent) throw new Error('부모 뼈를 찾을 수 없습니다.')
      current = parent
    }
  }
}

// Materialize the old exporter's defaults only at import, never on save or playback.
function legacyEvents(name: string, endFrame: number): ClipEvent[] {
  const events: ClipEvent[] = [{ id: 'reset', name: 'clear_vfx', time: 0 }]
  const start = name === 'attack' ? 'attack_slash_start'
    : name === 'attack_heavy' ? 'heavy_slash_start'
    : name === 'cast' ? 'cast_eyes_start' : null
  if (start) {
    events.push({ id: 'start', name: start, time: endFrame * 0.5 / FPS },
      { id: 'end', name: 'clear_vfx', time: endFrame * 0.9 / FPS })
  }
  return events
}

function convertClip(raw: unknown, bones: Map<string, Bone>, used: Set<string>): Clip {
  const { name, label, n, keys, curve } = record(raw)
  const endFrame = finite(n)
  if (typeof name !== 'string' || !/^[a-z][a-z0-9_]{0,50}$/.test(name)
    || !Number.isInteger(endFrame) || endFrame < 1 || endFrame > 600) {
    throw new Error('동작 이름 또는 길이가 올바르지 않습니다.')
  }
  if (curve !== 'ease' && curve !== 'hold' && curve !== 'linear') {
    throw new Error('알 수 없는 보간 방식입니다.')
  }
  const tracks: Clip['tracks'] = {}
  for (const [boneId, rawKeys] of Object.entries(record(keys))) {
    if (!bones.has(boneId) || !Array.isArray(rawKeys)) throw new Error('잘못된 동작 트랙입니다.')
    let previous = -1
    for (const rawKey of rawKeys) {
      const key = record(rawKey)
      const frame = finite(key.f)
      if (!Number.isInteger(frame) || frame <= previous || frame > endFrame) {
        throw new Error('키 프레임의 순서 또는 범위가 잘못되었습니다.')
      }
      previous = frame
      for (const channel of ['x', 'y', 'r']) {
        const track = tracks[boneId + '.' + channel] ??= []
        track.push({ frame, value: finite(key[channel]), curve })
      }
    }
  }
  // A duplicate game name is an export issue, not a reason to lose a clip.
  const id = used.has(name) ? crypto.randomUUID() : name
  used.add(id)
  return {
    id, name: typeof label === 'string' ? label : name, gameName: name,
    endFrame, tracks, events: legacyEvents(name, endFrame),
  }
}

export function importLegacy(input: unknown): Snapshot {
  const source = record(input)
  if (source.version !== 'motionkit1') throw new Error('지원하지 않는 프로젝트 버전입니다.')
  const { title, parts, clips, eye, slash } = record(source.project)
  const images = record(source.images)
  if (typeof title !== 'string' || !Array.isArray(parts) || parts.length > 180
    || !Array.isArray(clips) || !clips.length) throw new Error('잘못된 구형 프로젝트입니다.')

  const assets = new Map<string, Uint8Array>()
  const bones = new Map<string, Bone>()
  const slots: ArtSlot[] = []
  for (const raw of parts) {
    const { id, name, parent, src, x, y, r, w, h, px, py, hide } = record(raw)
    if (typeof id !== 'string' || !/^(p\d+|head|arm[AB]|leg[AB]|ear[AB]|body|tail|collar)$/.test(id)
      || bones.has(id) || typeof name !== 'string' || typeof parent !== 'string'
      || typeof src !== 'string' || !/^(p|demo)\d+$/.test(src)) throw new Error('잘못된 파츠입니다.')
    const width = finite(w)
    const height = finite(h)
    if (width <= 0 || height <= 0) throw new Error('파츠 크기는 양수여야 합니다.')
    if (!assets.has(src)) assets.set(src, picture(images[src]))
    bones.set(id, {
      id, name, parentId: parent || null, x: finite(x), y: finite(y), r: finite(r),
      sx: 1, sy: 1, locked: false, hidden: false,
    })
    slots.push({
      kind: 'art', id: 'part_' + id, name, boneId: id, assetId: src, width, height,
      px: finite(px), py: finite(py), locked: false, hidden: !!hide, excluded: !!hide,
    })
  }
  checkParents(bones)
  const project = createProject()
  project.name = title
  for (const bone of project.bones) {
    // The old editor allowed deleting a part without clearing the effect selection.
    const target = bone.id === 'eye_anchor' ? eye : slash
    bone.parentId = typeof target === 'string' && bones.has(target) ? target : null
  }
  project.bones.unshift(...bones.values())
  project.slots.unshift(...slots)
  const used = new Set<string>()
  project.clips = clips.map(clip => convertClip(clip, bones, used))
  return { project, assets, masks: new Map() }
}
