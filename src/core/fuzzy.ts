// Unscharfe Suche mit Rangstufen, nach dem Muster von kvtl und Linus-Kalender (src/core/search/fuzzy.ts
// dort): gleich, Anfang, Wortanfang, enthalten, Zeichen der Reihe nach. Akzente, Umlaute und
// Gross/Klein zählen nicht.

const FOLDED = new Map<string, string>()

const foldChar = (char: string): string => {
  let folded = FOLDED.get(char)
  if (folded === undefined) {
    const base = char.normalize('NFD').replace(/\p{M}/gu, '')
    // Nur übernehmen, was gleich lang bleibt: Fundstellen gelten dann auch im Original
    folded = base.length === char.length ? base : char
    FOLDED.set(char, folded)
  }
  return folded
}

/**
 * Klein und ohne Akzente: «Übersicht» wird «ubersicht». Das Ergebnis ist immer gleich lang wie
 * die Eingabe, damit eine Fundstelle im gefalteten Text an derselben Stelle im Original liegt.
 */
export function fold(text: string): string {
  const lower = text.toLowerCase()
  // «İ» wird beim Kleinschreiben länger; dann Zeichen für Zeichen
  const base =
    lower.length === text.length
      ? lower
      : Array.from(text, (char) => {
          const one = char.toLowerCase()
          return one.length === char.length ? one : char
        }).join('')
  // biome-ignore lint/suspicious/noControlCharactersInRegex: gemeint ist alles ausserhalb von ASCII
  return base.replace(/[^\x00-\x7f]/g, foldChar)
}

export const RANK = {
  equal: 7,
  startsWith: 6,
  wordStartsWith: 5,
  contains: 4,
  /** Die Zeichen kommen der Reihe nach vor, eng beieinander */
  loose: 1,
  none: 0,
} as const

const LINE = 10
const isBreak = (code: number): boolean =>
  code <= 47 || (code >= 58 && code <= 64) || code === 95 || code === 171 || code === 187

/**
 * Ein loser Treffer darf höchstens so viele Zeichen überspringen: sonst ist er Zufall. Die Zahl
 * ist fest, damit gilt: Passt ein Wort nicht, passt auch keine Verlängerung davon. Darauf baut
 * das schnelle Weitertippen (siehe `SearchIndex.search`).
 */
const MAX_SKIPPED = 3
const MIN_LOOSE = 3

/**
 * Stellen der Zeichen von `query` in `field`, der Reihe nach und eng beieinander; null ohne
 * Treffer. Ein Zeilenende trennt Felder und wird nie übersprungen.
 */
export function loose(field: string, query: string): number[] | null {
  if (query.length < MIN_LOOSE) return null
  const first = query.charAt(0)
  const max = query.length + MAX_SKIPPED
  for (let start = field.indexOf(first); start >= 0; start = field.indexOf(first, start + 1)) {
    const found = [start]
    const end = Math.min(field.length, start + max)
    for (let at = start + 1; at < end && found.length < query.length; at += 1) {
      const code = field.charCodeAt(at)
      if (code === LINE) break
      if (code === query.charCodeAt(found.length)) found.push(at)
    }
    if (found.length === query.length) return found
  }
  return null
}

/**
 * Rang von `query` in `field`. Beide sind gefaltet. `field` darf mehrere Felder enthalten,
 * getrennt durch Zeilenenden.
 */
export function rank(field: string, query: string): number {
  let at = field.indexOf(query)
  if (at < 0) return loose(field, query) ? RANK.loose : RANK.none
  const end = at + query.length
  const isStart = at === 0 || field.charCodeAt(at - 1) === LINE
  const isEnd = end === field.length || field.charCodeAt(end) === LINE
  if (isStart && isEnd) return RANK.equal
  if (isStart) return RANK.startsWith
  for (; at >= 0; at = field.indexOf(query, at + 1)) {
    if (at === 0 || isBreak(field.charCodeAt(at - 1))) return RANK.wordStartsWith
  }
  return RANK.contains
}

export interface Needle {
  /** Gefaltet */
  v: string
  /** In Anführungszeichen: nur wörtlich, nicht unscharf */
  genau: boolean
}

export const matches = (field: string, needle: Needle): boolean =>
  needle.genau ? field.includes(needle.v) : rank(field, needle.v) > 0

/** Steht `query` in `text` am Anfang eines Wortes? */
export function isWordStart(text: string, at: number): boolean {
  return at === 0 || isBreak(text.charCodeAt(at - 1))
}

/**
 * Bereiche [von, bis) aller Fundstellen in `folded`. Findet ein Wort nichts Wörtliches und ist
 * `withLoose` gesetzt, zählen die einzelnen Zeichen des losen Treffers.
 */
export function ranges(folded: string, needles: Needle[], withLoose: boolean): [number, number][] {
  const marks = new Uint8Array(folded.length)
  for (const needle of needles) {
    if (!needle.v) continue
    let hasExact = false
    for (
      let at = folded.indexOf(needle.v);
      at >= 0;
      at = folded.indexOf(needle.v, at + needle.v.length)
    ) {
      marks.fill(1, at, at + needle.v.length)
      hasExact = true
    }
    if (!hasExact && withLoose && !needle.genau) {
      for (const at of loose(folded, needle.v) ?? []) marks[at] = 1
    }
  }
  const out: [number, number][] = []
  let start = -1
  for (let at = 0; at <= folded.length; at += 1) {
    const on = at < folded.length && marks[at] === 1
    if (on && start < 0) start = at
    if (!on && start >= 0) {
      out.push([start, at])
      start = -1
    }
  }
  return out
}

/** Text in Stücke: `hit` für Fundstellen. Zum Anzeigen blau und fett. */
export interface Piece {
  text: string
  hit: boolean
}

export function pieces(original: string, needles: Needle[], withLoose = true): Piece[] {
  if (!original) return []
  const found = needles.length ? ranges(fold(original), needles, withLoose) : []
  if (!found.length) return [{ text: original, hit: false }]
  const out: Piece[] = []
  let at = 0
  for (const [start, end] of found) {
    if (start > at) out.push({ text: original.slice(at, start), hit: false })
    out.push({ text: original.slice(start, end), hit: true })
    at = end
  }
  if (at < original.length) out.push({ text: original.slice(at), hit: false })
  return out
}
