import { describe, expect, it } from 'vitest'
import * as T from '../src/core/table'

const make = (html: string) => {
  const box = document.createElement('div')
  box.innerHTML = `<table>${html}</table>`
  return box.querySelector('table')!
}
/** Сетка в виде строк: каждая позиция — текст занимающей её ячейки. */
const view = (t: HTMLTableElement) => T.buildGrid(t).map((r) => r.map((i) => i.cell.textContent || '.').join(''))
const rect = (r0: number, c0: number, r1 = r0, c1 = c0): T.Rect => ({ r0, c0, r1, c1 })
const abc = () => make('<tbody><tr><td>a</td><td>b</td><td>c</td></tr><tr><td>d</td><td>e</td><td>f</td></tr><tr><td>g</td><td>h</td><td>i</td></tr></tbody>')
// A занимает 2×2
const spanned = () => make('<tbody><tr><td rowspan="2" colspan="2">A</td><td>c</td></tr><tr><td>f</td></tr><tr><td>g</td><td>h</td><td>i</td></tr></tbody>')

describe('таблицы', () => {
  it('строит сетку с учётом объединений', () => {
    expect(view(spanned())).toEqual(['AAc', 'AAf', 'ghi'])
  })
  it('расширяет выделение до целых ячеек', () => {
    const t = spanned()
    const g = T.buildGrid(t)
    expect(T.rectBetween(g, g[1][2].cell, g[2][1].cell)).toEqual(rect(0, 0, 2, 2))
  })
  it('вставляет строку сквозь объединённую ячейку', () => {
    const t = spanned()
    T.insertRow(t, rect(0, 2), 'below')
    expect(view(t)).toEqual(['AAc', 'AA.', 'AAf', 'ghi'])
  })
  it('вставляет колонку сквозь объединённую ячейку', () => {
    const t = spanned()
    T.insertColumn(t, rect(2, 0), 'right')
    expect(view(t)).toEqual(['AAAc', 'AAAf', 'g.hi'])
  })
  it('удаляет строку, где начинается объединённая ячейка', () => {
    const t = spanned()
    T.deleteRows(t, rect(0, 2))
    expect(view(t)).toEqual(['AAf', 'ghi'])
  })
  it('удаляет колонку внутри объединённой ячейки', () => {
    const t = spanned()
    T.deleteColumns(t, rect(2, 1))
    expect(view(t)).toEqual(['Ac', 'Af', 'gi'])
  })
  it('удаляет таблицу вместе с последней строкой или колонкой', () => {
    const a = abc()
    expect(T.deleteRows(a, rect(0, 0, 2, 2))).toBe(true)
    expect(a.isConnected || a.parentNode).toBeFalsy()
    expect(T.deleteColumns(abc(), rect(0, 0, 2, 2))).toBe(true)
  })
  it('объединяет и сохраняет содержимое', () => {
    const t = abc()
    const cell = T.mergeCells(t, rect(0, 0, 1, 1))!
    expect(cell.innerHTML).toBe('a<br>b<br>d<br>e')
    expect([cell.rowSpan, cell.colSpan]).toEqual([2, 2])
  })
  it('не оставляет пустых строк после объединения на всю ширину', () => {
    const t = abc()
    T.mergeCells(t, rect(0, 0, 1, 2))
    expect(t.rows.length).toBe(2)
    expect(view(t)[1]).toBe('ghi')
  })
  it('не объединяет шапку с телом', () => {
    const t = make('<thead><tr><th>a</th></tr></thead><tbody><tr><td>b</td></tr></tbody>')
    expect(T.mergeCells(t, rect(0, 0, 1, 0))).toBeNull()
  })
  it('делит обычную ячейку по горизонтали и вертикали', () => {
    const t = abc()
    T.splitCell(t, t.rows[1].cells[1], 'columns')
    expect(view(t)).toEqual(['abbc', 'de.f', 'ghhi'])
    const u = abc()
    T.splitCell(u, u.rows[1].cells[1], 'rows')
    expect(view(u)).toEqual(['abc', 'def', 'd.f', 'ghi'])
  })
  it('делит объединённую ячейку обратно', () => {
    const t = spanned()
    T.splitCell(t, t.rows[0].cells[0], 'rows')
    expect(view(t)).toEqual(['AAc', '..f', 'ghi'])
  })
  it('включает и выключает шапку', () => {
    const t = abc()
    T.toggleHeader(t)
    expect(t.tHead!.rows[0].cells.length).toBe(3)
    T.toggleHeader(t)
    expect(t.tHead).toBeNull()
    expect(view(t)[0]).toBe('...')
  })
  it('под шапкой добавляет строку в тело', () => {
    const t = make('<thead><tr><th>a</th></tr></thead><tbody><tr><td>b</td></tr></tbody>')
    T.insertRow(t, rect(0, 0), 'below')
    expect(t.tBodies[0].rows.length).toBe(2)
    expect(t.rows[1].cells[0].tagName).toBe('TD')
    expect(T.insertRow(t, rect(0, 0), 'above')).toBe(-1)
  })
  it('держит сумму ширин колонок равной 100%', () => {
    const t = abc()
    T.setColumnWidths(t, [100, 200, 100])
    T.insertColumn(t, rect(0, 0), 'right')
    T.deleteColumns(t, rect(0, 3))
    const w = Array.from(t.querySelectorAll('col')).map((c) => parseFloat(c.style.width))
    expect(w).toHaveLength(3)
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 0)
  })
  it('вставляет ячейки, расширяя таблицу', () => {
    const t = abc()
    T.pasteCells(t, t.rows[2].cells[2], make('<tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr>'))
    expect(view(t)).toEqual(['abc.', 'def.', 'gh12', '..34'])
  })
})
