// Das Schnellfeld («Direkt suchen …»): nur eine Eingabe und die besten Treffer. Mit dem ersten
// Buchstaben beginnt die Suche, zuerst im Bereich, in dem der User steht. Enter zeigt den Treffer
// an seinem Ort (gewählt, nicht geöffnet), Strg+Enter zeigt alles im Such-Tab.
import { useEffect, useRef, useState } from 'preact/hooks'
import type { Needle } from '../core/fuzzy'
import { quickQuery, quickScope, quickTitle } from '../core/quick-scope'
import type { ActionName, RowData, SearchResult } from '../shared/protocol'
import type { Client } from '../ui/client'
import { applyColors } from '../ui/colors'
import { ArtIcon, formatCount, formatDate, Icon, Kbd, Marked, Pieces } from '../ui/parts'

const COUNT = 8

type EntryRow = Extract<RowData, { kind: 'entry' }>

export function Quick({ client }: { client: Client }) {
  const [scope, setScope] = useState(() => quickScope(new URLSearchParams(location.search)))
  const [text, setText] = useState('')
  const [result, setResult] = useState<SearchResult | null>(null)
  const [active, setActive] = useState(0)
  const [note, setNote] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const seq = useRef(0)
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
      setResult(null)
      return
    }
    const fz = localStorage.getItem('linus-suche-ansicht')?.includes('"fz":true') ?? false
    void client
      .call('search', { query, fz, sort: null, group: '', closed: [], count: COUNT + 1 })
      .then((found) => {
        if (mine !== seq.current) return
        setResult(found)
        setActive(0)
      })
  }, [client, query])

  const entries = (result?.rows ?? [])
    .filter((row): row is EntryRow => row.kind === 'entry')
    .slice(0, COUNT)
  const needles: Needle[] = result
    ? result.words.concat(...result.criteria.map(([, list]) => list))
    : []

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
    input.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') window.close()
    else if (event.key === 'ArrowDown') setActive((old) => Math.min(entries.length, old + 1))
    else if (event.key === 'ArrowUp') setActive((old) => Math.max(0, old - 1))
    else if (event.key === 'Backspace' && text === '' && scope) dropScope()
    else if (event.key === 'Enter') {
      if (event.ctrlKey || event.metaKey || active >= entries.length) showAll()
      else go(entries[active], event.shiftKey ? 'open' : 'locate')
    } else return
    event.preventDefault()
  }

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
          placeholder={scope ? `Direkt suchen in ${scope.label} …` : 'Direkt suchen überall …'}
          spellcheck={false}
          autocomplete="off"
          aria-label={quickTitle(scope)}
          onInput={(event) => setText(event.currentTarget.value)}
        />
      </div>
      {result ? (
        <div class="found" role="listbox" aria-label="Beste Treffer">
          {entries.length ? (
            <div class="cap">Beste Treffer</div>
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
          <Kbd>↵</Kbd> am Ort zeigen
        </span>
        <span>
          <Kbd>⇧</Kbd>+<Kbd>↵</Kbd> öffnen
        </span>
        <span>
          <Kbd>Strg</Kbd>+<Kbd>↵</Kbd> alle Treffer im Such-Tab
        </span>
        <span>
          <Kbd>Esc</Kbd> schliessen
        </span>
      </div>
    </div>
  )
}
