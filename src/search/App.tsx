// Der Such-Tab: Suchfeld, Schalter, Treffer, Vorschau und Statusleiste. Die Seite ist dünn; gesucht
// wird im Hintergrund, wo das Verzeichnis im Speicher liegt.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { type ColumnFilter, GROUPS, type GroupKey, type Sort, toggleGroup } from '../core/engine'
import { nextQuery } from '../core/find-again'
import { append, CRITERIA, parse, SCOPE_KEYS, without, withoutKey } from '../core/query'
import { markColorOf } from '../core/settings/colors'
import type { Detail, RowData, SearchResult, Settings, Status } from '../shared/protocol'
import type { Client } from '../ui/client'
import { applyColors } from '../ui/colors'
import { formatCount, Icon, Kbd } from '../ui/parts'
import { ColumnsDialog } from './Columns'
import { CommandMenu, type LocalCommand, SyncDialog } from './Dialogs'
import { Chips, Facets } from './Narrow'
import { ContextMenu, StatusBar } from './Overlays'
import { type Action, Preview } from './Preview'
import { Results, ROW_FLAT, ROW_TALL } from './Results'
import { SearchBox } from './SearchBox'
import { SettingsDialog } from './Settings'
import { clearRecent, loadPrefs, loadRecent, type Prefs, remember, savePrefs } from './state'

const FIRST = 60
const TOAST_MS = 6000
const REFRESH_MS = 900
const REMEMBER_MS = 2500

interface Props {
  client: Client
  initialQuery: string
}

interface Toast {
  message: string
  onUndo?: () => void
}

interface Messages {
  getAttachmentFile(id: number, part: string): Promise<File>
}
const messages = (globalThis as unknown as { messenger: { messages: Messages } }).messenger.messages

const NO_FILTER: ColumnFilter = {}

export function App({ client, initialQuery }: Props) {
  const [query, setQuery] = useState(initialQuery)
  const queryRef = useRef(query)
  queryRef.current = query
  const [prefs, setPrefsState] = useState(loadPrefs)
  const [sort, setSort] = useState<Sort[]>([])
  const [filter, setFilter] = useState<ColumnFilter>(NO_FILTER)
  const [isColumns, setIsColumns] = useState(false)
  const [closed, setClosed] = useState<string[]>([])
  const [result, setResult] = useState<SearchResult | null>(null)
  const [rows, setRows] = useState<(RowData | undefined)[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [status, setStatus] = useState<Status | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [isSettings, setIsSettings] = useState(false)
  const [isSync, setIsSync] = useState(false)
  const [isCommands, setIsCommands] = useState(false)
  const [menu, setMenu] = useState<{
    row: Extract<RowData, { kind: 'entry' }>
    x: number
    y: number
  } | null>(null)
  const [toast, setToast] = useState<Toast | null>(null)
  const [recent, setRecent] = useState(loadRecent)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const seq = useRef(0)
  const asked = useRef('')
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rowHeight = prefs.details ? ROW_TALL : ROW_FLAT
  // Ohne Filterzeile filtert nichts im Verborgenen
  const shownFilter = prefs.filterRow ? filter : NO_FILTER

  const setPrefs = (next: Prefs) => {
    setPrefsState(next)
    savePrefs(next)
  }

  const say = useCallback((next: Toast | null) => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast(next?.message ? next : null)
    if (next?.message) toastTimer.current = setTimeout(() => setToast(null), TOAST_MS)
  }, [])

  // ---------- Suchen ----------

  const run = useCallback(
    (isRefresh: boolean) => {
      seq.current += 1
      const mine = seq.current
      const box = list.current
      const count =
        isRefresh && box ? Math.ceil((box.scrollTop + box.clientHeight) / rowHeight) + 20 : FIRST
      void client
        .call('search', {
          query,
          fz: prefs.fz,
          sort,
          filter: shownFilter,
          group: prefs.group,
          closed,
          count: Math.max(FIRST, count),
        })
        .then((found) => {
          if (mine !== seq.current) return
          const next: (RowData | undefined)[] = new Array(found.rowCount)
          found.rows.forEach((row, i) => {
            next[i] = row
          })
          asked.current = ''
          setResult(found)
          setRows(next)
          if (!isRefresh && box) box.scrollTop = 0
        })
    },
    [client, query, prefs.fz, prefs.group, sort, shownFilter, closed, rowHeight],
  )
  const runRef = useRef(run)
  runRef.current = run
  useEffect(() => run(false), [query, prefs.fz, prefs.group, sort, shownFilter, closed])

  const need = (from: number, to: number) => {
    const mark = `${seq.current}:${from}:${to}`
    if (asked.current === mark) return
    asked.current = mark
    const mine = seq.current
    void client.call('rows', { from, count: to - from }).then((more) => {
      if (mine !== seq.current) return
      setRows((old) => {
        const next = old.slice()
        more.forEach((row, i) => {
          next[from + i] = row
        })
        return next
      })
    })
  }

  // ---------- Stand, Vorschau ----------

  const loadDetail = useCallback(
    (key: string | null) => {
      if (!key) {
        setDetail(null)
        return
      }
      void client.call('detail', { key }).then((found) => {
        setDetail((old) => (found || old?.doc.key !== key ? found : old))
      })
    },
    [client],
  )
  const selectedRef = useRef(selected)
  selectedRef.current = selected
  const detailRef = useRef(detail)
  detailRef.current = detail

  // Beim Öffnen steht der Cursor im Suchfeld, hinter einem mitgebrachten Suchraum
  useEffect(() => {
    const field = input.current
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
  }, [])

  useEffect(() => {
    const takeSettings = (next: Settings) => {
      setSettings(next)
      applyColors(next)
    }
    void client.call('settings', null).then(takeSettings)
    return client.onPush((push) => {
      if (push.push === 'status') setStatus(push.status)
      else if (push.push === 'settings') takeSettings(push.settings)
      else if (push.push === 'open-settings') setIsSettings(true)
      else if (push.push === 'query' || push.push === 'find') {
        const old = queryRef.current
        const next = push.push === 'query' ? push.query : nextQuery(old, push.scope, push.mode)
        // Bleibt die Eingabe, bleiben auch Sortierung und gewählter Treffer
        if (push.push === 'query' || next !== old) {
          setQuery(next)
          setSort([])
          setSelected(null)
        }
        setTimeout(() => {
          input.current?.focus()
          input.current?.setSelectionRange(next.length, next.length)
        }, 0)
      } else if (!refreshTimer.current) {
        // Das Verzeichnis hat sich geändert: die Suche still auffrischen, ohne zu springen
        refreshTimer.current = setTimeout(() => {
          refreshTimer.current = null
          runRef.current(true)
          const shown = detailRef.current
          if (shown?.isFetching || (shown && shown.doc.key === selectedRef.current))
            loadDetail(shown.doc.key)
        }, REFRESH_MS)
      }
    })
  }, [client, loadDetail])

  useEffect(() => {
    const timer = setTimeout(() => loadDetail(selected), 40)
    return () => clearTimeout(timer)
  }, [selected, loadDetail])

  useEffect(() => {
    document.title = query.trim() ? `Suche: ${query.trim()}` : 'Suche'
    if (!query.trim()) return
    const timer = setTimeout(() => setRecent(remember(query)), REMEMBER_MS)
    return () => clearTimeout(timer)
  }, [query])

  // ---------- Bedienen ----------

  const changeQuery = (next: string) => {
    setQuery(next)
    if (!next.trim()) setSort([])
  }

  const refine = (piece: string) => {
    changeQuery(append(query, piece))
    input.current?.focus()
  }

  const startOver = () => {
    if (!query) return
    const old = { query, sort, selected }
    setQuery('')
    setSort([])
    setSelected(null)
    setClosed([])
    input.current?.focus()
    say({
      message: 'Suche geleert.',
      onUndo: () => {
        setQuery(old.query)
        setSort(old.sort)
        setSelected(old.selected)
        say(null)
      },
    })
  }

  const widened = SCOPE_KEYS.reduce((next, key) => withoutKey(next, key), query)
  const widen = () => changeQuery(widened)

  // Wie viele Treffer «Überall suchen» brächte: erst fragen, wenn die Eingabe kurz ruht
  const [everywhere, setEverywhere] = useState<{ query: string; total: number } | null>(null)
  useEffect(() => {
    if (widened === query) return
    const timer = setTimeout(() => {
      void client
        .call('count', { query: widened, fz: prefs.fz })
        .then((total) => setEverywhere({ query, total }))
    }, 200)
    return () => clearTimeout(timer)
  }, [client, query, widened, prefs.fz, status?.counts.mail])

  const act = async (name: Action['name'], key: string) => {
    setRecent(remember(query))
    try {
      if (name === 'save') {
        const row = rows.find((each) => each?.kind === 'entry' && each.doc.key === key)
        const doc = row?.kind === 'entry' ? row.doc : detail?.doc
        const id = await client.call('messageId', { key })
        if (id === null || !doc?.ref.part)
          throw new Error('Der Anhang ist in Thunderbird nicht mehr da.')
        const file = await messages.getAttachmentFile(id, doc.ref.part)
        const link = document.createElement('a')
        link.href = URL.createObjectURL(file)
        link.download = doc.titel
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
        return
      }
      const done = await client.call('act', { action: name, key })
      const token = done.undo
      say({
        message: done.message,
        ...(token
          ? {
              onUndo: () =>
                void client
                  .call('undo', { token })
                  .then((undone) => say({ message: undone.message })),
            }
          : {}),
      })
    } catch (error) {
      say({ message: error instanceof Error ? error.message : String(error) })
    }
  }

  const isEntry = (row: RowData | undefined): row is Extract<RowData, { kind: 'entry' }> =>
    row?.kind === 'entry'

  const select = (index: number) => {
    const row = rows[index]
    if (!isEntry(row)) return
    setSelected(row.doc.key)
    // Wer einen Treffer ansieht, hat gefunden: Die Suche gehört zu «Zuletzt gesucht»
    if (query.trim()) setRecent(remember(query))
    const box = list.current
    if (!box) return
    const top = index * rowHeight
    if (top < box.scrollTop) box.scrollTop = top
    else if (top + rowHeight > box.scrollTop + box.clientHeight)
      box.scrollTop = top + rowHeight - box.clientHeight
  }

  const move = (step: 1 | -1) => {
    const current = rows.findIndex((row) => isEntry(row) && row.doc.key === selected)
    let index = current < 0 ? (step === 1 ? 0 : rows.length - 1) : current + step
    while (index >= 0 && index < rows.length && rows[index] !== undefined && !isEntry(rows[index]))
      index += step
    if (index >= 0 && index < rows.length) select(index)
  }

  const openSelected = () => {
    const key =
      selected ?? (isEntry(rows[0]) ? rows[0].doc.key : isEntry(rows[1]) ? rows[1].doc.key : null)
    if (key) void act('open', key)
  }

  const moveRef = useRef(move)
  moveRef.current = move
  const keysRef = useRef({ startOver, widen, openSelected })
  keysRef.current = { startOver, widen, openSelected }
  const hasScope = parse(query).some(
    (token) => token.kind === 'krit' && SCOPE_KEYS.includes(token.key),
  )
  const hasScopeRef = useRef(hasScope)
  hasScopeRef.current = hasScope

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isInInput = event.target === input.current
      const isAccel = (event.ctrlKey || event.metaKey) && !event.altKey
      if (isAccel && event.shiftKey && event.key.toLowerCase() === 'p') {
        // Das Befehlsmenü, wie in den anderen Linus-Add-ins
        event.preventDefault()
        setIsCommands(true)
        return
      }
      if (isAccel && event.key.toLowerCase() === 'f') {
        // Ein zweites Strg+F weitet die Suche aus
        event.preventDefault()
        if (hasScopeRef.current && !event.shiftKey) keysRef.current.widen()
        input.current?.focus()
        input.current?.select()
        return
      }
      if (isInInput || event.defaultPrevented) return
      const target = event.target as HTMLElement
      if (target.closest('.dialog, .menu, input, select')) return
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault()
        moveRef.current(event.key === 'ArrowDown' ? 1 : -1)
      } else if (event.key === 'Enter' && target.closest('.list')) {
        event.preventDefault()
        keysRef.current.openSelected()
      } else if (event.key === 'Escape') keysRef.current.startOver()
      else if (
        event.key.length === 1 &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !target.closest('button')
      ) {
        // Tippen landet immer im Suchfeld
        input.current?.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  const changeSettings = (change: Partial<Settings>) => {
    void client.call('setSettings', change).then(setSettings)
  }

  const splitter = (key: 'facets' | 'preview', sign: 1 | -1) => (event: PointerEvent) => {
    event.preventDefault()
    const startX = event.clientX
    const start = prefs[key]
    const moveBy = (moved: PointerEvent) => {
      const width = Math.max(
        160,
        Math.min(900, Math.round(start + sign * (moved.clientX - startX))),
      )
      setPrefs({ ...prefs, [key]: width })
    }
    const stop = () => {
      window.removeEventListener('pointermove', moveBy)
      window.removeEventListener('pointerup', stop)
    }
    window.addEventListener('pointermove', moveBy)
    window.addEventListener('pointerup', stop)
  }

  // ---------- Zeichnen ----------

  const almost = new Map(result?.almost ?? [])
  const isCurrent = result?.query === query
  const outside =
    result && isCurrent && everywhere?.query === query
      ? Math.max(0, everywhere.total - result.total)
      : 0
  const hasInput = query.trim().length > 0
  const isEmpty = Boolean(result && isCurrent && result.total === 0 && hasInput)

  // Auswege bei null Treffern: Was fände die Suche ohne je einen ihrer Schritte?
  const [exits, setExits] = useState<{
    query: string
    list: { label: string; next: string; total: number }[]
  } | null>(null)
  useEffect(() => {
    if (!isEmpty) return
    const steps = parse(query).filter((token) => token.kind === 'wort' || token.kind === 'krit')
    if (steps.length < 2) return
    let isStale = false
    void Promise.all(
      steps.map(async (token) => {
        const next = without(query, token)
        const label =
          token.kind === 'wort' ? token.value : `${CRITERIA[token.key].label}: ${token.value}`
        return { label, next, total: await client.call('count', { query: next, fz: prefs.fz }) }
      }),
    ).then((list) => {
      if (!isStale) setExits({ query, list: list.filter((each) => each.total > 0) })
    })
    return () => {
      isStale = true
    }
  }, [client, isEmpty, query, prefs.fz])

  const localCommands: LocalCommand[] = [
    {
      title: 'Abgleich im Einzelnen …',
      hint: 'Wo der Abgleich steht, und das Protokoll',
      keywords: ['sync', 'protokoll', 'log', 'status', 'einlesen', 'verzeichnis'],
      run: () => setIsSync(true),
    },
    {
      title: 'Jetzt abgleichen',
      hint: 'Holt Fehlendes aus Thunderbird nach',
      keywords: ['sync', 'aktualisieren', 'einlesen'],
      run: () => void client.call('control', { what: 'sync' }),
    },
    {
      title: 'Suche leeren und von vorn beginnen',
      keys: 'Esc',
      keywords: ['alles neu', 'reset', 'zurücksetzen'],
      run: startOver,
    },
    {
      title: prefs.fz ? 'Unscharf im Text ausschalten' : 'Unscharf im Text einschalten',
      hint: 'Findet im Text auch Wörter mit Tippfehlern',
      keywords: ['fuzzy', 'ungefähr', 'tippfehler'],
      run: () => setPrefs({ ...prefs, fz: !prefs.fz }),
    },
    ...(hasScope
      ? [
          {
            title: 'Überall suchen',
            hint: 'Entfernt den Suchraum',
            keys: 'Strg+F',
            keywords: ['ausweiten', 'alles'],
            run: widen,
          },
        ]
      : []),
  ]

  return (
    <div class="app" style={{ '--facets': `${prefs.facets}px`, '--preview': `${prefs.preview}px` }}>
      <div class="bar searchbar">
        <b class="brand">Linus-Suche</b>
        <SearchBox
          client={client}
          query={query}
          recent={recent}
          inputRef={input}
          placeholder="Suchen in Mails, Terminen, Aufgaben, Kontakten und Anhängen … (Strg+Leertaste: Kriterien)"
          onQuery={changeQuery}
          onArrow={move}
          onEnter={openSelected}
          onEscape={startOver}
        />
        <label
          class="opt"
          title="Findet im Text von Mails und Anhängen auch Wörter mit Tippfehlern oder Lücken. Betreff, Namen und Adressen werden immer ungefähr durchsucht."
        >
          <input
            type="checkbox"
            checked={prefs.fz}
            onChange={(event) => setPrefs({ ...prefs, fz: event.currentTarget.checked })}
          />
          unscharf im Text
        </label>
        <details class="drop">
          <summary title="Die letzten Suchen">
            <Icon name="clock" /> Zuletzt gesucht
          </summary>
          <div class="pop right">
            {recent.length ? null : <p class="dim">Noch nichts gesucht.</p>}
            {recent.map((each) => (
              <button
                type="button"
                class="flat"
                key={each}
                onClick={(event) => {
                  event.currentTarget.closest('details')?.removeAttribute('open')
                  changeQuery(each)
                  input.current?.focus()
                }}
              >
                <span class="cut">{each}</span>
              </button>
            ))}
            {recent.length ? (
              <button
                type="button"
                class="link"
                onClick={() => {
                  clearRecent()
                  setRecent([])
                }}
              >
                Liste leeren
              </button>
            ) : null}
          </div>
        </details>
        <button
          type="button"
          class="flat"
          title="Neuer Such-Tab"
          aria-label="Neuer Such-Tab"
          onClick={() => void client.call('openTab', { query: '', isNew: true })}
        >
          <Icon name="plus" />
        </button>
        <button
          type="button"
          class="cmd"
          title="Befehle dieses Tabs und aller Linus-Add-ins (Strg+Umschalt+P)"
          aria-haspopup="dialog"
          onClick={() => setIsCommands(true)}
        >
          <Icon name="cmd" /> Befehle
        </button>
        <button
          type="button"
          class="flat"
          title="Einstellungen"
          aria-label="Einstellungen"
          aria-haspopup="dialog"
          onClick={() => setIsSettings(true)}
        >
          <Icon name="sliders" />
        </button>
      </div>
      <Chips query={query} result={result} onQuery={changeQuery} />
      <div class="cols">
        <nav class="side">
          <Facets
            query={query}
            groups={result?.facets ?? []}
            closed={prefs.closedFacets}
            onClosed={(closedFacets) => setPrefs({ ...prefs, closedFacets })}
            onQuery={changeQuery}
          />
        </nav>
        <div class="split" title="Ziehen ändert die Breite" onPointerDown={splitter('facets', 1)} />
        <section class="mid">
          <div class="tools" data-q={result?.query ?? ''}>
            <b>
              {result ? formatCount(result.fallback ? 0 : result.total) : '…'}{' '}
              {hasInput ? 'Treffer' : result?.total === 1 ? 'Eintrag' : 'Einträge'}
            </b>
            {result?.filtered !== undefined ? (
              <span class="filtered">
                davon {formatCount(result.filtered)} nach Filterzeile{' '}
                <button
                  type="button"
                  class="link"
                  title="Leert alle Felder der Filterzeile"
                  onClick={() => setFilter(NO_FILTER)}
                >
                  Filter löschen
                </button>
              </span>
            ) : null}
            <span class="dim" title="So lange hat die Suche im Verzeichnis gedauert">
              {result ? `${Math.max(1, Math.round(result.ms))} ms` : ''}
            </span>
            {hasScope && result && result.total > 0 && !result.fallback ? (
              <button type="button" title="Entfernt den Suchraum (Strg+F)" onClick={widen}>
                Überall suchen{outside ? ` (+${formatCount(outside)})` : ''} <Kbd>Strg+F</Kbd>
              </button>
            ) : null}
            <span class="grow" />
            <span class="dim sortnote">
              {sort.length
                ? 'nach Spalte sortiert'
                : result?.words.length
                  ? 'beste Übereinstimmung zuerst'
                  : 'zeitlich Nächstes zuerst'}
            </span>
            <select
              title="Treffer gruppieren"
              aria-label="Gruppieren"
              value={prefs.group}
              onChange={(event) => {
                setClosed([])
                setPrefs({ ...prefs, group: event.currentTarget.value as GroupKey })
              }}
            >
              {GROUPS.map(([key, label]) => (
                <option value={key} key={key}>
                  {key ? `Gruppiert nach ${label}` : 'Nicht gruppiert'}
                </option>
              ))}
            </select>
            <details class="drop">
              <summary title="Spalten und Details ein- oder ausblenden">Ansicht</summary>
              <div class="pop right">
                <label title="Zweite Zeile mit der Fundstelle und einem Auszug">
                  <input
                    type="checkbox"
                    checked={prefs.details}
                    onChange={(event) =>
                      setPrefs({ ...prefs, details: event.currentTarget.checked })
                    }
                  />
                  Details (Fundstelle und Auszug)
                </label>
                <label title="Zeile unter dem Kopf der Tabelle: filtert die Treffer je Spalte">
                  <input
                    type="checkbox"
                    checked={prefs.filterRow}
                    onChange={(event) =>
                      setPrefs({ ...prefs, filterRow: event.currentTarget.checked })
                    }
                  />
                  Filterzeile
                </label>
                <button
                  type="button"
                  class="flat"
                  title="Spalten ein- und ausblenden und ihre Reihenfolge ändern"
                  onClick={(event) => {
                    event.currentTarget.closest('details')?.removeAttribute('open')
                    setIsColumns(true)
                  }}
                >
                  Spalten …
                </button>
              </div>
            </details>
          </div>
          {result?.fallback && isCurrent ? (
            <div class="band" role="status">
              <Icon name="info" />
              <span>
                Hier nichts gefunden. Unten stehen die {formatCount(result.total)} Treffer von
                überall.
              </span>
              <button type="button" onClick={widen}>
                Überall suchen <Kbd>Strg+F</Kbd>
              </button>
            </div>
          ) : null}
          {isEmpty && result ? (
            <div class="none">
              <h3>Nichts gefunden</h3>
              <div class="exits">
                {(exits?.query === query ? exits.list : []).map((exit) => (
                  <button
                    type="button"
                    key={exit.next}
                    title="Nimmt diesen Schritt aus der Suche"
                    onClick={() => changeQuery(exit.next)}
                  >
                    Ohne «{exit.label}» · {formatCount(exit.total)} Treffer
                  </button>
                ))}
                {almost.get('spam') ? (
                  <button type="button" onClick={() => changeQuery(append(query, 'spam:ja'))}>
                    Auch in Spam und Papierkorb · {formatCount(almost.get('spam') ?? 0)} Treffer
                  </button>
                ) : null}
                {!prefs.fz && result.words.length ? (
                  <button type="button" onClick={() => setPrefs({ ...prefs, fz: true })}>
                    Auch ungefähr im Text suchen
                  </button>
                ) : null}
                <button type="button" class="main" onClick={startOver}>
                  Alles neu
                </button>
              </div>
              {result.withoutText ? (
                <p class="dim">
                  Bei {formatCount(result.withoutText)} passenden Mails ist der Text noch nicht
                  eingelesen. Er wird jetzt geholt; die Liste füllt sich von selbst.
                </p>
              ) : null}
            </div>
          ) : result ? (
            <Results
              result={result}
              rows={rows}
              prefs={prefs}
              sort={sort}
              filter={shownFilter}
              selected={selected}
              listRef={list}
              onPrefs={setPrefs}
              onSort={setSort}
              onFilter={setFilter}
              onColumns={() => setIsColumns(true)}
              onNeed={need}
              onSelect={select}
              onOpen={(index) => {
                const row = rows[index]
                if (isEntry(row)) void act('open', row.doc.key)
              }}
              onMenu={(index, x, y) => {
                const row = rows[index]
                if (!isEntry(row)) return
                select(index)
                setMenu({ row, x, y })
              }}
              onGroup={(name) => setClosed(toggleGroup(closed, name))}
              onClosed={setClosed}
            />
          ) : null}
          {result && !isEmpty && (almost.get('spam') || result.withoutText) ? (
            <div class="foot">
              {almost.get('spam') ? (
                <button
                  type="button"
                  title="Spam und Papierkorb sind sonst ausgeblendet"
                  onClick={() => changeQuery(append(query, 'spam:ja'))}
                >
                  + {formatCount(almost.get('spam') ?? 0)} in Spam und Papierkorb
                </button>
              ) : null}
              {result.withoutText ? (
                <span
                  class="dim"
                  title="Diese Mails passen zu den Kriterien; ihr Text wird gerade geholt und danach mit durchsucht."
                >
                  <Icon name="info" /> Text von {formatCount(result.withoutText)} passenden Mails
                  wird noch geholt
                </span>
              ) : null}
            </div>
          ) : null}
        </section>
        <div
          class="split"
          title="Ziehen ändert die Breite"
          onPointerDown={splitter('preview', -1)}
        />
        <Preview
          client={client}
          detail={detail}
          result={result}
          query={query}
          markColor={markColorOf(settings ?? { markColor: '', offColor: '' })}
          onRefine={refine}
          onAct={(name, key) => void act(name, key)}
        />
      </div>
      <StatusBar
        status={status}
        settings={settings}
        toast={toast}
        onPause={(isPaused) => changeSettings({ isPaused })}
        onDetail={() => setIsSync(true)}
      />
      {menu ? (
        <ContextMenu
          doc={menu.row.doc}
          x={menu.x}
          y={menu.y}
          query={query}
          onRefine={refine}
          onAct={(name, key) => void act(name, key)}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {isSettings ? (
        <SettingsDialog
          client={client}
          status={status}
          onSync={() => {
            setIsSettings(false)
            setIsSync(true)
          }}
          onClose={() => setIsSettings(false)}
        />
      ) : null}
      {isSync ? (
        <SyncDialog
          client={client}
          status={status}
          settings={settings}
          onPause={(isPaused) => changeSettings({ isPaused })}
          onClose={() => setIsSync(false)}
        />
      ) : null}
      {isCommands ? (
        <CommandMenu
          client={client}
          local={localCommands}
          onMessage={(message) => say({ message })}
          onClose={() => setIsCommands(false)}
        />
      ) : null}
      {isColumns ? (
        <ColumnsDialog prefs={prefs} onPrefs={setPrefs} onClose={() => setIsColumns(false)} />
      ) : null}
    </div>
  )
}
