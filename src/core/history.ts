import type { Bookmark } from './dom'

export interface Snapshot {
  html: string
  bookmark: Bookmark | null
}

/** Линейная история снимков HTML. */
export class History {
  private stack: Snapshot[] = []
  private index = -1

  constructor(private limit = 100) {}

  reset(s: Snapshot) {
    this.stack = [s]
    this.index = 0
  }

  get current(): Snapshot | undefined {
    return this.stack[this.index]
  }

  /** Возвращает true, если содержимое изменилось и добавлен новый шаг. */
  push(s: Snapshot): boolean {
    if (this.current?.html === s.html) {
      this.current.bookmark = s.bookmark
      return false
    }
    this.stack.splice(this.index + 1)
    this.stack.push(s)
    if (this.stack.length > this.limit) this.stack.shift()
    this.index = this.stack.length - 1
    return true
  }

  get canUndo() {
    return this.index > 0
  }
  get canRedo() {
    return this.index < this.stack.length - 1
  }

  undo(): Snapshot | undefined {
    return this.canUndo ? this.stack[--this.index] : undefined
  }
  redo(): Snapshot | undefined {
    return this.canRedo ? this.stack[++this.index] : undefined
  }
}
