import { invoke } from '@tauri-apps/api/core'
import type { Output } from '../export/request'
import { importLegacy } from './legacy'
import { validCurve } from '../animation/curve'
import { validOrderKeys } from '../animation/slotOrder'
import { FPS, type Project, type Snapshot } from './model'

export function documentFor(snapshot: Snapshot, path: string | null = null, recovered = false) {
  return { snapshot, path, revision: recovered ? 1 : 0, savedRevision: 0, dirty: recovered }
}
type Document = ReturnType<typeof documentFor>

export function edit(doc: Document, snapshot: Snapshot): Document {
  return { ...doc, snapshot, revision: doc.revision + 1, dirty: true }
}

export function saved(doc: Document, savedRevision: number, path: string): Document {
  return { ...doc, path, savedRevision, dirty: doc.revision !== savedRevision }
}

export async function canLeave(read: () => Document, prompt: () => Promise<string>, write: () => Promise<void>) {
  const current = read()
  if (!current.dirty) return true
  const answer = await prompt()
  if (answer === 'No') return current === read()
  if (answer !== 'Yes') return false
  await write()
  return !read().dirty
}

function check(ok: unknown, reason = '프로젝트 데이터가 손상되었습니다.'): asserts ok {
  if (!ok) throw new Error(reason)
}
function ids(items: {id:string, name:string}[]) {
  const result = new Set<string>()
  for (const item of items) {
    check(typeof item.id === 'string' && item.id && !result.has(item.id) && typeof item.name === 'string')
    result.add(item.id)
  }
  return result
}

// Check the model at both boundaries. Rust separately verifies ZIP entries,
// image decodability and completeness before replacing any file.
export function validate({project: p, assets, masks}: Snapshot) {
  check((p.version === 1 || p.version === 2) && p.fps === FPS && typeof p.id === 'string' && p.id && typeof p.name === 'string')
  check(Array.isArray(p.bones) && Array.isArray(p.slots) && Array.isArray(p.clips) && p.clips.length > 0)
  check(Number.isFinite(p.exportSettings.scale) && p.exportSettings.scale > 0)
  const bones = ids(p.bones)
  ids(p.slots)
  ids(p.clips)
  const slotIds = p.slots.map(s => s.id)
  const parents = new Map(p.bones.map(b => [b.id, b.parentId]))
  for (const b of p.bones) {
    check([b.x, b.y, b.r, b.sx, b.sy].every(Number.isFinite) && b.sx > 0 && b.sy > 0)
    check(typeof b.locked === 'boolean' && typeof b.hidden === 'boolean')
    const seen = new Set<string>()
    for (let id: string | null = b.id; id !== null; id = parents.get(id)!) {
      check(bones.has(id) && !seen.has(id), '부모 뼈 연결이 올바르지 않습니다.')
      seen.add(id)
    }
  }
  for (const s of p.slots) {
    check(typeof s.boneId === 'string' && (s.kind === 'effect' || bones.has(s.boneId))
      && typeof s.locked === 'boolean' && typeof s.hidden === 'boolean'
      && typeof s.excluded === 'boolean')
    if (s.kind === 'effect') continue
    check(s.kind === 'art' && assets.has(s.assetId), s.name + ' 원본 그림을 찾을 수 없습니다.')
    check(s.maskId === undefined || masks.has(s.maskId), s.name + ' 마스크를 찾을 수 없습니다.')
    check([s.width, s.height, s.px, s.py].every(Number.isFinite) && s.width > 0 && s.height > 0)
  }
  for (const c of p.clips) {
    check(Number.isSafeInteger(c.endFrame) && c.endFrame > 0)
    check(c.gameName === undefined || typeof c.gameName === 'string')
    check(c.exportEnabled === undefined || typeof c.exportEnabled === 'boolean')
    check(typeof c.tracks === 'object' && c.tracks && !Array.isArray(c.tracks))
    for (const [track, keys] of Object.entries(c.tracks)) {
      const split = track.lastIndexOf('.')
      const channel = track.slice(split + 1)
      check(split > 0 && bones.has(track.slice(0, split)) && ['x','y','r','sx','sy'].includes(channel))
      check(Array.isArray(keys))
      let previous = -1
      for (const {frame, value, curve} of keys) {
        check(Number.isInteger(frame) && frame > previous && frame <= c.endFrame)
        previous = frame
        check(Number.isFinite(value) && (!channel.startsWith('s') || value > 0))
        check(validCurve(curve,channel.startsWith('s')), '보간 곡선이 올바르지 않습니다.')
      }
    }
    check(Array.isArray(c.events))
    ids(c.events)
    for (const e of c.events) {
      check(Number.isFinite(e.time) && e.time >= 0 && e.time <= c.endFrame / FPS)
      check(['clear_vfx','attack_slash_start','heavy_slash_start','cast_eyes_start'].includes(e.name))
    }
    if (p.version === 1) {
      check(!('drawOrder' in c && c.drawOrder !== undefined))
    } else if (c.drawOrder !== undefined) {
      check(validOrderKeys(slotIds, c.drawOrder, c.endFrame))
    }
  }
}

type Encoded = Record<string, string>
interface Wire { project: Project, assets: Encoded, masks: Encoded }
export interface WriteRequest extends Wire {
  output?: Output
  revision: number
  path: string | null
  backup: boolean
  firstSave: boolean
  assetIds: string[]
  maskIds: string[]
}

export function base64(bytes: Uint8Array) {
  let binary = ''
  for (let start = 0; start < bytes.length; start += 32768) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 32768))
  }
  return btoa(binary)
}

function changed(images: Snapshot['assets'], previous?: Snapshot['assets']): Encoded {
  const result: Encoded = Object.create(null)
  for (const [id, bytes] of images) {
    const old = previous?.get(id)
    if (old?.length === bytes.length && old.every((v, i) => v === bytes[i])) continue
    result[id] = base64(bytes)
  }
  return result
}

function unpack(wire: Wire): Snapshot {
  function decode(map: Encoded) {
    return new Map(Object.entries(map).map(([id, text]) =>
      [id, Uint8Array.from(atob(text), c => c.charCodeAt(0))]))
  }
  const snapshot = {project: wire.project, assets: decode(wire.assets), masks: decode(wire.masks)}
  validate(snapshot)
  return snapshot
}

export function createStorage(write: (request: WriteRequest) => Promise<number>) {
  // A single native image cache serves the editor. Serialize cache changes
  // across Save As, recovery writes and document switches.
  let baseline: Snapshot | undefined
  let tail = Promise.resolve()
  let pending = 0
  let active = 0
  const listeners = new Set<() => void>()
  function notify() {
    for (const listener of listeners) listener()
  }
  function enqueue<T>(operation: () => Promise<T>) {
    pending++
    notify()
    const result = tail.then(async () => {
      pending--
      active++
      notify()
      try {
        return await operation()
      } finally {
        active--
        notify()
      }
    })
    tail = result.then(() => {}, () => { baseline = undefined })
    return result
  }
  function submit(snapshot: Snapshot, revision: number, path: string | null, backup: boolean, firstSave = false, output?:Output) {
    const copy = structuredClone(snapshot)
    return enqueue(async () => {
      if (output) check(path?.toLowerCase().endsWith('.'+output.kind), '.'+output.kind+' 파일을 지정하세요.')
      else check(backup || path?.toLowerCase().endsWith('.mks'), '새 .mks 파일을 지정하세요.')
      validate(copy)
      const old = baseline?.project.id === copy.project.id ? baseline : undefined
      const written = await write({
        project: copy.project, revision, path, backup, firstSave, output,
        assetIds: [...copy.assets.keys()], maskIds: [...copy.masks.keys()],
        assets: changed(copy.assets, old?.assets), masks: changed(copy.masks, old?.masks),
      })
      check(written === revision, '저장한 프로젝트 버전을 확인하지 못했습니다.')
      baseline = copy
      return written
    })
  }
  return {
    writeOutput: (snapshot:Snapshot,path:string,output:Output) => submit(snapshot,0,path,false,false,output),
    save: (snapshot: Snapshot, revision: number, path: string, firstSave = false) =>
      submit(snapshot, revision, path, false, firstSave),
    backup: (snapshot: Snapshot, revision: number, path: string | null) => submit(snapshot, revision, path, true),
    open: (path: string) => enqueue(async () => {
      if (/\.json$/i.test(path)) {
        const legacy = importLegacy(JSON.parse(await invoke<string>('read_legacy', {path})))
        validate(legacy)
        for (const [id, bytes] of legacy.assets) {
          try {
            const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
            bitmap.close()
          } catch {
            throw new Error(id + ' 원본 그림이 손상되었습니다.')
          }
        }
        return legacy
      }
      const snapshot = unpack(await invoke<Wire>('read_project', {path}))
      baseline = structuredClone(snapshot)
      return snapshot
    }),
    status: () => ({ pending, active }),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}

export const {
  save, backup, open, writeOutput, status: storageStatus, subscribe: subscribeStorage,
} = createStorage(request => invoke<number>('write_project', {request}))

export type RecoveryCopy = Snapshot & { modified: number }

export async function recover(projectId: string): Promise<RecoveryCopy[]> {
  const drafts = await invoke<(Wire & { modified: number })[]>('recover_project', {projectId})
  const valid: RecoveryCopy[] = []
  for (const wire of drafts) {
    try {
      if (wire.project.id === projectId) valid.push({ ...unpack(wire), modified: wire.modified })
    } catch { /* One bad draft must not hide the next one. */ }
  }
  return valid
}

export function startRecovery(read: () => Document, write: typeof backup, report: (e: unknown) => void) {
  let pending = false
  const timer = setInterval(async () => {
    const doc = read()
    if (pending || !doc.dirty) return
    pending = true
    try {
      await write(doc.snapshot, doc.revision, doc.path)
    } catch (e) {
      report(e)
    } finally {
      pending = false
    }
  }, 60_000)
  return () => clearInterval(timer)
}
