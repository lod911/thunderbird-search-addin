// Text aus Word, Excel, PowerPoint und den OpenDocument-Formaten: alles ZIP-Dateien mit XML darin.
import { openZip, type Zip } from './zip'

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

const decodeXml = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1))
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ''
    }
    return XML_ENTITIES[name] ?? whole
  })

const strip = (xml: string): string => decodeXml(xml.replace(/<[^>]*>/g, ''))

const decoder = new TextDecoder()

async function xml(zip: Zip, name: string): Promise<string> {
  const bytes = await zip.read(name)
  return bytes ? decoder.decode(bytes) : ''
}

const numbered = (names: readonly string[], pattern: RegExp): string[] =>
  names
    .filter((name) => pattern.test(name))
    .sort((a, b) => Number(/\d+/.exec(a)?.[0] ?? 0) - Number(/\d+/.exec(b)?.[0] ?? 0))

async function docx(zip: Zip): Promise<string> {
  const parts = [
    'word/document.xml',
    ...zip.names.filter((name) => /^word\/(header|footer|footnotes|endnotes)\d*\.xml$/.test(name)),
  ]
  const out: string[] = []
  for (const name of parts) {
    const text = (await xml(zip, name))
      .replace(/<w:tab\b[^>]*\/>/g, '\t')
      .replace(/<w:(br|cr)\b[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
    out.push(strip(text))
  }
  return out.join('\n')
}

async function xlsx(zip: Zip): Promise<string> {
  const shared: string[] = []
  for (const item of (await xml(zip, 'xl/sharedStrings.xml')).match(/<si\b[\s\S]*?<\/si>/g) ?? []) {
    // Lautschrift (rPh) gehört nicht zum Text der Zelle
    shared.push(strip(item.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '')))
  }
  const out: string[] = []
  for (const name of numbered(zip.names, /^xl\/worksheets\/sheet\d+\.xml$/)) {
    const sheet = await xml(zip, name)
    for (const row of sheet.match(/<row\b[\s\S]*?<\/row>/g) ?? []) {
      const cells: string[] = []
      for (const cell of row.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const content = cell[2] ?? ''
        const value = /<v>([\s\S]*?)<\/v>/.exec(content)?.[1]
        if (/\bt="s"/.test(cell[1] ?? '')) cells.push(shared[Number(value)] ?? '')
        else if (value !== undefined) cells.push(decodeXml(value))
        else if (content) cells.push(strip(content))
      }
      const line = cells.filter(Boolean).join('\t')
      if (line) out.push(line)
    }
  }
  return out.join('\n')
}

async function pptx(zip: Zip): Promise<string> {
  const out: string[] = []
  for (const name of numbered(zip.names, /^ppt\/slides\/slide\d+\.xml$/)) {
    out.push(strip((await xml(zip, name)).replace(/<\/a:p>/g, '\n')))
  }
  return out.join('\n')
}

async function openDocument(zip: Zip): Promise<string> {
  const text = (await xml(zip, 'content.xml'))
    .replace(/<text:tab\b[^>]*\/>/g, '\t')
    .replace(/<text:line-break\b[^>]*\/>/g, '\n')
    .replace(/<\/(text:p|text:h|table:table-row)>/g, '\n')
    .replace(/<\/table:table-cell>/g, '\t')
  return strip(text)
}

const READERS: Record<string, (zip: Zip) => Promise<string>> = {
  docx,
  docm: docx,
  dotx: docx,
  xlsx,
  xlsm: xlsx,
  xltx: xlsx,
  pptx,
  ppsx: pptx,
  odt: openDocument,
  ods: openDocument,
  odp: openDocument,
}

export const OFFICE_TYPES = Object.keys(READERS)

/** Text eines Office-Dokuments; null, wenn die Datei nicht zu lesen ist */
export async function officeText(bytes: Uint8Array, extension: string): Promise<string | null> {
  const reader = READERS[extension]
  const zip = reader ? openZip(bytes) : null
  if (!reader || !zip) return null
  return reader(zip)
}
