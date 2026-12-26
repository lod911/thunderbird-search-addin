// Der lesbare Text eines Anhangs, für die Suche im Inhalt (PDF, Word, Excel, Text).
import { decodeText } from './decode-text'
import { OFFICE_TYPES, officeText } from './office'

const TEXT_TYPES = [
  'txt',
  'csv',
  'tsv',
  'md',
  'log',
  'json',
  'xml',
  'html',
  'htm',
  'ics',
  'vcf',
  'eml',
  'ini',
  'yml',
  'yaml',
  'rtf',
  'tex',
  'sql',
]

/** Grössere Dateien bleiben ungelesen: Ihr Name ist trotzdem zu finden */
export const MAX_FILE_BYTES = 30_000_000
/** So viel Text eines Anhangs kommt ins Verzeichnis */
export const MAX_FILE_TEXT = 200_000

export type PdfReader = (bytes: Uint8Array, maxChars: number) => Promise<string>

export const isReadable = (extension: string, size: number): boolean =>
  size <= MAX_FILE_BYTES &&
  (extension === 'pdf' || OFFICE_TYPES.includes(extension) || TEXT_TYPES.includes(extension))

const tidy = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, MAX_FILE_TEXT)

/**
 * Text einer Datei; leer, wenn sie keinen lesbaren Text enthält (eingescanntes PDF, Passwort).
 * `readPdf` kommt von aussen, damit pdf.js erst geladen wird, wenn das erste PDF ansteht.
 */
export async function extractText(
  bytes: Uint8Array,
  extension: string,
  readPdf: PdfReader,
): Promise<string> {
  if (extension === 'pdf') return tidy(await readPdf(bytes, MAX_FILE_TEXT))
  if (OFFICE_TYPES.includes(extension)) return tidy((await officeText(bytes, extension)) ?? '')
  if (TEXT_TYPES.includes(extension)) {
    const text = decodeText(bytes)?.text ?? ''
    return tidy(extension === 'rtf' ? text.replace(/\\[a-z]+-?\d* ?|[{}]/g, '') : text)
  }
  return ''
}
