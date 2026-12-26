// Das Schnellfeld («Direkt Suche»): eine Eingabe, die Schalter dazu und die besten Treffer. Mit dem
// ersten Buchstaben beginnt die Suche, zuerst im Bereich, in dem der User steht. Enter zeigt den
// Treffer an seinem Ort (gewählt, nicht geöffnet), Strg+Enter zeigt alles im Such-Tab. Kriterien
// wie «von:» und «nicht» gelten hier wie im Such-Tab.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Needle } from '../core/fuzzy'
import { quickQuery, quickScope, quickTitle } from '../core/quick-scope'
import { applySuggestion, type Suggestion } from '../core/suggest'
import { Chips } from '../search/Narrow'
import type { ActionName, RowData, SearchResult } from '../shared/protocol'
import type { Client } from '../ui/client'
import { applyColors } from '../ui/colors'
import { ArtIcon, formatCount, formatDate, Icon, Kbd, Marked, Pieces } from '../ui/parts'

/** So viele Treffer stehen auf einer Seite; Bild ab und Bild auf blättern */
const COUNT = 8
/** So viele Vorschläge stehen beim Tippen da; Strg+Leertaste zeigt alle */
const OFFERS = 6

type EntryRow = Extract<RowData, { kind: 'entry' }>

export function Quick({ client }: { client: Client }) {
  const [scope, setScope] = useState(() => quickScope(new URLSearchParams(location.search)))
  const [text, setText] = useState('')
  const [page, setPage] = useState(0)
  /** Das Gezeigte: Ergebnis und Seite gehören zusammen, damit beim Blättern nichts flackert */
  const [view, setView] = useState<{ result: SearchResult; page: number } | null>(null)
  const [active, setActive] = useState(0)
  const [note, setNote] = useState('')
  const [offers, setOffers] = useState<{ items: Suggestion[]; all: boolean }>({
    items: [],
    all: false,
  })
  const input = useRef<HTMLInputElement>(null)
  const seq = useRef(0)
  const asked = useRef(0)
  const caret = useRef<number | null>(null)
  const query = quickQuery(scope, text)

  useEffect(() => {
    input.current?.focus()
    void client.call('settings', null).then(applyColors)
    // Ein Klick neben das Fenster schliesst es, wie bei jedem Suchfeld dieser Art
    const onBlur = () => setTimeout(() => !document.hasFocus() && window.close(), 150)
    window.addEventListener('blur', onBlur)
    return () => window.removeEventListener('blur', onBlur)
  }, [client])

  useEffect(() => {
    document.title = quickTitle(scope)
  }, [scope])

  useEffect(() => {
    seq.current += 1
    const mine = seq.current
    if (!query.trim()) {
      setView(null)
      return
    }
    const fz = localStorage.getItem('linus-suche-ansicht')?.includes('"fz":true') ?? false
    const count = (page + 1) * COUNT + 1
    void client
      .call('search', { query, fz, sort: [], group: '', closed: [], count })
      .then((result) => {
        if (mine !== seq.current) return
        setView({ result, page })
        setActive(0)
      })
  }, [client, query, page])

  // Nach dem Einsetzen eines Vorschlags steht der Cursor hinter dem Eingesetzten
  useEffect(() => {
    if (caret.current === null) return
    input.current?.setSelectionRange(caret.current, caret.current)
    caret.current = null
  }, [text])

  const result = view?.result ?? null
  const first = (view?.page ?? 0) * COUNT
  const entries = (result?.rows ?? [])
    .filter((row): row is EntryRow => row.kind === 'entry')
    .slice(first, first + COUNT)
  const needles: Needle[] = result
    ? result.words.concat(...result.criteria.map(([, list]) => list))
    : []

  /** @param all Auf Verlangen (Strg+Leertaste): alle Kriterien */
  const ask = (value: string, at: number, all = false) => {
    asked.current += 1
    const mine = asked.current
    if (!value.trim() && !all) {
      setOffers({ items: [], all: false })
      return
    }
    void client.call('suggest', { query: value, caret: at, recent: [], all }).then((items) => {
      if (mine === asked.current) setOffers({ items, all })
    })
  }
  const change = (next: string) => {
    setText(next)
    setPage(0)
  }
  const take = (item: Suggestion) => {
    const next = applySuggestion(text, item)
    caret.current = next.caret
    change(next.query)
    input.current?.focus()
    // Nach «von:» folgen gleich die möglichen Werte
    if (item.insert.endsWith(':')) ask(next.query, next.caret)
    else ask('', 0)
  }

  const showAll = () => {
    void client.call('openTab', { query, isNew: false }).then(() => window.close())
  }
  /** `locate`: am Ort wählen, ohne zu öffnen; `open`: öffnen wie mit Doppelklick */
  const go = (row: EntryRow | undefined, action: ActionName) => {
    if (!row) return
    void client.call('act', { action, key: row.doc.key }).then(
      () => window.close(),
      (error: unknown) => setNote(error instanceof Error ? error.message : String(error)),
    )
  }
  const dropScope = () => {
    setScope(null)
    setPage(0)
    input.current?.focus()
  }
  const turn = (step: 1 | -1) => {
    if (!view) return
    const next = view.page + step
    if (next < 0 || next * COUNT >= view.result.total) return
    setPage(next)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const isCtrl = event.ctrlKey || event.metaKey
    if (event.key === 'Escape') window.close()
    else if (event.key === ' ' && isCtrl && !event.shiftKey && !event.altKey) {
      const field = input.current
      ask(field?.value ?? text, field?.selectionStart ?? text.length, true)
    } else if (event.key === 'Tab' && !event.shiftKey && offers.items[0]) take(offers.items[0])
    else if (event.key === 'ArrowDown') setActive((old) => Math.min(entries.length, old + 1))
    else if (event.key === 'ArrowUp') setActive((old) => Math.max(0, old - 1))
    else if (event.key === 'PageDown') turn(1)
    else if (event.key === 'PageUp') turn(-1)
    else if (event.key === 'Backspace' && text === '' && scope) dropScope()
    else if (event.key === 'Enter') {
      if (isCtrl || active >= entries.length) showAll()
      else go(entries[active], event.shiftKey ? 'open' : 'locate')
    } else return
    event.preventDefault()
  }

  const shownOffers = offers.all ? offers.items : offers.items.slice(0, OFFERS)
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Die Tasten gelten für das ganze kleine Fenster
    <div class="quick" onKeyDown={onKeyDown}>
      <div class="field">
        <Icon name="search" />
        {scope ? (
          <span class="scope">
            in {scope.label}
            <button
              type="button"
              class="flat"
              title="Überall suchen (Rücktaste)"
              aria-label={`Nicht nur in ${scope.label} suchen`}
              onClick={dropScope}
            >
              <Icon name="close" />
            </button>
          </span>
        ) : null}
        <input
          ref={input}
          type="text"
          value={text}
          placeholder={scope ? `Direkt Suche in ${scope.label} …` : 'Direkt Suche überall …'}
          spellcheck={false}
          autocomplete="off"
          aria-label={quickTitle(scope)}
          onInput={(event) => {
            const field = event.currentTarget
            change(field.value)
            ask(field.value, field.selectionStart ?? field.value.length)
          }}
        />
      </div>
      {shownOffers.length ? (
        <div class={`offers${offers.all ? ' all' : ''}`}>
          {shownOffers.map((item, i) => (
            <button
              type="button"
              class="flat"
              key={`${item.group}${item.text}`}
              title={`${item.hint}${i === 0 ? '\nTab übernimmt diesen Vorschlag' : ''}`}
              onMouseDown={(event) => {
                event.preventDefault()
                take(item)
              }}
            >
              <b>{item.text}</b>
              {i === 0 ? <Kbd>Tab</Kbd> : null}
            </button>
          ))}
        </div>
      ) : null}
      <Chips query={text} result={null} onQuery={change} />
      {result ? (
        <div class="found" role="listbox" aria-label="Beste Treffer">
          {entries.length ? (
            <div class="cap">
              {first
                ? `Treffer ${formatCount(first + 1)} bis ${formatCount(first + entries.length)} von ${formatCount(result.total)}`
                : 'Beste Treffer'}
            </div>
          ) : (
            <p class="dim">Nichts gefunden.</p>
          )}
          {entries.map((row, i) => (
            <div
              class={`it${i === active ? ' on' : ''}`}
              key={row.doc.key}
              role="option"
              tabIndex={-1}
              aria-selected={i === active}
              onMouseMove={() => setActive(i)}
              onClick={(event) => go(row, event.shiftKey ? 'open' : 'locate')}
              onKeyDown={() => {}}
            >
              <ArtIcon doc={row.doc} />
              <div class="text">
                <div class="cut">
                  <Marked text={row.doc.titel || '(ohne Betreff)'} needles={needles} />
                </div>
                <div class="cut dim">
                  {row.reasons.length
                    ? `Fund in: ${row.reasons.map((reason) => reason.name).join(', ')} · `
                    : ''}
                  {[row.doc.konto ?? row.doc.kalender, row.doc.ordner].filter(Boolean).join(' › ')}
                  {row.snippet.length && row.reasons.some((reason) => !reason.value) ? ' · ' : ''}
                  {row.reasons.length ? <Pieces parts={row.snippet} /> : null}
                </div>
              </div>
              <span class="cut who">{row.doc.wer}</span>
              <span class="dim">{formatDate(row.doc.datum)}</span>
            </div>
          ))}
          {result.total > 0 ? (
            <button
              type="button"
              class={`all flat${active >= entries.length ? ' on' : ''}`}
              onMouseMove={() => setActive(entries.length)}
              onClick={showAll}
            >
              <Icon name="right" />
              <b>
                {result.total === 1
                  ? 'Den einen Treffer'
                  : `Alle ${formatCount(result.total)} Treffer`}{' '}
                im Such-Tab zeigen
              </b>
              <span class="grow" />
              <Kbd>Strg</Kbd>+<Kbd>↵</Kbd>
            </button>
          ) : null}
        </div>
      ) : null}
      {note ? <p class="note">{note}</p> : null}
      <div class="keys">
        <span>
          <Kbd>↓</Kbd> <Kbd>↑</Kbd> wählen
        </span>
        <span>
          <Kbd>Bild↓</Kbd> <Kbd>Bild↑</Kbd> blättern
        </span>
        <span>
          <Kbd>↵</Kbd> am Ort zeigen
        </span>
        <span>
          <Kbd>⇧</Kbd>+<Kbd>↵</Kbd> öffnen
        </span>
        <span>
          <Kbd>Strg</Kbd>+<Kbd>↵</Kbd> alle Treffer im Such-Tab
        </span>
        <span>
          <Kbd>Strg</Kbd>+<Kbd>Leertaste</Kbd> Kriterien
        </span>
        <span>
          <Kbd>Esc</Kbd> schliessen
        </span>
      </div>
    </div>
  )
}
