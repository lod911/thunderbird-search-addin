// Eine Suchsitzung je verbundener Seite: Sie merkt sich das letzte Ergebnis, damit die Seite
// Zeilen nachladen kann und das Weitertippen nur noch unter den Kandidaten sucht.
import {
  arrange,
  type Entry,
  facets,
  filterEntries,
  type Hits,
  type Row,
  reasons,
  snippet,
  textNeedles,
} from '../core/engine'
import { suggest } from '../core/suggest'
import type { Art } from '../core/types'
import type { Calls, Detail, RowData, SearchParams, SearchResult } from '../shared/protocol'
import type { Indexer } from './indexer'
import type { Store } from './store'

const TEXT_CACHE = 400
/** So viele passende Mails ohne Text werden vorgezogen */
const URGENT = 150

export class Session {
  private hits: Hits | null = null
  private rows: Row[] = []
  private params: SearchParams | null = null

  constructor(
    private readonly indexer: Indexer,
    private readonly store: Store,
    private readonly cache: Map<string, string>,
  ) {}

  async search(params: SearchParams): Promise<SearchResult> {
    const { index } = this.indexer
    const hits = index.search(params.query, { fz: params.fz, now: Date.now() }, this.hits)
    this.hits = hits
    this.params = params
    this.rows = arrange(
      hits,
      index,
      params.sort,
      params.group,
      new Set(params.closed),
      params.filter,
    )
    const shown = hits.fallback ? hits.fallback.entries : hits.hits
    const left = filterEntries(shown, params.filter)
    const counts: Partial<Record<Art, number>> = {}
    for (const entry of shown) counts[entry.doc.art] = (counts[entry.doc.art] ?? 0) + 1

    // Mails ohne Text können noch passen: Sie werden zuerst geholt
    let withoutText = 0
    if (hits.words.length) {
      const waiting: Entry[] = []
      for (const entry of hits.near.get('text') ?? []) {
        if (!entry.hasText) waiting.push(entry)
      }
      withoutText = waiting.length
      if (waiting.length) {
        waiting.sort((a, b) => a.doc.datum - b.doc.datum)
        this.indexer.prioritize(waiting.slice(-URGENT).map((entry) => entry.doc.key))
      }
    }
    return {
      query: params.query,
      total: shown.length,
      ...(left === shown ? {} : { filtered: left.length }),
      counts,
      rowCount: this.rows.length,
      rows: await this.window(0, params.count),
      facets: facets(hits, index),
      words: hits.words,
      criteria: [...hits.criteria].map(([key, values]) => [
        key,
        values.map(({ v, genau }) => ({ v, genau })),
      ]),
      invalid: hits.invalid,
      dropped: [...hits.dropped].map(([key, arts]) => [key, [...arts]]),
      almost: [...hits.almost],
      fallback: hits.fallback?.key ?? null,
      withoutText,
      ms: hits.ms,
    }
  }

  window(from: number, count: number): Promise<RowData[]> {
    return this.describe(this.rows.slice(from, from + count))
  }

  private async describe(rows: readonly Row[]): Promise<RowData[]> {
    const hits = this.hits
    const fz = this.params?.fz ?? false
    if (!hits) return []
    const wanted = rows.flatMap((row) =>
      row.kind === 'entry' && row.entry.hasText && isStored(row.entry) ? [row.entry.doc.key] : [],
    )
    const texts = await this.texts(wanted)
    return rows.map((row): RowData => {
      if (row.kind !== 'entry') return row
      const { entry } = row
      const text = isStored(entry) ? (texts.get(entry.doc.key) ?? '') : (entry.doc.text ?? '')
      return {
        kind: 'entry',
        doc: entry.doc,
        reasons: reasons(entry, hits, fz),
        snippet: snippet(text, textNeedles(hits, entry.doc.art), fz),
        isApprox: hits.approx[entry.i] === 1,
        isInGroup: row.isInGroup,
      }
    })
  }

  /** Fliesstext im Original, aus dem Zwischenspeicher oder von der Platte */
  private async texts(keys: readonly string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>()
    const missing = keys.filter((key) => {
      const cached = this.cache.get(key)
      if (cached !== undefined) out.set(key, cached)
      return cached === undefined
    })
    if (missing.length) {
      await this.indexer.flush()
      const texts = await this.store.texts(missing)
      missing.forEach((key, i) => {
        const text = texts[i] ?? ''
        out.set(key, text)
        this.cache.set(key, text)
      })
      // Das Älteste fällt heraus
      for (const key of this.cache.keys()) {
        if (this.cache.size <= TEXT_CACHE) break
        this.cache.delete(key)
      }
    }
    return out
  }

  async detail(key: string): Promise<Detail | null> {
    const { index } = this.indexer
    const entry = index.get(key)
    if (!entry) return null
    const { doc } = entry
    let isFetching = false
    let text = doc.text ?? ''
    if (isStored(entry)) {
      if (doc.textDa) {
        this.cache.delete(key)
        text = (await this.texts([key])).get(key) ?? ''
      } else {
        isFetching = true
        void this.indexer.fetchNow(key)
      }
    }
    let threadCount = 0
    if (doc.faden) {
      for (const other of index.entries) {
        if (other.live && other.doc.faden === doc.faden && other.doc.art === 'mail')
          threadCount += 1
      }
    }
    return { doc, text, isFetching, threadCount }
  }

  suggest(input: Calls['suggest'][0]): Calls['suggest'][1] {
    return suggest(
      input.query,
      input.caret,
      this.indexer.index.vocab(),
      input.recent,
      input.all === true,
    )
  }
}

/** Mails und Anhänge: Ihr Text liegt getrennt auf der Platte */
const isStored = (entry: Entry): boolean => entry.doc.art === 'mail' || entry.doc.art === 'anhang'
