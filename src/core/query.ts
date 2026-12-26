// Die Eingabe im Suchfeld: freier Text und Kriterien wie «von:meier» oder «anhang: ja».
// Kriterien stehen zugleich als Text im Suchfeld und als Schalter da; beide entstehen aus
// derselben Zeichenkette, darum gibt es hier nur Text hinein und Text hinaus.
import { fold } from './fuzzy'
import type { Art } from './types'

export type CriterionKey =
  | 'von'
  | 'an'
  | 'betreff'
  | 'text'
  | 'anhang'
  | 'ordner'
  | 'konto'
  | 'art'
  | 'datum'
  | 'vor'
  | 'nach'
  | 'seit'
  | 'typ'
  | 'ort'
  | 'firma'
  | 'kennzeichen'
  | 'kalender'
  | 'status'
  | 'verschlüsselt'
  | 'signiert'
  | 'spam'
  | 'konversation'

export interface Criterion {
  /** Beschriftung des Schalters */
  label: string
  /** Weitere Schreibweisen, auch englisch; gefaltet */
  aliases: string[]
  /** Arten, die dieses Feld kennen */
  arts: Art[]
  /** Kurze Erklärung fürs Vorschlagsmenü */
  hint: string
  /** Feste Werte, falls es welche gibt */
  values?: string[]
}

const ALL: Art[] = ['mail', 'termin', 'aufgabe', 'kontakt', 'anhang']
const DATED: Art[] = ['mail', 'termin', 'aufgabe', 'anhang']

export const CRITERIA: Record<CriterionKey, Criterion> = {
  von: {
    label: 'Von',
    aliases: ['from', 'absender'],
    arts: ['mail', 'termin', 'anhang'],
    hint: 'Absender oder Organisator',
  },
  an: {
    label: 'An',
    aliases: ['to', 'empfanger', 'cc'],
    arts: ['mail', 'termin', 'kontakt', 'anhang'],
    hint: 'Empfänger, Teilnehmer oder Adresse',
  },
  betreff: {
    label: 'Betreff',
    aliases: ['subject', 'titel', 'title', 'name'],
    arts: ALL,
    hint: 'Betreff, Titel, Name oder Dateiname',
  },
  text: {
    label: 'Text',
    aliases: ['body', 'inhalt'],
    arts: ['mail', 'termin', 'aufgabe', 'kontakt', 'anhang'],
    hint: 'nur im Fliesstext und im Inhalt von Anhängen',
  },
  anhang: {
    label: 'Anhang',
    aliases: ['attachment', 'has', 'hat', 'datei', 'file'],
    arts: ['mail', 'termin', 'aufgabe', 'anhang'],
    hint: 'ja, nein oder ein Dateiname',
    values: ['ja', 'nein'],
  },
  ordner: {
    label: 'Ordner',
    aliases: ['folder', 'in', 'adressbuch'],
    arts: ['mail', 'kontakt', 'anhang'],
    hint: 'Ordner oder Adressbuch',
  },
  konto: {
    label: 'Konto',
    aliases: ['account'],
    arts: ['mail', 'anhang'],
    hint: 'Mail-Konto',
  },
  art: {
    label: 'Art',
    aliases: ['kind'],
    arts: ALL,
    hint: 'Mail, Termin, Aufgabe, Kontakt oder Anhang',
    values: ['mail', 'termin', 'aufgabe', 'kontakt', 'anhang'],
  },
  datum: {
    label: 'Datum',
    aliases: ['date', 'wann', 'when'],
    arts: DATED,
    hint: '31.12.2025 · März 2025 · 2025 · letzte Woche · letzte 7 Tage · 1.3.25 bis 5.3.25',
  },
  vor: {
    label: 'Vor',
    aliases: ['before'],
    arts: DATED,
    hint: 'älter als dieses Datum',
  },
  nach: {
    label: 'Nach',
    aliases: ['after'],
    arts: DATED,
    hint: 'jünger als dieses Datum',
  },
  seit: {
    label: 'Seit',
    aliases: ['ab', 'since'],
    arts: DATED,
    hint: 'ab diesem Datum',
  },
  typ: {
    label: 'Dateityp',
    aliases: ['type', 'dateityp', 'filetype', 'endung', 'ext'],
    arts: ['mail', 'anhang'],
    hint: 'Endung einer Datei: pdf, docx, xlsx …',
  },
  ort: {
    label: 'Ort',
    aliases: ['location', 'where', 'wo'],
    arts: ['mail', 'termin', 'kontakt'],
    hint: 'Ort eines Termins oder Kontakts; bei Mails die Erwähnung im Text',
  },
  firma: {
    label: 'Firma',
    aliases: ['company', 'organisation', 'org'],
    arts: ['mail', 'termin', 'kontakt', 'anhang'],
    hint: 'über Domain der Adresse oder Firma im Adressbuch',
  },
  kennzeichen: {
    label: 'Kennzeichen',
    aliases: ['tag', 'schlagwort', 'kategorie', 'is'],
    arts: ['mail', 'termin', 'aufgabe'],
    hint: 'Schlagwort, Kategorie, Stern oder ungelesen',
  },
  kalender: {
    label: 'Kalender',
    aliases: ['calendar'],
    arts: ['termin', 'aufgabe'],
    hint: 'Kalender oder Aufgabenliste',
  },
  status: {
    label: 'Status',
    aliases: [],
    arts: ['aufgabe'],
    hint: 'offen oder erledigt',
    values: ['offen', 'erledigt'],
  },
  verschlüsselt: {
    label: 'Verschlüsselt',
    aliases: ['verschluesselt', 'encrypted'],
    arts: ['mail', 'anhang'],
    hint: 'ja oder nein',
    values: ['ja', 'nein'],
  },
  signiert: {
    label: 'Signiert',
    aliases: ['signed'],
    arts: ['mail', 'anhang'],
    hint: 'ja oder nein',
    values: ['ja', 'nein'],
  },
  spam: {
    label: 'Spam und Papierkorb',
    aliases: ['papierkorb', 'junk', 'trash'],
    arts: ALL,
    hint: 'ja nimmt Spam und Papierkorb dazu',
    values: ['ja'],
  },
  konversation: {
    label: 'Konversation',
    aliases: ['thread', 'faden'],
    arts: ['mail'],
    hint: 'alle Mails einer Konversation',
  },
}

export const CRITERION_KEYS = Object.keys(CRITERIA) as CriterionKey[]

/** Kriterien, die den Suchraum bilden: Strg+F setzt sie, ein zweites Strg+F löst sie */
export const SCOPE_KEYS: CriterionKey[] = ['ordner', 'konto', 'art', 'kalender']

const BY_NAME = new Map<string, CriterionKey>()
for (const key of CRITERION_KEYS) {
  BY_NAME.set(fold(key), key)
  for (const alias of CRITERIA[key].aliases) BY_NAME.set(alias, key)
}

export const criterionOf = (name: string): CriterionKey | undefined => BY_NAME.get(fold(name))

/** Dieses Zeichen vor einem Kriterium schaltet es aus: «#von:mira» bleibt stehen und gilt nicht */
export const OFF_MARK = '#'

/** Dieses Wort vor einem Stück kehrt es um: «nicht von:mira» nimmt Miras Mails weg */
export const NOT_WORD = 'nicht'
const NOT_AT = /^(nicht|not)(?=\s|$)/i

export type Token =
  | {
      kind: 'wort'
      value: string
      genau: boolean
      /** ausschliessend: Was das Wort enthält, fällt weg */
      nicht: boolean
      start: number
      /** Wo das Stück selbst beginnt, nach «#» und «nicht» */
      at: number
      end: number
    }
  | {
      /** `aus`: ausgeschaltet; es steht in der Eingabe, schränkt aber nicht ein */
      kind: 'krit' | 'aus'
      key: CriterionKey
      value: string
      genau: boolean
      /** ausschliessend: Was zutrifft, fällt weg */
      nicht: boolean
      start: number
      at: number
      end: number
    }
  /** «von:» ohne Wert: Die Eingabe läuft noch */
  | { kind: 'offen'; key: CriterionKey; value: ''; start: number; at: number; end: number }

export const DATE_KEYS: ReadonlySet<CriterionKey> = new Set(['datum', 'vor', 'nach', 'seit'])
/** So viele Wörter darf ein Datum zusätzlich haben */
const DATE_WORDS = 4

/** Kriterien, deren Werte sich mit Komma aufzählen lassen: «art:mail,termin» */
const LIST_KEYS: ReadonlySet<CriterionKey> = new Set([
  'art',
  'status',
  'kennzeichen',
  'kalender',
  'konto',
  'ordner',
  'firma',
  'von',
  'an',
  'typ',
])

export interface Part {
  value: string
  genau: boolean
}

/** Trennt an Kommas, die nicht in Anführungszeichen stehen */
function splitList(raw: string): string[] {
  const out: string[] = []
  let from = 0
  let isQuoted = false
  for (let at = 0; at < raw.length; at += 1) {
    if (raw[at] === '"') isQuoted = !isQuoted
    else if (raw[at] === ',' && !isQuoted) {
      out.push(raw.slice(from, at))
      from = at + 1
    }
  }
  out.push(raw.slice(from))
  return out.map((part) => part.trim()).filter(Boolean)
}

/**
 * Die einzelnen Werte eines Kriteriums; mit Komma Aufgezähltes gilt wahlweise. Ein Wert mit
 * Leerzeichen steht in der Aufzählung in Anführungszeichen: «konto:"Lokale Ordner",Firma».
 */
export const partsOf = (token: { key: CriterionKey; value: string; genau: boolean }): Part[] =>
  !token.genau && LIST_KEYS.has(token.key) && token.value.includes(',')
    ? splitList(token.value).map((part) =>
        part.length > 1 && part.startsWith('"') && part.endsWith('"')
          ? { value: part.slice(1, -1), genau: true }
          : { value: part, genau: false },
      )
    : [{ value: token.value, genau: token.genau }]

export const valuesOf = (token: { key: CriterionKey; value: string; genau: boolean }): string[] =>
  partsOf(token).map((part) => part.value)

const KEY_AT = /^([\p{L}]+):/u
const isSpace = (char: string | undefined): boolean => char !== undefined && /\s/.test(char)

/** Zerlegt die Eingabe. `start` und `end` zeigen in die Eingabe, damit sich ein Stück lösen lässt. */
export function parse(query: string): Token[] {
  const out: Token[] = []
  const length = query.length
  const keyAt = (at: number) => {
    const found = KEY_AT.exec(query.slice(at, at + 24))
    const key = found?.[1] ? criterionOf(found[1]) : undefined
    return key && found ? { key, length: found[0].length } : null
  }
  const read = (at: number) => {
    if (query.charAt(at) === '"') {
      const close = query.indexOf('"', at + 1)
      const end = close < 0 ? length : close + 1
      return { value: query.slice(at + 1, close < 0 ? length : close), genau: true, end }
    }
    let end = at
    while (end < length && !isSpace(query[end])) end += 1
    return { value: query.slice(at, end), genau: false, end }
  }
  /** Eine Aufzählung mit Anführungszeichen: «"Lokale Ordner",Firma»; sonst null */
  const readList = (at: number) => {
    let end = at
    while (end < length && !isSpace(query[end])) {
      if (query[end] !== '"') {
        end += 1
        continue
      }
      const close = query.indexOf('"', end + 1)
      end = close < 0 ? length : close + 1
    }
    const raw = query.slice(at, end)
    return raw.includes('"') && splitList(raw).length > 1 ? { value: raw, genau: false, end } : null
  }
  const skipSpace = (from: number) => {
    let next = from
    while (next < length && isSpace(query[next])) next += 1
    return next
  }
  /** Länge von «nicht» oder «not» an dieser Stelle, sonst 0 */
  const notAt = (from: number) => NOT_AT.exec(query.slice(from, from + 6))?.[0].length ?? 0
  let at = 0
  while (at < length) {
    if (isSpace(query[at])) {
      at += 1
      continue
    }
    const start = at
    let isOff = false
    if (query[at] === OFF_MARK) {
      const word = notAt(at + 1)
      isOff = keyAt(word ? skipSpace(at + 1 + word) : at + 1) !== null
      if (isOff) at += 1
    }
    let nicht = false
    const word = notAt(at)
    if (word) {
      const next = skipSpace(at + word)
      // «nicht» am Ende wartet auf sein Stück und sucht selbst nichts
      if (next >= length) break
      nicht = true
      at = next
    }
    const found = keyAt(at)
    const piece = at
    if (!found) {
      const text = read(at)
      out.push({
        kind: 'wort',
        value: text.value,
        genau: text.genau,
        nicht,
        start,
        at: piece,
        end: text.end,
      })
      at = text.end
      continue
    }
    let next = at + found.length
    while (next < length && query[next] === ' ') next += 1
    if (next >= length) {
      out.push({ kind: 'offen', key: found.key, value: '', start, at: piece, end: length })
      break
    }
    if (keyAt(next)) {
      const end = at + found.length
      out.push({ kind: 'offen', key: found.key, value: '', start, at: piece, end })
      at = next
      continue
    }
    const value = (LIST_KEYS.has(found.key) ? readList(next) : null) ?? read(next)
    // Ein Datum darf aus mehreren Wörtern bestehen: «letzte woche», «märz 2025», «1.3. bis 5.3.»
    if (DATE_KEYS.has(found.key) && !value.genau) {
      const ends = [value.end]
      let scan = value.end
      while (ends.length <= DATE_WORDS) {
        while (scan < length && query[scan] === ' ') scan += 1
        if (scan >= length || query[scan] === '"' || keyAt(scan)) break
        scan = read(scan).end
        ends.push(scan)
      }
      for (let i = ends.length - 1; i > 0; i -= 1) {
        const end = ends[i] ?? value.end
        if (dateTest(fold(query.slice(next, end)), 0)) {
          value.value = query.slice(next, end)
          value.end = end
          break
        }
      }
    }
    out.push({
      kind: isOff ? 'aus' : 'krit',
      key: found.key,
      value: value.value,
      genau: value.genau,
      nicht,
      start,
      at: piece,
      end: value.end,
    })
    at = value.end
  }
  return out
}

/** Wert so schreiben, dass er ein Stück bleibt */
export const quote = (value: string): string => (/\s/.test(value) ? `"${value}"` : value)

/** Ein Wert in einer Aufzählung: Auch ein Komma darin braucht Anführungszeichen */
const listItem = (part: Part): string =>
  part.genau || /[\s,]/.test(part.value) ? `"${part.value}"` : part.value

/** Ein Datum bleibt ohne Anführungszeichen: «datum:letzte woche» liest sich wie getippt */
export const criterionText = (key: CriterionKey, value: string): string =>
  `${key}:${DATE_KEYS.has(key) ? value : LIST_KEYS.has(key) ? listItem({ value, genau: false }) : quote(value)}`

/** Ein Stück als ausschliessendes: «nicht von:mira» */
export const exclude = (piece: string): string => `${NOT_WORD} ${piece}`

/** Kehrt ein Stück um oder wieder zurück; es bleibt an seinem Platz */
export function negate(
  query: string,
  token: { kind: Token['kind']; nicht?: boolean; start: number },
): string {
  const at = token.start + (token.kind === 'aus' ? OFF_MARK.length : 0)
  const head = query.slice(0, at)
  const rest = query.slice(at)
  return token.nicht ? head + rest.replace(/^\S+\s+/, '') : `${head}${NOT_WORD} ${rest}`
}

const tidy = (query: string): string => query.replace(/\s+/g, ' ').trimStart()

/** Die Eingabe ohne dieses Stück */
export const without = (query: string, token: { start: number; end: number }): string =>
  tidy(query.slice(0, token.start) + query.slice(token.end))

/** Die Eingabe ohne alle Kriterien dieser Art */
export function withoutKey(query: string, key: CriterionKey): string {
  let out = query
  for (const token of parse(query).reverse()) {
    if (token.kind !== 'wort' && token.key === key) {
      out = out.slice(0, token.start) + out.slice(token.end)
    }
  }
  return tidy(out)
}

/** Hängt ein Stück an; ein Leerzeichen am Ende lädt zum Weitertippen ein */
export const append = (query: string, piece: string): string => {
  const base = query.trimEnd()
  return `${base ? `${base} ` : ''}${piece} `
}

const ART_WORDS: Record<string, Art> = {
  mail: 'mail',
  mails: 'mail',
  email: 'mail',
  nachricht: 'mail',
  termin: 'termin',
  termine: 'termin',
  event: 'termin',
  aufgabe: 'aufgabe',
  aufgaben: 'aufgabe',
  task: 'aufgabe',
  kontakt: 'kontakt',
  kontakte: 'kontakt',
  contact: 'kontakt',
  anhang: 'anhang',
  anhange: 'anhang',
  attachment: 'anhang',
}

export const artOf = (value: string): Art | undefined => ART_WORDS[fold(value)]

/** Gleicher Wert? Bei «art:» zählt auch die Mehrzahl. */
export const sameValue = (key: CriterionKey, a: string, b: string): boolean =>
  key === 'art' ? artOf(a) !== undefined && artOf(a) === artOf(b) : fold(a) === fold(b)

/** Schaltet ein Kriterium aus oder wieder ein; es bleibt in der Eingabe stehen */
export const switchOff = (query: string, token: { kind: Token['kind']; start: number }): string =>
  token.kind === 'aus'
    ? query.slice(0, token.start) + query.slice(token.start + OFF_MARK.length)
    : query.slice(0, token.start) + OFF_MARK + query.slice(token.start)

/**
 * Setzt das Kriterium, oder löst es, wenn es schon da ist: ein Schalter kennt nur «da» oder «weg».
 * Die Stücke der Eingabe gelten zusammen; ein weiterer Wert desselben Kriteriums kommt darum in
 * dasselbe Stück («art:mail,termin»), wo er wahlweise gilt.
 */
export function toggle(query: string, key: CriterionKey, value: string): string {
  const write = (token: { start: number; end: number }, parts: Part[]) =>
    `${query.slice(0, token.start)}${key}:${parts.map(listItem).join(',')}${query.slice(token.end)}`
  let host: { start: number; end: number; parts: Part[] } | null = null
  for (const token of parse(query)) {
    if (token.kind === 'wort' || token.kind === 'offen' || token.key !== key) continue
    const parts = partsOf(token)
    const isOnly = parts.length === 1 && sameValue(key, parts[0]?.value ?? '', value)
    if (token.kind === 'aus') {
      // Ein ausgeschaltetes Kriterium mit genau diesem Wert wird wieder eingeschaltet
      if (isOnly) return switchOff(query, token)
      continue
    }
    if (token.nicht) {
      // Ein ausschliessendes mit genau diesem Wert wird wieder ein gewöhnliches
      if (isOnly) return negate(query, token)
      continue
    }
    if (!parts.some((each) => sameValue(key, each.value, value))) {
      host ??= { start: token.start, end: token.end, parts }
      continue
    }
    const rest = parts.filter((each) => !sameValue(key, each.value, value))
    return rest.length ? write(token, rest) : without(query, token)
  }
  if (host && LIST_KEYS.has(key)) return write(host, [...host.parts, { value, genau: false }])
  return append(query, criterionText(key, value))
}

export const isYes = (value: string): boolean =>
  ['ja', 'yes', 'j', 'y', 'true', '1', 'anhang', 'anhange', 'attachment', 'attachments'].includes(
    value,
  )
export const isNo = (value: string): boolean => ['nein', 'no', 'n', 'false', '0'].includes(value)

export const MONTHS = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
]
const MONTHS_EN = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
]

const DAY = 86_400_000

export type DateTest = (from: number, to: number) => boolean

/**
 * Prüfung für «datum:». `value` ist gefaltet. Versteht 31.12. (jedes Jahr), 31.12.2025, 12.2025,
 * 2025, Monatsnamen, «2024..2025» sowie heute, gestern, diese-woche, letzte-woche, dieser-monat,
 * letzter-monat, dieses-jahr, letztes-jahr. null, wenn die Angabe nicht zu verstehen ist.
 * Geprüft wird ein Zeitraum [from, to]: Ein Termin trifft, wenn er den Zeitraum berührt.
 */
export function dateTest(value: string, now: number): DateTest | null {
  const span = dateSpan(value, now)
  if (span) return (start, end) => end >= span[0] && start < span[1]
  const text = normalize(value)
  const dayMonth = /^(\d{1,2})\.(\d{1,2})\.?$/.exec(text)
  if (dayMonth) {
    const day = Number(dayMonth[1])
    const month = Number(dayMonth[2]) - 1
    if (day < 1 || day > 31 || month < 0 || month > 11) return null
    return (start) => {
      const date = new Date(start)
      return date.getDate() === day && date.getMonth() === month
    }
  }
  const dayName = /^(\d{1,2})\.?-([a-z]+)$/.exec(text)
  if (dayName) {
    const day = Number(dayName[1])
    const month = monthOf(dayName[2] ?? '')
    if (month < 0 || day < 1 || day > 31) return null
    return (start) => {
      const date = new Date(start)
      return date.getDate() === day && date.getMonth() === month
    }
  }
  const month = monthOf(text)
  if (month >= 0) return (start) => new Date(start).getMonth() === month
  return null
}

export type Span = [number, number]

const normalize = (value: string): string =>
  value
    .trim()
    .replace(/[–—]/g, '-')
    .replace(/[\s_]+/g, '-')

const MONTH_NAMES = [MONTHS.map(fold), MONTHS_EN]

const monthOf = (text: string): number => {
  if (text.length < 3) return -1
  for (const names of MONTH_NAMES) {
    const index = names.findIndex((name) => name.startsWith(text))
    if (index >= 0) return index
  }
  return -1
}

type Unit = 'd' | 'w' | 'm' | 'y'
const UNIT =
  /^(tag|tage|tagen|days?)$|^(wochen?|weeks?)$|^(monat|monate|monaten|months?)$|^(jahr|jahre|jahren|years?)$/
const unitOf = (word: string): Unit | null => {
  const found = UNIT.exec(word)
  if (!found) return null
  return found[1] ? 'd' : found[2] ? 'w' : found[3] ? 'm' : 'y'
}

const at = (year: number, month: number, day: number): number =>
  new Date(year, month, day).getTime()

const THIS = /^(diese[rsnm]?|this|aktuelle[rsnm]?)$/
const LAST = /^(letzte[rsnm]?|vorige[rsnm]?|vergangene[rsnm]?|last)$/
const NEXT = /^(nachste[rsnm]?|kommende[rsnm]?|next)$/

/** Ein einzelner Zeitraum [von, bis): ein Tag, eine Woche, ein Monat, ein Jahr */
function singleSpan(part: string, now: number): Span | null {
  const date = new Date(now)
  const year = date.getFullYear()
  const month = date.getMonth()
  const day = date.getDate()
  const named: Record<string, number> = {
    vorgestern: -2,
    gestern: -1,
    yesterday: -1,
    heute: 0,
    today: 0,
    morgen: 1,
    tomorrow: 1,
    ubermorgen: 2,
  }
  const offset = named[part]
  if (offset !== undefined)
    return [at(year, month, day + offset), at(year, month, day + offset + 1)]

  const words = part.split('-')
  const first = words[0] ?? ''
  const shift = THIS.test(first) ? 0 : LAST.test(first) ? -1 : NEXT.test(first) ? 1 : null
  if (shift !== null && words.length === 2) {
    // Montag als erster Tag der Woche
    const monday = day - ((date.getDay() + 6) % 7)
    switch (unitOf(words[1] ?? '')) {
      case 'w':
        return [at(year, month, monday + 7 * shift), at(year, month, monday + 7 * shift + 7)]
      case 'm':
        return [at(year, month + shift, 1), at(year, month + shift + 1, 1)]
      case 'y':
        return [at(year + shift, 0, 1), at(year + shift + 1, 0, 1)]
      default:
        return null
    }
  }
  if (shift !== null && shift !== 0 && words.length === 3 && /^\d{1,4}$/.test(words[1] ?? '')) {
    const count = Number(words[1]) * shift
    const unit = unitOf(words[2] ?? '')
    if (!unit || !count) return null
    const other =
      unit === 'd'
        ? at(year, month, day + count)
        : unit === 'w'
          ? at(year, month, day + 7 * count)
          : unit === 'm'
            ? at(year, month + count, day)
            : at(year + count, month, day)
    return shift < 0 ? [other, at(year, month, day + 1)] : [at(year, month, day), other + DAY]
  }

  const inMonth = (y: number, m: number): Span | null =>
    m >= 1 && m <= 12 ? [at(y, m - 1, 1), at(y, m, 1)] : null
  const onDay = (y: number, m: number, d: number): Span | null =>
    m >= 1 && m <= 12 && d >= 1 && d <= 31 ? [at(y, m - 1, d), at(y, m - 1, d + 1)] : null
  const fullYear = (text: string) => (text.length <= 2 ? 2000 + Number(text) : Number(text))

  let found = /^(\d{4})$/.exec(part)
  if (found) return [at(Number(found[1]), 0, 1), at(Number(found[1]) + 1, 0, 1)]
  found = /^(\d{1,2})[./](\d{4})$/.exec(part)
  if (found) return inMonth(Number(found[2]), Number(found[1]))
  found = /^(\d{4})-(\d{1,2})$/.exec(part)
  if (found) return inMonth(Number(found[1]), Number(found[2]))
  found = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(part)
  if (found) return onDay(Number(found[1]), Number(found[2]), Number(found[3]))
  found = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(part)
  if (found) return onDay(fullYear(found[3] ?? ''), Number(found[2]), Number(found[1]))
  found = /^([a-z]{3,})-(\d{4})$/.exec(part)
  if (found) {
    const index = monthOf(found[1] ?? '')
    return index < 0 ? null : inMonth(Number(found[2]), index + 1)
  }
  found = /^(\d{1,2})\.?-([a-z]{3,})-(\d{2}|\d{4})$/.exec(part)
  if (found) {
    const index = monthOf(found[2] ?? '')
    return index < 0 ? null : onDay(fullYear(found[3] ?? ''), index + 1, Number(found[1]))
  }
  return null
}

/**
 * Der Zeitraum [von, bis) einer Angabe, oder null: bei Unverständlichem und bei Angaben ohne Jahr
 * («31.12.», «märz»). Versteht auch «a..b», «a bis b» und «a-b».
 */
export function dateSpan(value: string, now: number): Span | null {
  const text = normalize(value)
  const one = singleSpan(text, now)
  if (one) return one
  const range = (first: string, second: string): Span | null => {
    const from = singleSpan(first, now)
    const to = singleSpan(second, now)
    return from && to && from[0] < to[1] ? [from[0], to[1]] : null
  }
  for (const mark of ['..', '-bis-', '-to-']) {
    const cut = text.indexOf(mark)
    if (cut > 0) return range(text.slice(0, cut), text.slice(cut + mark.length))
  }
  for (let cut = text.indexOf('-'); cut > 0; cut = text.indexOf('-', cut + 1)) {
    const found = range(text.slice(0, cut), text.slice(cut + 1))
    if (found) return found
  }
  return null
}
