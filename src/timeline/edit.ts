import { FPS, type Channel, type Clip, type Curve, type EventName, type Keyframe, type Project, type Transform } from '../project/model'
import { validCurve } from '../animation/curve'
import { eventTime, orderedEvents } from '../animation/events'
import { orderAt, validOrderKeys } from '../animation/slotOrder'

export interface KeyRef { track: string, frame: number }
export type CopiedKey = KeyRef & Keyframe
export interface EditResult { project: Project, conflicts: KeyRef[], error?: string }
export type ClipEdit =
  | { type:'curve', track:string, frame:number, curve:Curve }
  | { type:'event', id?:string, frame:number, name:EventName }
  | { type:'removeEvent', id:string }
  | { type: 'add' | 'duplicate' | 'remove' | 'loop' }
  | { type: 'settings', name: string, gameName: string, exportEnabled: boolean }
  | { type: 'length', mode: 'trim' | 'stretch', endFrame: number }
  | { type: 'record', boneId: string, frame: number, values: Partial<Transform> }
  | { type: 'move', selection: KeyRef[], delta: number }
  | { type: 'paste', keys: CopiedKey[], frame: number }
  | { type: 'delete', selection: KeyRef[] }
  | { type: 'setOrder', frame: number, ids: string[] }
  | { type: 'moveOrder', from: number, frame: number, ids?: string[] }
  | { type: 'removeOrder', frame: number }

export const channels: Channel[] = ['x','y','r','sx','sy']
export const exportEnabled = (clip: Clip) => clip.exportEnabled ?? !!clip.gameName
export const trackBone = (track: string) => track.slice(0,track.lastIndexOf('.'))

export function copyKeys(clip: Clip, selection: KeyRef[]): CopiedKey[] {
  return selection.flatMap(({track,frame}) => {
    const key = clip.tracks[track]?.find(k => k.frame === frame)
    return key ? [{...structuredClone(key),track}] : []
  })
}

export function editClip(project: Project, clipId: string, action: ClipEdit): EditResult {
  const conflicts: KeyRef[] = []
  const reject = (error: string): EditResult => ({project, conflicts, error})
  const apply = (clips: Clip[], version = project.version): EditResult => ({project:{...project,version,clips}, conflicts})
  const clip = project.clips.find(c => c.id === clipId)
  if (!clip) return reject('동작을 찾을 수 없습니다.')
  const replace = (next: Clip, version = project.version) => apply(project.clips.map(c => c === clip ? next : c), version)
  const collision = '키가 겹치거나 동작 범위를 벗어납니다.'
  switch (action.type) {
    case 'setOrder':
    case 'moveOrder':
    case 'removeOrder': {
      const baseIds = project.slots.map(s => s.id)
      const drawOrder = structuredClone(clip.drawOrder ?? [])
      if (action.type === 'setOrder') {
        if (!validOrderKeys(baseIds, [{ frame: action.frame, ids: action.ids }], clip.endFrame)) {
          return reject('그리기 순서가 올바르지 않습니다.')
        }
        const existing = drawOrder.find(k => k.frame === action.frame)
        if (existing) existing.ids = [...action.ids]
        else {
          drawOrder.push({ frame: action.frame, ids: [...action.ids] })
          drawOrder.sort((a, b) => a.frame - b.frame)
        }
      } else if (action.type === 'moveOrder') {
        const existing = drawOrder.find(k => k.frame === action.from)
        if (!existing) return reject('순서 키를 찾을 수 없습니다.')
        if (!Number.isSafeInteger(action.frame) || action.frame < 0 || action.frame > clip.endFrame
            || (action.frame !== action.from && drawOrder.some(k => k.frame === action.frame))) {
          conflicts.push({ track: '그리기 순서', frame: action.frame })
          return reject(collision)
        }
        const nextIds = action.ids ? [...action.ids] : existing.ids
        if (!validOrderKeys(baseIds, [{ frame: action.frame, ids: nextIds }], clip.endFrame)) {
          return reject('그리기 순서가 올바르지 않습니다.')
        }
        if (action.frame === action.from && existing.ids.length === nextIds.length
            && existing.ids.every((id, i) => id === nextIds[i])) {
          return { project, conflicts }
        }
        existing.frame = action.frame
        existing.ids = nextIds
        drawOrder.sort((a, b) => a.frame - b.frame)
      } else {
        const index = drawOrder.findIndex(k => k.frame === action.frame)
        if (index < 0) return reject('순서 키를 찾을 수 없습니다.')
        drawOrder.splice(index, 1)
      }
      if (!validOrderKeys(baseIds, drawOrder, clip.endFrame)) {
        return reject('그리기 순서가 올바르지 않습니다.')
      }
      return replace({ ...clip, drawOrder }, 2)
    }
    case 'event':
    case 'removeEvent': {
      const existing = clip.events.find(e => e.id === action.id)
      if (action.id !== undefined && !existing) return reject('이벤트를 다시 선택하세요.')
      const events = clip.events.filter(e => e !== existing)
      if (action.type === 'event') {
        if (!Number.isFinite(action.frame) || action.frame < 0 || action.frame > clip.endFrame)
          return reject('이벤트 프레임이 동작 범위를 벗어납니다.')
        events.push({id:action.id ?? crypto.randomUUID(),time:action.frame/FPS,name:action.name})
      }
      return replace({...clip,events:orderedEvents(events)})
    }
    case 'add':
    case 'duplicate': {
      const id = crypto.randomUUID()
      const next: Clip = action.type === 'add'
        ? { id, name:'새 동작', endFrame:FPS, tracks:{}, events:[], exportEnabled:false }
        : { ...structuredClone(clip), id, name:clip.name + ' 복사본', exportEnabled:false }
      return apply([...project.clips,next])
    }
    case 'remove':
      if (project.clips.length === 1) return reject('동작을 하나 이상 남겨 주세요.')
      return apply(project.clips.filter(c => c !== clip))
    case 'settings': {
      const name = action.name.trim()
      if (!name) return reject('표시 이름을 입력하세요.')
      return replace({...clip, name, gameName:action.gameName.trim() || undefined, exportEnabled:action.exportEnabled})
    }
  }

  // All writes go into private arrays. A failed edit never publishes a partial selection.
  const tracks = structuredClone(clip.tracks)
  const bones = new Map(project.bones.map(b => [b.id,b]))
  const locked = (track: string) => bones.get(trackBone(track))?.locked
  const lockMessage = '잠긴 뼈의 키를 수정할 수 없습니다.'
  let endFrame = clip.endFrame
  let events = clip.events
  const drawOrder = clip.drawOrder ? structuredClone(clip.drawOrder) : undefined
  const inserts: CopiedKey[] = []
  switch (action.type) {
    case 'curve': {
      const {track,frame,curve} = action
      if (locked(track)) return reject(lockMessage)
      const index = tracks[track]?.findIndex(k => k.frame === frame) ?? -1
      if (index < 0 || !tracks[track][index+1]) return reject('다음 키가 있는 시작 키 하나를 선택하세요.')
      if (!validCurve(curve,/\.s[xy]$/.test(track))) return reject('베지어 제어점을 확인하세요.')
      tracks[track][index].curve = structuredClone(curve)
      break
    }
    case 'record': {
      const bone = bones.get(action.boneId)
      if (!bone || bone.locked) return reject(lockMessage)
      for (const [name,absolute] of Object.entries(action.values)) {
        const channel = name as Channel
        const track = bone.id + '.' + channel
        const value = channel.startsWith('s') ? absolute / bone[channel] : absolute - bone[channel]
        const curve = tracks[track]?.find(k => k.frame === action.frame)?.curve ?? 'linear'
        inserts.push({track,frame:action.frame,value,curve})
      }
      break
    }
    case 'loop':
      // Sampling before the first key holds its value, even if it occurs after frame zero.
      for (const [track,keys] of Object.entries(tracks)) {
        if (keys.length) inserts.push({...keys[0],track,frame:endFrame})
      }
      if (drawOrder?.length) {
        const ids = orderAt(project.slots.map(s => s.id), drawOrder, 0)
        const existing = drawOrder.find(k => k.frame === endFrame)
        if (existing) existing.ids = ids
        else {
          drawOrder.push({ frame: endFrame, ids })
          drawOrder.sort((a, b) => a.frame - b.frame)
        }
      }
      break
    case 'length': {
      endFrame = action.endFrame
      if (!Number.isSafeInteger(endFrame) || endFrame < 1) return reject('종료 프레임은 1 이상의 정수여야 합니다.')
      const stretch = action.mode === 'stretch'
      for (const [track,keys] of Object.entries(tracks)) {
        let previous = -1
        for (const key of keys) {
          const frame = stretch ? Math.round(key.frame * endFrame / clip.endFrame) : key.frame
          if (key.frame !== frame && locked(track)) return reject(lockMessage)
          if (frame <= previous || frame > endFrame) conflicts.push({track,frame})
          key.frame = previous = frame
        }
      }
      if (drawOrder) {
        let previous = -1
        for (const key of drawOrder) {
          const frame = stretch ? Math.round(key.frame * endFrame / clip.endFrame) : key.frame
          if (frame <= previous || frame > endFrame) conflicts.push({track:'그리기 순서',frame})
          key.frame = previous = frame
        }
      }
      const duration = endFrame / FPS
      events = events.map(e => {
        const time = eventTime(stretch ? e.time / (clip.endFrame / FPS) * duration : e.time)
        if (time > duration) conflicts.push({track:'event.' + e.id,frame:time * FPS})
        return {...e,time}
      })
      break
    }
    case 'move':
    case 'delete': {
      const originals = copyKeys(clip,action.selection)
      if (!originals.length || originals.length !== action.selection.length) return reject('키를 다시 선택하세요.')
      for (const key of originals) {
        if (locked(key.track)) return reject(lockMessage)
        const keys = tracks[key.track]
        const index = keys?.findIndex(k => k.frame === key.frame) ?? -1
        if (index < 0) return reject('키를 다시 선택하세요.')
        keys.splice(index,1)
        if (!keys.length) delete tracks[key.track]
        if (action.type === 'move') inserts.push({...key,frame:key.frame + action.delta})
      }
      break
    }
    case 'paste': {
      if (!action.keys.length) return reject('먼저 키를 복사하세요.')
      const first = Math.min(...action.keys.map(k => k.frame))
      for (const key of action.keys) inserts.push({...key,frame:action.frame + key.frame - first})
      break
    }
  }

  for (const {track,frame,value,curve} of inserts) {
    const id = trackBone(track)
    const channel = track.slice(id.length + 1) as Channel
    if (!bones.has(id) || !channels.includes(channel)) return reject('트랙을 찾을 수 없습니다.')
    if (locked(track)) return reject(lockMessage)
    if (!validCurve(curve,channel.startsWith('s'))) return reject('보간 곡선이 올바르지 않습니다.')
    if (!Number.isFinite(value) || (channel.startsWith('s') && value <= 0)) {
      return reject('숫자를 확인하세요. 크기는 0보다 커야 합니다.')
    }
    const keys = tracks[track] ??= []
    const existing = keys.find(k => k.frame === frame)
    if (!Number.isInteger(frame) || frame < 0 || frame > endFrame ||
        (existing && action.type !== 'record' && action.type !== 'loop')) {
      conflicts.push({track,frame})
    } else if (existing) existing.value = value
    else keys.push({frame,value,curve:structuredClone(curve)})
  }
  if (conflicts.length) return reject(collision)
  for (const keys of Object.values(tracks)) keys.sort((a,b) => a.frame - b.frame)
  return replace({...clip,tracks,endFrame,events,...(drawOrder !== undefined ? {drawOrder} : {})})
}
