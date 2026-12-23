import DOMPurify from 'dompurify'
import { isEl, moveChildren, setStyle, unwrap } from './dom'

export interface SanitizeOptions {
  /** Extra allowed tags, for example ['iframe']. */
  allowedTags?: string[]
  /** Extra allowed attributes, for example ['allowfullscreen']. */
  allowedAttrs?: string[]
}

/** Removes scripts, event handlers, javascript: links and other unsafe content. */
export function sanitizeHtml(html: string, opts: SanitizeOptions = {}): string {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, svg: true },
    ADD_TAGS: opts.allowedTags ?? [],
    ADD_ATTR: ['target', ...(opts.allowedAttrs ?? [])],
    FORBID_TAGS: ['style', 'form'].filter((t) => !opts.allowedTags?.includes(t)),
    FORBID_ATTR: ['contenteditable'],
  })
}

/** Converts user input to a URL. null means the address is not allowed. */
export function normalizeUrl(input: string): string | null {
  const url = input.trim()
  if (!url) return null
  // Browsers ignore control characters inside the scheme, so check without them.
  // eslint-disable-next-line no-control-regex
  const compact = url.replace(/[\u0000-\u0020]/g, '')
  if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(url)) return `mailto:${url}`
  if (/^[\p{L}\d_-]+(\.[\p{L}\d_-]+)*\.\p{L}{2,}(:\d+)?([/?#].*)?$/iu.test(url) || /^localhost(:\d+)?([/?#].*)?$/i.test(url)) {
    return `https://${url}`
  }
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact)?.[1].toLowerCase()
  if (scheme && !['http', 'https', 'mailto', 'tel', 'sms', 'ftp'].includes(scheme)) return null
  return url
}

export function normalizeImageUrl(input: string): string | null {
  const url = input.trim()
  if (/^data:image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml);/i.test(url)) return url
  const n = normalizeUrl(url)
  return n && !/^(mailto|tel|sms):/i.test(n) ? n : null
}

const KEEP_STYLES = [
  'text-align', 'color', 'background-color', 'width', 'height', 'vertical-align', 'font-weight', 'font-style', 'text-decoration',
]

function convertWordLists(root: HTMLElement) {
  const doc = root.ownerDocument
  const items = Array.from(root.querySelectorAll<HTMLElement>('p')).filter((p) => /mso-list:\s*l\d+/i.test(p.getAttribute('style') ?? ''))
  let stack: HTMLElement[] = []
  let prev: Element | null = null
  for (const p of items) {
    const level = Number(/level(\d+)/i.exec(p.getAttribute('style') ?? '')?.[1] ?? 1)
    const marker = Array.from(p.querySelectorAll<HTMLElement>('span')).find((s) => /mso-list:\s*ignore/i.test(s.getAttribute('style') ?? ''))
    const tag = /^\s*(\d+|[a-zа-я]|[ivx]+)[.)]/i.test(marker?.textContent ?? '') ? 'ol' : 'ul'
    marker?.remove()
    if (!prev || p.previousElementSibling !== prev) stack = []
    const li = doc.createElement('li')
    moveChildren(p, li)
    stack.length = Math.min(stack.length, level)
    if (!stack.length) {
      const list = doc.createElement(tag)
      p.before(list)
      stack.push(list)
    }
    while (stack.length < level) {
      const parent = stack[stack.length - 1]
      const nested = doc.createElement(tag)
      if (!parent.lastElementChild) parent.appendChild(doc.createElement('li'))
      parent.lastElementChild!.appendChild(nested)
      stack.push(nested)
    }
    stack[stack.length - 1].appendChild(li)
    p.remove()
    prev = stack[0]
  }
}

/** Cleans HTML from the clipboard: Word, Google Docs, Excel, web pages. */
export function cleanPastedHtml(html: string, opts: SanitizeOptions = {}): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const body = doc.body
  // Our own copy: the formatting is already clean, keep it as is.
  const own = body.querySelector('[data-vhe-copy]')
  if (own) return sanitizeHtml(own.innerHTML, opts)

  convertWordLists(body)
  // Google Docs wraps everything in <b style="font-weight:normal">
  body.querySelectorAll('b[id^="docs-internal-guid"]').forEach(unwrap)

  const safe = new DOMParser().parseFromString(sanitizeHtml(body.innerHTML, opts), 'text/html').body
  for (const el of Array.from(safe.querySelectorAll<HTMLElement>('*'))) {
    if (el.closest('svg')) continue
    const kept = KEEP_STYLES.map((p) => [p, el.style.getPropertyValue(p)] as const).filter(([, v]) => v)
    for (const a of ['style', 'class', 'id', 'lang', 'dir', 'face']) el.removeAttribute(a)
    for (const a of Array.from(el.attributes)) if (a.name.startsWith('data-')) el.removeAttribute(a.name)
    const s = Object.fromEntries(kept)
    const isCell = /^(TD|TH)$/.test(el.tagName)
    const inline = /^(SPAN|FONT)$/.test(el.tagName)

    if (inline) {
      const wrapIn = (tag: string) => {
        const w = el.ownerDocument.createElement(tag)
        moveChildren(el, w)
        el.appendChild(w)
      }
      if (/^(bold|bolder|[6-9]00)$/.test(s['font-weight'] ?? '')) wrapIn('strong')
      if (s['font-style'] === 'italic') wrapIn('em')
      if (/underline/.test(s['text-decoration'] ?? '') && !el.closest('a')) wrapIn('u')
      if (/line-through/.test(s['text-decoration'] ?? '')) wrapIn('s')
    }
    const c = (s['color'] ?? '').replace(/\s/g, '')
    if (c && !/^(rgb\(0,0,0\)|#000(000)?|black|windowtext|inherit|initial)$/i.test(c)) setStyle(el, 'color', s['color'])
    const bg = (s['background-color'] ?? '').replace(/\s/g, '')
    if (bg && !/^(transparent|white|#fff(fff)?|rgb\(255,255,255\)|rgba\(0,0,0,0\)|inherit|initial)$/i.test(bg)) {
      setStyle(el, 'background-color', s['background-color'])
    }
    if (s['text-align'] && !/^(start|left|initial|inherit)$/.test(s['text-align'])) setStyle(el, 'text-align', s['text-align'])
    if (isCell && s['vertical-align'] && !/^(inherit|baseline)$/.test(s['vertical-align'])) setStyle(el, 'vertical-align', s['vertical-align'])
    if (el.tagName === 'IMG') {
      if (s['width']) setStyle(el, 'width', s['width'])
      // Local Word paths (file:///...) will not open anyway
      if (/^file:/i.test(el.getAttribute('src') ?? '')) el.remove()
    }
    if (inline && !el.attributes.length) unwrap(el)
  }
  // DOMPurify has already unwrapped empty <o:p></o:p> and similar leftovers; remove empty inline elements.
  safe.querySelectorAll('strong,em,u,s,b,i,a').forEach((el) => {
    if (isEl(el) && !el.textContent && !el.querySelector('img')) el.remove()
  })
  return safe.innerHTML
}
