// Kleiner ZIP-Leser für Word, Excel und Verwandte: liest das Verzeichnis am Ende der Datei und
// entpackt einzelne Einträge mit dem Entpacker des Browsers. Ohne Paket.

const END = 0x06054b50
const CENTRAL = 0x02014b50
const LOCAL = 0x04034b50
const END_SIZE = 22
const MAX_COMMENT = 65_535
const MAX_ENTRIES = 20_000
/** Ein Eintrag kann beliebig gross behauptet sein */
const MAX_ENTRY_BYTES = 60_000_000

interface Entry {
  method: number
  packed: number
  size: number
  offset: number
}

export interface Zip {
  names: string[]
  /** null, wenn der Eintrag fehlt, verschlüsselt, zu gross oder beschädigt ist */
  read(name: string): Promise<Uint8Array | null>
}

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** null, wenn es kein lesbares ZIP ist */
export function openZip(bytes: Uint8Array): Zip | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = -1
  const lowest = Math.max(0, bytes.length - END_SIZE - MAX_COMMENT)
  for (let at = bytes.length - END_SIZE; at >= lowest; at -= 1) {
    if (view.getUint32(at, true) === END) {
      end = at
      break
    }
  }
  if (end < 0) return null
  const size = view.getUint32(end + 12, true)
  const start = view.getUint32(end + 16, true)
  if (start + size > bytes.length) return null
  const entries = new Map<string, Entry>()
  const decoder = new TextDecoder()
  let at = start
  while (at + 46 <= start + size && entries.size < MAX_ENTRIES) {
    if (view.getUint32(at, true) !== CENTRAL) break
    const flags = view.getUint16(at + 8, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength))
    if ((flags & 1) === 0) {
      entries.set(name, {
        method: view.getUint16(at + 10, true),
        packed: view.getUint32(at + 20, true),
        size: view.getUint32(at + 24, true),
        offset: view.getUint32(at + 42, true),
      })
    }
    at += 46 + nameLength + extraLength + commentLength
  }
  return {
    names: [...entries.keys()],
    async read(name) {
      const entry = entries.get(name)
      if (!entry || entry.size > MAX_ENTRY_BYTES || entry.offset + 30 > bytes.length) return null
      if (view.getUint32(entry.offset, true) !== LOCAL) return null
      const from =
        entry.offset +
        30 +
        view.getUint16(entry.offset + 26, true) +
        view.getUint16(entry.offset + 28, true)
      const data = bytes.subarray(from, from + entry.packed)
      if (entry.method === 0) return data
      if (entry.method !== 8) return null
      try {
        return await inflate(data)
      } catch {
        return null
      }
    },
  }
}
