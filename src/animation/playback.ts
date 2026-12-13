import { FPS } from '../project/model'

export interface Preview {
  speed:number, start:number, end:number
  previous:boolean, next:boolean, gap:number, opacity:number
  ground:boolean, groundY:number, feet:boolean, leftFoot:string, rightFoot:string
}

export const defaults:Preview = {
  speed:1,start:0,end:0,previous:false,next:false,gap:1,opacity:30,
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
