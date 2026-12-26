import { describe, expect, it } from 'vitest'
import { markRanges, safeMailDocument } from './mail-frame'

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')
const safe = (html: string, images: Record<string, string> = {}) =>
  parse(safeMailDocument(html, images, '#ffe066'))

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA='

describe('safeMailDocument: die Mail formatiert, aber ohne Zugriff aufs Netz', () => {
  it('behält die Formatierung: fett, Tabellen, Farben, Listen', () => {
    const doc = safe(
      '<p style="color: rgb(200, 0, 0)">Hallo <b>Ben</b></p><table><tr><td>2400</td></tr></table><ul><li>eins</li></ul>',
    )
    expect(doc.querySelector('b')?.textContent).toBe('Ben')
    expect(doc.querySelector('td')?.textContent).toBe('2400')
    expect(doc.querySelector('li')?.textContent).toBe('eins')
    expect(doc.querySelector('p')?.style.color).toBe('rgb(200, 0, 0)')
  })

  it('entfernt Skripte, Rahmen, eingebettete Objekte und alle on…-Attribute', () => {
    const doc = safe(
      '<p onclick="alert(1)" onmouseover="x()">Text</p><script>alert(1)</script><iframe src="https://example.com"></iframe><object data="x"></object><embed src="x">',
    )
    expect(doc.querySelectorAll('script, iframe, object, embed')).toHaveLength(0)
    expect(doc.querySelector('p')?.getAttributeNames()).toEqual([])
    expect(doc.body.textContent).toBe('Text')
  })

  it('lädt keine Bilder aus dem Netz und sagt, dass eines fehlt', () => {
    const doc = safe(
      '<img src="https://tracker.example/pixel.gif" alt="Logo"><img srcset="https://a.example/x.png 2x" src="//b.example/y.png">',
    )
    const images = [...doc.querySelectorAll('img')]
    expect(images.map((image) => image.getAttribute('src'))).toEqual([null, null])
    expect(images.every((image) => !image.hasAttribute('srcset'))).toBe(true)
    expect(images[0]?.dataset.blocked).toBe('1')
    expect(images[0]?.getAttribute('alt')).toBe('Logo')
    expect(doc.documentElement.outerHTML).not.toMatch(/tracker\.example|a\.example|b\.example/)
  })

  it('zeigt Bilder, die in der Mail stecken: cid: wird zum mitgegebenen Bild, data: bleibt', () => {
    const doc = safe(`<img src="cid:logo@firma"><img src="${PIXEL}"><img src="cid:fehlt">`, {
      'logo@firma': PIXEL,
    })
    const sources = [...doc.querySelectorAll('img')].map((image) => image.getAttribute('src'))
    expect(sources).toEqual([PIXEL, PIXEL, null])
  })

  it('macht Links stumpf: kein Ziel mehr, die Adresse steht im Tooltip', () => {
    const doc = safe('<a href="https://example.com/a?b=1" target="_blank">Zur Seite</a>')
    const link = doc.querySelector('a')
    expect(link?.hasAttribute('href')).toBe(false)
    expect(link?.hasAttribute('target')).toBe(false)
    expect(link?.title).toBe('https://example.com/a?b=1')
    expect(link?.textContent).toBe('Zur Seite')
  })

  it('nimmt dem CSS jeden Griff ins Netz: url(), @import und Hintergrund-Attribute', () => {
    const doc = safe(
      '<style>@import url("https://x.example/a.css"); p { background: url(https://x.example/b.png); color: green }</style>' +
        '<p style="background-image: url(\'https://x.example/c.png\'); font-weight: bold">Text</p><table background="https://x.example/d.png"><tr><td>x</td></tr></table>',
    )
    expect(doc.documentElement.outerHTML).not.toContain('x.example')
    expect(doc.querySelector('p')?.style.fontWeight).toBe('bold')
    expect(doc.documentElement.outerHTML).toContain('color: green')
  })

  it('verbietet dem Rahmen selbst jedes Nachladen und setzt die Farbe der Fundstellen', () => {
    const doc = safe('<p>Text</p>')
    const policy = doc.querySelector('meta[http-equiv="Content-Security-Policy"]')
    expect(policy?.getAttribute('content')).toContain("default-src 'none'")
    expect(policy?.getAttribute('content')).toContain('img-src data:')
    expect(doc.documentElement.outerHTML).toContain('::highlight(ls-find)')
    expect(doc.documentElement.outerHTML).toContain('#ffe066')
  })
})

describe('markRanges: Fundstellen im formatierten Text', () => {
  it('findet jedes Vorkommen, ohne Rücksicht auf Gross und Klein, über die Formatierung hinweg', () => {
    const doc = parse(
      '<p>Die Fähre nach <b>Albanien</b> ist reserviert.</p><p>albanien, Budget 2400</p>',
    )
    const found = markRanges(doc, [
      { v: 'albanien', genau: false },
      { v: 'budget', genau: false },
    ])
    expect(found.map((range) => range.toString())).toEqual(['Albanien', 'albanien', 'Budget'])
  })

  it('sucht nicht in Stilangaben und findet ohne Suchwörter nichts', () => {
    const doc = parse('<style>p { color: red }</style><p>rot</p>')
    expect(markRanges(doc, [{ v: 'color', genau: false }])).toHaveLength(0)
    expect(markRanges(doc, [])).toHaveLength(0)
  })
})
