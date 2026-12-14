import { FPS, type Clip } from '../project/model'

export interface Preview {
  speed:number, start:number, end:number
  previous:boolean, next:boolean, ghostMode:'interval'|'keys', gap:number, opacity:number
  ground:boolean, groundY:number, feet:boolean, leftFoot:string, rightFoot:string
}

export const defaults:Preview = {
  speed:1,start:0,end:0,previous:false,next:false,ghostMode:'interval',gap:1,opacity:30,
  ground:false,groundY:0,feet:false,leftFoot:'part_legA',rightFoot:'part_legB',
}

// A stretch and a seconds/frame round-trip introduce a few floating-point errors.
export function frames(seconds:number) {
  const raw = seconds*FPS
  const nearest = Math.round(raw)
  return Math.abs(nearest-raw) <= 4*Number.EPSILON*Math.abs(raw) ? nearest : raw
}

export function frameAt(elapsedSec:number,start:number,end:number,speed:number,from = start) {
  const offset = from >= start && from < end ? from-start : 0
  return start + (offset + Math.floor(frames(elapsedSec*speed))) % (end-start)
}

// Onion skins include both boundary poses so a discontinuity is visible on scrub.
export function neighborFrame(frame:number,delta:number,start:number,end:number) {
  const count = end-start+1
  return start + ((frame-start+delta)%count+count)%count
}

export function boneKeyFrames(tracks:Clip['tracks']) {
  const seen = new Set<number>()
  for (const keys of Object.values(tracks)) for (const k of keys) seen.add(k.frame)
  return [...seen].sort((a,b) => a - b)
}

export function keyNeighbors(keys:number[],frame:number,start:number,end:number):[number | null, number | null] {
  let lo = 0, hi = keys.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (keys[mid] < frame && keys[mid] <= end) lo = mid + 1
    else hi = mid
  }
  const prev = lo > 0 && keys[lo - 1] >= start ? keys[lo - 1] : null

  lo = 0; hi = keys.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (keys[mid] <= frame || keys[mid] < start) lo = mid + 1
    else hi = mid
  }
  const next = lo < keys.length && keys[lo] <= end ? keys[lo] : null
  return [prev, next]
}
