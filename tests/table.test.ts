import { describe, expect, it } from 'vitest'
import * as T from '../src/core/table'

const make = (html: string) => {
  const box = document.createElement('div')
  box.innerHTML = `<table>${html}</table>`
  return box.querySelector('table')!
}
/** Grid as strings: each position is the text of the cell that occupies it. */
const view = (t: HTMLTableElement) => T.buildGrid(t).map((r) => r.map((i) => i.cell.textContent || '.').join(''))
const rect = (r0: number, c0: number, r1 = r0, c1 = c0): T.Rect => ({ r0, c0, r1, c1 })
const abc = () => make('<tbody><tr><td>a</td><td>b</td><td>c</td></tr><tr><td>d</td><td>e</td><td>f</td></tr><tr><td>g</td><td>h</td><td>i</td></tr></tbody>')
// A spans 2×2
const spanned = () => make('<tbody><tr><td rowspan="2" colspan="2">A</td><td>c</td></tr><tr><td>f</td></tr><tr><td>g</td><td>h</td><td>i</td></tr></tbody>')

describe('tables', () => {
  it('builds a grid that accounts for merged cells', () => {
    expect(view(spanned())).toEqual(['AAc', 'AAf', 'ghi'])
  })
  it('expands the selection to whole cells', () => {
    const t = spanned()
    const g = T.buildGrid(t)
    expect(T.rectBetween(g, g[1][2].cell, g[2][1].cell)).toEqual(rect(0, 0, 2, 2))
  })
  it('inserts a row through a merged cell', () => {
    const t = spanned()
    T.insertRow(t, rect(0, 2), 'below')
    expect(view(t)).toEqual(['AAc', 'AA.', 'AAf', 'ghi'])
  })
  it('inserts a column through a merged cell', () => {
    const t = spanned()
    T.insertColumn(t, rect(2, 0), 'right')
    expect(view(t)).toEqual(['AAAc', 'AAAf', 'g.hi'])
  })
  it('deletes the row where a merged cell starts', () => {
    const t = spanned()
    T.deleteRows(t, rect(0, 2))
    expect(view(t)).toEqual(['AAf', 'ghi'])
  })
  it('deletes a column inside a merged cell', () => {
    const t = spanned()
    T.deleteColumns(t, rect(2, 1))
    expect(view(t)).toEqual(['Ac', 'Af', 'gi'])
  })
  it('removes the table together with its last row or column', () => {
    const a = abc()
    expect(T.deleteRows(a, rect(0, 0, 2, 2))).toBe(true)
    expect(a.isConnected || a.parentNode).toBeFalsy()
    expect(T.deleteColumns(abc(), rect(0, 0, 2, 2))).toBe(true)
  })
  it('merges cells and keeps their content', () => {
    const t = abc()
    const cell = T.mergeCells(t, rect(0, 0, 1, 1))!
    expect(cell.innerHTML).toBe('a<br>b<br>d<br>e')
    expect([cell.rowSpan, cell.colSpan]).toEqual([2, 2])
  })
  it('leaves no empty rows after a full-width merge', () => {
    const t = abc()
    T.mergeCells(t, rect(0, 0, 1, 2))
    expect(t.rows.length).toBe(2)
    expect(view(t)[1]).toBe('ghi')
  })
  it('does not merge the header with the body', () => {
    const t = make('<thead><tr><th>a</th></tr></thead><tbody><tr><td>b</td></tr></tbody>')
    expect(T.mergeCells(t, rect(0, 0, 1, 0))).toBeNull()
  })
  it('splits a regular cell horizontally and vertically', () => {
    const t = abc()
    T.splitCell(t, t.rows[1].cells[1], 'columns')
    expect(view(t)).toEqual(['abbc', 'de.f', 'ghhi'])
    const u = abc()
    T.splitCell(u, u.rows[1].cells[1], 'rows')
    expect(view(u)).toEqual(['abc', 'def', 'd.f', 'ghi'])
  })
  it('splits a merged cell back', () => {
    const t = spanned()
    T.splitCell(t, t.rows[0].cells[0], 'rows')
    expect(view(t)).toEqual(['AAc', '..f', 'ghi'])
  })
  it('turns the header on and off', () => {
    const t = abc()
    T.toggleHeader(t)
    expect(t.tHead!.rows[0].cells.length).toBe(3)
    T.toggleHeader(t)
    expect(t.tHead).toBeNull()
    expect(view(t)[0]).toBe('...')
  })
  it('adds a row to the body when inserting below the header', () => {
    const t = make('<thead><tr><th>a</th></tr></thead><tbody><tr><td>b</td></tr></tbody>')
    T.insertRow(t, rect(0, 0), 'below')
    expect(t.tBodies[0].rows.length).toBe(2)
    expect(t.rows[1].cells[0].tagName).toBe('TD')
    expect(T.insertRow(t, rect(0, 0), 'above')).toBe(-1)
  })
  it('keeps the sum of column widths at 100%', () => {
    const t = abc()
    T.setColumnWidths(t, [100, 200, 100])
    T.insertColumn(t, rect(0, 0), 'right')
    T.deleteColumns(t, rect(0, 3))
    const w = Array.from(t.querySelectorAll('col')).map((c) => parseFloat(c.style.width))
    expect(w).toHaveLength(3)
    expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 0)
  })
  it('pastes cells and expands the table', () => {
    const t = abc()
    T.pasteCells(t, t.rows[2].cells[2], make('<tr><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr>'))
    expect(view(t)).toEqual(['abc.', 'def.', 'gh12', '..34'])
  })
})
