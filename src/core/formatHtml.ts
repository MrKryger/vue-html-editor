import { hasBlockChild, isBlock, isEl, isText } from './dom'

const VOID = new Set(['BR', 'HR', 'IMG', 'COL', 'INPUT', 'SOURCE', 'WBR', 'EMBED'])

const openTag = (el: HTMLElement) => (el.cloneNode(false) as HTMLElement).outerHTML.replace(/<\/[^>]+>$/, '')

/** Adds line breaks and indentation around block tags without changing what the markup means. */
export function formatHtml(html: string): string {
  const body = new DOMParser().parseFromString(html, 'text/html').body
  const lines: string[] = []

  const walk = (parent: Node, depth: number) => {
    const pad = '  '.repeat(depth)
    let run = ''
    const flush = () => {
      if (run.trim()) lines.push(pad + run.trim())
      run = ''
    }
    for (const n of Array.from(parent.childNodes)) {
      if (!isBlock(n)) {
        if (isEl(n)) run += n.outerHTML
        else if (isText(n)) {
          const box = document.createElement('i')
          box.textContent = n.data
          run += box.innerHTML
        } else if (n.nodeType === 8) run += `<!--${(n as Comment).data}-->`
        continue
      }
      flush()
      if (VOID.has(n.tagName) || n.tagName === 'PRE' || !hasBlockChild(n)) {
        lines.push(pad + n.outerHTML)
      } else {
        lines.push(pad + openTag(n))
        walk(n, depth + 1)
        lines.push(`${pad}</${n.tagName.toLowerCase()}>`)
      }
    }
    flush()
  }
  walk(body, 0)
  return lines.join('\n')
}
