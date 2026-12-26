// Das Suchverzeichnis im Speicher und die Suche darin. Reine Logik ohne Thunderbird und ohne
// Oberfläche: Einträge hinein, Treffer, Schalter, Hinweise und Zeilen hinaus.
import { formatDate, formatSize, formatTime } from './format'
import { fold, isWordStart, loose, matches, type Needle, type Piece, pieces, rank } from './fuzzy'
import {
  artOf,
  CRITERIA,
  type CriterionKey,
  DATE_KEYS,
  type DateTest,
  dateSpan,
  dateTest,
  isNo,
  isYes,
  MONTHS,
  parse,
  partsOf,
  SCOPE_KEYS,
  type Token,
} from './query'
import { ART_NAME, type Art, type Doc } from './types'

export interface Entry {
  doc: Doc
  /** Platz im Verzeichnis */
  i: number
  live: boolean
  fTitel: string
  fVon: string
  fAn: string
  fOrt: string
  fFirma: string
  fDatei: string
  /** Endungen der Dateien, je von Zeilenenden umgeben: «\npdf\ndocx\n» */
  fExt: string
  fOrdner: string
  fKonto: string
  fKalender: string
  fTags: string
  /** Alle kurzen Felder, je Zeile eines */
  fKurz: string
  fText: string
  /** Der Fliesstext ist geladen und durchsuchbar */
  hasText: boolean
  jahr: string
}

export interface SearchOptions {
  /** Auch im Fliesstext unscharf suchen */
  fz: boolean
  /** Jetzt, für «heute» und «letzte-woche» */
  now: number
}

export interface Value extends Needle {
  /** Wie getippt */
  roh: string
  test?: DateTest | null
}

export interface Hits {
  query: string
  tokens: Token[]
  words: Needle[]
  criteria: Map<CriterionKey, Value[]>
  hits: Entry[]
  scores: Float32Array
  /** 1 = nur ungefähr getroffen: Die Zeichen stehen der Reihe nach, aber nicht am Stück */
  approx: Uint8Array
  /** Werte, die nicht zu verstehen sind; sie schränken nicht ein */
  invalid: { key: CriterionKey; roh: string }[]
  now: number
  /** Einträge, denen genau dieses eine Kriterium fehlt (ohne Arten, die das Feld nicht kennen) */
  near: Map<string, Entry[]>
  /** Je Kriterium: Arten, die das Feld nicht kennen, mit der Zahl der sonst passenden Einträge */
  dropped: Map<CriterionKey, Map<Art, number>>
  /** Zahl der Einträge, denen nur eines fehlt: ein Kriterium, «text» oder «spam» */
  almost: Map<string, number>
  /** Kein Treffer im Suchraum: die Treffer ohne dieses Kriterium */
  fallback: { key: CriterionKey; entries: Entry[] } | null
  /** Alle Einträge, denen höchstens eines fehlt: die Kandidaten fürs Weitertippen */
  pool: Entry[]
  /** Kriterien und Schalter dieser Suche, zum Vergleich mit der nächsten */
  signature: string
  /** Stand des Verzeichnisses bei dieser Suche */
  version: number
  ms: number
}

type Test = (entry: Entry, value: Value, options: SearchOptions) => boolean

const yesNo =
  (flag: (entry: Entry) => boolean): Test =>
  (entry, value) =>
    isYes(value.v) ? flag(entry) : isNo(value.v) ? !flag(entry) : false

const hasFile = (entry: Entry): boolean => entry.doc.anh || entry.doc.art === 'anhang'

const byDate: Test = (entry, value) =>
  entry.doc.datum > 0 && Boolean(value.test?.(entry.doc.datum, entry.doc.ende ?? entry.doc.datum))

const YES_NO: ReadonlySet<CriterionKey> = new Set(['verschlüsselt', 'signiert', 'spam'])
const STATUS: Record<string, string> = {
  open: 'offen',
  todo: 'offen',
  done: 'erledigt',
  completed: 'erledigt',
  fertig: 'erledigt',
}

/** Bereitet einen getippten Wert vor; null, wenn er nicht zu verstehen ist */
function makeValue(key: CriterionKey, roh: string, genau: boolean, now: number): Value | null {
  const value: Value = { v: fold(roh), genau, roh }
  if (DATE_KEYS.has(key)) {
    if (key === 'datum') value.test = dateTest(value.v, now)
    else {
      const span = dateSpan(value.v, now)
      if (span) {
        value.test =
          key === 'vor'
            ? (from) => from < span[0]
            : key === 'nach'
              ? (from) => from >= span[1]
              : (_from, to) => to >= span[0]
      }
    }
    return value.test ? value : null
  }
  if (key === 'art') return artOf(value.v) ? value : null
  if (YES_NO.has(key)) return isYes(value.v) || isNo(value.v) ? value : null
  if (key === 'status') {
    value.v = STATUS[value.v] ?? value.v
    return value.v && ('offen'.startsWith(value.v) || 'erledigt'.startsWith(value.v)) ? value : null
  }
  return value.v ? value : null
}

const TESTS: Record<CriterionKey, Test> = {
  von: (entry, value) => matches(entry.fVon, value),
  an: (entry, value) => matches(entry.fAn, value),
  betreff: (entry, value) => matches(entry.fTitel, value),
  text: (entry, value, options) =>
    entry.hasText &&
    (entry.fText.includes(value.v) ||
      (options.fz && !value.genau && loose(entry.fText, value.v) !== null)),
  anhang: (entry, value) =>
    isYes(value.v)
      ? hasFile(entry)
      : isNo(value.v)
        ? !hasFile(entry)
        : matches(entry.fDatei, value),
  ordner: (entry, value) => entry.fOrdner.includes(value.v),
  konto: (entry, value) => entry.fKonto.includes(value.v),
  art: (entry, value) => artOf(value.v) === entry.doc.art,
  datum: byDate,
  vor: byDate,
  nach: byDate,
  seit: byDate,
  typ: (entry, value) => entry.fExt.includes(`\n${value.v.replace(/^[*.]+/, '')}\n`),
  // Bei Mails gibt es kein Ortsfeld: Es zählt die Erwähnung im Text
  ort: (entry, value) =>
    entry.doc.art === 'mail'
      ? entry.hasText && entry.fText.includes(value.v)
      : matches(entry.fOrt, value),
  firma: (entry, value) => matches(entry.fFirma, value),
  kennzeichen: (entry, value) => entry.fTags.includes(value.v),
  kalender: (entry, value) => entry.fKalender.includes(value.v),
  status: (entry, value) => entry.doc.status?.startsWith(value.v) ?? false,
  verschlüsselt: yesNo((entry) => Boolean(entry.doc.verschl)),
  signiert: yesNo((entry) => Boolean(entry.doc.sign)),
  spam: () => true,
  konversation: (entry, value) => entry.doc.faden === value.roh,
}

const KNOWS = Object.fromEntries(
  (Object.keys(CRITERIA) as CriterionKey[]).map((key) => [key, new Set(CRITERIA[key].arts)]),
) as Record<CriterionKey, Set<Art>>

/** Rang eines Wortes in einem Eintrag: kurze Felder vor Fliesstext, wörtlich vor ungefähr */
function wordScore(entry: Entry, word: Needle, fz: boolean): number {
  if (word.genau) {
    if (entry.fKurz.includes(word.v)) return 14
    return entry.hasText && entry.fText.includes(word.v) ? 8 : 0
  }
  const short = rank(entry.fKurz, word.v)
  if (short >= 4) return 10 + short
  if (entry.hasText) {
    const at = entry.fText.indexOf(word.v)
    if (at >= 0) return isWordStart(entry.fText, at) ? 9 : 8
  }
  if (short === 1) return LOOSE_SHORT
  return fz && entry.hasText && loose(entry.fText, word.v) ? LOOSE_TEXT : 0
}

/** Steht das Wort wörtlich in einem kurzen Feld oder im Fliesstext? */
const hasWord = (entry: Entry, word: string): boolean =>
  entry.fKurz.includes(word) || (entry.hasText && entry.fText.includes(word))

const LOOSE_SHORT = 5
const LOOSE_TEXT = 2

/** Endung eines Dateinamens, klein: «pdf» */
export const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.')
  return dot > 0 && name.length - dot <= 6 ? name.slice(dot + 1).toLowerCase() : ''
}

const makeEntry = (doc: Doc, i: number, text: string | undefined): Entry => {
  const isOwnText = doc.art !== 'mail' && doc.art !== 'anhang'
  const body = isOwnText ? (doc.text ?? '') : (text ?? '')
  const fTitel = fold(doc.titel)
  const fVon = fold(`${doc.wer} ${doc.vonAdr}`.trim())
  const fAn = fold(doc.an.join(' '))
  const fOrt = fold(doc.ort ?? '')
  const fFirma = fold(doc.firma.join(' '))
  const files = doc.art === 'anhang' ? [doc.titel] : (doc.dateien ?? []).map((file) => file.n)
  const fDatei = fold(files.join('\n'))
  const fExt = `\n${files.map(extensionOf).filter(Boolean).join('\n')}\n`
  return {
    doc,
    i,
    live: true,
    fTitel,
    fVon: doc.art === 'kontakt' ? '' : fVon,
    fAn,
    fOrt,
    fFirma,
    fDatei,
    fExt,
    fOrdner: fold(doc.ordner ?? ''),
    fKonto: fold(doc.konto ?? ''),
    fKalender: fold(doc.kalender ?? ''),
    fTags: fold(doc.tags.join('\n')),
    fKurz: [fTitel, fVon, fAn, fFirma, doc.art === 'anhang' ? '' : fDatei, fOrt].join('\n'),
    fText: fold(body),
    hasText: isOwnText || text !== undefined,
    jahr: doc.datum ? String(new Date(doc.datum).getFullYear()) : '',
  }
}

export interface Vocabulary {
  konten: string[]
  ordner: string[]
  tags: string[]
  kalender: string[]
  orte: string[]
  firmen: string[]
  /** Endungen von Dateien */
  typen: string[]
  /** Nach Häufigkeit, häufigste zuerst */
  personen: { name: string; adr: string; firma: string }[]
}

const COMPACT_MIN = 2000

export class SearchIndex {
  entries: Entry[] = []
  /** Zählt jede Änderung; ein altes Suchergebnis gilt nur für seine Zahl */
  version = 0
  /** Adresse → Anzeigename */
  readonly names = new Map<string, string>()
  /** Konversation → Betreff */
  readonly threads = new Map<string, string>()
  private readonly byKey = new Map<string, Entry>()
  private dead = 0
  private vocabulary: Vocabulary | null = null

  get size(): number {
    return this.byKey.size
  }

  has(key: string): boolean {
    return this.byKey.has(key)
  }

  get(key: string): Entry | undefined {
    return this.byKey.get(key)
  }

  /** Fügt ein oder ersetzt. Ohne `text` bleibt der schon geladene Fliesstext stehen. */
  put(doc: Doc, text?: string): void {
    const old = this.byKey.get(doc.key)
    const entry = makeEntry(doc, old ? old.i : this.entries.length, text)
    if (old && text === undefined && old.hasText && (doc.art === 'mail' || doc.art === 'anhang')) {
      entry.fText = old.fText
      entry.hasText = true
    }
    this.entries[entry.i] = entry
    this.byKey.set(doc.key, entry)
    if (doc.vonAdr && doc.wer && doc.art !== 'kontakt') this.names.set(doc.vonAdr, doc.wer)
    if (doc.faden && !this.threads.has(doc.faden))
      this.threads.set(doc.faden, baseSubject(doc.titel))
    this.touch()
  }

  setText(key: string, text: string): void {
    const entry = this.byKey.get(key)
    if (!entry) return
    entry.fText = fold(text)
    entry.hasText = true
    entry.doc.textDa = true
    this.version += 1
  }

  remove(key: string): void {
    const entry = this.byKey.get(key)
    if (!entry) return
    entry.live = false
    this.byKey.delete(key)
    this.dead += 1
    if (this.dead > COMPACT_MIN && this.dead > this.entries.length / 5) this.compact()
    this.touch()
  }

  clear(): void {
    this.entries = []
    this.byKey.clear()
    this.names.clear()
    this.threads.clear()
    this.dead = 0
    this.touch()
  }

  private compact(): void {
    this.entries = this.entries.filter((entry) => entry.live)
    this.entries.forEach((entry, i) => {
      entry.i = i
    })
    this.dead = 0
  }

  private touch(): void {
    this.version += 1
    this.vocabulary = null
  }

  /** Werte für das Vorschlagsmenü */
  vocab(): Vocabulary {
    if (this.vocabulary) return this.vocabulary
    const konten = new Set<string>()
    const ordner = new Set<string>()
    const tags = new Set<string>()
    const kalender = new Set<string>()
    const orte = new Map<string, number>()
    const firmen = new Map<string, number>()
    const typen = new Map<string, number>()
    const personen = new Map<string, { name: string; adr: string; firma: string; n: number }>()
    for (const entry of this.entries) {
      if (!entry.live) continue
      const doc = entry.doc
      if (doc.konto) konten.add(doc.konto)
      if (doc.ordner) ordner.add(doc.ordner)
      if (doc.kalender) kalender.add(doc.kalender)
      for (const tag of doc.tags) tags.add(tag)
      for (const firm of doc.firma) firmen.set(firm, (firmen.get(firm) ?? 0) + 1)
      if (entry.fExt.length > 2) {
        for (const ext of entry.fExt.split('\n')) if (ext) typen.set(ext, (typen.get(ext) ?? 0) + 1)
      }
      if (doc.ort && doc.art !== 'mail') {
        const place = doc.ort.split(',')[0]?.trim() ?? ''
        if (place) orte.set(place, (orte.get(place) ?? 0) + 1)
      }
      if (doc.vonAdr) {
        const person = personen.get(doc.vonAdr)
        if (person) person.n += 1
        else {
          personen.set(doc.vonAdr, {
            name: doc.art === 'kontakt' ? doc.titel : doc.wer,
            adr: doc.vonAdr,
            firma: doc.firma[0] ?? '',
            n: 1,
          })
        }
      }
    }
    const byCount = <T>(map: Map<T, number>) =>
      [...map].sort((a, b) => b[1] - a[1]).map(([value]) => value)
    this.vocabulary = {
      konten: [...konten].sort(),
      ordner: [...ordner].sort(),
      tags: [...tags].sort(),
      kalender: [...kalender].sort(),
      orte: byCount(orte),
      firmen: byCount(firmen),
      typen: byCount(typen),
      personen: [...personen.values()]
        .sort((a, b) => b.n - a.n)
        .map(({ name, adr, firma }) => ({ name, adr, firma })),
    }
    return this.vocabulary
  }

  /**
   * Sucht. `previous` ist das Ergebnis der Eingabe davor: Wurde nur weitergetippt, kommen nur
   * dessen Kandidaten in Frage, und die Suche wird mit jedem Zeichen schneller.
   */
  search(query: string, options: SearchOptions, previous?: Hits | null): Hits {
    const started = performance.now()
    const tokens = parse(query)
    const words: Needle[] = []
    /** Ausschliessende Suchwörter: Sie werden nicht markiert und zählen nicht zum Rang */
    const notWords: Needle[] = []
    const criteria = new Map<CriterionKey, Value[]>()
    // Jedes Stück der Eingabe ist eine Bedingung; alle gelten zusammen. Nur die Werte in einem
    // Stück («art:mail,termin») gelten wahlweise.
    const conditions: {
      key: CriterionKey
      values: Value[]
      nicht: boolean
      test: Test
      knows: Set<Art>
    }[] = []
    const invalid: Hits['invalid'] = []
    let signature = `${options.fz ? 1 : 0}`
    for (const token of tokens) {
      if (token.kind === 'wort') {
        if (!token.value) continue
        const needle = { v: fold(token.value), genau: token.genau }
        if (token.nicht) {
          notWords.push(needle)
          signature += `\n-wort:${needle.v}`
        } else words.push(needle)
      } else if (token.kind === 'krit') {
        signature += `\n${token.nicht ? '-' : ''}${token.key}:${token.genau ? '"' : ''}${token.value}`
        const own = new Map<CriterionKey, Value[]>()
        for (const part of partsOf(token)) {
          // «typ:mail» meint die Art
          const key = token.key === 'typ' && artOf(part.value) ? 'art' : token.key
          const value = makeValue(key, part.value, part.genau, options.now)
          if (!value) {
            invalid.push({ key: token.key, roh: part.value })
            continue
          }
          own.set(key, [...(own.get(key) ?? []), value])
          if (!token.nicht) criteria.set(key, [...(criteria.get(key) ?? []), value])
        }
        for (const [key, values] of own) {
          if (key === 'spam') continue
          conditions.push({ key, values, nicht: token.nicht, test: TESTS[key], knows: KNOWS[key] })
        }
      }
    }
    const isNarrowed =
      previous != null &&
      previous.version === this.version &&
      previous.signature === signature &&
      previous.words.length <= words.length &&
      previous.words.every((old, i) => {
        const word = words[i]
        return word !== undefined && word.genau === old.genau && word.v.startsWith(old.v)
      })
    const source = isNarrowed && previous ? previous.pool : this.entries
    const pool: Entry[] = []
    // Wer einen Ordner nennt, meint ihn: Dann gilt auch Spam oder Papierkorb
    const withJunk =
      (criteria.get('spam') ?? []).some((value) => isYes(value.v)) || criteria.has('ordner')
    // In einer Konversation zählen auch Mails ohne das Suchwort
    const isThread = criteria.has('konversation')
    const scores = new Float32Array(this.entries.length)
    const approx = new Uint8Array(this.entries.length)
    const hits: Entry[] = []
    const near = new Map<string, Entry[]>()
    const dropped = new Map<CriterionKey, Map<Art, number>>()
    const almost = new Map<string, number>()

    for (const entry of source) {
      if (!entry.live) continue
      let fails = 0
      let failed = ''
      let isUnknown = false
      let isExcluded = false
      for (const condition of conditions) {
        if (condition.nicht) {
          // Wer das Feld nicht kennt, hat den Wert nicht und bleibt
          isExcluded =
            condition.knows.has(entry.doc.art) &&
            condition.values.some((value) => condition.test(entry, value, options))
          if (isExcluded) break
          continue
        }
        if (!condition.knows.has(entry.doc.art)) {
          fails += 1
          failed = condition.key
          isUnknown = true
        } else if (!condition.values.some((value) => condition.test(entry, value, options))) {
          fails += 1
          failed = condition.key
          isUnknown = false
        }
        if (fails > 1) break
      }
      if (isExcluded || fails > 1) continue
      if (notWords.some((word) => hasWord(entry, word.v))) continue
      if (!withJunk && entry.doc.junk) {
        if (fails) continue
        fails = 1
        failed = 'spam'
        isUnknown = false
      }
      let score = 0
      let isApprox = false
      for (const word of words) {
        const one = wordScore(entry, word, options.fz)
        if (!one && !isThread) {
          fails += 1
          failed = 'text'
          isUnknown = false
          score = 0
          break
        }
        if (one === LOOSE_SHORT || one === LOOSE_TEXT) isApprox = true
        score += one
      }
      if (fails > 1) continue
      pool.push(entry)
      scores[entry.i] = score
      if (isApprox) approx[entry.i] = 1
      if (!fails) {
        hits.push(entry)
        continue
      }
      almost.set(failed, (almost.get(failed) ?? 0) + 1)
      if (isUnknown) {
        const key = failed as CriterionKey
        const arts = dropped.get(key) ?? new Map<Art, number>()
        arts.set(entry.doc.art, (arts.get(entry.doc.art) ?? 0) + 1)
        dropped.set(key, arts)
      } else {
        const list = near.get(failed)
        if (list) list.push(entry)
        else near.set(failed, [entry])
      }
    }

    let fallback: Hits['fallback'] = null
    // Ersatz von überall gibt es nur, wenn ausser dem Suchraum noch etwas gesucht ist:
    // Wer bloss «art:termin» eingibt und keinen Termin hat, will nicht alle Mails sehen
    const asksMore = words.length > 0 || conditions.some(({ key }) => !SCOPE_KEYS.includes(key))
    if (!hits.length && asksMore) {
      const key = SCOPE_KEYS.find((scope) => near.get(scope)?.length)
      if (key) fallback = { key, entries: near.get(key) ?? [] }
    }
    return {
      query,
      tokens,
      words,
      criteria,
      hits,
      scores,
      approx,
      invalid,
      now: options.now,
      near,
      dropped,
      almost,
      fallback,
      pool,
      signature,
      version: this.version,
      ms: performance.now() - started,
    }
  }
}

/** Betreff ohne «Re:», «AW:», «Fwd:», «WG:» */
export const baseSubject = (subject: string): string =>
  subject.replace(/^(\s*(re|aw|fwd?|wg|antw|tr)(\[\d+\])?\s*:\s*)+/i, '').trim()

// ---------- Schalter links ----------

export interface FacetValue {
  v: string
  label: string
  n: number
  on: boolean
}

export interface FacetGroup {
  key: CriterionKey
  label: string
  /** Arten, für die das Kriterium gilt */
  arts: Art[]
  values: FacetValue[]
  /** So viele Werte mehr gibt es */
  more: number
}

interface FacetDef {
  key: CriterionKey
  label: string
  of: (entry: Entry) => readonly string[]
  title?: (value: string, index: SearchIndex) => string
  isYear?: boolean
  max?: number
}

const one = (value: string | undefined): readonly string[] => (value ? [value] : [])

const FACETS: FacetDef[] = [
  { key: 'art', label: 'Art', of: (entry) => [entry.doc.art], title: (v) => ART_NAME[v as Art] },
  { key: 'konto', label: 'Konto', of: (entry) => one(entry.doc.konto) },
  { key: 'ordner', label: 'Ordner', of: (entry) => one(entry.doc.ordner) },
  { key: 'datum', label: 'Zeitraum', of: (entry) => one(entry.jahr), isYear: true },
  {
    key: 'von',
    label: 'Von',
    of: (entry) => (entry.doc.art === 'kontakt' ? [] : one(entry.doc.vonAdr)),
    title: (value, index) => index.names.get(value) ?? value,
  },
  { key: 'firma', label: 'Firma', of: (entry) => entry.doc.firma },
  {
    key: 'anhang',
    label: 'Anhang',
    of: (entry) => (entry.doc.anh ? ['ja'] : []),
    title: () => 'mit Anhang',
    max: 1,
  },
  {
    key: 'typ',
    label: 'Dateityp',
    of: (entry) => entry.fExt.split('\n').filter(Boolean),
  },
  { key: 'kennzeichen', label: 'Kennzeichen', of: (entry) => entry.doc.tags },
  {
    key: 'verschlüsselt',
    label: 'Verschlüsselung',
    of: (entry) => (entry.doc.verschl ? ['ja'] : []),
    title: () => 'verschlüsselt',
  },
  { key: 'kalender', label: 'Kalender', of: (entry) => one(entry.doc.kalender) },
  { key: 'status', label: 'Status', of: (entry) => one(entry.doc.status) },
  {
    key: 'ort',
    label: 'Ort',
    of: (entry) =>
      entry.doc.art === 'mail' ? [] : one(entry.doc.ort?.split(',')[0]?.trim() || undefined),
  },
]

/** So viele Werte je Schalter gehen an die Seite; sie zeigt davon zuerst nur die häufigsten */
const FACET_MAX = 40

/** Wählbare Kriterien mit Zählern, je nachdem, was unter den Treffern ist */
export function facets(result: Hits, index: SearchIndex): FacetGroup[] {
  const out: FacetGroup[] = []
  for (const def of FACETS) {
    const counts = new Map<string, number>()
    const count = (entry: Entry) => {
      for (const value of def.of(entry)) counts.set(value, (counts.get(value) ?? 0) + 1)
    }
    result.hits.forEach(count)
    const active = result.criteria.get(def.key) ?? []
    // Mehrere Werte desselben Kriteriums gelten wahlweise: Die anderen Werte bleiben wählbar
    if (active.length) (result.near.get(def.key) ?? []).forEach(count)
    const isOn = (value: string) =>
      active.some((each) => (def.key === 'art' ? artOf(each.v) === value : each.v === fold(value)))
    const values = [...counts].map(([v, n]) => ({
      v,
      n,
      on: isOn(v),
      label: def.title ? def.title(v, index) : v,
    }))
    if (!values.length) continue
    values.sort(
      def.isYear
        ? (a, b) => Number(b.v) - Number(a.v)
        : (a, b) => Number(b.on) - Number(a.on) || b.n - a.n,
    )
    const max = def.max ?? FACET_MAX
    out.push({
      key: def.key,
      label: def.label,
      arts: CRITERIA[def.key].arts,
      values: values.slice(0, max),
      more: Math.max(0, values.length - max),
    })
  }
  return out
}

// ---------- Reihenfolge und Gruppen ----------

export type SortKey = 'titel' | 'wer' | 'datum' | 'konto' | 'ordner' | 'size'
export interface Sort {
  key: SortKey
  dir: 1 | -1
}
export type GroupKey =
  '' | 'art' | 'konto' | 'ordner' | 'zeit' | 'person' | 'firma' | 'konversation'

export const GROUPS: [GroupKey, string][] = [
  ['', 'keine'],
  ['art', 'Art'],
  ['konto', 'Konto'],
  ['ordner', 'Ordner'],
  ['zeit', 'Zeitraum'],
  ['person', 'Person'],
  ['firma', 'Firma'],
  ['konversation', 'Konversation'],
]

/** Eine Spalte, mehrere der Reihe nach, oder die eigene Reihenfolge (`null`, leere Liste) */
export type SortSpec = Sort | readonly Sort[] | null

const sortSteps = (sort: SortSpec): readonly Sort[] =>
  sort === null ? [] : 'key' in sort ? [sort] : sort

/** Was in der Filterzeile der Tabelle je Spalte steht */
export type ColumnFilter = Partial<Record<SortKey, string>>

/** Der Text der Spalte, klein und ohne Akzente: Darin sucht die Filterzeile */
const FILTER_TEXT: Record<SortKey, (entry: Entry) => string> = {
  titel: (entry) => entry.fTitel,
  wer: (entry) => fold(entry.doc.wer || entry.doc.vonAdr),
  datum: (entry) =>
    entry.doc.datum ? `${formatDate(entry.doc.datum)} ${formatTime(entry.doc.datum)}` : '',
  konto: (entry) => entry.fKonto || entry.fKalender,
  ordner: (entry) => entry.fOrdner,
  size: (entry) => fold(formatSize(entry.doc.size)),
}

/** Lässt nur die Einträge, bei denen jedes Wort jedes Filters in seiner Spalte vorkommt */
export function filterEntries(list: Entry[], filter: ColumnFilter | undefined): Entry[] {
  const tests: [(entry: Entry) => string, string[]][] = []
  for (const key of Object.keys(filter ?? {}) as SortKey[]) {
    const words = fold(filter?.[key] ?? '')
      .split(/\s+/)
      .filter(Boolean)
    if (words.length) tests.push([FILTER_TEXT[key], words])
  }
  if (!tests.length) return list
  return list.filter((entry) =>
    tests.every(([text, words]) => {
      const value = text(entry)
      return words.every((word) => value.includes(word))
    }),
  )
}

const SORT_FIELD: Record<SortKey, (entry: Entry) => string | number> = {
  titel: (entry) => entry.fTitel,
  wer: (entry) => fold(entry.doc.wer),
  datum: (entry) => entry.doc.datum,
  konto: (entry) => entry.fKonto || entry.fKalender,
  ordner: (entry) => entry.fOrdner,
  size: (entry) => entry.doc.size,
}

/**
 * Mit freiem Text die beste Übereinstimmung zuerst, sonst das zeitlich Nächste:
 * die jüngsten Mails und die Termine um heute herum, nicht die Termine in ferner Zukunft.
 * Ungefähre Treffer stehen immer hinter den wörtlichen.
 */
export function order(result: Hits, sort: SortSpec): Entry[] {
  const list = (result.fallback ? result.fallback.entries : result.hits).slice()
  const { now, scores, approx } = result
  const distance = (entry: Entry) =>
    entry.doc.datum ? Math.abs(entry.doc.datum - now) : Number.MAX_SAFE_INTEGER
  const nearest = (a: Entry, b: Entry) => distance(a) - distance(b)
  const steps = sortSteps(sort)
  if (steps.length) {
    list.sort((a, b) => {
      for (const step of steps) {
        const field = SORT_FIELD[step.key]
        const x = field(a)
        const y = field(b)
        if (x !== y) return (x < y ? -1 : 1) * step.dir
      }
      return nearest(a, b)
    })
  } else if (result.words.length) {
    list.sort(
      (a, b) =>
        (approx[a.i] ?? 0) - (approx[b.i] ?? 0) ||
        (scores[b.i] ?? 0) - (scores[a.i] ?? 0) ||
        nearest(a, b),
    )
  } else list.sort(nearest)
  return list
}

const GROUP_OF: Record<Exclude<GroupKey, ''>, (entry: Entry, index: SearchIndex) => string> = {
  art: (entry) => ART_NAME[entry.doc.art],
  konto: (entry) => entry.doc.konto ?? entry.doc.kalender ?? 'ohne Konto',
  ordner: (entry) => entry.doc.ordner ?? 'ohne Ordner',
  zeit: (entry) =>
    entry.doc.datum
      ? `${MONTHS[new Date(entry.doc.datum).getMonth()] ?? ''} ${entry.jahr}`
      : 'ohne Datum',
  person: (entry) => entry.doc.wer || 'ohne Person',
  firma: (entry) => entry.doc.firma[0] ?? 'ohne Firma',
  // Einzelne Mails bekommen keine eigene Gruppe
  konversation: (entry, index) =>
    entry.doc.faden ? `${index.threads.get(entry.doc.faden) ?? entry.doc.titel}` : '',
}

/**
 * Steht dieses Zeichen in der Liste der zugeklappten Gruppen, sind alle zu, und die übrigen
 * Namen der Liste nennen die Gruppen, die trotzdem offen sind.
 */
export const ALL_CLOSED = '\u0001alle'

/** Ein Klick auf den Kopf einer Gruppe: auf wird zu, zu wird auf */
export const toggleGroup = (closed: readonly string[], name: string): string[] =>
  closed.includes(name) ? closed.filter((each) => each !== name) : [...closed, name]

export type Row =
  | { kind: 'group'; name: string; count: number; isOpen: boolean }
  /** Ab hier stehen die ungefähren Treffer */
  | { kind: 'divider'; count: number }
  | { kind: 'entry'; entry: Entry; isInGroup: boolean }

export function arrange(
  result: Hits,
  index: SearchIndex,
  sort: SortSpec,
  group: GroupKey,
  closed: ReadonlySet<string>,
  filter?: ColumnFilter,
): Row[] {
  const list = filterEntries(order(result, sort), filter)
  if (!group) {
    const rows: Row[] = list.map((entry) => ({ kind: 'entry', entry, isInGroup: false }))
    // In der eigenen Reihenfolge stehen die ungefähren Treffer am Schluss beisammen
    if (!sortSteps(sort).length && result.words.length && !result.fallback) {
      const first = list.findIndex((entry) => result.approx[entry.i] === 1)
      if (first >= 0) rows.splice(first, 0, { kind: 'divider', count: list.length - first })
    }
    return rows
  }
  const groupOf = GROUP_OF[group]
  const groups = new Map<string, Entry[]>()
  const single: string[] = []
  for (const entry of list) {
    const name = groupOf(entry, index) || `\u0000${entry.i}`
    const members = groups.get(name)
    if (members) members.push(entry)
    else groups.set(name, [entry])
  }
  const out: Row[] = []
  for (const [name, members] of groups) {
    const first = members[0]
    // Eine Konversation aus einer einzigen Mail ist keine Gruppe
    if (
      first &&
      (name.startsWith('\u0000') || (group === 'konversation' && members.length === 1))
    ) {
      single.push(name)
      out.push({ kind: 'entry', entry: first, isInGroup: false })
      continue
    }
    const isOpen = closed.has(ALL_CLOSED) ? closed.has(name) : !closed.has(name)
    out.push({ kind: 'group', name, count: members.length, isOpen })
    if (isOpen) for (const entry of members) out.push({ kind: 'entry', entry, isInGroup: true })
  }
  return out
}

// ---------- Begründung und Auszug ----------

/** Wörter, die in diesem Feld hervorgehoben werden: der freie Text und die Werte der Kriterien dazu */
export const needlesFor = (result: Hits, ...keys: CriterionKey[]): Needle[] =>
  result.words.concat(...keys.map((key) => result.criteria.get(key) ?? []))

/** Wörter für den Fliesstext; bei Mails zählt auch «ort:» */
export const textNeedles = (result: Hits, art: Art): Needle[] =>
  needlesFor(result, 'text').concat(art === 'mail' ? (result.criteria.get('ort') ?? []) : [])

const TITLE_FIELD: Record<Art, string> = {
  mail: 'Betreff',
  termin: 'Titel',
  aufgabe: 'Titel',
  kontakt: 'Name',
  anhang: 'Dateiname',
}

const TEXT_FIELD: Record<Art, string> = {
  mail: 'Text',
  termin: 'Beschreibung',
  aufgabe: 'Beschreibung',
  kontakt: 'Angaben',
  anhang: 'Inhalt',
}

export interface Reason {
  /** Feld mit der Fundstelle */
  name: string
  /** Was dort steht, wenn die Zeile es nicht ohnehin zeigt */
  value?: string
  /** Wörter, die darin hervorgehoben werden */
  needles?: Needle[]
  approx?: boolean
}

const MAX_REASON_VALUES = 2

/** In welchen Feldern steht die Fundstelle? Das beantwortet «warum ist dieser Treffer da». */
export function reasons(entry: Entry, result: Hits, fz: boolean): Reason[] {
  const out: Reason[] = []
  if (!result.words.length && !result.criteria.size) return out
  const { doc } = entry
  const art = doc.art
  const check = (
    name: string,
    field: string,
    values: readonly string[],
    ...keys: CriterionKey[]
  ) => {
    const needles = needlesFor(result, ...keys)
    if (!needles.some((needle) => matches(field, needle))) return
    const found = values
      .filter((value) => needles.some((needle) => matches(fold(value), needle)))
      .slice(0, MAX_REASON_VALUES)
    out.push(found.length ? { name, value: found.join(', '), needles } : { name })
  }
  check(TITLE_FIELD[art], entry.fTitel, [], 'betreff')
  if (art !== 'kontakt') {
    const from = doc.vonAdr && doc.wer !== doc.vonAdr ? `${doc.wer} <${doc.vonAdr}>` : doc.wer
    check(art === 'termin' ? 'Organisator' : 'Von', entry.fVon, [from.trim()], 'von')
  }
  check(
    art === 'termin' ? 'Teilnehmer' : art === 'kontakt' ? 'Adresse' : 'An',
    entry.fAn,
    doc.an,
    'an',
  )
  check('Firma', entry.fFirma, doc.firma, 'firma')
  if (art !== 'anhang') {
    const names = (doc.dateien ?? []).map((file) => file.n)
    check('Anhang', entry.fDatei, names, 'anhang')
  }
  if (art !== 'mail') check('Ort', entry.fOrt, [doc.ort ?? ''], 'ort')
  if (entry.hasText) {
    const needles = textNeedles(result, art)
    const name = TEXT_FIELD[art]
    if (needles.some((needle) => entry.fText.includes(needle.v))) out.push({ name })
    else if (fz && needles.some((needle) => !needle.genau && loose(entry.fText, needle.v))) {
      out.push({ name, approx: true })
    }
  }
  return out
}

const SNIPPET = 160
const LEAD = 40

/** Ausschnitt des Fliesstexts um die erste Fundstelle, sonst der Anfang */
export function snippet(original: string, needles: Needle[], fz: boolean): Piece[] {
  const flat = original.replace(/\s+/g, ' ').trim()
  if (!flat) return []
  const folded = fold(flat)
  let first = -1
  for (const needle of needles) {
    const at = needle.v ? folded.indexOf(needle.v) : -1
    if (at >= 0 && (first < 0 || at < first)) first = at
  }
  if (first < 0 && fz) {
    for (const needle of needles) {
      const found = needle.genau ? null : loose(folded, needle.v)
      if (found?.[0] !== undefined && (first < 0 || found[0] < first)) first = found[0]
    }
  }
  const start = first > LEAD ? first - LEAD : 0
  const cut = flat.slice(start, start + SNIPPET)
  const parts = pieces(cut, first < 0 ? [] : needles, fz)
  if (start > 0) parts.unshift({ text: '… ', hit: false })
  if (start + SNIPPET < flat.length) parts.push({ text: ' …', hit: false })
  return parts
}
