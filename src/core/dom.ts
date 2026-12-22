export const BLOCK_TAGS = new Set([
  'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'BLOCKQUOTE', 'DIV', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY',
  'TFOOT', 'TR', 'TD', 'TH', 'CAPTION', 'COLGROUP', 'COL', 'HR', 'FIGURE', 'FIGCAPTION', 'SECTION', 'ARTICLE', 'HEADER',
  'FOOTER', 'ASIDE', 'NAV', 'MAIN', 'DL', 'DT', 'DD', 'ADDRESS', 'DETAILS', 'SUMMARY',
])
/** Блоки, внутри которых могут быть только строчные элементы. */
export const TEXT_BLOCKS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE'])

export const isEl = (n: Node | null | undefined): n is HTMLElement => !!n && n.nodeType === 1
export const isText = (n: Node | null | undefined): n is Text => !!n && n.nodeType === 3
/** Метка типа: без неё отрицательная ветка проверки сужает HTMLElement до never. */
export type Tagged<K extends string> = HTMLElement & { readonly __kind: K }
export const isBlock = (n: Node | null | undefined): n is Tagged<'block'> => isEl(n) && BLOCK_TAGS.has(n.tagName)

export const elementOf = (n: Node | null): HTMLElement | null => (isEl(n) ? n : (n?.parentElement ?? null))

/** closest(), который не выходит за пределы root (сам root не возвращается). */
export function closestIn<T extends HTMLElement = HTMLElement>(node: Node | null, selector: string, root: HTMLElement) {
  const found = elementOf(node)?.closest<T>(selector) ?? null
  return found && found !== root && root.contains(found) ? found : null
}

/** Ближайший блочный предок; root, если узел лежит прямо в корне. */
export function closestBlock(node: Node, root: HTMLElement): HTMLElement {
  let n: Node | null = node
  while (n && n !== root) {
    if (isBlock(n)) return n
    n = n.parentNode
  }
  return root
}

export const EMPTY_CONTENT = 'img,hr,table,iframe,video,audio,input,svg,object,embed'

export function isEmptyNode(n: Node): boolean {
  if (isText(n)) return n.data.replace(/\u200b/g, '') === ''
  if (!isEl(n)) return true
  return (n.textContent ?? '').replace(/\u200b/g, '') === '' && !n.matches(EMPTY_CONTENT) && !n.querySelector(EMPTY_CONTENT)
}

export const hasBlockChild = (el: ParentNode) => Array.from(el.childNodes).some(isBlock)

export function unwrap(el: Element) {
  el.replaceWith(...Array.from(el.childNodes))
}

export function moveChildren(from: Node, to: Node) {
  while (from.firstChild) to.appendChild(from.firstChild)
}

export function fillEmpty(el: HTMLElement) {
  if (isEmptyNode(el) && !el.querySelector('br')) el.appendChild(el.ownerDocument.createElement('br'))
}

export function setStyle(el: HTMLElement, prop: string, value: string) {
  if (value) el.style.setProperty(prop, value)
  else el.style.removeProperty(prop)
  if (!el.getAttribute('style')) el.removeAttribute('style')
}

/** Оборачивает подряд идущие строчные узлы контейнера в <p>, чтобы в нём остались только блоки. */
export function wrapInlineRuns(container: ParentNode & Node, doc: Document) {
  let p: HTMLElement | null = null
  for (const n of Array.from(container.childNodes)) {
    if (isBlock(n)) {
      p = null
      continue
    }
    if (!p && isText(n) && !n.data.trim()) {
      n.remove()
      continue
    }
    if (!p) {
      p = doc.createElement('p')
      container.insertBefore(p, n)
    }
    p.appendChild(n)
  }
}

/** Убирает пробельные узлы между блоками (отступы из форматированного HTML). */
export function stripBlockWhitespace(root: ParentNode) {
  const walk = (el: ParentNode & Node) => {
    if (isEl(el) && el.tagName === 'PRE') return
    const mixed = hasBlockChild(el) || (isEl(el) && /^(UL|OL|TABLE|THEAD|TBODY|TFOOT|TR)$/.test(el.tagName))
    for (const n of Array.from(el.childNodes)) {
      if (isText(n)) {
        if (!mixed || n.data.trim() || n.data.includes('\u00a0')) continue
        const prevInline = n.previousSibling && !isBlock(n.previousSibling)
        const nextInline = n.nextSibling && !isBlock(n.nextSibling)
        if (!(prevInline && nextInline)) n.remove()
      } else if (isEl(n)) walk(n)
    }
  }
  walk(root as ParentNode & Node)
}

export interface Bookmark {
  start: number[]
  end: number[]
}

const pathOf = (node: Node, offset: number, root: Node): number[] => {
  const path = [offset]
  let n = node
  while (n !== root) {
    const parent = n.parentNode
    if (!parent) return [0]
    path.unshift(Array.prototype.indexOf.call(parent.childNodes, n))
    n = parent
  }
  return path
}

export const saveBookmark = (range: Range, root: Node): Bookmark => ({
  start: pathOf(range.startContainer, range.startOffset, root),
  end: pathOf(range.endContainer, range.endOffset, root),
})

export function restoreBookmark(b: Bookmark, root: HTMLElement): Range {
  const resolve = (path: number[]): [Node, number] => {
    let n: Node = root
    for (let i = 0; i < path.length - 1; i++) {
      const child = n.childNodes[path[i]]
      if (!child) return [n, n.childNodes.length]
      n = child
    }
    const max = isText(n) ? n.length : n.childNodes.length
    return [n, Math.min(path[path.length - 1], max)]
  }
  const r = root.ownerDocument.createRange()
  r.setStart(...resolve(b.start))
  r.setEnd(...resolve(b.end))
  return r
}
