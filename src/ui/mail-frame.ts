// Die Mail formatiert in einem abgeschotteten Rahmen: Das HTML des Absenders bleibt, alles, was
// ausführt oder aus dem Netz lädt, fällt weg. Der Rahmen läuft dazu ohne Skripte (`sandbox`) und
// mit einer eigenen Regel, die jedes Nachladen verbietet; hier wird zusätzlich aufgeräumt, damit
// auch nichts stehen bleibt, was es versuchen würde.
import { fold, type Needle, ranges } from '../core/fuzzy'

const REMOVED =
  'script, iframe, frame, frameset, object, embed, applet, link, meta, base, audio, video, source, track, noscript, template'
/** Attribute, die eine Adresse laden oder ansteuern */
const LOADING = ['src', 'srcset', 'background', 'poster', 'data', 'action', 'formaction', 'ping']
const SAFE_IMAGE = /^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml)[;,]/i

/** CSS ohne Griff ins Netz: `url()` nur für eingebettete Bilder, kein `@import` */
function tameCss(css: string): string {
  return css
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\s*\(\s*(['"]?)(?!data:image\/)[^)]*\)/gi, 'none')
    .replace(/expression\s*\(/gi, 'none(')
}

function tameElement(element: Element, images: Record<string, string>): void {
  for (const name of element.getAttributeNames()) {
    if (name.startsWith('on')) element.removeAttribute(name)
  }
  const source = element.getAttribute('src') ?? ''
  for (const name of LOADING) element.removeAttribute(name)
  element.removeAttribute('xlink:href')
  if (element.localName === 'img') {
    const cid = /^cid:(.+)$/i.exec(source.trim())?.[1]
    const shown = cid ? images[cid] : SAFE_IMAGE.test(source) ? source : undefined
    if (shown) element.setAttribute('src', shown)
    else (element as HTMLElement).dataset.blocked = '1'
  }
  if (element.hasAttribute('href')) {
    const address = element.getAttribute('href') ?? ''
    element.removeAttribute('href')
    element.removeAttribute('target')
    if (element.localName === 'a' && address && !element.getAttribute('title')) {
      element.setAttribute('title', address)
    }
  }
  const style = element.getAttribute('style')
  if (style) element.setAttribute('style', tameCss(style))
}

/** Das HTML einer Mail als vollständiges Dokument für `srcdoc`; `images`: Bilder der Mail je `cid` */
export function safeMailDocument(
  html: string,
  images: Record<string, string>,
  markColor: string,
): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  for (const element of doc.querySelectorAll(REMOVED)) element.remove()
  const styles: string[] = []
  for (const style of doc.querySelectorAll('style')) {
    styles.push(tameCss(style.textContent ?? ''))
    style.remove()
  }
  for (const element of doc.querySelectorAll('*')) tameElement(element, images)
  const out = document.implementation.createHTMLDocument('')
  const policy = out.createElement('meta')
  policy.httpEquiv = 'Content-Security-Policy'
  policy.content = "default-src 'none'; img-src data:; style-src 'unsafe-inline'"
  const base = out.createElement('style')
  base.textContent = `
    html { background: #fff; color: #1f2328; font: 14px/1.45 system-ui, sans-serif; }
    body { margin: 12px 14px; overflow-wrap: anywhere; }
    img { max-width: 100%; height: auto; }
    img[data-blocked] { display: inline-block; min-width: 16px; min-height: 16px; outline: 1px dashed #c8ccd1; }
    a { color: #0b57d0; text-decoration: underline; cursor: default; }
    table { max-width: 100%; }
    pre { white-space: pre-wrap; }
    ::highlight(ls-find) { background-color: ${markColor}; color: #1f2328; }`
  out.head.append(policy, base)
  for (const css of styles) {
    const style = out.createElement('style')
    style.textContent = css
    out.head.append(style)
  }
  out.body.append(...Array.from(doc.body.childNodes, (node) => out.importNode(node, true)))
  for (const name of doc.body.getAttributeNames()) {
    if (name === 'style') out.body.setAttribute('style', tameCss(doc.body.getAttribute(name) ?? ''))
    else if (name === 'bgcolor' || name === 'text') {
      out.body.setAttribute(name, doc.body.getAttribute(name) ?? '')
    }
  }
  return `<!doctype html>${out.documentElement.outerHTML}`
}

/** Die Stellen im sichtbaren Text, an denen ein Suchwort steht */
export function markRanges(doc: Document, needles: readonly Needle[]): Range[] {
  if (!needles.length || !doc.body) return []
  const out: Range[] = []
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement?.closest('style, script')) continue
    const text = node.nodeValue ?? ''
    for (const [start, end] of ranges(fold(text), [...needles], false)) {
      const range = doc.createRange()
      range.setStart(node, start)
      range.setEnd(node, end)
      out.push(range)
    }
  }
  return out
}
