import type { OrderKey } from '../project/model'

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
