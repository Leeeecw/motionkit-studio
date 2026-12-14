import type { SpineData } from './spine'

// Spine 4.2 region-only skeleton. Single-axis timelines keep stepped and
// interpolated channels independent, even when their keys share a frame.
const codes = {rotate:0,translatex:2,translatey:3,scalex:5,scaley:6}
export function encode42(data:SpineData):Uint8Array {
  const bytes:number[] = []
  const encoder = new TextEncoder()
  const float = new DataView(new ArrayBuffer(4))
  function uint(n:number) {
    while (n>127) { bytes.push((n&127)|128); n>>>=7 }
    bytes.push(n)
  }
  function str(text:string) {
    const utf8 = encoder.encode(text)
    uint(utf8.length+1)
    for (const byte of utf8) bytes.push(byte)
  }
  function floats(...values:number[]) {
    for (const n of values) {
      if (!Number.isFinite(Math.fround(n))) throw new Error('변환할 수 없는 수치가 있습니다. 배율과 키를 확인하세요.')
      float.setFloat32(0,n)
      for (let i=0;i<4;i++) bytes.push(float.getUint8(i))
    }
  }
  const {skeleton:h,bones,slots,skins,events,animations} = data
  const index = new Map(bones.map((b,i) => [b.name,i]))
  const names = Object.keys(skins[0].attachments)
  const eventNames = Object.keys(events)
  floats(0,0) // hash
  str(h.spine)
  floats(h.x,h.y,h.width,h.height,100)
  bytes.push(0) // nonessential data omitted
  uint(names.length)
  names.forEach(str)
  uint(bones.length)
  for (const b of bones) {
    str(b.name)
    if (b.parent) uint(index.get(b.parent)!)
    floats(b.rotation,b.x,b.y,b.scaleX,b.scaleY,0,0,0)
    bytes.push(0,0)
  }
  uint(slots.length)
  for (const s of slots) {
    str(s.name)
    uint(index.get(s.bone)!)
    for (let i=0;i<8;i++) bytes.push(255)
    uint(s.attachment ? names.indexOf(s.attachment)+1 : 0)
    uint(0)
  }
  bytes.push(0,0,0,0) // constraints
  uint(names.length)
  for (const [i,name] of names.entries()) {
    const a = skins[0].attachments[name][name]
    uint(slots.findIndex(s => s.name === name))
    uint(1)
    uint(i+1)
    bytes.push(0)
    floats(a.x,a.y,1,1,a.width,a.height)
  }
  uint(0) // additional skins
  uint(eventNames.length)
  for (const name of eventNames) {
    str(name); uint(0); floats(0); str(''); uint(0)
  }
  const slotIndex = new Map(slots.map((s, i) => [s.name, i]))
  uint(Object.keys(animations).length)
  for (const [name,animation] of Object.entries(animations)) {
    str(name)
    const tracks = Object.entries(animation.bones)
    uint(tracks.reduce((n,[,t]) => n+Object.keys(t).length,
      Number(!!animation.events) + Number(!!animation.drawOrder?.length)))
    uint(0) // slot timelines
    uint(tracks.length)
    for (const [bone,t] of tracks) {
      uint(index.get(bone)!)
      uint(Object.keys(t).length)
      for (const [type,keys] of Object.entries(t)) {
        bytes.push(codes[type as keyof typeof codes])
        uint(keys.length)
        uint(0) // bezier count
        keys.forEach((key,i) => {
          floats(key.time,key.value)
          if (i) bytes.push(keys[i-1].curve ? 1 : 0)
        })
      }
    }
    bytes.push(0,0,0,0,0) // constraint and deform timelines
    uint(animation.drawOrder?.length ?? 0)
    for (const key of animation.drawOrder ?? []) {
      floats(key.time)
      uint(key.offsets.length)
      for (const { slot, offset } of key.offsets) {
        uint(slotIndex.get(slot)!)
        uint(offset >>> 0)
      }
    }
    uint(animation.events?.length ?? 0)
    for (const e of animation.events ?? []) {
      floats(e.time); uint(eventNames.indexOf(e.name)); uint(0); floats(0); uint(0)
    }
  }
  return Uint8Array.from(bytes)
}
