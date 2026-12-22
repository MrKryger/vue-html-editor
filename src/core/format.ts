import {
  closestBlock, closestIn, fillEmpty, hasBlockChild, isBlock, isEl, isEmptyNode, isText, moveChildren, setStyle, TEXT_BLOCKS,
  type Tagged, unwrap,
} from './dom'

/** Текстовые узлы, <br> и картинки, попавшие в диапазон. */
export function leavesInRange(range: Range, root: HTMLElement): Node[] {
  const doc = root.ownerDocument
  const start = range.commonAncestorContainer
  if (isText(start)) return [start]
  const out: Node[] = []
  const walker = doc.createTreeWalker(start, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (isEl(n) && !/^(BR|IMG|HR)$/.test(n.tagName)) continue
    if (!range.intersectsNode(n)) continue
    if (n === range.endContainer && range.endOffset === 0) continue
    if (n === range.startContainer && isText(n) && range.startOffset === n.length && n !== range.endContainer) continue
    out.push(n)
  }
  return out
}

/** Блоки, затронутые диапазоном, в порядке документа. */
export function selectedBlocks(range: Range, root: HTMLElement): HTMLElement[] {
  if (range.collapsed) return [closestBlock(range.startContainer, root)].filter((b) => b !== root)
  const blocks = new Set<HTMLElement>()
  for (const n of leavesInRange(range, root)) {
    if (isText(n) && !n.data.trim() && !closestIn(n, 'p,h1,h2,h3,h4,h5,h6,li,td,th,pre', root)) continue
    const b = closestBlock(n, root)
    if (b !== root && !/^(TABLE|TBODY|THEAD|TFOOT|TR|UL|OL)$/.test(b.tagName)) blocks.add(b)
  }
  return Array.from(blocks)
}

/** Выносит node из ancestor в отдельную копию, чтобы стиль предка можно было изменить только для node. */
function isolate(ancestor: HTMLElement, node: Node) {
  const doc = ancestor.ownerDocument
  const before = doc.createRange()
  before.setStartBefore(ancestor)
  before.setEndBefore(node)
  const head = before.extractContents()
  if (head.textContent || head.querySelector('img,br')) ancestor.before(head)
  const after = doc.createRange()
  after.setStartAfter(node)
  after.setEndAfter(ancestor)
  const tail = after.extractContents()
  if (tail.textContent || tail.querySelector('img,br')) ancestor.after(tail)
}

const LEGACY_ATTR: Record<string, string> = { color: 'color', 'font-size': 'size', 'font-family': 'face' }

/** Применяет строчный CSS-стиль к диапазону. Пустое значение снимает стиль. Возвращает новый диапазон. */
export function applyInlineStyle(range: Range, root: HTMLElement, prop: string, value: string): Range {
  const doc = root.ownerDocument
  if (range.collapsed) {
    const el = doc.createElement('span')
    if (value) el.style.setProperty(prop, value)
    el.appendChild(doc.createTextNode('\u200b'))
    range.insertNode(el)
    if (!value) {
      const host = closestIn(el, `span[style*="${prop}"]`, root)
      if (host) {
        isolate(host, el)
        host.replaceWith(el)
      }
    }
    const r = doc.createRange()
    r.setStart(el.firstChild!, 1)
    r.collapse(true)
    return r
  }

  // Режем крайние текстовые узлы по границам выделения
  let { startContainer: sc, startOffset: so } = range
  const { endContainer: ec, endOffset: eo } = range
  if (isText(ec) && eo > 0 && eo < ec.length) ec.splitText(eo)
  if (isText(sc) && so > 0 && so < sc.length) {
    const tail = sc.splitText(so)
    range = doc.createRange()
    range.setStart(tail, 0)
    if (ec === sc) range.setEnd(tail, tail.length)
    else range.setEnd(ec, eo)
  } else {
    const r = doc.createRange()
    r.setStart(sc, so)
    r.setEnd(ec, eo)
    range = r
  }

  const nodes = leavesInRange(range, root).filter(
    (n): n is Text => isText(n) && !!n.data && !/^(TABLE|TBODY|THEAD|TFOOT|TR|UL|OL|COLGROUP)$/.test(n.parentElement!.tagName),
  )
  for (const n of nodes) {
    // Снимаем это же свойство со строчных предков
    for (let el = n.parentElement; el && el !== root && !isBlock(el); ) {
      const parent: HTMLElement | null = el.parentElement
      const attr = el.tagName === 'FONT' ? LEGACY_ATTR[prop] : undefined
      if (el.style.getPropertyValue(prop) || (attr && el.hasAttribute(attr))) {
        isolate(el, n)
        setStyle(el, prop, '')
        if (attr) el.removeAttribute(attr)
        if (/^(SPAN|FONT)$/.test(el.tagName) && !el.attributes.length) unwrap(el)
      }
      el = parent
    }
    if (!value) continue
    const parent = n.parentElement!
    if (parent.tagName === 'SPAN' && parent.childNodes.length === 1) setStyle(parent, prop, value)
    else {
      const el = doc.createElement('span')
      el.style.setProperty(prop, value)
      n.replaceWith(el)
      el.appendChild(n)
    }
  }
  if (!nodes.length) return range
  const r = doc.createRange()
  r.setStart(nodes[0], 0)
  const last = nodes[nodes.length - 1]
  r.setEnd(last, last.length)
  return r
}

/** Меняет тег блока; контейнеры диапазона, указывавшие на старый элемент, переносятся на новый. */
export function renameBlock(el: HTMLElement, tag: string, range?: Range): HTMLElement {
  if (el.tagName === tag.toUpperCase()) return el
  const next = el.ownerDocument.createElement(tag)
  for (const a of Array.from(el.attributes)) next.setAttribute(a.name, a.value)
  const fix = range && {
    sc: range.startContainer, so: range.startOffset, ec: range.endContainer, eo: range.endOffset,
  }
  moveChildren(el, next)
  el.replaceWith(next)
  if (range && fix) {
    range.setStart(fix.sc === el ? next : fix.sc, fix.so)
    range.setEnd(fix.ec === el ? next : fix.ec, fix.eo)
  }
  return next
}

/** Выполняет перестройку DOM, сохраняя границы диапазона: узлы переносятся, а не пересоздаются. */
export function keepRange(range: Range, fn: () => void) {
  const { startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo } = range
  fn()
  if (sc.isConnected && ec.isConnected) {
    range.setStart(sc, Math.min(so, isText(sc) ? sc.length : sc.childNodes.length))
    range.setEnd(ec, Math.min(eo, isText(ec) ? ec.length : ec.childNodes.length))
  }
}

export function setBlockTag(range: Range, root: HTMLElement, tag: string) {
  const doc = root.ownerDocument
  for (const b of selectedBlocks(range, root)) {
    if (TEXT_BLOCKS.has(b.tagName)) {
      renameBlock(b, tag, range)
    } else if (!hasBlockChild(b)) {
      // Голый текст внутри li / td / blockquote / div
      if (tag === 'p') continue
      keepRange(range, () => {
        const el = doc.createElement(tag)
        moveChildren(b, el)
        b.appendChild(el)
      })
    }
  }
}

export function toggleQuote(range: Range, root: HTMLElement) {
  const quote = closestIn(range.commonAncestorContainer, 'blockquote', root)
  const doc = root.ownerDocument
  if (quote) {
    keepRange(range, () => {
      if (!hasBlockChild(quote)) {
        const p = doc.createElement('p')
        moveChildren(quote, p)
        quote.appendChild(p)
      }
      unwrap(quote)
    })
    return
  }
  let blocks = selectedBlocks(range, root)
  if (!blocks.length) return
  // Поднимаемся до общего родителя, не выходя из ячейки
  const limit = closestIn(range.commonAncestorContainer, 'td,th', root) ?? root
  if (blocks.includes(limit)) {
    keepRange(range, () => {
      const q = doc.createElement('blockquote')
      moveChildren(limit, q)
      limit.appendChild(q)
    })
    return
  }
  blocks = Array.from(
    new Set(
      blocks.map((b) => {
        while (b.parentElement && b.parentElement !== limit) b = b.parentElement
        return b
      }),
    ),
  )
  keepRange(range, () => {
    const q = doc.createElement('blockquote')
    blocks[0].before(q)
    q.append(...blocks)
  })
}

const isList = (n: Node | null | undefined): n is Tagged<'list'> => isEl(n) && /^(UL|OL)$/.test(n.tagName)

/** Поднимает пункт на уровень выше; с верхнего уровня превращает в абзац. */
export function outdentItem(li: HTMLElement) {
  const list = li.parentElement!
  if (!isList(list)) return
  const doc = li.ownerDocument
  const rest: HTMLElement[] = []
  for (let n = li.nextElementSibling; n; n = n.nextElementSibling) rest.push(n as HTMLElement)

  const parentLi = list.parentElement
  if (parentLi?.tagName === 'LI' || isList(parentLi)) {
    if (rest.length) {
      let sub: HTMLElement | null = isList(li.lastElementChild) ? li.lastElementChild : null
      if (!sub) sub = li.appendChild(doc.createElement(list.tagName))
      sub.append(...rest)
    }
    if (isList(parentLi)) list.after(li)
    else parentLi.after(li)
    if (!list.children.length) list.remove()
    return
  }

  const tail = doc.createElement(list.tagName)
  for (const a of Array.from(list.attributes)) if (a.name !== 'start') tail.setAttribute(a.name, a.value)
  const out: HTMLElement[] = []
  let p: HTMLElement | null = null
  for (const n of Array.from(li.childNodes)) {
    if (isBlock(n)) {
      p = null
      out.push(n)
    } else {
      if (!p) {
        if (isText(n) && !n.data.trim() && !n.data.includes('\u00a0') && n.data !== '') continue
        out.push((p = doc.createElement('p')))
      }
      p.appendChild(n)
    }
  }
  if (!out.length) out.push(doc.createElement('p'))
  if (li.style.textAlign) out.forEach((b) => (b.style.textAlign = li.style.textAlign))
  out.forEach(fillEmpty)
  list.after(...out)
  if (rest.length) {
    tail.append(...rest)
    out[out.length - 1].after(tail)
  }
  li.remove()
  if (!list.children.length) list.remove()
}

export function indentItem(li: HTMLElement): boolean {
  const prev = li.previousElementSibling as HTMLElement | null
  if (prev?.tagName !== 'LI') return false
  let sub: HTMLElement | null = isList(prev.lastElementChild) ? prev.lastElementChild : null
  if (!sub) sub = prev.appendChild(li.ownerDocument.createElement(li.parentElement!.tagName))
  sub.appendChild(li)
  return true
}

const itemsOf = (blocks: HTMLElement[], root: HTMLElement) =>
  Array.from(new Set(blocks.map((b) => (b.tagName === 'LI' ? b : closestIn(b, 'li', root))).filter((x): x is HTMLElement => !!x)))

export function toggleList(range: Range, root: HTMLElement, tag: 'ul' | 'ol') {
  const doc = root.ownerDocument
  const blocks = selectedBlocks(range, root)
  if (!blocks.length) return
  const TAG = tag.toUpperCase()
  const items = itemsOf(blocks, root)
  const allItems = blocks.every((b) => b.tagName === 'LI' || closestIn(b, 'li', root))

  if (allItems) {
    const lists = Array.from(new Set(items.map((li) => li.parentElement!)))
    if (lists.every((l) => l.tagName === TAG)) {
      keepRange(range, () => {
        for (const li of items) while (li.isConnected && isList(li.parentElement)) outdentItem(li)
      })
    } else lists.forEach((l) => l.tagName !== TAG && renameBlock(l, tag, range))
    return
  }

  // Контейнер диапазона может быть самим заменяемым блоком (пустой абзац)
  const swapped = new Map<Node, Node>()
  const { startContainer: sc, startOffset: so, endContainer: ec, endOffset: eo } = range
  let list: HTMLElement | null = null
  for (const b of blocks) {
    if (b.tagName === 'LI' || closestIn(b, 'li', root)) {
      const l = closestIn(b, 'ul,ol', root)!
      list = l.tagName === TAG ? l : renameBlock(l, tag)
      continue
    }
    const li = doc.createElement('li')
    if (/^(TD|TH|DIV|BLOCKQUOTE|FIGCAPTION|DD|DT)$/.test(b.tagName)) {
      list = doc.createElement(tag)
      moveChildren(b, li)
      list.appendChild(li)
      b.appendChild(list)
      list = null
    } else {
      if (!list || list.nextElementSibling !== b) {
        const prev = b.previousElementSibling as HTMLElement | null
        if (prev?.tagName === TAG) list = prev
        else b.before((list = doc.createElement(tag)))
      }
      moveChildren(b, li)
      if (b.style.textAlign) li.style.textAlign = b.style.textAlign
      list.appendChild(li)
      b.remove()
    }
    fillEmpty(li)
    swapped.set(b, li)
  }
  // Сливаем со списком, который шёл следом
  const next = list?.nextElementSibling as HTMLElement | null | undefined
  if (list && next?.tagName === TAG) {
    moveChildren(next, list)
    next.remove()
  }
  const s = swapped.get(sc) ?? sc
  const e = swapped.get(ec) ?? ec
  if (s.isConnected && e.isConnected) {
    range.setStart(s, so)
    range.setEnd(e, eo)
  }
}

const INDENT_STEP = 24

export function indentBlocks(range: Range, root: HTMLElement, dir: 1 | -1) {
  const blocks = selectedBlocks(range, root)
  const items = itemsOf(blocks, root)
  keepRange(range, () => {
    if (items.length) {
      // Вложенные пункты двигаются вместе с выбранным родителем
      const top = items.filter((li) => !items.some((o) => o !== li && o.contains(li)))
      if (dir > 0) top.forEach(indentItem)
      else top.reverse().forEach((li) => li.parentElement?.parentElement?.closest('li') && outdentItem(li))
    }
    for (const b of blocks) {
      if (!TEXT_BLOCKS.has(b.tagName) || closestIn(b, 'li', root)) continue
      const next = Math.max(0, (parseInt(b.style.marginLeft, 10) || 0) + dir * INDENT_STEP)
      setStyle(b, 'margin-left', next ? `${next}px` : '')
    }
  })
}

/** Делит содержимое контейнера в позиции диапазона; возвращает узел, перед которым нужно вставлять. */
function splitForBlocks(range: Range, root: HTMLElement): { container: HTMLElement; ref: Node | null; head: Node | null } {
  const doc = root.ownerDocument
  let container = closestBlock(range.startContainer, root)
  if (TEXT_BLOCKS.has(container.tagName)) container = container.parentElement!
  let node: Node = range.startContainer
  if (node === container) {
    const ref = container.childNodes[range.startOffset] ?? null
    return { container, ref, head: null }
  }
  while (node.parentNode !== container) node = node.parentNode!
  const tailRange = doc.createRange()
  tailRange.setStart(range.startContainer, range.startOffset)
  tailRange.setEndAfter(node)
  const frag = tailRange.extractContents()
  const tail = frag.firstChild
  ;(node as ChildNode).after(frag)
  let ref = tail
  if (tail && isEmptyNode(tail)) {
    ref = tail.nextSibling
    tail.remove()
  }
  return { container, ref, head: node }
}

/** Вставляет фрагмент в (схлопнутый) диапазон. Возвращает последний вставленный узел. */
export function insertFragment(range: Range, root: HTMLElement, frag: DocumentFragment): Node | null {
  const doc = root.ownerDocument
  const only = frag.children.length === 1 && Array.from(frag.childNodes).every((n) => isEl(n) || !n.textContent?.trim())
  if (only && frag.firstElementChild!.tagName === 'P') {
    // Одиночный абзац вставляется в текущую строку как текст
    frag.replaceChildren(...Array.from(frag.firstElementChild!.childNodes))
  }
  const hasBlocks = hasBlockChild(frag)
  let last: Node | null = frag.lastChild
  if (!last) return null

  if (!hasBlocks) {
    const block = closestBlock(range.startContainer, root)
    const loneBr = block !== root && isEmptyNode(block) ? block.querySelector('br') : null
    range.insertNode(frag)
    loneBr?.remove()
    return last
  }

  // Список внутри пункта списка — добавляем как соседние пункты
  const li = closestIn(range.startContainer, 'li', root)
  if (li && only && isList(frag.firstElementChild)) {
    const items = Array.from(frag.firstElementChild!.children)
    li.after(...items)
    if (isEmptyNode(li)) li.remove()
    return items[items.length - 1] ?? null
  }

  const { container, ref, head } = splitForBlocks(range, root)
  if (container === root || container.tagName === 'BLOCKQUOTE') {
    let p: HTMLElement | null = null
    for (const n of Array.from(frag.childNodes)) {
      if (isBlock(n)) p = null
      else if (!p && isText(n) && !n.data.trim()) n.remove()
      else {
        if (!p) n.before((p = doc.createElement('p')))
        p.appendChild(n)
      }
    }
    last = frag.lastChild
  }
  container.insertBefore(frag, ref)
  if (head && isEmptyNode(head)) (head as ChildNode).remove()
  // В ячейке мог остаться одиночный <br>
  if (container !== root) {
    const first = container.firstChild
    if (first?.nodeName === 'BR' && container.childNodes.length > 1 && first !== last) first.remove()
    if (container.lastChild?.nodeName === 'BR' && container.lastChild !== last) container.lastChild.remove()
  }
  return last
}
