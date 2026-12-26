// Was die Suchseite sich merkt (Ansicht, zuletzt Gesuchtes) und womit sich ein Treffer
// weiter eingrenzen lässt.
import { parseAddress } from '../core/convert'
import { extensionOf, type GroupKey } from '../core/engine'
import { type CriterionKey, criterionText, MONTHS, parse, sameValue, valuesOf } from '../core/query'
import { type ColumnId, cleanOrder, DEFAULT_ORDER } from '../core/table'
import type { Doc } from '../core/types'
import { formatDate } from '../ui/parts'

export type ColumnKey = 'wer' | 'datum' | 'konto' | 'ordner' | 'size'

export const COLUMNS: { key: ColumnKey; label: string; title: string }[] = [
  { key: 'wer', label: 'Von / Wer', title: 'Absender, Organisator oder Firma' },
  {
    key: 'datum',
    label: 'Datum',
    title: 'Datum der Mail, Beginn des Termins, Fälligkeit der Aufgabe',
  },
  { key: 'konto', label: 'Konto', title: 'Mail-Konto oder Kalender' },
  { key: 'ordner', label: 'Ordner', title: 'Ordner oder Adressbuch' },
  { key: 'size', label: 'Grösse', title: 'Grösse der Mail oder des Anhangs' },
]

const TITLE_COLUMN = {
  key: 'titel',
  label: 'Betreff / Titel',
  title: 'Betreff, Titel, Name oder Dateiname',
} as const

/** Überschrift und Erklärung einer Spalte, auch des Betreffs */
export const columnInfo = (id: ColumnId): { key: ColumnId; label: string; title: string } =>
  COLUMNS.find((column) => column.key === id) ?? TITLE_COLUMN

export interface Prefs {
  /** Auch im Fliesstext unscharf suchen (Standard aus, merkt sich) */
  fz: boolean
  /** Zweite Zeile mit Fundstelle und Auszug */
  details: boolean
  group: GroupKey
  columns: Record<ColumnKey, boolean>
  widths: Record<ColumnKey, number>
  /** Alle Spalten von links nach rechts, auch die ausgeblendeten */
  order: readonly ColumnId[]
  /** Zeile unter dem Kopf, die je Spalte filtert */
  filterRow: boolean
  preview: number
  facets: number
  closedFacets: string[]
}

export const DEFAULT_PREFS: Prefs = {
  fz: false,
  details: true,
  group: '',
  columns: { wer: true, datum: true, konto: true, ordner: true, size: false },
  widths: { wer: 160, datum: 128, konto: 120, ordner: 130, size: 70 },
  order: DEFAULT_ORDER,
  filterRow: true,
  preview: 420,
  facets: 220,
  closedFacets: [],
}

const PREFS_KEY = 'linus-suche-ansicht'
const RECENT_KEY = 'linus-suche-zuletzt'
const MAX_RECENT = 30

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

export function loadPrefs(): Prefs {
  const stored = read<Partial<Prefs>>(PREFS_KEY, {})
  return {
    ...DEFAULT_PREFS,
    ...stored,
    columns: { ...DEFAULT_PREFS.columns, ...stored.columns },
    widths: { ...DEFAULT_PREFS.widths, ...stored.widths },
    order: cleanOrder(stored.order),
  }
}

export const savePrefs = (prefs: Prefs): void =>
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))

export const loadRecent = (): string[] => read<string[]>(RECENT_KEY, [])

/** Merkt sich eine Suche zuoberst; jede steht nur einmal da */
export function remember(query: string): string[] {
  const clean = query.trim()
  const old = loadRecent()
  if (!clean) return old
  const next = [clean, ...old.filter((each) => each !== clean)].slice(0, MAX_RECENT)
  localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  return next
}

export const clearRecent = (): void => localStorage.removeItem(RECENT_KEY)

export interface Refinement {
  /** Wie der Schalter heisst, etwa «Von» */
  group: string
  /** Was eingesetzt wird, etwa «von:anna@firma.ch» */
  piece: string
  key: CriterionKey
  value: string
}

const MAX_PEOPLE = 4

/** Alles, womit sich von diesem Treffer aus weiter eingrenzen lässt */
export function refinements(doc: Doc): Refinement[] {
  const out: Refinement[] = []
  const add = (group: string, key: CriterionKey, value: string | undefined) => {
    if (!value) return
    const piece = criterionText(key, value)
    if (!out.some((each) => each.piece === piece)) out.push({ group, piece, key, value })
  }
  if (doc.art !== 'kontakt') add(doc.art === 'termin' ? 'Organisator' : 'Von', 'von', doc.vonAdr)
  const toLabel = doc.art === 'termin' ? 'Teilnehmer' : doc.art === 'kontakt' ? 'Adresse' : 'An'
  for (const each of doc.an.slice(0, MAX_PEOPLE)) add(toLabel, 'an', parseAddress(each).adr)
  for (const firm of doc.firma) add('Firma', 'firma', firm)
  if (doc.faden) add('Konversation', 'konversation', doc.faden)
  add('Konto', 'konto', doc.konto)
  add(doc.art === 'kontakt' ? 'Adressbuch' : 'Ordner', 'ordner', doc.ordner)
  add('Kalender', 'kalender', doc.kalender)
  add('Ort', 'ort', doc.ort?.split(',')[0]?.trim())
  for (const tag of doc.tags) add('Kennzeichen', 'kennzeichen', tag)
  if (doc.datum) {
    const date = new Date(doc.datum)
    add('Tag', 'datum', formatDate(doc.datum))
    add('Monat', 'datum', `${(MONTHS[date.getMonth()] ?? '').toLowerCase()} ${date.getFullYear()}`)
    add('Jahr', 'datum', String(date.getFullYear()))
  }
  const files = doc.art === 'anhang' ? [doc.titel] : (doc.dateien ?? []).map((file) => file.n)
  for (const file of files) add('Dateityp', 'typ', extensionOf(file))
  if (doc.status) add('Status', 'status', doc.status)
  add('Art', 'art', doc.art)
  return out
}

/** Steht dieses Kriterium schon in der Eingabe? */
export const hasCriterion = (query: string, key: CriterionKey, value: string): boolean =>
  parse(query).some(
    (token) =>
      token.kind === 'krit' &&
      token.key === key &&
      valuesOf(token).some((each) => sameValue(key, each, value)),
  )
