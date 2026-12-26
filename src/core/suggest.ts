// Vorschlagsmenü unter dem Suchfeld: Kriterien, ihre möglichen Werte und die letzten Suchen.
import type { Vocabulary } from './engine'
import { fold, rank } from './fuzzy'
import {
  CRITERIA,
  CRITERION_KEYS,
  type CriterionKey,
  criterionText,
  NOT_WORD,
  parse,
} from './query'
import { ART_NAME, type Art } from './types'

export interface Suggestion {
  /** Überschrift der Gruppe im Menü */
  group: string
  /** Was eingesetzt würde, zum Anzeigen */
  text: string
  hint: string
  /** Ersetzt die Eingabe von `start` bis `end` durch `insert` … */
  start: number
  end: number
  insert: string
  /** … oder die ganze Eingabe (zuletzt gesucht) */
  whole?: string
}

const MAX_VALUES = 8
const MAX_RECENT = 5

const year = new Date().getFullYear()

/** Beispiele mit Jahr: Sie gelten auch für «vor:», «nach:» und «seit:» */
const SPAN_EXAMPLES: [string, string][] = [
  ['heute', ''],
  ['gestern', ''],
  ['diese woche', 'Montag bis Sonntag'],
  ['letzte woche', 'die Woche davor'],
  ['letzte 7 tage', 'bis heute'],
  ['dieser monat', ''],
  ['letzter monat', ''],
  ['dieses jahr', ''],
  ['letztes jahr', ''],
  [String(year), 'ein Jahr'],
  [`märz ${year}`, 'ein Monat'],
  [`31.12.${year}`, 'ein Tag'],
]
const DATE_EXAMPLES: [string, string][] = [
  ...SPAN_EXAMPLES,
  [`1.3.${year} bis 15.3.${year}`, 'von … bis'],
  ['31.12.', 'ein Tag in jedem Jahr'],
  ['märz', 'ein Monat in jedem Jahr'],
]

const arts = (key: CriterionKey): string =>
  CRITERIA[key].arts.map((art: Art) => ART_NAME[art]).join(', ')

const best = <T>(items: readonly T[], typed: string, text: (item: T) => string): T[] => {
  if (!typed) return items.slice(0, MAX_VALUES)
  return items
    .map((item) => ({ item, score: rank(fold(text(item)), typed) }))
    .filter((each) => each.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_VALUES)
    .map((each) => each.item)
}

/** Mögliche Werte eines Kriteriums, passend zum schon Getippten */
function valuesOf(key: CriterionKey, typed: string, vocab: Vocabulary): [string, string][] {
  const plain = (items: readonly string[]): [string, string][] =>
    best(items, typed, (item) => item).map((item) => [item, ''])
  const fixed = CRITERIA[key].values
  if (key === 'art') return plain(fixed ?? []).map(([value]) => [value, ART_NAME[value as Art]])
  if (fixed) return plain(fixed)
  switch (key) {
    case 'konto':
      return plain(vocab.konten)
    case 'ordner':
      return plain(vocab.ordner)
    case 'kennzeichen':
      return plain(vocab.tags)
    case 'kalender':
      return plain(vocab.kalender)
    case 'ort':
      return plain(vocab.orte)
    case 'firma':
      return plain(vocab.firmen)
    case 'von':
    case 'an':
      return best(vocab.personen, typed, (person) => `${person.name} ${person.adr}`).map(
        (person) => [person.adr, [person.name, person.firma].filter(Boolean).join(' · ')],
      )
    case 'typ':
      return plain(vocab.typen)
    case 'datum':
      return DATE_EXAMPLES.filter(([value]) => !typed || fold(value).startsWith(typed))
    case 'vor':
    case 'nach':
    case 'seit':
      return SPAN_EXAMPLES.filter(([value]) => !typed || fold(value).startsWith(typed))
    default:
      return []
  }
}

/** «nicht» vor einem Kriterium oder Wort nimmt dessen Treffer weg */
const NOT = {
  group: 'Verknüpfen',
  text: NOT_WORD,
  hint: 'schliesst aus, was danach steht: nicht von:mira · nicht rechnung (englisch: not)',
  insert: `${NOT_WORD} `,
}

/**
 * @param all Auf Verlangen (Strg+Leertaste): alle Kriterien und «Enger suchen» zu den Wörtern der
 *   Eingabe, auch wenn gerade nichts getippt wird
 */
export function suggest(
  query: string,
  caret: number,
  vocab: Vocabulary,
  recent: readonly string[],
  all = false,
): Suggestion[] {
  const out: Suggestion[] = []
  /** Firmen und Personen, die zu einem Wort passen: Das Wort wird zum Kriterium */
  const narrowBy = (word: { value: string; start: number; end: number }) => {
    const typed = fold(word.value)
    if (typed.length < 3) return
    const narrow = (text: string, hint: string) => {
      if (out.some((each) => each.text === text)) return
      out.push({
        group: 'Enger suchen',
        text,
        hint,
        start: word.start,
        end: word.end,
        insert: `${text} `,
      })
    }
    for (const firm of vocab.firmen) {
      if (out.length >= MAX_VALUES) break
      if (rank(fold(firm), typed) >= 4) narrow(criterionText('firma', firm), 'nur diese Firma')
    }
    for (const person of vocab.personen) {
      if (out.length >= MAX_VALUES) break
      if (rank(fold(`${person.name} ${person.adr}`), typed) >= 5) {
        narrow(
          criterionText('von', person.adr),
          [person.name, person.firma].filter(Boolean).join(' · '),
        )
      }
    }
  }
  if (!query.trim()) {
    for (const whole of recent.slice(0, MAX_RECENT)) {
      out.push({
        group: 'Zuletzt gesucht',
        text: whole,
        hint: '',
        start: 0,
        end: 0,
        insert: '',
        whole,
      })
    }
    out.push({ ...NOT, start: 0, end: 0 })
    for (const key of CRITERION_KEYS) {
      if (key === 'konversation') continue
      const hint = `${CRITERIA[key].hint} · ${arts(key)}`
      out.push({ group: 'Kriterien', text: `${key}:`, hint, start: 0, end: 0, insert: `${key}:` })
    }
    return out
  }
  const tokens = parse(query)
  const token = tokens.find((each) => caret >= each.start && caret <= each.end)
  if (token && token.kind !== 'wort') {
    const typed = fold(token.value)
    const values = valuesOf(token.key, typed, vocab)
    // Steht der Wert schon vollständig da, gibt es nichts mehr vorzuschlagen
    const isComplete = values.some(([value]) => fold(value) === typed)
    for (const [value, hint] of isComplete ? [] : values) {
      const text = criterionText(token.key, value)
      out.push({
        group: `${CRITERIA[token.key].label}: mögliche Werte`,
        text,
        hint,
        start: token.at,
        end: token.end,
        insert: `${text} `,
      })
    }
    if (out.length || !all) return out
  }
  if (all) {
    for (const word of tokens) {
      if (word.kind === 'wort' && !word.genau && !word.nicht)
        narrowBy({ value: word.value, start: word.at, end: word.end })
    }
    // Das Kriterium kommt an die Stelle des Cursors, mit Abstand zum Wort davor
    const lead = caret > 0 && !/\s/.test(query.charAt(caret - 1)) ? ' ' : ''
    out.push({ ...NOT, start: caret, end: caret, insert: `${lead}${NOT.insert}` })
    for (const key of CRITERION_KEYS) {
      if (key === 'konversation') continue
      out.push({
        group: 'Kriterien',
        text: `${key}:`,
        hint: `${CRITERIA[key].hint} · ${arts(key)}`,
        start: caret,
        end: caret,
        insert: `${lead}${key}:`,
      })
    }
    return out
  }
  if (token?.kind !== 'wort') return out
  if (token.genau || caret !== token.end) return out
  const typed = fold(token.value)
  for (const key of CRITERION_KEYS) {
    if (key === 'konversation') continue
    const names = [fold(key), ...CRITERIA[key].aliases]
    if (!names.some((name) => name.startsWith(typed))) continue
    out.push({
      group: 'Kriterien',
      text: `${key}:`,
      hint: `${CRITERIA[key].hint} · ${arts(key)}`,
      start: token.at,
      end: token.end,
      insert: `${key}:`,
    })
  }
  if (!token.nicht) {
    if (['nicht', 'not'].some((name) => name.startsWith(typed)))
      out.push({ ...NOT, start: token.at, end: token.end })
    narrowBy({ value: token.value, start: token.at, end: token.end })
  }
  return out
}

/** Die Eingabe nach Übernahme eines Vorschlags und die neue Stelle des Cursors */
export function applySuggestion(
  query: string,
  suggestion: Suggestion,
): { query: string; caret: number } {
  if (suggestion.whole !== undefined) {
    return { query: suggestion.whole, caret: suggestion.whole.length }
  }
  const rest = query.slice(suggestion.end).trimStart()
  // Nach «von:» wird weitergetippt: Was dahinter steht, bleibt ein eigenes Stück
  const gap = rest && suggestion.insert.endsWith(':') ? ' ' : ''
  const next = query.slice(0, suggestion.start) + suggestion.insert + gap + rest
  return { query: next, caret: suggestion.start + suggestion.insert.length }
}
