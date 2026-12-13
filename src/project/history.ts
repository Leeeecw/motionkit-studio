import type { Snapshot } from './model'

// Snapshots share immutable byte arrays. Replacing an image never mutates an older entry.
export class History {
  private past: Snapshot[] = []
  private future: Snapshot[] = []

  constructor(public current: Snapshot) {}

  get canUndo() { return !!this.past.length }
  get canRedo() { return !!this.future.length }

  commit(next: Snapshot) {
    if (next === this.current) return
    this.past.push(this.current)
    this.current = next
    this.future = []
  }

  undo() {
    if (this.canUndo) {
      this.future.push(this.current)
      this.current = this.past.pop()!
    }
    return this.current
  }

  redo() {
    if (this.canRedo) {
      this.past.push(this.current)
      this.current = this.future.pop()!
    }
    return this.current
  }
}
