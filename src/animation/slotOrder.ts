import type { OrderKey, Project, Slot } from '../project/model'

export function orderAt(base: string[], keys: OrderKey[], frame: number): string[] {
  let active = base
  let best = -Infinity
  for (const key of keys) {
    if (key.frame <= frame && key.frame >= best) {
      best = key.frame
      active = key.ids
    }
  }
  return [...active]
}

export function validOrderKeys(base: string[], keys: unknown, end: number): boolean {
  if (!Array.isArray(keys)) return false
  const allowed = new Set(base)
  let previous = -1
  for (const key of keys) {
    if (typeof key !== 'object' || key === null || Array.isArray(key)) return false
    const { frame, ids } = key as { frame: unknown, ids: unknown }
    if (!Number.isSafeInteger(frame) || (frame as number) <= previous || (frame as number) > end) return false
    previous = frame as number
    if (!Array.isArray(ids) || ids.length !== base.length) return false
    const seen = new Set<string>()
    for (const id of ids) {
      if (typeof id !== 'string' || !allowed.has(id) || seen.has(id)) return false
      seen.add(id)
    }
  }
  return true
}

export function withSlots(project: Project, slots: Slot[]): Project {
  const newIds = slots.map(s => s.id)
  const allowed = new Set(newIds)
  const clips = project.clips.map(clip => {
    if (!clip.drawOrder?.length) return clip
    const drawOrder = clip.drawOrder.map(key => {
      const nextIds = key.ids.filter(id => allowed.has(id))
      const present = new Set(nextIds)
      for (let i = 0; i < newIds.length; i++) {
        const id = newIds[i]
        if (present.has(id)) continue
        const at = i === 0 ? 0 : nextIds.indexOf(newIds[i - 1]) + 1
        nextIds.splice(at, 0, id)
        present.add(id)
      }
      return { frame: key.frame, ids: nextIds }
    })
    return { ...clip, drawOrder }
  })
  return { ...project, slots, clips }
}
