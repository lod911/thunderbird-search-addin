// Der Teil einer Mail, den die Vorschau formatiert zeigt: ihr HTML und die Bilder, die im Text
// stehen. Angehängte Dateien und verschlüsselte Mails bleiben aussen vor.
import type { Part } from './convert'

export interface InlinePart {
  /** `Content-ID` ohne spitze Klammern; im HTML steht sie als `cid:…` */
  cid: string
  partName: string
  type: string
}

export interface PickedBody {
  /** `null`: reine Text-Mail, verschlüsselt, oder ohne lesbaren Teil */
  html: string | null
  inline: InlinePart[]
}

const typeOf = (part: Part): string => (part.contentType ?? '').toLowerCase().split(';')[0] ?? ''
const header = (part: Part, name: string): string => part.headers?.[name]?.[0] ?? ''
const SEALED = new Set([
  'multipart/encrypted',
  'application/pkcs7-mime',
  'application/x-pkcs7-mime',
])

export function pickBody(root: Part): PickedBody {
  let html: string | null = null
  let isSealed = false
  const inline: InlinePart[] = []
  const walk = (part: Part) => {
    const type = typeOf(part)
    if (SEALED.has(type)) {
      isSealed = true
      return
    }
    if (part.parts?.length) {
      for (const child of part.parts) walk(child)
      return
    }
    const cid = header(part, 'content-id').replace(/^<|>$/g, '')
    if (type.startsWith('image/') && cid && part.partName) {
      inline.push({ cid, partName: part.partName, type })
      return
    }
    const isAttached =
      Boolean(part.name) || /^attachment/i.test(header(part, 'content-disposition'))
    if (!isAttached && type === 'text/html' && part.body && html === null) html = part.body
  }
  walk(root)
  if (isSealed || html === null) return { html: null, inline: [] }
  return { html, inline }
}
