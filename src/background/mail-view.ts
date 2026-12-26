// Holt für die Vorschau das HTML einer Mail und die Bilder, die in ihr stecken. Aus dem Netz
// kommt dabei nichts: Die Bilder reisen als eingebettete Daten zur Seite.
import { pickBody } from '../core/mail-body'
import { withTimeout } from '../core/sync-log'
import type { MailView } from '../shared/protocol'
import type { Indexer } from './indexer'
import type { Tb } from './tb'

const TIMEOUT_MS = 20_000
/** Ein Bild darf so gross sein; alle zusammen das Vierfache */
export const MAX_IMAGE_BYTES = 1_500_000
const MAX_IMAGES = 30

function toDataUrl(bytes: Uint8Array, type: string): string {
  let binary = ''
  const STEP = 0x8000
  for (let at = 0; at < bytes.length; at += STEP) {
    binary += String.fromCharCode(...bytes.subarray(at, at + STEP))
  }
  return `data:${type};base64,${btoa(binary)}`
}

export async function loadMailView(
  tb: Tb,
  indexer: Indexer,
  key: string,
): Promise<MailView | null> {
  const doc = indexer.index.get(key)?.doc
  if (doc?.art !== 'mail') return null
  const id = await indexer.messageId(key)
  if (id === null) return null
  const full = await withTimeout(tb.messages.getFull(id, { decrypt: false }), TIMEOUT_MS)
  const body = pickBody(full)
  if (body.html === null) return null
  const images: Record<string, string> = {}
  let budget = MAX_IMAGE_BYTES * 4
  for (const part of body.inline.slice(0, MAX_IMAGES)) {
    try {
      const file = await withTimeout(tb.messages.getAttachmentFile(id, part.partName), TIMEOUT_MS)
      if (file.size > MAX_IMAGE_BYTES || file.size > budget) continue
      budget -= file.size
      images[part.cid] = toDataUrl(new Uint8Array(await file.arrayBuffer()), part.type)
    } catch {
      // Ohne dieses Bild ist die Mail immer noch zu lesen
    }
  }
  return { html: body.html, images }
}
