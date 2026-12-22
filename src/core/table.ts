import { fillEmpty, isEmptyNode, moveChildren, setStyle } from './dom'

export type Cell = HTMLTableCellElement

export interface CellInfo {
  cell: Cell
  row: number
  col: number
  rowspan: number
  colspan: number
}
export type Grid = CellInfo[][]
export interface Rect {
  r0: number
  c0: number
  r1: number
  c1: number
}

const span = (cell: Cell, name: 'rowspan' | 'colspan') => Math.max(1, parseInt(cell.getAttribute(name) ?? '1', 10) || 1)

function setSpan(cell: Cell, name: 'rowspan' | 'colspan', value: number) {
  if (value > 1) cell.setAttribute(name, String(value))
  else cell.removeAttribute(name)
}

/** Логическая сетка таблицы: каждая позиция указывает на ячейку, которая её занимает. */
export function buildGrid(table: HTMLTableElement): Grid {
  const rows = Array.from(table.rows)
  const grid: Grid = rows.map(() => [])
  rows.forEach((tr, r) => {
    // rowspan не выходит за пределы thead/tbody/tfoot
    let limit = r
    while (limit + 1 < rows.length && rows[limit + 1].parentNode === tr.parentNode) limit++
    let c = 0
    for (const cell of Array.from(tr.cells)) {
      while (grid[r][c]) c++
      const info: CellInfo = {
        cell,
        row: r,
        col: c,
        rowspan: Math.min(span(cell, 'rowspan'), limit - r + 1),
        colspan: span(cell, 'colspan'),
      }
      for (let y = r; y < r + info.rowspan; y++) for (let x = c; x < c + info.colspan; x++) grid[y][x] ??= info
      c += info.colspan
    }
  })
  return grid
}

export const columnCount = (grid: Grid) => grid.reduce((m, r) => Math.max(m, r.length), 0)

export function findCell(grid: Grid, cell: Cell): CellInfo | undefined {
  for (const row of grid) for (const info of row) if (info?.cell === cell) return info
}

/** Прямоугольник между двумя ячейками, расширенный так, чтобы не разрезать объединённые. */
export function rectBetween(grid: Grid, a: Cell, b: Cell): Rect | null {
  const ia = findCell(grid, a)
  const ib = findCell(grid, b)
  if (!ia || !ib) return null
  const rect: Rect = {
    r0: Math.min(ia.row, ib.row),
    c0: Math.min(ia.col, ib.col),
    r1: Math.max(ia.row + ia.rowspan, ib.row + ib.rowspan) - 1,
    c1: Math.max(ia.col + ia.colspan, ib.col + ib.colspan) - 1,
  }
  for (let changed = true; changed; ) {
    changed = false
    for (const { row, col, rowspan, colspan } of infosInRect(grid, rect)) {
      const next = {
        r0: Math.min(rect.r0, row),
        c0: Math.min(rect.c0, col),
        r1: Math.max(rect.r1, row + rowspan - 1),
        c1: Math.max(rect.c1, col + colspan - 1),
      }
      if (next.r0 !== rect.r0 || next.c0 !== rect.c0 || next.r1 !== rect.r1 || next.c1 !== rect.c1) {
        Object.assign(rect, next)
        changed = true
      }
    }
  }
  return rect
}

export function infosInRect(grid: Grid, rect: Rect): CellInfo[] {
  const out = new Set<CellInfo>()
  for (let r = rect.r0; r <= rect.r1; r++) for (let c = rect.c0; c <= rect.c1; c++) if (grid[r]?.[c]) out.add(grid[r][c])
  return Array.from(out)
}

/** Прямоугольник, охватывающий набор ячеек. */
export function rectOf(grid: Grid, cells: Cell[]): Rect | null {
  const infos = cells.map((c) => findCell(grid, c)).filter((i): i is CellInfo => !!i)
  if (!infos.length) return null
  return {
    r0: Math.min(...infos.map((i) => i.row)),
    c0: Math.min(...infos.map((i) => i.col)),
    r1: Math.max(...infos.map((i) => i.row + i.rowspan - 1)),
    c1: Math.max(...infos.map((i) => i.col + i.colspan - 1)),
  }
}

function newCell(doc: Document, tag: string): Cell {
  const cell = doc.createElement(tag) as Cell
  cell.appendChild(doc.createElement('br'))
  return cell
}

/** Вставляет ячейку в строку r так, чтобы она оказалась в колонке col. */
function placeCell(table: HTMLTableElement, grid: Grid, r: number, col: number, cell: Cell) {
  const tr = table.rows[r]
  const before = grid[r].find((i) => i && i.row === r && i.col >= col && i.cell !== cell)
  tr.insertBefore(cell, before?.cell ?? null)
}

// --- Ширины колонок -------------------------------------------------------

function getCols(table: HTMLTableElement, count: number): HTMLElement[] | null {
  const groups = Array.from(table.children).filter((e) => e.tagName === 'COLGROUP')
  if (!groups.length) return null
  const cols = groups.flatMap((g) => Array.from(g.children) as HTMLElement[])
  if (groups.length > 1 || cols.length !== count || cols.some((c) => c.hasAttribute('span'))) {
    groups.forEach((g) => g.remove())
    return null
  }
  return cols
}

/** Сохраняет ширины колонок (доли) в <colgroup> в процентах. */
export function setColumnWidths(table: HTMLTableElement, widths: number[]) {
  const doc = table.ownerDocument
  const total = widths.reduce((a, b) => a + b, 0) || 1
  let cols = getCols(table, widths.length)
  if (!cols) {
    const group = doc.createElement('colgroup')
    cols = widths.map(() => group.appendChild(doc.createElement('col')))
    const caption = table.caption
    if (caption) caption.after(group)
    else table.prepend(group)
  }
  cols.forEach((c, i) => {
    c.removeAttribute('width')
    c.style.width = `${Math.round((widths[i] / total) * 10000) / 100}%`
  })
  setStyle(table, 'table-layout', 'fixed')
  for (const row of Array.from(table.rows)) {
    for (const cell of Array.from(row.cells)) {
      cell.removeAttribute('width')
      setStyle(cell, 'width', '')
    }
  }
}

const colWidths = (cols: HTMLElement[]) => cols.map((c) => parseFloat(c.style.width) || 100 / cols.length)

/** Реальные ширины колонок в пикселях. */
export function measureColumns(table: HTMLTableElement): number[] {
  const grid = buildGrid(table)
  const n = columnCount(grid)
  const box = table.getBoundingClientRect()
  const edges: (number | undefined)[] = new Array(n + 1).fill(undefined)
  for (const row of grid) {
    for (const i of row) {
      if (!i) continue
      const r = i.cell.getBoundingClientRect()
      edges[i.col] ??= r.left
      edges[i.col + i.colspan] ??= r.right
    }
  }
  edges[0] ??= box.left
  edges[n] ??= box.right
  for (let k = 1; k < n; k++) {
    if (edges[k] !== undefined) continue
    let next = k + 1
    while (edges[next] === undefined) next++
    edges[k] = edges[k - 1]! + (edges[next]! - edges[k - 1]!) / (next - k + 1)
  }
  return Array.from({ length: n }, (_, k) => Math.max(1, edges[k + 1]! - edges[k]!))
}

// --- Создание -------------------------------------------------------------

export function createTable(doc: Document, rows: number, cols: number, header = false): HTMLTableElement {
  const table = doc.createElement('table')
  table.style.width = '100%'
  const row = (tag: string) => {
    const tr = doc.createElement('tr')
    for (let c = 0; c < cols; c++) tr.appendChild(newCell(doc, tag))
    return tr
  }
  if (header) table.appendChild(doc.createElement('thead')).appendChild(row('th'))
  const body = table.appendChild(doc.createElement('tbody'))
  for (let r = 0; r < rows; r++) body.appendChild(row('td'))
  return table
}

// --- Строки ---------------------------------------------------------------

const inHead = (table: HTMLTableElement, r: number) => table.rows[r]?.parentElement?.tagName === 'THEAD'

function ensureBody(table: HTMLTableElement): HTMLTableSectionElement {
  if (table.tBodies[0]) return table.tBodies[0]
  const body = table.ownerDocument.createElement('tbody')
  if (table.tHead) table.tHead.after(body)
  else table.appendChild(body)
  return body
}

export const canInsertRowAbove = (table: HTMLTableElement, rect: Rect) => !inHead(table, rect.r0)

/** Новая строка над/под выделением. Возвращает её индекс или -1. */
export function insertRow(table: HTMLTableElement, rect: Rect, where: 'above' | 'below'): number {
  const doc = table.ownerDocument
  const grid = buildGrid(table)
  const n = columnCount(grid)
  const tr = doc.createElement('tr')
  const refIndex = where === 'above' ? rect.r0 : rect.r1
  const ref = table.rows[refIndex]

  if (inHead(table, refIndex)) {
    if (where === 'above') return -1
    // Под шапкой начинается тело таблицы
    for (let c = 0; c < n; c++) tr.appendChild(newCell(doc, 'td'))
    ensureBody(table).prepend(tr)
    return tr.rowIndex
  }

  const at = where === 'above' ? refIndex : refIndex + 1
  const stretched = new Set<Cell>()
  const refIsHeader = grid[refIndex].every((i) => i.cell.tagName === 'TH')
  for (let c = 0; c < n; c++) {
    const up = grid[at - 1]?.[c]
    if (up && up === grid[at]?.[c]) {
      if (!stretched.has(up.cell)) {
        stretched.add(up.cell)
        setSpan(up.cell, 'rowspan', up.rowspan + 1)
      }
      continue
    }
    const model = grid[refIndex][c]?.cell
    // Сохраняем заголовочную колонку, если она есть
    tr.appendChild(newCell(doc, model?.tagName === 'TH' && !refIsHeader ? 'th' : 'td'))
  }
  if (where === 'above') ref.before(tr)
  else ref.after(tr)
  return at
}

function deleteRow(table: HTMLTableElement, r: number) {
  const grid = buildGrid(table)
  const tr = table.rows[r]
  for (const info of new Set(grid[r])) {
    if (!info || info.rowspan === 1) continue
    setSpan(info.cell, 'rowspan', info.rowspan - 1)
    if (info.row === r) placeCell(table, grid, r + 1, info.col, info.cell)
  }
  const section = tr.parentElement
  tr.remove()
  if (section && section !== table && !section.children.length) section.remove()
}

/** Удаляет строки выделения. true — таблица удалена целиком. */
export function deleteRows(table: HTMLTableElement, rect: Rect): boolean {
  for (let r = rect.r1; r >= rect.r0; r--) deleteRow(table, r)
  if (table.rows.length) return false
  table.remove()
  return true
}

// --- Колонки --------------------------------------------------------------

export function insertColumn(table: HTMLTableElement, rect: Rect, where: 'left' | 'right'): number {
  const doc = table.ownerDocument
  const grid = buildGrid(table)
  const n = columnCount(grid)
  const at = where === 'left' ? rect.c0 : rect.c1 + 1
  const refCol = where === 'left' ? rect.c0 : rect.c1
  const cols = getCols(table, n)
  const done = new Set<Cell>()
  grid.forEach((row, r) => {
    const left = row[at - 1]
    if (left && left === row[at]) {
      if (!done.has(left.cell)) {
        done.add(left.cell)
        setSpan(left.cell, 'colspan', left.colspan + 1)
      }
      return
    }
    const model = row[refCol]?.cell
    const headRow = inHead(table, r)
    placeCell(table, grid, r, at, newCell(doc, headRow || (model?.tagName === 'TH' && row.every((i) => i.cell.tagName === 'TH')) ? 'th' : 'td'))
  })
  if (cols) {
    const widths = colWidths(cols)
    widths.splice(at, 0, 100 / n)
    cols[0].parentElement!.insertBefore(doc.createElement('col'), cols[at] ?? null)
    setColumnWidths(table, widths)
  }
  return at
}

function deleteColumn(table: HTMLTableElement, c: number) {
  const grid = buildGrid(table)
  const cols = getCols(table, columnCount(grid))
  for (const info of new Set(grid.map((row) => row[c]))) {
    if (!info) continue
    if (info.colspan > 1) setSpan(info.cell, 'colspan', info.colspan - 1)
    else info.cell.remove()
  }
  if (cols) {
    const widths = colWidths(cols)
    widths.splice(c, 1)
    cols[c].remove()
    if (widths.length) setColumnWidths(table, widths)
  }
}

/** Удаляет колонки выделения. true — таблица удалена целиком. */
export function deleteColumns(table: HTMLTableElement, rect: Rect): boolean {
  for (let c = rect.c1; c >= rect.c0; c--) deleteColumn(table, c)
  if (columnCount(buildGrid(table))) return false
  table.remove()
  return true
}

// --- Объединение и разделение --------------------------------------------

export function canMerge(table: HTMLTableElement, grid: Grid, rect: Rect): boolean {
  if (infosInRect(grid, rect).length < 2) return false
  // Нельзя объединить ячейки из разных секций (шапка + тело)
  return table.rows[rect.r0].parentElement === table.rows[rect.r1].parentElement
}

/** Убирает строки и колонки, в которых не осталось собственных ячеек. */
function compact(table: HTMLTableElement) {
  for (let r = table.rows.length - 1; r > 0; r--) {
    const grid = buildGrid(table)
    if (grid[r].length && grid[r].every((i, c) => i === grid[r - 1][c])) deleteRow(table, r)
  }
  for (let c = columnCount(buildGrid(table)) - 1; c > 0; c--) {
    const grid = buildGrid(table)
    if (!grid.every((row) => row[c] && row[c] === row[c - 1])) continue
    // Ширину исчезающей колонки отдаём соседней
    const cols = getCols(table, columnCount(grid))
    if (cols) {
      const w = colWidths(cols)
      cols[c - 1].style.width = `${w[c - 1] + w[c]}%`
    }
    deleteColumn(table, c)
  }
}

export function mergeCells(table: HTMLTableElement, rect: Rect): Cell | null {
  const grid = buildGrid(table)
  if (!canMerge(table, grid, rect)) return null
  const [first, ...rest] = infosInRect(grid, rect)
  const target = first.cell
  const doc = table.ownerDocument
  if (isEmptyNode(target)) target.textContent = ''
  for (const { cell } of rest) {
    if (!isEmptyNode(cell)) {
      if (target.lastChild?.nodeName === 'BR') target.lastChild.remove()
      if (target.childNodes.length) target.appendChild(doc.createElement('br'))
      moveChildren(cell, target)
    }
    cell.remove()
  }
  fillEmpty(target)
  setSpan(target, 'rowspan', rect.r1 - rect.r0 + 1)
  setSpan(target, 'colspan', rect.c1 - rect.c0 + 1)
  compact(table)
  return target
}

/** Делит ячейку на две: 'columns' — вертикальной линией, 'rows' — горизонтальной. */
export function splitCell(table: HTMLTableElement, cell: Cell, dir: 'columns' | 'rows'): Cell | null {
  const grid = buildGrid(table)
  const info = findCell(grid, cell)
  if (!info) return null
  const doc = table.ownerDocument
  const fresh = newCell(doc, cell.tagName)
  if (cell.getAttribute('style')) fresh.setAttribute('style', cell.getAttribute('style')!)

  if (dir === 'columns') {
    if (info.colspan > 1) {
      const keep = Math.ceil(info.colspan / 2)
      setSpan(cell, 'colspan', keep)
      setSpan(fresh, 'colspan', info.colspan - keep)
    } else {
      const cols = getCols(table, columnCount(grid))
      const widths = cols && colWidths(cols)
      for (const other of new Set(grid.map((row) => row[info.col]))) {
        if (other && other !== info) setSpan(other.cell, 'colspan', other.colspan + 1)
      }
      if (cols && widths) {
        const half = widths[info.col] / 2
        widths.splice(info.col, 1, half, half)
        cols[info.col].after(doc.createElement('col'))
        setColumnWidths(table, widths)
      }
    }
    setSpan(fresh, 'rowspan', info.rowspan)
    cell.after(fresh)
    return fresh
  }

  setSpan(fresh, 'colspan', info.colspan)
  if (info.rowspan > 1) {
    const keep = Math.ceil(info.rowspan / 2)
    setSpan(cell, 'rowspan', keep)
    setSpan(fresh, 'rowspan', info.rowspan - keep)
    placeCell(table, grid, info.row + keep, info.col, fresh)
  } else {
    for (const other of new Set(grid[info.row])) {
      if (other && other !== info) setSpan(other.cell, 'rowspan', other.rowspan + 1)
    }
    const tr = doc.createElement('tr')
    tr.appendChild(fresh)
    table.rows[info.row].after(tr)
  }
  return fresh
}

// --- Шапка ----------------------------------------------------------------

export function toggleHeader(table: HTMLTableElement) {
  const doc = table.ownerDocument
  if (table.tHead) {
    const head = table.tHead
    const body = ensureBody(table)
    for (const tr of Array.from(head.rows).reverse()) {
      for (const cell of Array.from(tr.cells)) retag(cell, 'td')
      body.prepend(tr)
    }
    head.remove()
    return
  }
  const head = doc.createElement('thead')
  const tr = doc.createElement('tr')
  const n = columnCount(buildGrid(table))
  for (let c = 0; c < n; c++) tr.appendChild(newCell(doc, 'th'))
  head.appendChild(tr)
  const anchor = Array.from(table.children).find((e) => !/^(CAPTION|COLGROUP)$/.test(e.tagName))
  table.insertBefore(head, anchor ?? null)
}

function retag(cell: Cell, tag: string) {
  const next = cell.ownerDocument.createElement(tag)
  for (const a of Array.from(cell.attributes)) next.setAttribute(a.name, a.value)
  moveChildren(cell, next)
  cell.replaceWith(next)
}

// --- Навигация и буфер ----------------------------------------------------

export function siblingCell(table: HTMLTableElement, cell: Cell, step: 1 | -1): Cell | null {
  const cells = Array.from(table.rows).flatMap((r) => Array.from(r.cells))
  return cells[cells.indexOf(cell) + step] ?? null
}

/** Копия выделенного прямоугольника в виде отдельной таблицы. */
export function extractTable(table: HTMLTableElement, rect: Rect): HTMLTableElement {
  const doc = table.ownerDocument
  const grid = buildGrid(table)
  const out = doc.createElement('table')
  const body = out.appendChild(doc.createElement('tbody'))
  for (let r = rect.r0; r <= rect.r1; r++) {
    const tr = body.appendChild(doc.createElement('tr'))
    for (let c = rect.c0; c <= rect.c1; c++) {
      const i = grid[r][c]
      if (i && i.row === r && i.col === c) tr.appendChild(i.cell.cloneNode(true))
    }
  }
  return out
}

/** Вставляет содержимое таблицы source в ячейки начиная с cell, при необходимости добавляя строки и колонки. */
export function pasteCells(table: HTMLTableElement, cell: Cell, source: HTMLTableElement): Cell[] {
  const start = findCell(buildGrid(table), cell)
  if (!start) return []
  const src = buildGrid(source)
  const needRows = start.row + src.length
  const needCols = start.col + columnCount(src)
  while (table.rows.length < needRows) {
    const last = table.rows.length - 1
    insertRow(table, { r0: last, r1: last, c0: 0, c1: 0 }, 'below')
  }
  for (let n = columnCount(buildGrid(table)); n < needCols; n++) insertColumn(table, { r0: 0, r1: 0, c0: n - 1, c1: n - 1 }, 'right')

  const grid = buildGrid(table)
  const touched = new Set<Cell>()
  src.forEach((row, r) =>
    row.forEach((info, c) => {
      const target = grid[start.row + r]?.[start.col + c]?.cell
      if (!target || touched.has(target) || !info || info.row !== r || info.col !== c) return
      target.innerHTML = info.cell.innerHTML
      const bg = info.cell.style.backgroundColor
      if (bg) setStyle(target, 'background-color', bg)
      fillEmpty(target)
      touched.add(target)
    }),
  )
  return Array.from(touched)
}
