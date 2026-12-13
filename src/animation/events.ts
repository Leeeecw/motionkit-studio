import { FPS, type Clip, type ClipEvent, type EventName } from '../project/model'
import { frames } from './playback'

export const eventLabels = {
  clear_vfx:'초기화', attack_slash_start:'일반 공격', heavy_slash_start:'강한 공격', cast_eyes_start:'눈 효과',
}
export type Effect = Exclude<EventName,'clear_vfx'>
export const slotFor = (name:Effect) => name === 'cast_eyes_start' ? 'eye_attach_slot' : 'slash_mesh'

// Preserve subframe seconds exactly, including those in imported projects.
export function eventTime(seconds:number) {
  const frame = frames(seconds)
  return Number.isInteger(frame) ? frame/FPS : seconds
}

export function orderedEvents(events:ClipEvent[]) {
  return events.map(event => {
    const time = eventTime(event.time)
    return time === event.time ? event : {...event,time}
  }).sort((a,b) => a.time-b.time ||
    Number(b.name === 'clear_vfx') - Number(a.name === 'clear_vfx'))
}

export function eventsAt(clip:Clip,frame:number):Effect[] {
  const active = new Set<Effect>()
  for (const event of orderedEvents(clip.events)) {
    if (event.time > frame/FPS) break
    if (event.name === 'clear_vfx') active.clear()
    else active.add(event.name)
  }
  return [...active]
}

export function effectSpans(clip:Clip) {
  const spans: {name:Effect,start:number,end:number}[] = []
  const active = new Map<Effect,number>()
  function clear(end:number) {
    for (const [name,start] of active) spans.push({name,start,end})
    active.clear()
  }
  for (const {name,time} of orderedEvents(clip.events)) {
    if (name === 'clear_vfx') clear(time)
    else if (!active.has(name)) active.set(name,time)
  }
  clear(clip.endFrame/FPS)
  return spans
}
