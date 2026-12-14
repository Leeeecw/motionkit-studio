import { orderedEvents } from '../animation/events'
import { sample } from '../animation/pose'
import { FPS, type Bone, type Channel, type Clip, type EventName, type Project } from '../project/model'
import { exportEnabled } from '../timeline/edit'
import { checkExport } from './check'

type Timeline = 'rotate' | 'translatex' | 'translatey' | 'scalex' | 'scaley'
type Key = { time:number, value:number, curve?:'stepped' }
type Tracks = Partial<Record<Timeline,Key[]>>
type Attachment = {x:number,y:number,width:number,height:number}
interface Animation {
  bones: Record<string,Tracks>
  events?: {time:number,name:EventName}[]
  drawOrder?: {time:number,offsets:{slot:string,offset:number}[]}[]
}
export interface SpineData {
  skeleton: {spine:string,x:number,y:number,width:number,height:number,fps:number,images:string}
  bones: {name:string,parent?:string,x:number,y:number,rotation:number,scaleX:number,scaleY:number}[]
  slots: {name:string,bone:string,attachment?:string}[]
  skins: {name:string,attachments:Record<string,Record<string,Attachment>>}[]
  events: Record<EventName,object>
  animations: Record<string,Animation>
}

const timelines:Record<Channel,Timeline> = {
  x:'translatex', y:'translatey', r:'rotate', sx:'scalex', sy:'scaley',
}

// Spine stores key times as float32. A held key rounded up would still show
// the preceding pose at the exact authored frame in a double-precision player.
function keyTime(frame:number, afterHold:boolean) {
  const time = frame/FPS
  if (!afterHold || Math.fround(time) <= time) return time
  const rounded = new Float32Array([time])
  new Uint32Array(rounded.buffer)[0]--
  return rounded[0]
}

export function orderOffsets(base: string[], target: string[]): { slot: string, offset: number }[] {
  const offsets: { slot: string, offset: number }[] = []
  for (let i = 0; i < base.length; i++) {
    const slot = base[i]
    const offset = target.indexOf(slot) - i
    if (offset) offsets.push({ slot, offset })
  }
  return offsets
}

function bake(p:Project,clip:Clip,scale:number,root:string):Animation {
  const bones:Animation['bones'] = Object.create(null)
  // Keep a duration even for setup-only clips and clips ending after the last key.
  bones[root] = {rotate:[{time:0,value:0},{time:clip.endFrame/FPS,value:0}]}
  const active = p.bones.flatMap(bone => (Object.keys(timelines) as Channel[]).flatMap(channel => {
    const source = clip.tracks[bone.id+'.'+channel]
    if (!source?.length) return []
    const keys:Key[] = []
    ;(bones[bone.id] ??= {})[timelines[channel]] = keys
    return [{bone,channel,keys,source,index:0}]
  }))
  for (let f=0; active.length && f<=clip.endFrame; f++) {
    const pose = sample(p,clip.id,f)
    for (const track of active) {
      const {bone,channel,keys,source} = track
      if (source[track.index+1]?.frame === f) track.index++
      const current = source[track.index]
      const held = f < current.frame || current.curve === 'hold'
      const local = pose.bones[bone.id].local
      const value = channel === 'sx' || channel === 'sy' ? local[channel]/bone[channel]
        : (local[channel]-bone[channel]) * (channel === 'x' ? scale : channel === 'y' ? -scale : -1)
      const last = keys.at(-1)
      const time = keyTime(f,last?.curve === 'stepped')
      if (last && channel === 'r' && !last.curve) {
        const delta = value-last.value
        const steps = Math.floor(Math.abs(delta)/180)+1
        if (steps > 100000) throw new Error(clip.name+' · '+bone.name+' 회전이 너무 큽니다.')
        for (let i=1;i<steps;i++) {
          keys.push({time:last.time+(time-last.time)*i/steps,value:last.value+delta*i/steps})
        }
      }
      keys.push(held ? {time,value,curve:'stepped'} : {time,value})
    }
  }
  const result: Animation = { bones }
  // Spine interprets an empty event array as a timeline of undefined duration.
  if (clip.events.length) result.events = orderedEvents(clip.events).map(({time,name}) => ({time,name}))
  if (clip.drawOrder?.length) {
    const included = new Set(p.slots.filter(s => !s.excluded).map(s => s.id))
    const base = p.slots.filter(s => !s.excluded).map(s => s.id)
    result.drawOrder = clip.drawOrder.map(key => ({
      time: keyTime(key.frame, true),
      offsets: orderOffsets(base, key.ids.filter(id => included.has(id))),
    }))
  }
  return result
}

export function toSpine(p:Project,scale:number):SpineData {
  if (!Number.isFinite(scale) || scale<=0) throw new Error('배율은 양수여야 합니다.')
  const error = checkExport(p).find(i => i.severity === 'error')
  if (error) throw new Error(error.description)
  const setup = sample(p,null,0)
  const byId = new Map(p.bones.map(b => [b.id,b]))
  let root = 'root'
  while (byId.has(root)) root += '_'
  const bones:SpineData['bones'] = [{name:root,x:0,y:0,rotation:0,scaleX:1,scaleY:1}]
  const seen = new Set<string>()
  function add(b:Bone) {
    if (seen.has(b.id)) return
    if (b.parentId) add(byId.get(b.parentId)!)
    bones.push({name:b.id,parent:b.parentId ?? root,x:b.x*scale,y:-b.y*scale,
      rotation:-b.r,scaleX:b.sx,scaleY:b.sy})
    seen.add(b.id)
  }
  p.bones.forEach(add)
  const attachments:SpineData['skins'][number]['attachments'] = Object.create(null)
  const slots:SpineData['slots'] = []
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
  for (const s of p.slots) {
    if (s.excluded) continue
    const name = s.id
    slots.push({name,bone:s.boneId,attachment:s.kind === 'art' ? name : undefined})
    if (s.kind !== 'art') continue
    attachments[name] = {[name]:{
      x:(s.width/2-s.px)*scale,y:(s.py-s.height/2)*scale,width:s.width*scale,height:s.height*scale,
    }}
    for (const {x,y} of setup.slots[name].corners) {
      left=Math.min(left,x); top=Math.min(top,y); right=Math.max(right,x); bottom=Math.max(bottom,y)
    }
  }
  const animations = Object.fromEntries(p.clips.filter(exportEnabled)
    .map(c => [c.gameName!.trim(),bake(p,c,scale,root)]))
  return {
    skeleton:{spine:'4.2.43',x:left*scale,y:-bottom*scale,width:(right-left)*scale,
      height:(bottom-top)*scale,fps:FPS,images:'./images/'},
    bones,slots,skins:[{name:'default',attachments}],animations,
    events:{attack_slash_start:{},heavy_slash_start:{},cast_eyes_start:{},clear_vfx:{}},
  }
}
