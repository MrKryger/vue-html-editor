import { describe, expect, it } from 'vitest'
import { formatHtml } from '../src/core/formatHtml'
import { cleanPastedHtml, normalizeImageUrl, normalizeUrl, sanitizeHtml } from '../src/core/sanitize'

describe('HTML sanitizing', () => {
  it('removes scripts and event handlers', () => {
    const out = sanitizeHtml('<p onclick="x()">a<script>alert(1)</script><img src=x onerror="alert(1)"><a href="javascript:alert(1)">b</a></p>')
    expect(out).not.toMatch(/script|onerror|onclick/)
    expect(out).toContain('<p>a')
  })
  it('allows iframe only when permitted', () => {
    const src = '<iframe src="https://example.com"></iframe>'
    expect(sanitizeHtml(src)).toBe('')
    expect(sanitizeHtml(src, { allowedTags: ['iframe'] })).toContain('iframe')
  })
  it('keeps classes and data attributes of inserted code', () => {
    expect(sanitizeHtml('<div class="promo" data-id="1">x</div>')).toBe('<div class="promo" data-id="1">x</div>')
  })
})

describe('addresses', () => {
  it('completes and rejects', () => {
    expect(normalizeUrl('example.com/a')).toBe('https://example.com/a')
    expect(normalizeUrl('пример.рф')).toBe('https://пример.рф')
    expect(normalizeUrl('me@example.com')).toBe('mailto:me@example.com')
    expect(normalizeUrl('/about')).toBe('/about')
    expect(normalizeUrl('#top')).toBe('#top')
    expect(normalizeUrl('java\nscript:alert(1)')).toBeNull()
    expect(normalizeUrl('data:text/html,x')).toBeNull()
    expect(normalizeUrl(' ')).toBeNull()
    expect(normalizeImageUrl('data:image/png;base64,AA')).toContain('data:image/png')
    expect(normalizeImageUrl('mailto:a@b.co')).toBeNull()
  })
})

describe('pasting from the clipboard', () => {
  it('Google Docs', () => {
    const out = cleanPastedHtml('<b style="font-weight:normal" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:700;color:#000000;font-size:11pt">A</span><span style="font-style:italic">B</span></p></b>')
    expect(out).toBe('<p><strong>A</strong><em>B</em></p>')
  })
  it('Word lists', () => {
    const p = (lvl: number, mark: string, text: string) =>
      `<p class=MsoListParagraph style='mso-list:l0 level${lvl} lfo1'><span style='mso-list:Ignore'>${mark}<span>&nbsp;</span></span>${text}</p>`
    expect(cleanPastedHtml(p(1, '1.', 'a') + p(2, '·', 'b') + p(1, '2.', 'c'))).toBe('<ol><li>a<ul><li>b</li></ul></li><li>c</li></ol>')
  })
  it('removes Word leftovers', () => {
    expect(cleanPastedHtml('<p class="MsoNormal" style="mso-x:1;margin:0">a<o:p></o:p></p>')).toBe('<p>a</p>')
  })
})

describe('code formatting', () => {
  it('adds indentation and leaves pre untouched', () => {
    expect(formatHtml('<ul><li>a &lt; b</li><li>c<ul><li>d</li></ul></li></ul><pre>x\n  y</pre>')).toBe(
      '<ul>\n  <li>a &lt; b</li>\n  <li>\n    c\n    <ul>\n      <li>d</li>\n    </ul>\n  </li>\n</ul>\n<pre>x\n  y</pre>',
    )
  })
})
