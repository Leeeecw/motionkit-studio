import { sample } from '../animation/pose'
import { orderAt } from '../animation/slotOrder'
import { sourceSize } from '../art/mask'
import type { ArtSlot, Project, Snapshot } from '../project/model'
import { base64 } from '../project/storage'
import { encode42 } from './binary'
import { toSpine } from './spine'

function artwork(p:Project) {
  return p.slots.filter((s):s is ArtSlot => s.kind === 'art' && !s.excluded)
}
const part = ({id,name,assetId,maskId}:ArtSlot) => ({id,name,assetId,maskId})

export function bundleRequest(p:Project) {
  const data = toSpine(p,p.exportSettings.scale)
  return {kind:'zip' as const, regions:artwork(p).map(part), json:JSON.stringify(data), skel:base64(encode42(data))}
}

export function pngRequest(snapshot:Snapshot,clipId:string|null,frame:number) {
  const p = snapshot.project
  const pose = sample(p,clipId,frame)
  const clip = clipId ? p.clips.find(c => c.id === clipId) : undefined
  const byId = new Map(p.slots.map(s => [s.id, s]))
  const ordered = clip
    ? orderAt(p.slots.map(s => s.id), clip.drawOrder ?? [], frame).map(id => byId.get(id)!)
    : p.slots
  const slots = ordered.filter((s):s is ArtSlot => s.kind === 'art' && !s.excluded)
  if (!slots.length) throw new Error('내보낼 그림이 없습니다.')
  const corners = slots.flatMap(s => pose.slots[s.id].corners)
  const x = corners.map(v => v.x), y = corners.map(v => v.y)
  const left = Math.floor(Math.min(...x)), top = Math.floor(Math.min(...y))
  const width = Math.ceil(Math.max(...x))-left, height = Math.ceil(Math.max(...y))-top
  const layers = slots.map(s => {
    const {a,b,c,d} = pose.bones[s.boneId].world
    const origin = pose.slots[s.id].corners[0]
    const size = sourceSize(snapshot,s)
    const sx = s.width/size.width, sy = s.height/size.height
    return {part:part(s),matrix:[a*sx,b*sx,c*sy,d*sy,origin.x-left,origin.y-top]}
  })
  return {kind:'png' as const,width,height,layers}
}

export type Output = ReturnType<typeof bundleRequest | typeof pngRequest>
