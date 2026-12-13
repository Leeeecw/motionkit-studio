import { sample } from '../animation/pose'
import { FPS, type Project } from '../project/model'

export function loopFrame(seconds: number, from: number, endFrame: number) {
  return (from + Math.floor(seconds * FPS)) % endFrame
}

// Keep a fixed camera throughout playback, even when the figure falls or jumps.
export function clipBounds(project: Project, clipId: string | null) {
  const end = project.clips.find(c => c.id === clipId)?.endFrame ?? 0
  const visible = project.slots.filter(s => s.kind === 'art' && !s.hidden)
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity
  // Limit automatic framing work for long clips. Playback still samples exact poses.
  const steps = Math.min(end,1000)
  for (let i = 0; i <= steps; i++) {
    const frame = steps === end ? i : Math.round(i / steps * end)
    const pose = sample(project, clipId, frame)
    for (const slot of visible) {
      for (const p of pose.slots[slot.id].corners) {
        x = Math.min(x, p.x)
        y = Math.min(y, p.y)
        right = Math.max(right, p.x)
        bottom = Math.max(bottom, p.y)
      }
    }
  }
  return Number.isFinite(x)
    ? { x, y, width: right - x, height: bottom - y }
    : { x: -200, y: -400, width: 400, height: 400 }
}
