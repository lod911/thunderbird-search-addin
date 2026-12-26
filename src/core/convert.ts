// Aus Thunderbirds Angaben werden Einträge des Suchverzeichnisses. Reine Umwandlung ohne
// Thunderbird: Was hineingeht, ist bereits gelesen.
import { baseSubject } from './engine'
import { fold } from './fuzzy'
import type { Doc, DocFile } from './types'

export interface Address {
  name: string
  adr: string
}

/** «Anna Keller <anna@firma.ch>» → Name und Adresse; die Adresse klein */
export function parseAddress(raw: string): Address {
  const text = raw.trim()
  const found = /^(.*?)<([^<>]+)>\s*$/.exec(text)
  if (found) {
    const name = (found[1] ?? '')
      .trim()
      .replace(/^"(.*)"$/, '$1')
      .replace(/\\"/g, '"')
      .trim()
    const adr = (found[2] ?? '').trim().toLowerCase()
    return { name: name || adr, adr }
  }
  return text.includes('@') ? { name: text, adr: text.toLowerCase() } : { name: text, adr: '' }
}

const showAddress = ({ name, adr }: Address): string =>
  adr && name && name !== adr ? `${name} <${adr}>` : adr || name

// Bei diesen Anbietern sagt die Domain nichts über eine Firma
const FREEMAIL =
  /^(gmail|googlemail|gmx|web|bluewin|hotmail|outlook|live|msn|yahoo|icloud|me|mac|proton|protonmail|pm|hispeed|sunrise|swissonline|green|quickline|tutanota|posteo|mailbox|freenet|aol|mail|t-online|arcor|ymail|zoho|hotmail\.co|yahoo\.co)\.[a-z.]{2,6}$/

const domainOf = (adr: string): string => adr.slice(adr.lastIndexOf('@') + 1)

export interface Firms {
  /** Adresse → Firma aus dem Adressbuch */
  byAddress: ReadonlyMap<string, string>
  /** Eigene Adressen: Sie sagen nichts über die Gegenseite */
  own: ReadonlySet<string>
}

/** Firmen der Beteiligten: Name aus dem Adressbuch, sonst die Domain */
export function firmsOf(addresses: readonly string[], firms: Firms): string[] {
  const out = new Set<string>()
  for (const adr of addresses) {
    if (!adr || firms.own.has(adr)) continue
    const known = firms.byAddress.get(adr)
    if (known) out.add(known)
    else {
      const domain = domainOf(adr)
      if (domain && !FREEMAIL.test(domain)) out.add(domain)
    }
  }
  return [...out]
}

/** Schlüssel einer Konversation: der Betreff ohne «Re:» und «AW:», gefaltet */
export const threadOf = (subject: string): string | undefined => {
  const base = fold(baseSubject(subject)).replace(/\s+/g, ' ').trim()
  return base.length >= 3 ? base : undefined
}

export interface MailSource {
  headerMessageId: string
  subject: string
  author: string
  recipients: readonly string[]
  date: number
  size: number
  tags: readonly string[]
  isRead: boolean
  isFlagged: boolean
  isJunk: boolean
}

export interface MailPlace {
  folderId: string
  account: string
  /** Pfad des Ordners ohne führenden Schrägstrich */
  folder: string
  /** Spam oder Papierkorb */
  isJunk: boolean
}

export const mailKey = (folderId: string, headerMessageId: string): string =>
  `m:${folderId}|${headerMessageId}`

export const attachmentKey = (mail: string, part: string): string => `a:${mail.slice(2)}|${part}`

export function mailDoc(mail: MailSource, place: MailPlace, firms: Firms): Doc {
  const from = parseAddress(mail.author)
  const to = mail.recipients.map(parseAddress)
  const tags = [...mail.tags]
  if (mail.isFlagged) tags.push('Stern')
  if (!mail.isRead) tags.push('Ungelesen')
  const doc: Doc = {
    key: mailKey(place.folderId, mail.headerMessageId),
    art: 'mail',
    titel: mail.subject,
    wer: from.name,
    vonAdr: from.adr,
    an: to.map(showAddress),
    datum: mail.date,
    konto: place.account,
    ordner: place.folder,
    tags,
    firma: firmsOf([from.adr, ...to.map((each) => each.adr)], firms),
    anh: false,
    size: mail.size,
    ref: { folderId: place.folderId, headerMessageId: mail.headerMessageId },
  }
  const thread = threadOf(mail.subject)
  if (thread) doc.faden = thread
  if (mail.isJunk || place.isJunk) doc.junk = true
  return doc
}

/** Was sich an einer Mail ändern kann, ohne dass ihr Text neu geholt werden muss */
export function sameHead(a: Doc, b: Doc): boolean {
  return (
    a.titel === b.titel &&
    a.datum === b.datum &&
    a.wer === b.wer &&
    a.konto === b.konto &&
    a.ordner === b.ordner &&
    Boolean(a.junk) === Boolean(b.junk) &&
    a.tags.join('\n') === b.tags.join('\n') &&
    a.firma.join('\n') === b.firma.join('\n') &&
    a.an.join('\n') === b.an.join('\n')
  )
}

export interface Part {
  contentType?: string
  body?: string
  name?: string
  partName?: string
  size?: number
  headers?: Record<string, string[]>
  parts?: Part[]
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  auml: 'ä',
  ouml: 'ö',
  uuml: 'ü',
  Auml: 'Ä',
  Ouml: 'Ö',
  Uuml: 'Ü',
  szlig: 'ß',
  eacute: 'é',
  egrave: 'è',
  ecirc: 'ê',
  agrave: 'à',
  acirc: 'â',
  ccedil: 'ç',
  ocirc: 'ô',
  ucirc: 'û',
  icirc: 'î',
  euro: '€',
  copy: '©',
  reg: '®',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  laquo: '«',
  raquo: '»',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bdquo: '„',
  shy: '',
  zwnj: '',
}

const decodeEntities = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code =
        name[1] === 'x' || name[1] === 'X'
          ? Number.parseInt(name.slice(2), 16)
          : Number(name.slice(1))
      return code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ''
    }
    return ENTITIES[name] ?? whole
  })

/** Lesbarer Text einer HTML-Mail: ohne Stil und Skript, Absätze als Zeilen */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|head|title)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<br\b[^>]*>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|blockquote|pre)\s*>/gi, '\n')
    .replace(/<\/(td|th)\s*>/gi, '\t')
    .replace(/<[^>]*>/g, '')
  return tidyText(decodeEntities(text))
}

const tidyText = (text: string): string =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

const typeOf = (part: Part): string => (part.contentType ?? '').toLowerCase().split(';')[0] ?? ''

const header = (part: Part, name: string): string => part.headers?.[name]?.[0] ?? ''

const isAttachment = (part: Part): boolean =>
  Boolean(part.name) || /^attachment/i.test(header(part, 'content-disposition'))

export interface MailBody {
  text: string
  files: DocFile[]
  isEncrypted: boolean
  isSigned: boolean
  /** Der Betreff, wie er in der Mail steht: mit «Re:» oder «AW:» */
  subject?: string
}

const REPLY_PREFIX = /^(?:(?:re|aw|antw|wg|fwd?|tr|sv|vs|rif)(?:\[\d+\])?\s*:\s*)+$/i

/**
 * Thunderbird nennt den Betreff einer Antwort ohne «Re:» oder «AW:». In der Liste soll er so
 * stehen, wie die Mail ihn trägt: Sonst sehen Frage und Antwort gleich aus.
 */
export function fullTitle(short: string, full: string | undefined): string {
  const whole = full?.trim()
  if (!whole || whole === short || !whole.endsWith(short)) return short
  return REPLY_PREFIX.test(whole.slice(0, whole.length - short.length)) ? whole : short
}

/** So viel Fliesstext einer Mail kommt ins Verzeichnis */
export const MAX_MAIL_TEXT = 60_000

/**
 * Liest Text, Anhänge und Schutz aus den Teilen einer Mail. Verschlüsselte Mails bleiben zu:
 * Von ihnen kommen nur die Kopfzeilen ins Verzeichnis.
 */
export function readParts(root: Part): MailBody {
  const out: MailBody = { text: '', files: [], isEncrypted: false, isSigned: false }
  const plain: string[] = []
  const html: string[] = []
  const walk = (part: Part) => {
    const type = typeOf(part)
    const full = (part.contentType ?? '').toLowerCase()
    if (type === 'multipart/encrypted') out.isEncrypted = true
    if (type === 'multipart/signed') out.isSigned = true
    if (type === 'application/pkcs7-mime' || type === 'application/x-pkcs7-mime') {
      if (full.includes('signed-data')) out.isSigned = true
      else out.isEncrypted = true
      return
    }
    if (part.parts?.length) {
      for (const child of part.parts) walk(child)
      return
    }
    if (isAttachment(part)) {
      // Bilder, die im Text stehen (Logos in Signaturen), sind keine Anhänge
      const isInline = type.startsWith('image/') && Boolean(header(part, 'content-id'))
      if (part.name && part.partName && !isInline) {
        out.files.push({ n: part.name, size: part.size ?? 0, part: part.partName, type })
      }
      return
    }
    if (!part.body) return
    if (type === 'text/plain') plain.push(part.body)
    else if (type === 'text/html') html.push(part.body)
  }
  walk(root)
  const subject = root.headers?.subject?.[0] ?? root.parts?.[0]?.headers?.subject?.[0]
  if (subject) out.subject = subject
  if (out.isEncrypted) {
    out.files = []
    return out
  }
  const text = plain.length ? tidyText(plain.join('\n')) : htmlToText(html.join('\n'))
  out.text = text.slice(0, MAX_MAIL_TEXT)
  return out
}

/** Der Eintrag eines Anhangs, abgeleitet von seiner Mail */
export function attachmentDoc(mail: Doc, file: DocFile): Doc {
  const doc: Doc = {
    key: attachmentKey(mail.key, file.part),
    art: 'anhang',
    titel: file.n,
    wer: mail.wer,
    vonAdr: mail.vonAdr,
    an: mail.an,
    datum: mail.datum,
    tags: [],
    firma: mail.firma,
    anh: false,
    size: file.size,
    mail: mail.key,
    mailTitel: mail.titel,
    ref: { ...mail.ref, part: file.part },
  }
  if (mail.konto) doc.konto = mail.konto
  if (mail.ordner) doc.ordner = mail.ordner
  if (mail.junk) doc.junk = true
  return doc
}

export interface ContactSource {
  id: string
  bookId: string
  book: string
  properties: Record<string, string | undefined>
}

const TEXT_PROPERTIES = [
  'NickName',
  'JobTitle',
  'Department',
  'WorkPhone',
  'HomePhone',
  'CellularNumber',
  'FaxNumber',
  'WorkAddress',
  'WorkZipCode',
  'WorkCity',
  'WorkCountry',
  'HomeAddress',
  'HomeZipCode',
  'HomeCity',
  'HomeCountry',
  'WebPage1',
  'WebPage2',
  'Notes',
]

export function contactDoc(contact: ContactSource): Doc {
  const get = (name: string) => (contact.properties[name] ?? '').trim()
  const mails = [get('PrimaryEmail'), get('SecondEmail')]
    .filter(Boolean)
    .map((adr) => adr.toLowerCase())
  const name =
    get('DisplayName') ||
    [get('FirstName'), get('LastName')].filter(Boolean).join(' ') ||
    mails[0] ||
    get('Company')
  const place = [get('WorkCity') || get('HomeCity'), get('WorkCountry') || get('HomeCountry')]
    .filter(Boolean)
    .join(', ')
  const doc: Doc = {
    key: `c:${contact.bookId}|${contact.id}`,
    art: 'kontakt',
    titel: name,
    wer: get('Company'),
    vonAdr: mails[0] ?? '',
    an: mails,
    datum: 0,
    ordner: contact.book,
    tags: [],
    firma: get('Company') ? [get('Company')] : [],
    anh: false,
    size: 0,
    text: TEXT_PROPERTIES.map(get).filter(Boolean).join('\n'),
    ref: { bookId: contact.bookId, contactId: contact.id },
  }
  if (place) doc.ort = place
  return doc
}

export interface ItemSource {
  id: string
  calendarId: string
  calendarName: string
  isTask: boolean
  title: string
  startMs: number
  endMs: number
  location: string
  description: string
  categories: readonly string[]
  organizer: { name: string; email: string } | null
  attendees: readonly { name: string; email: string }[]
  isCompleted: boolean
  isSeries: boolean
  files: readonly string[]
}

export function itemDoc(item: ItemSource, firms: Firms): Doc {
  const organizer = item.organizer
    ? { name: item.organizer.name || item.organizer.email, adr: item.organizer.email.toLowerCase() }
    : { name: '', adr: '' }
  const attendees = item.attendees.map((who) => ({
    name: who.name || who.email,
    adr: who.email.toLowerCase(),
  }))
  const tags = [...item.categories]
  if (item.isSeries) tags.push('Serie')
  const doc: Doc = {
    key: `${item.isTask ? 'g' : 't'}:${item.calendarId}|${item.id}`,
    art: item.isTask ? 'aufgabe' : 'termin',
    titel: item.title,
    wer: organizer.name,
    vonAdr: organizer.adr,
    an: attendees.map(showAddress),
    datum: item.startMs,
    kalender: item.calendarName,
    tags,
    firma: firmsOf([organizer.adr, ...attendees.map((each) => each.adr)], firms),
    anh: item.files.length > 0,
    size: 0,
    text: item.description,
    ref: { calendarId: item.calendarId, itemId: item.id },
  }
  if (item.endMs && item.endMs !== item.startMs) doc.ende = item.endMs
  if (item.location) doc.ort = item.location
  if (item.isTask) doc.status = item.isCompleted ? 'erledigt' : 'offen'
  if (item.files.length) {
    doc.dateien = item.files.map((n) => ({ n, size: 0, part: '', type: '' }))
  }
  return doc
}
