import {
  closestBlock, closestIn, elementOf, EMPTY_CONTENT, fillEmpty, isBlock, isEl, isEmptyNode, isText, restoreBookmark, saveBookmark,
  setStyle, stripBlockWhitespace, TEXT_BLOCKS, unwrap, wrapInlineRuns,
} from './dom'
import * as F from './format'
import { formatHtml } from './formatHtml'
import { History, type Snapshot } from './history'
import { cleanPastedHtml, normalizeImageUrl, normalizeUrl, sanitizeHtml, type SanitizeOptions } from './sanitize'
import * as T from './table'

export type Align = 'left' | 'center' | 'right' | 'justify'
export type ImageAlign = 'none' | 'left' | 'center' | 'right'
export type InlineCommand = 'bold' | 'italic' | 'underline' | 'strikeThrough' | 'subscript' | 'superscript'
export type ImageErrorCode = 'type' | 'size' | 'upload' | 'url'

export interface EditorState {
  bold: boolean
  italic: boolean
  underline: boolean
  strikeThrough: boolean
  subscript: boolean
  superscript: boolean
  block: string
  align: Align
  list: 'ul' | 'ol' | null
  quote: boolean
  fontSize: string
  fontFamily: string
  color: string
  background: string
  link: HTMLAnchorElement | null
  image: HTMLImageElement | null
  table: HTMLTableElement | null
  cells: T.Cell[]
  hasSelection: boolean
  canMerge: boolean
  canRowAbove: boolean
  hasHeader: boolean
  canUndo: boolean
  canRedo: boolean
  empty: boolean
  uploading: number
}

export const initialState = (): EditorState => ({
  bold: false, italic: false, underline: false, strikeThrough: false, subscript: false, superscript: false,
  block: 'p', align: 'left', list: null, quote: false, fontSize: '', fontFamily: '', color: '', background: '',
  link: null, image: null, table: null, cells: [], hasSelection: false, canMerge: false, canRowAbove: true, hasHeader: false,
  canUndo: false, canRedo: false, empty: true, uploading: 0,
})

export interface EditorOptions {
  sanitize: SanitizeOptions
  /** Uploads a file and returns its URL. Without it, the image is embedded as a data: URL. */
  uploadImage?: (file: File) => Promise<string>
  maxImageSize: number
  onChange(html: string): void
  onState(state: EditorState): void
  onImageError(code: ImageErrorCode, error?: unknown): void
  onImageUploaded?(url: string, file: File): void
  /** Ctrl+K */
  onLinkShortcut(): void
}

export interface LinkData {
  href: string
  text?: string
  newTab?: boolean
}

const CELL_CLASS = 'vhe-cell-selected'
const TRAILING = 'data-vhe-trailing'
const INLINE_CMDS: InlineCommand[] = ['bold', 'italic', 'underline', 'strikeThrough', 'subscript', 'superscript']
const RESIZE_ZONE = 5
const MIN_COL = 24

export class Editor {
  private doc: Document
  private history = new History()
  private range: Range | null = null
  private state = initialState()
  private historyTimer: ReturnType<typeof setTimeout> | undefined
  private busy = false
  private destroyed = false
  private image: HTMLImageElement | null = null
  private cells: T.Cell[] = []
  private anchorCell: T.Cell | null = null
  private dragging = false
  private internalDrag = false
  private spansBefore: Set<Element> | null = null
  private abort = new AbortController()
  private lastHtml = ''

  constructor(
    readonly root: HTMLElement,
    private opts: EditorOptions,
  ) {
    this.doc = root.ownerDocument
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) =>
      root.addEventListener(type, fn, { signal: this.abort.signal })
    on('beforeinput', (e) => this.onBeforeInput(e))
    on('input', (e) => this.onInput(e as InputEvent))
    on('keydown', (e) => this.onKeydown(e))
    on('mousedown', (e) => this.onMousedown(e))
    on('mousemove', (e) => this.onHover(e))
    on('click', (e) => this.onClick(e))
    on('copy', (e) => this.onCopy(e, false))
    on('cut', (e) => this.onCopy(e, true))
    on('paste', (e) => this.onPaste(e))
    on('dragstart', () => (this.internalDrag = true))
    on('dragend', () => (this.internalDrag = false))
    on('dragover', (e) => e.dataTransfer?.types.includes('Files') && e.preventDefault())
    on('drop', (e) => this.onDrop(e))
    this.doc.addEventListener('selectionchange', () => this.onSelectionChange(), { signal: this.abort.signal })
  }

  destroy() {
    this.destroyed = true
    clearTimeout(this.historyTimer)
    this.abort.abort()
  }

  private get editable() {
    return this.root.isContentEditable || this.root.getAttribute('contenteditable') === 'true'
  }

  // --- Content ------------------------------------------------------------

  /** Loads a document and restarts the history. */
  setHtml(html: string) {
    this.load(html)
    this.lastHtml = this.getHtml()
    this.history.reset(this.snapshot())
    this.updateState()
  }

  /** Replaces the content as a user edit: with a history step and a change event. */
  replaceHtml(html: string) {
    this.flushHistory()
    this.load(html)
    this.commit()
  }

  private load(html: string) {
    this.clearCells()
    this.image = null
    this.range = null
    this.root.innerHTML = sanitizeHtml(html, this.opts.sanitize)
    stripBlockWhitespace(this.root)
    this.normalize()
  }

  /** Clean HTML without internal markup. An empty document is an empty string. */
  getHtml(): string {
    const box = this.root.cloneNode(true) as HTMLElement
    this.stripCellClass(box)
    const last = box.lastElementChild
    if (last?.hasAttribute(TRAILING) && isEmptyNode(last)) last.remove()
    box.querySelectorAll(`[${TRAILING}]`).forEach((e) => e.removeAttribute(TRAILING))

    const walker = this.doc.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      if (n.data.includes('\u200b')) n.data = n.data.replace(/\u200b/g, '')
    }
    box.querySelectorAll<HTMLElement>('span').forEach((s) => {
      if (!s.childNodes.length || (!s.textContent && !s.children.length)) s.remove()
      else if (!s.attributes.length) unwrap(s)
    })
    const rename: Record<string, string> = { B: 'strong', I: 'em', STRIKE: 's' }
    box.querySelectorAll<HTMLElement>('b,i,strike').forEach((e) => !e.attributes.length && F.renameBlock(e, rename[e.tagName]))

    if (box.children.length <= 1 && isEmptyNode(box) && !box.querySelector('ul,ol,blockquote,pre')) return ''
    return box.innerHTML
  }

  getFormattedHtml() {
    return formatHtml(this.getHtml())
  }

  getText() {
    return (this.root.innerText ?? this.root.textContent ?? '').replace(/\u200b/g, '')
  }

  /** Ensures that the root contains only blocks and that there is a place for the caret after a table. */
  private normalize() {
    const { root, doc } = this
    const needsWrap = Array.from(root.childNodes).some((n) => !isBlock(n))
    if (needsWrap) {
      const sel = this.liveRange()
      if (sel) F.keepRange(sel, () => wrapInlineRuns(root, doc))
      else wrapInlineRuns(root, doc)
      if (sel) this.select(sel)
    }
    if (!root.firstChild) {
      const p = doc.createElement('p')
      p.appendChild(doc.createElement('br'))
      root.appendChild(p)
      if (this.range) this.caretIn(p)
    }
    const last = root.lastElementChild!
    if (/^(TABLE|PRE|BLOCKQUOTE|HR|FIGURE|DIV)$/.test(last.tagName)) {
      const p = doc.createElement('p')
      p.setAttribute(TRAILING, '')
      p.appendChild(doc.createElement('br'))
      root.appendChild(p)
    }
    root.querySelectorAll<HTMLElement>('td,th').forEach(fillEmpty)
  }

  // --- History ------------------------------------------------------------

  private stripCellClass(box: ParentNode) {
    box.querySelectorAll(`.${CELL_CLASS}`).forEach((e) => {
      e.classList.remove(CELL_CLASS)
      if (!e.className) e.removeAttribute('class')
    })
  }

  private snapshot(): Snapshot {
    let html = this.root.innerHTML
    if (this.cells.length) {
      const box = this.root.cloneNode(true) as HTMLElement
      this.stripCellClass(box)
      html = box.innerHTML
    }
    return { html, bookmark: this.range && this.root.contains(this.range.startContainer) ? saveBookmark(this.range, this.root) : null }
  }

  private emitChange() {
    const html = this.getHtml()
    if (html === this.lastHtml) return
    this.lastHtml = html
    this.opts.onChange(html)
  }

  private flushHistory() {
    if (this.historyTimer === undefined) return
    clearTimeout(this.historyTimer)
    this.historyTimer = undefined
    this.history.push(this.snapshot())
  }

  /** Records a finished edit. */
  private commit() {
    clearTimeout(this.historyTimer)
    this.historyTimer = undefined
    this.normalize()
    this.history.push(this.snapshot())
    this.emitChange()
    this.updateState()
  }

  undo() {
    this.travel('undo')
  }
  redo() {
    this.travel('redo')
  }

  private travel(dir: 'undo' | 'redo') {
    if (!this.editable) return
    this.flushHistory()
    const s = this.history[dir]()
    if (!s) return
    this.clearCells()
    this.image = null
    this.root.innerHTML = s.html
    this.root.focus({ preventScroll: true })
    if (s.bookmark) this.select(restoreBookmark(s.bookmark, this.root))
    this.emitChange()
    this.updateState()
  }

  // --- Selection ----------------------------------------------------------

  private liveRange(): Range | null {
    const sel = this.doc.getSelection()
    if (!sel?.rangeCount) return null
    const r = sel.getRangeAt(0)
    return this.root.contains(r.startContainer) && this.root.contains(r.endContainer) ? r : null
  }

  private select(range: Range) {
    const sel = this.doc.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
    this.range = range.cloneRange()
  }

  private caretIn(el: Node, atEnd = false) {
    let n: Node = el
    if (atEnd) while (n.lastChild && isEl(n.lastChild) && isBlock(n.lastChild) && n.lastChild.tagName !== 'HR') n = n.lastChild
    else while (n.firstChild && isEl(n.firstChild) && isBlock(n.firstChild) && n.firstChild.tagName !== 'HR') n = n.firstChild
    const r = this.doc.createRange()
    r.selectNodeContents(n)
    if (atEnd && n.lastChild?.nodeName === 'BR') r.setStartBefore(n.lastChild)
    r.collapse(!atEnd || n.lastChild?.nodeName === 'BR')
    // A boundary inside the text survives replacement of the inline parent
    if (atEnd && isText(n.lastChild)) {
      r.setStart(n.lastChild, n.lastChild.length)
      r.collapse(true)
    }
    this.select(r)
  }

  private caretAfter(node: Node) {
    if (isBlock(node)) {
      if (!/^(TABLE|HR|FIGURE)$/.test(node.tagName)) return this.caretIn(node, true)
      let next = node.nextElementSibling as HTMLElement | null
      if (!next) {
        next = this.doc.createElement('p')
        if (node.parentElement === this.root) next.setAttribute(TRAILING, '')
        fillEmpty(next)
        node.after(next)
      }
      return this.caretIn(next)
    }
    const r = this.doc.createRange()
    r.setStartAfter(node)
    r.collapse(true)
    this.select(r)
  }

  /** Reads the selection directly from the document if the editor has focus. */
  private syncRange(): boolean {
    const live = this.doc.activeElement === this.root ? this.liveRange() : null
    if (live) this.range = live.cloneRange()
    return !!live
  }

  /** Restores focus and the last selection (after working with panels). */
  restoreSelection() {
    // selectionchange fires with a delay, so the live selection takes priority over the saved one.
    // Do not set it again: that would reset the format chosen for the next character.
    if (this.syncRange()) return
    this.root.focus({ preventScroll: true })
    if (this.range && this.root.contains(this.range.startContainer) && this.root.contains(this.range.endContainer)) this.select(this.range)
    else this.caretIn(this.root, true)
  }

  focus() {
    this.restoreSelection()
  }

  private onSelectionChange() {
    if (this.busy) return
    const r = this.liveRange()
    if (!r) return
    this.range = r.cloneRange()
    if (this.image && !(this.root.contains(this.image) && r.intersectsNode(this.image))) this.image = null
    this.updateState()
  }

  private rangeOf(el: Node): Range {
    const r = this.doc.createRange()
    r.selectNodeContents(el)
    return r
  }

  /** Ranges a command applies to: the selected cells or the regular selection. */
  private targets(): Range[] {
    if (this.cells.length) return this.cells.map((c) => this.rangeOf(c))
    return this.range ? [this.range.cloneRange()] : []
  }

  /** Wrapper for every edit: history before and after, selection restored. */
  private mutate(fn: () => void) {
    if (!this.editable) return
    this.flushHistory()
    this.busy = true
    try {
      this.restoreSelection()
      fn()
    } finally {
      this.busy = false
    }
    this.commit()
  }

  // --- Toolbar state ------------------------------------------------------

  updateState() {
    if (this.destroyed) return
    const s = initialState()
    s.uploading = this.state.uploading
    s.canUndo = this.history.canUndo || this.historyTimer !== undefined
    s.canRedo = this.history.canRedo
    const only = this.root.children.length === 1 ? this.root.firstElementChild! : null
    s.empty = !this.root.firstChild || (only?.tagName === 'P' && isEmptyNode(only) && !(only as HTMLElement).style.marginLeft)
    const r = this.range
    if (r && this.root.contains(r.startContainer)) {
      if (this.liveRange()) {
        for (const c of INLINE_CMDS) {
          try {
            s[c] = this.doc.queryCommandState(c)
          } catch {
            /* the command is not supported by the browser */
          }
        }
      } else for (const c of INLINE_CMDS) s[c] = this.state[c]
      const block = closestBlock(r.startContainer, this.root)
      s.block = TEXT_BLOCKS.has(block.tagName) ? block.tagName.toLowerCase() : 'p'
      s.quote = !!closestIn(block, 'blockquote', this.root)
      const list = closestIn(block, 'ul,ol', this.root)
      s.list = list ? (list.tagName.toLowerCase() as 'ul' | 'ol') : null
      s.table = this.cells[0]?.closest('table') ?? closestIn<HTMLTableElement>(r.startContainer, 'table', this.root)
      s.cells = this.cells.slice()
      s.link = closestIn<HTMLAnchorElement>(r.startContainer, 'a[href]', this.root)
      s.hasSelection = !r.collapsed
      const el = this.styleSource(r)
      if (el) {
        const cs = getComputedStyle(el)
        const a = cs.textAlign
        s.align = a === 'center' || a === 'right' || a === 'justify' ? a : a === 'end' ? 'right' : 'left'
        s.fontSize = cs.fontSize
        s.fontFamily = cs.fontFamily
        s.color = this.inlineValue(el, 'color')
        s.background = this.inlineValue(el, 'background-color')
      }
      if (s.table) {
        s.hasHeader = !!s.table.tHead
        const grid = T.buildGrid(s.table)
        const rect = this.tableRect(s.table, grid)
        if (rect) {
          s.canMerge = T.canMerge(s.table, grid, rect)
          s.canRowAbove = T.canInsertRowAbove(s.table, rect)
        }
      }
    }
    if (this.image && this.root.contains(this.image)) {
      s.image = this.image
      s.link = closestIn<HTMLAnchorElement>(this.image, 'a[href]', this.root)
    }
    this.state = s
    this.opts.onState(s)
  }

  private styleSource(r: Range): HTMLElement | null {
    if (!r.collapsed) {
      const leaf = F.leavesInRange(r, this.root)[0]
      if (leaf) return elementOf(leaf)
    }
    return elementOf(r.startContainer)
  }

  private inlineValue(el: HTMLElement, prop: string): string {
    for (let n: HTMLElement | null = el; n && n !== this.root && !isBlock(n); n = n.parentElement) {
      const v = n.style.getPropertyValue(prop)
      if (v) return v
    }
    return ''
  }

  // --- Text formatting ----------------------------------------------------

  toggleInline(cmd: InlineCommand) {
    this.mutate(() => {
      const run = () => {
        this.doc.execCommand('styleWithCSS', false, 'false')
        this.doc.execCommand(cmd)
      }
      if (!this.cells.length) return run()
      const filled = this.cells.filter((c) => !isEmptyNode(c))
      const states = filled.map((c) => {
        this.select(this.rangeOf(c))
        return this.doc.queryCommandState(cmd)
      })
      const target = !states.every(Boolean)
      filled.forEach((c, i) => {
        if (states[i] === target) return
        this.select(this.rangeOf(c))
        run()
      })
      this.caretIn(this.cells[0])
    })
  }

  setInlineStyle(prop: 'color' | 'background-color' | 'font-size' | 'font-family', value: string) {
    this.mutate(() => {
      const many = this.cells.length > 0
      for (const t of this.targets()) {
        const r = F.applyInlineStyle(t, this.root, prop, value)
        if (!many) this.select(r)
      }
      if (many) this.caretIn(this.cells[0])
    })
  }

  clearFormat() {
    this.mutate(() => {
      const many = this.cells.length > 0
      for (const t of this.targets()) {
        this.select(t)
        this.doc.execCommand('removeFormat')
      }
      if (many) this.caretIn(this.cells[0])
    })
  }

  private block(fn: (r: Range) => void) {
    this.mutate(() => {
      const many = this.cells.length > 0
      for (const t of this.targets()) {
        fn(t)
        if (!many && this.root.contains(t.startContainer)) this.select(t)
      }
      if (many) this.caretIn(this.cells[0])
    })
  }

  setBlock(tag: string) {
    this.block((r) => F.setBlockTag(r, this.root, tag))
  }
  toggleQuote() {
    this.block((r) => F.toggleQuote(r, this.root))
  }
  toggleList(tag: 'ul' | 'ol') {
    this.block((r) => F.toggleList(r, this.root, tag))
  }
  indent(dir: 1 | -1) {
    this.block((r) => F.indentBlocks(r, this.root, dir))
  }
  setAlign(align: Align) {
    if (this.image && align !== 'justify') return this.setImageAlign(align)
    if (this.cells.length) {
      return this.mutate(() => {
        for (const c of this.cells) {
          setStyle(c, 'text-align', align)
          c.querySelectorAll<HTMLElement>('p,h1,h2,h3,h4,h5,h6,li').forEach((b) => setStyle(b, 'text-align', ''))
        }
      })
    }
    this.block((r) => F.selectedBlocks(r, this.root).forEach((b) => setStyle(b, 'text-align', align)))
  }

  insertHr() {
    this.insertNodes('<hr>')
  }

  // --- Insertion ----------------------------------------------------------

  /** Deletes the selection without the junk spans that Chrome adds. */
  private deleteSelection() {
    if (this.range?.collapsed !== false) return
    this.spansBefore = new Set(this.root.querySelectorAll('span'))
    this.doc.execCommand('delete')
    this.dropNewSpans()
    const live = this.liveRange()
    if (live) this.range = live.cloneRange()
  }

  /** Deleting the whole document leaves a plain paragraph instead of an empty heading or list. */
  private deleteAll(r: Range): boolean {
    if (r.collapsed) return false
    const before = this.doc.createRange()
    before.setStart(this.root, 0)
    before.setEnd(r.startContainer, r.startOffset)
    const after = this.doc.createRange()
    after.setStart(r.endContainer, r.endOffset)
    after.setEnd(this.root, this.root.childNodes.length)
    if ([before, after].some((x) => x.toString().trim() || x.cloneContents().querySelector(EMPTY_CONTENT))) return false
    this.mutate(() => {
      this.root.replaceChildren()
      this.normalize()
      this.caretIn(this.root)
    })
    return true
  }

  private dropNewSpans() {
    const before = this.spansBefore
    this.spansBefore = null
    if (!before) return
    const added = Array.from(this.root.querySelectorAll('span')).filter((s) => !before.has(s))
    if (!added.length) return
    const r = this.liveRange()?.cloneRange()
    const drop = () => added.forEach(unwrap)
    if (r) {
      F.keepRange(r, drop)
      this.select(r)
    } else drop()
  }

  private insertNodes(html: string): Node | null {
    let last: Node | null = null
    this.mutate(() => {
      last = this.insertRaw(html)
    })
    return last
  }

  private insertRaw(html: string): Node | null {
    const tpl = this.doc.createElement('template')
    tpl.innerHTML = html
    const frag = this.doc.importNode(tpl.content, true)
    stripBlockWhitespace(frag)
    if (!frag.hasChildNodes()) return null
    this.clearCells()
    this.deleteSelection()
    const r = this.range!.cloneRange()
    if (r.startContainer === this.root) {
      this.normalize()
      this.caretIn(this.root.children[Math.min(r.startOffset, this.root.children.length - 1)])
    }
    const last = F.insertFragment(this.range!.cloneRange(), this.root, frag)
    if (last) this.caretAfter(last)
    return last
  }

  /** Inserts arbitrary HTML at the caret (unsafe content is removed). */
  insertHtml(html: string) {
    this.insertNodes(sanitizeHtml(html, this.opts.sanitize))
  }

  insertText(text: string) {
    this.insertNodes(textToHtml(text))
  }

  // --- Links --------------------------------------------------------------

  selectedText(): string {
    return this.range && !this.range.collapsed ? this.range.toString().replace(/\u200b/g, '') : ''
  }

  /** Creates or updates a link. false means the address is not allowed. */
  setLink({ href, text, newTab }: LinkData): boolean {
    const url = normalizeUrl(href)
    if (!url) return false
    const decorate = (a: HTMLAnchorElement) => {
      a.setAttribute('href', url)
      if (newTab) {
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
      } else {
        a.removeAttribute('target')
        a.removeAttribute('rel')
      }
    }
    const current = this.state.link
    this.mutate(() => {
      if (current && this.root.contains(current)) {
        decorate(current)
        if (!this.image && text && text !== current.textContent) {
          current.textContent = text
          this.caretIn(current, true)
        }
        return
      }
      if (this.image) {
        const a = this.doc.createElement('a')
        decorate(a)
        this.image.replaceWith(a)
        a.appendChild(this.image)
        this.selectNode(this.image)
        return
      }
      if (this.cells.length) {
        this.cells.forEach((c) => this.linkRange(this.rangeOf(c), decorate))
        this.caretIn(this.cells[0])
        return
      }
      const selected = this.selectedText()
      if (selected && (!text || text === selected)) {
        this.linkRange(this.range!, decorate)
        return
      }
      this.deleteSelection()
      const a = this.doc.createElement('a')
      decorate(a)
      a.textContent = text || url.replace(/^mailto:/, '')
      const frag = this.doc.createDocumentFragment()
      frag.appendChild(a)
      F.insertFragment(this.range!.cloneRange(), this.root, frag)
      this.caretAfter(a)
    })
    return true
  }

  private linkRange(range: Range, decorate: (a: HTMLAnchorElement) => void) {
    if (!range.toString()) return
    this.select(range)
    const mark = `#vhe-${Date.now()}`
    this.doc.execCommand('createLink', false, mark)
    this.root.querySelectorAll<HTMLAnchorElement>(`a[href="${mark}"]`).forEach(decorate)
  }

  unlink() {
    const a = this.state.link
    this.mutate(() => {
      if (a && this.root.contains(a)) F.keepRange(this.range!, () => unwrap(a))
      else this.doc.execCommand('unlink')
      if (this.image) this.selectNode(this.image)
      else if (this.range) this.select(this.range)
    })
  }

  // --- Images -------------------------------------------------------------

  private selectNode(node: Node) {
    const r = this.doc.createRange()
    r.selectNode(node)
    this.select(r)
  }

  selectImage(img: HTMLImageElement | null) {
    this.clearCells()
    this.image = img
    if (img) {
      this.root.focus({ preventScroll: true })
      this.selectNode(img)
    }
    this.updateState()
  }

  insertImage(src: string, alt = ''): boolean {
    const url = normalizeImageUrl(src)
    if (!url) {
      this.opts.onImageError('url')
      return false
    }
    this.image = null
    const img = this.doc.createElement('img')
    img.src = url
    img.alt = alt
    const node = this.insertNodes(img.outerHTML)
    if (isEl(node)) {
      const inserted = node as HTMLImageElement
      inserted.addEventListener('load', () => this.updateState(), { once: true })
    }
    return true
  }

  private checkImage(file: File): boolean {
    if (!/^image\//.test(file.type)) this.opts.onImageError('type')
    else if (file.size > this.opts.maxImageSize) this.opts.onImageError('size')
    else return true
    return false
  }

  private async upload(file: File): Promise<string | null> {
    this.state.uploading++
    this.updateState()
    try {
      const url = await (this.opts.uploadImage ? this.opts.uploadImage(file) : readAsDataUrl(file))
      if (this.opts.uploadImage) this.opts.onImageUploaded?.(url, file)
      return url
    } catch (error) {
      this.opts.onImageError('upload', error)
      return null
    } finally {
      this.state.uploading--
      this.updateState()
    }
  }

  /** Uploads files and inserts them where the caret was at the time of the call. */
  async insertImageFiles(files: Iterable<File>) {
    if (!this.editable) return
    this.image = null
    // The Range is live: the browser moves it along with edits while the file is uploading
    let at = this.range?.cloneRange() ?? null
    for (const file of files) {
      if (!this.checkImage(file)) continue
      const url = await this.upload(file)
      if (!url || this.destroyed) continue
      if (at && this.root.contains(at.startContainer)) this.range = at
      this.insertImage(url, file.name.replace(/\.[^.]+$/, ''))
      at = this.range?.cloneRange() ?? null
    }
  }

  async replaceImageFile(file: File) {
    const img = this.image
    if (!img || !this.checkImage(file)) return
    const url = await this.upload(file)
    if (url && this.root.contains(img)) this.updateImage({ src: url }, img)
  }

  updateImage(patch: { src?: string; alt?: string; width?: string }, img = this.image) {
    if (!img || !this.editable) return
    if (patch.src !== undefined) {
      const url = normalizeImageUrl(patch.src)
      if (!url) return this.opts.onImageError('url')
      img.src = url
      img.removeAttribute('srcset')
      img.addEventListener('load', () => this.updateState(), { once: true })
    }
    if (patch.alt !== undefined) img.alt = patch.alt
    if (patch.width !== undefined) {
      img.removeAttribute('width')
      img.removeAttribute('height')
      setStyle(img, 'height', '')
      setStyle(img, 'width', patch.width)
    }
    this.commit()
  }

  setImageAlign(align: ImageAlign) {
    const img = this.image
    if (!img || !this.editable) return
    for (const p of ['float', 'display', 'margin']) img.style.removeProperty(p)
    if (align === 'center') {
      img.style.display = 'block'
      img.style.margin = '0 auto'
    } else if (align !== 'none') {
      img.style.float = align
      img.style.margin = align === 'left' ? '0 16px 8px 0' : '0 0 8px 16px'
    }
    if (!img.getAttribute('style')) img.removeAttribute('style')
    this.commit()
  }

  removeImage() {
    const img = this.image
    if (!img) return
    this.mutate(() => {
      const a = img.parentElement?.tagName === 'A' && img.parentElement.childNodes.length === 1 ? img.parentElement : null
      const node = a ?? img
      const block = closestBlock(node, this.root)
      const r = this.doc.createRange()
      r.setStartBefore(node)
      r.collapse(true)
      node.remove()
      this.image = null
      if (block !== this.root) fillEmpty(block)
      this.select(r)
    })
  }

  // --- Tables -------------------------------------------------------------

  private clearCells() {
    this.cells.forEach((c) => {
      c.classList.remove(CELL_CLASS)
      if (!c.className) c.removeAttribute('class')
    })
    this.cells = []
    this.root.classList.remove('vhe-selecting-cells')
  }

  private setCells(cells: T.Cell[]) {
    this.clearCells()
    this.cells = cells
    cells.forEach((c) => c.classList.add(CELL_CLASS))
    if (cells.length) this.root.classList.add('vhe-selecting-cells')
  }

  private activeCell(): T.Cell | null {
    return this.cells[0] ?? (this.range ? closestIn<T.Cell>(this.range.startContainer, 'td,th', this.root) : null)
  }

  private activeCells(): T.Cell[] {
    if (this.cells.length) return this.cells
    const c = this.activeCell()
    return c ? [c] : []
  }

  private tableRect(table: HTMLTableElement, grid = T.buildGrid(table)) {
    return T.rectOf(grid, this.activeCells().filter((c) => c.closest('table') === table))
  }

  insertTable(rows: number, cols: number, header = false) {
    this.mutate(() => {
      const inserted = this.insertRaw(T.createTable(this.doc, rows, cols, header).outerHTML)
      const cell = isEl(inserted) ? inserted.querySelector('td,th') : null
      if (cell) this.caretIn(cell)
    })
  }

  private tableOp(fn: (table: HTMLTableElement, rect: T.Rect, cell: T.Cell) => T.Cell | null | void) {
    const cell = this.activeCell()
    const table = cell?.closest('table')
    if (!cell || !table) return
    const rect = this.tableRect(table)
    if (!rect) return
    this.mutate(() => {
      const holder = table.nextElementSibling ?? table.previousElementSibling
      const next = fn(table, rect, cell)
      if (!table.isConnected) {
        this.clearCells()
        this.range = null
        this.normalize()
        this.caretIn(holder && this.root.contains(holder) ? holder : this.root)
      } else if (next) {
        this.clearCells()
        this.caretIn(next)
      } else if (!cell.isConnected) {
        this.clearCells()
        this.caretIn(table.querySelector('td,th')!)
      }
    })
  }

  private cellAt(table: HTMLTableElement, r: number, c: number): T.Cell | null {
    const grid = T.buildGrid(table)
    const row = grid[Math.min(r, grid.length - 1)]
    return row?.[Math.min(c, row.length - 1)]?.cell ?? null
  }

  insertRow(where: 'above' | 'below') {
    this.tableOp((t, rect) => {
      const at = T.insertRow(t, rect, where)
      return at < 0 ? null : this.cellAt(t, at, rect.c0)
    })
  }
  insertColumn(where: 'left' | 'right') {
    this.tableOp((t, rect) => this.cellAt(t, rect.r0, T.insertColumn(t, rect, where)))
  }
  deleteRow() {
    this.tableOp((t, rect) => (T.deleteRows(t, rect) ? null : this.cellAt(t, rect.r0, rect.c0)))
  }
  deleteColumn() {
    this.tableOp((t, rect) => (T.deleteColumns(t, rect) ? null : this.cellAt(t, rect.r0, rect.c0)))
  }
  mergeCells() {
    this.tableOp((t, rect) => T.mergeCells(t, rect))
  }
  splitCell(dir: 'columns' | 'rows') {
    this.tableOp((t, _, cell) => {
      T.splitCell(t, cell, dir)
      return cell
    })
  }
  toggleTableHeader() {
    this.tableOp((t) => T.toggleHeader(t))
  }
  deleteTable() {
    this.tableOp((t) => t.remove())
  }
  setCellStyle(prop: 'background-color' | 'vertical-align', value: string) {
    this.tableOp(() => this.activeCells().forEach((c) => setStyle(c, prop, value)))
  }
  /** Toggles a CSS class on the table (for example, vhe-striped). */
  toggleTableClass(name: string) {
    this.tableOp((t) => {
      t.classList.toggle(name)
      if (!t.className) t.removeAttribute('class')
    })
  }

  private onMousedown(e: MouseEvent) {
    const target = e.target as HTMLElement
    if (e.button !== 0) return
    if (this.editable && this.startColumnResize(e)) return
    const cell = closestIn<T.Cell>(target, 'td,th', this.root)

    if (e.shiftKey && cell && this.anchorCell && cell !== this.anchorCell && cell.closest('table') === this.anchorCell.closest('table')) {
      e.preventDefault()
      this.selectCellsTo(cell)
      return
    }
    if (this.cells.length) {
      this.clearCells()
      this.updateState()
    }
    this.anchorCell = cell
    if (!cell || target.tagName === 'IMG') return

    const table = cell.closest('table')
    this.dragging = true
    const move = (ev: MouseEvent) => {
      if (!this.dragging) return
      const over = closestIn<T.Cell>(ev.target as Node, 'td,th', this.root)
      if (!over || over.closest('table') !== table) return
      if (over === cell && !this.cells.length) return
      ev.preventDefault()
      this.selectCellsTo(over)
    }
    const up = () => {
      this.dragging = false
      this.doc.removeEventListener('mousemove', move)
      this.updateState()
    }
    this.doc.addEventListener('mousemove', move)
    this.doc.addEventListener('mouseup', up, { once: true })
  }

  private selectCellsTo(cell: T.Cell) {
    const anchor = this.anchorCell!
    const table = anchor.closest('table')!
    const grid = T.buildGrid(table)
    const rect = T.rectBetween(grid, anchor, cell)
    if (!rect) return
    this.setCells(T.infosInRect(grid, rect).map((i) => i.cell))
    // Hide the regular selection: the caret stays in the starting cell
    this.root.focus({ preventScroll: true })
    this.caretIn(anchor)
    if (!this.dragging) this.updateState()
  }

  /** Column border under the pointer: [table, border index]. */
  private columnEdge(e: MouseEvent): [HTMLTableElement, number] | null {
    const cell = closestIn<T.Cell>(e.target as Node, 'td,th', this.root)
    const table = cell?.closest('table')
    if (!cell || !table) return null
    const box = cell.getBoundingClientRect()
    const info = T.findCell(T.buildGrid(table), cell)
    if (!info) return null
    if (box.right - e.clientX <= RESIZE_ZONE) return [table, info.col + info.colspan]
    if (e.clientX - box.left <= RESIZE_ZONE && info.col > 0) return [table, info.col]
    return null
  }

  private onHover(e: MouseEvent) {
    if (e.buttons || !this.editable) return
    this.root.classList.toggle('vhe-col-resize', !!this.columnEdge(e))
  }

  private startColumnResize(e: MouseEvent): boolean {
    const edge = this.columnEdge(e)
    if (!edge) return false
    e.preventDefault()
    this.flushHistory()
    const [table, k] = edge
    const widths = T.measureColumns(table)
    const total = widths.reduce((a, b) => a + b, 0)
    const parentWidth = table.parentElement!.clientWidth || total
    const x0 = e.clientX
    let moved = false
    const move = (ev: MouseEvent) => {
      let dx = ev.clientX - x0
      if (!moved && Math.abs(dx) < 2) return
      moved = true
      const next = widths.slice()
      if (k < widths.length) {
        dx = Math.max(MIN_COL - widths[k - 1], Math.min(widths[k] - MIN_COL, dx))
        next[k - 1] += dx
        next[k] -= dx
      } else {
        const room = Math.max(0, this.root.getBoundingClientRect().right - table.getBoundingClientRect().left)
        next[k - 1] = Math.max(MIN_COL, Math.min(widths[k - 1] + dx, widths[k - 1] + Math.max(0, room - total)))
        const sum = next.reduce((a, b) => a + b, 0)
        table.style.width = `${Math.min(100, Math.round((sum / parentWidth) * 1000) / 10)}%`
      }
      T.setColumnWidths(table, next)
      this.updateState()
    }
    this.doc.addEventListener('mousemove', move)
    this.doc.addEventListener(
      'mouseup',
      () => {
        this.doc.removeEventListener('mousemove', move)
        if (moved) this.commit()
      },
      { once: true },
    )
    return true
  }

  // --- Events -------------------------------------------------------------

  private onClick(e: MouseEvent) {
    const target = e.target as HTMLElement
    if (target.tagName === 'IMG') {
      if (this.editable) this.selectImage(target as HTMLImageElement)
      return
    }
    if (this.image) {
      this.image = null
      this.updateState()
    }
    const a = closestIn<HTMLAnchorElement>(target, 'a[href]', this.root)
    if (a && this.editable) {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) window.open(a.href, '_blank', 'noopener')
    }
  }

  private onBeforeInput(e: InputEvent) {
    if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
      e.preventDefault()
      this[e.inputType === 'historyUndo' ? 'undo' : 'redo']()
      return
    }
    if (e.inputType.startsWith('delete')) this.spansBefore = new Set(this.root.querySelectorAll('span'))
    if (this.cells.length && e.inputType.startsWith('insert')) this.clearCells()
    if (this.image && e.inputType.startsWith('insert')) this.image = null
  }

  private onInput(e: InputEvent) {
    if (this.busy || e.isComposing) return
    this.dropNewSpans()
    this.normalize()
    this.emitChange()
    // Fast typing is combined into one history step
    clearTimeout(this.historyTimer)
    this.historyTimer = setTimeout(() => {
      this.flushHistory()
      this.updateState()
    }, 400)
    if (/[\s.,;:!?]/.test(e.data ?? '') || !e.inputType.startsWith('insertText')) this.flushHistory()
    this.updateState()
  }

  private onKeydown(e: KeyboardEvent) {
    if (e.isComposing || !this.editable) return
    this.syncRange()
    const mod = e.ctrlKey || e.metaKey
    const done = () => e.preventDefault()

    if (mod && !e.altKey) {
      // e.code does not depend on the layout, so shortcuts also work on a Russian keyboard
      const key = e.code.replace(/^Key/, '')
      const cmd = ({ B: 'bold', I: 'italic', U: 'underline' } as Record<string, InlineCommand>)[key]
      if (cmd && !e.shiftKey) return done(), this.toggleInline(cmd)
      if (key === 'X' && e.shiftKey) return done(), this.toggleInline('strikeThrough')
      if (key === 'Z') return done(), e.shiftKey ? this.redo() : this.undo()
      if (key === 'Y' && !e.shiftKey) return done(), this.redo()
      if (key === 'K' && !e.shiftKey) return done(), this.updateState(), this.opts.onLinkShortcut()
      if (key === 'A' && !e.shiftKey) {
        // The first press inside a cell selects only its contents
        const cell = this.activeCell()
        this.clearCells()
        const r = this.liveRange()
        if (cell && r && !isEmptyNode(cell) && r.toString() !== cell.textContent) return done(), this.select(this.rangeOf(cell))
      }
      return
    }

    if (this.image && (e.key === 'Backspace' || e.key === 'Delete')) return done(), this.removeImage()
    if (this.cells.length) {
      if (e.key === 'Backspace' || e.key === 'Delete') return done(), this.clearCellContents()
      if (e.key === 'Escape' || e.key.startsWith('Arrow')) {
        this.clearCells()
        this.updateState()
        if (e.key === 'Escape') return done()
      }
    }

    const r = this.liveRange()
    if (!r) return
    if ((e.key === 'Backspace' || e.key === 'Delete') && this.deleteAll(r)) return done()
    const cell = closestIn<T.Cell>(r.startContainer, 'td,th', this.root)

    if (e.key === 'Tab') {
      const li = closestIn(r.startContainer, 'li', this.root)
      if (li && (!cell || cell.contains(li))) return done(), this.indent(e.shiftKey ? -1 : 1)
      if (cell) return done(), this.tabCell(cell, e.shiftKey ? -1 : 1)
      return
    }

    if (e.key === 'ArrowUp' && cell && !e.shiftKey) {
      // Table at the very start of the document: let the user write text above it
      const table = cell.closest('table')!
      if (table.parentElement === this.root && !table.previousElementSibling && (cell.parentElement as HTMLTableRowElement).rowIndex === 0) {
        const top = r.getClientRects()[0]?.top ?? 0
        if (top - cell.getBoundingClientRect().top > 32) return
        done()
        this.mutate(() => {
          const p = this.doc.createElement('p')
          fillEmpty(p)
          table.before(p)
          this.caretIn(p)
        })
      }
      return
    }

    if (e.key === 'Enter' && !e.shiftKey && r.collapsed) {
      const block = closestBlock(r.startContainer, this.root)
      if (block.tagName === 'PRE') {
        done()
        this.mutate(() => {
          const rest = this.doc.createRange()
          rest.setStart(r.startContainer, r.startOffset)
          rest.setEndAfter(block.lastChild ?? block)
          // At the end of <pre>, a second line break is needed, otherwise the new line is not visible
          const atEnd = !rest.toString() && !block.textContent?.endsWith('\n')
          const t = this.doc.createTextNode(atEnd ? '\n\n' : '\n')
          const at = this.range!.cloneRange()
          at.insertNode(t)
          at.setStart(t, 1)
          at.collapse(true)
          this.select(at)
        })
        return
      }
      const quote = closestIn(block, 'blockquote', this.root)
      if (quote && isEmptyNode(block) && block !== quote && block.parentElement === quote && block.tagName === 'P') {
        done()
        this.mutate(() => {
          const tail = quote.cloneNode(false) as HTMLElement
          while (block.nextSibling) tail.appendChild(block.nextSibling)
          quote.after(block)
          if (tail.childNodes.length) block.after(tail)
          if (!quote.childNodes.length) quote.remove()
          this.caretIn(block)
        })
      }
      return
    }

    if (e.key === 'Backspace' && r.collapsed) {
      const n = r.startContainer
      if (isText(n) && n.data[r.startOffset - 1] === '\u200b') {
        n.deleteData(r.startOffset - 1, 1)
      }
      const block = closestBlock(n, this.root)
      const prev = block.previousElementSibling
      if (prev && /^(TABLE|HR)$/.test(prev.tagName) && this.atStart(this.liveRange()!, block)) {
        done()
        this.mutate(() => {
          if (prev.tagName === 'HR') prev.remove()
          else {
            const cells = prev.querySelectorAll('td,th')
            if (isEmptyNode(block) && block.nextElementSibling) block.remove()
            this.caretIn(cells[cells.length - 1], true)
          }
        })
      }
    }
  }

  private atStart(r: Range, block: HTMLElement) {
    const before = this.doc.createRange()
    before.setStart(block, 0)
    before.setEnd(r.startContainer, r.startOffset)
    return !before.toString().replace(/\u200b/g, '') && !before.cloneContents().querySelector('img,br')
  }

  private tabCell(cell: T.Cell, step: 1 | -1) {
    const table = cell.closest('table')!
    const next = T.siblingCell(table, cell, step)
    if (next) {
      this.select(this.rangeOf(next))
      if (isEmptyNode(next)) this.caretIn(next)
      this.updateState()
    } else if (step === 1) {
      this.mutate(() => {
        const last = table.rows.length - 1
        const at = T.insertRow(table, { r0: last, r1: last, c0: 0, c1: 0 }, 'below')
        this.caretIn(table.rows[at].cells[0])
      })
    }
  }

  private clearCellContents() {
    this.mutate(() => {
      for (const c of this.cells) {
        c.textContent = ''
        fillEmpty(c)
      }
      this.caretIn(this.cells[0])
    })
  }

  // --- Clipboard ----------------------------------------------------------

  private selectionHtml(): string {
    const box = this.doc.createElement('div')
    if (this.cells.length) {
      const table = this.cells[0].closest('table')!
      const rect = this.tableRect(table)
      if (rect) box.appendChild(T.extractTable(table, rect))
    } else if (this.range) {
      let node: Node = this.range.cloneContents()
      // cloneContents does not include inline ancestors (strong, a, span)
      let el = elementOf(this.range.commonAncestorContainer)
      while (el && el !== this.root && !isBlock(el)) {
        const wrap = el.cloneNode(false)
        wrap.appendChild(node)
        node = wrap
        el = el.parentElement
      }
      // Copy part of a list together with the list itself
      if (el && /^(UL|OL|TBODY|TR|TABLE)$/.test(el.tagName) && el !== this.root) {
        for (; el && el !== this.root && /^(UL|OL|TR|TBODY|THEAD|TABLE)$/.test(el.tagName); el = el.parentElement) {
          const wrap = el.cloneNode(false)
          wrap.appendChild(node)
          node = wrap
        }
      }
      box.appendChild(node)
    }
    this.stripCellClass(box)
    box.querySelectorAll(`[${TRAILING}]`).forEach((e) => e.removeAttribute(TRAILING))
    return box.innerHTML.replace(/\u200b/g, '')
  }

  private onCopy(e: ClipboardEvent, cut: boolean) {
    this.syncRange()
    if (!e.clipboardData || (!this.cells.length && this.range?.collapsed !== false)) return
    e.preventDefault()
    const html = this.selectionHtml()
    e.clipboardData.setData('text/html', `<div data-vhe-copy="1">${html}</div>`)
    const text = this.cells.length
      ? Array.from(new Set(this.cells.map((c) => c.parentElement!)))
          .map((tr) => this.cells.filter((c) => c.parentElement === tr).map((c) => c.textContent?.trim() ?? '').join('\t'))
          .join('\n')
      : (this.doc.getSelection()?.toString() ?? '')
    e.clipboardData.setData('text/plain', text.replace(/\u200b/g, ''))
    if (!cut || !this.editable) return
    if (this.cells.length) this.clearCellContents()
    else if (this.image) this.removeImage()
    else if (!this.deleteAll(this.range!)) this.mutate(() => this.deleteSelection())
  }

  private onPaste(e: ClipboardEvent) {
    if (!e.clipboardData || !this.editable) return
    e.preventDefault()
    this.syncRange()
    this.pasteData(e.clipboardData)
  }

  private pasteData(data: DataTransfer) {
    const html = data.getData('text/html')
    const text = data.getData('text/plain')
    const files = Array.from(data.files).filter((f) => f.type.startsWith('image/'))
    // Screenshot or "Copy image": take the file rather than a link to someone else's server.
    // Word and Excel add a snapshot next to the text; in that case the HTML is what we need.
    if (files.length && !text.trim()) {
      void this.insertImageFiles(files)
      return
    }
    if (html) {
      const clean = cleanPastedHtml(html, this.opts.sanitize)
      if (this.pasteIntoCells(clean)) return
      if (clean.trim()) this.insertNodes(clean)
      return
    }
    const url = text.trim()
    if (/^https?:\/\/\S+$/i.test(url)) {
      if (this.selectedText()) this.setLink({ href: url })
      else this.setLink({ href: url, text: url })
      return
    }
    if (text) this.insertText(text)
  }

  private pasteIntoCells(html: string): boolean {
    const cell = this.activeCell()
    if (!cell) return false
    const box = new DOMParser().parseFromString(html, 'text/html').body
    const source = box.querySelector('table')
    if (!source || (box.textContent ?? '').trim() !== (source.textContent ?? '').trim()) return false
    stripBlockWhitespace(box)
    this.mutate(() => {
      const touched = T.pasteCells(cell.closest('table')!, cell, source)
      if (touched.length > 1) this.setCells(touched)
      else this.clearCells()
      this.caretIn(touched[0] ?? cell)
    })
    return true
  }

  private onDrop(e: DragEvent) {
    if (!this.editable) return e.preventDefault()
    if (this.internalDrag || !e.dataTransfer) return
    e.preventDefault()
    this.clearCells()
    const r = rangeFromPoint(this.doc, e.clientX, e.clientY)
    if (r && this.root.contains(r.startContainer)) {
      this.root.focus({ preventScroll: true })
      this.select(r)
    }
    this.pasteData(e.dataTransfer)
  }
}

function rangeFromPoint(doc: Document, x: number, y: number): Range | null {
  const d = doc as Document & {
    caretPositionFromPoint?(x: number, y: number): { offsetNode: Node; offset: number } | null
    caretRangeFromPoint?(x: number, y: number): Range | null
  }
  const pos = d.caretPositionFromPoint?.(x, y)
  if (pos) {
    const r = doc.createRange()
    r.setStart(pos.offsetNode, pos.offset)
    return r
  }
  return d.caretRangeFromPoint?.(x, y) ?? null
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** Plain text to HTML: an empty line separates paragraphs, a single line break becomes <br>. */
export function textToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const parts = esc(text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')).split(/\n{2,}/)
  const body = parts.map((p) => p.replace(/\n/g, '<br>').replace(/ {2}/g, ' \u00a0'))
  return body.length === 1 ? body[0] : body.map((p) => `<p>${p}</p>`).join('')
}
