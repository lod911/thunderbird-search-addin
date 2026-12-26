// Die Trefferliste als Tabelle wie in Linus-Aufgaben: Kopf mit Sortieren, Spaltenmenü und Griff
// für die Breite, darunter die Filterzeile; Spalten lassen sich am Kopf umstellen. Nur die
// sichtbaren Zeilen stehen im Dokument, der Rest wird beim Rollen nachgeladen. Jede Zeile sagt,
// wo die Fundstelle steht.
import type { JSX, RefObject } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import {
  ALL_CLOSED,
  type ColumnFilter,
  GROUPS,
  type GroupKey,
  type Sort,
  type SortKey,
} from '../core/engine'
import type { Needle } from '../core/fuzzy'
import {
  type ColumnBox,
  type ColumnId,
  type DropPlace,
  dropPlace,
  moveBeside,
  sortBy,
  stepColumn,
  toggleSort,
} from '../core/table'
import type { Doc } from '../core/types'
import type { RowData, SearchResult } from '../shared/protocol'
import {
  ArtIcon,
  formatCount,
  formatDate,
  formatLong,
  formatSize,
  formatTime,
  Icon,
  Marked,
  Pieces,
} from '../ui/parts'
import { COLUMNS, type ColumnKey, columnInfo, DEFAULT_PREFS, type Prefs } from './state'
import { type MenuGroup, TableMenu } from './TableMenu'

export const ROW_TALL = 52
export const ROW_FLAT = 34
const OVERSCAN = 8
/** Nach diesen Spalten lässt sich aus ihrem Menü heraus gruppieren */
const GROUP_BY: Partial<Record<SortKey, GroupKey>> = {
  wer: 'person',
  datum: 'zeit',
  konto: 'konto',
  ordner: 'ordner',
}
const groupLabel = (key: GroupKey): string => GROUPS.find(([each]) => each === key)?.[1] ?? ''
const MIN_WIDTH = 60
/** So viel Platz braucht der Betreff; fehlt er, weichen Spalten in die Detailzeile */
const MIN_TITLE = 260
const GIVE_WAY: readonly ColumnKey[] = ['size', 'konto', 'ordner']
/** Erst nach so vielen Pixeln wird aus dem Drücken auf den Kopf ein Ziehen */
const MOVE_START = 5
const NUMBERS: readonly ColumnId[] = ['datum', 'size']

/** Die Spalten, die bei dieser Breite Platz haben */
export function fitting(prefs: Prefs, width: number): ColumnKey[] {
  const keys = COLUMNS.filter((column) => prefs.columns[column.key]).map((column) => column.key)
  const needed = () => 30 + MIN_TITLE + keys.reduce((sum, key) => sum + prefs.widths[key], 0)
  for (const key of GIVE_WAY) {
    if (needed() <= width) break
    const at = keys.indexOf(key)
    if (at >= 0) keys.splice(at, 1)
  }
  return keys
}

interface Props {
  result: SearchResult
  rows: readonly (RowData | undefined)[]
  prefs: Prefs
  /** Spalten, nach denen der Reihe nach sortiert ist; leer: die eigene Reihenfolge */
  sort: readonly Sort[]
  /** Was in der Filterzeile steht */
  filter: ColumnFilter
  selected: string | null
  listRef: RefObject<HTMLDivElement | null>
  onPrefs: (prefs: Prefs) => void
  onSort: (sort: Sort[]) => void
  onFilter: (filter: ColumnFilter) => void
  onNeed: (from: number, to: number) => void
  onSelect: (index: number) => void
  onOpen: (index: number) => void
  onMenu: (index: number, x: number, y: number) => void
  /** Klick auf den Kopf einer Gruppe */
  onGroup: (name: string) => void
  /** Alle Gruppen zu- oder aufklappen */
  onClosed: (closed: string[]) => void
  /** Der Dialog «Spalten» soll aufgehen */
  onColumns: () => void
}

const needlesOf = (result: SearchResult, ...keys: string[]): Needle[] =>
  result.words.concat(
    ...result.criteria.filter(([key]) => keys.includes(key)).map(([, list]) => list),
  )

const whenOf = (doc: Doc): string => {
  if (!doc.datum) return ''
  const date = new Date(doc.datum)
  // Ganztägige Termine, Aufgaben und Kontakte haben keine Uhrzeit
  const hasTime =
    doc.art === 'mail' ||
    doc.art === 'anhang' ||
    (doc.art === 'termin' && date.getHours() + date.getMinutes() > 0)
  return hasTime ? `${formatDate(doc.datum)} ${formatTime(doc.datum)}` : formatDate(doc.datum)
}

/** Mehr zum Treffer, wenn die Maus darauf ruht */
function tooltip(doc: Doc): string {
  const lines = [doc.titel]
  const add = (label: string, value: string | undefined) => {
    if (value) lines.push(`${label}: ${value}`)
  }
  add(
    doc.art === 'termin' ? 'Organisator' : doc.art === 'kontakt' ? 'Firma' : 'Von',
    doc.vonAdr && doc.art !== 'kontakt' ? `${doc.wer} <${doc.vonAdr}>` : doc.wer,
  )
  add(
    doc.art === 'termin' ? 'Teilnehmer' : doc.art === 'kontakt' ? 'Adresse' : 'An',
    doc.an.slice(0, 6).join(', '),
  )
  add('Datum', doc.datum ? formatLong(doc.datum) : '')
  if (doc.ende) add('Ende', formatLong(doc.ende))
  add('Ort', doc.ort)
  add('Konto', doc.konto)
  add(doc.art === 'kontakt' ? 'Adressbuch' : 'Ordner', doc.ordner)
  add('Kalender', doc.kalender)
  add('Status', doc.status)
  add('Kennzeichen', doc.tags.join(', '))
  add('Firma', doc.art === 'kontakt' ? '' : doc.firma.join(', '))
  add('Anhänge', (doc.dateien ?? []).map((file) => file.n).join(', '))
  add('Grösse', formatSize(doc.size))
  if (doc.mailTitel) add('In der Mail', doc.mailTitel)
  if (doc.verschl) lines.push('Verschlüsselt: Im Verzeichnis stehen nur die Kopfzeilen.')
  else if (doc.art === 'mail' && !doc.textDa)
    lines.push('Der Text dieser Mail ist noch nicht eingelesen.')
  return lines.join('\n')
}

function Entry({
  row,
  result,
  prefs,
  columns,
}: {
  row: Extract<RowData, { kind: 'entry' }>
  result: SearchResult
  prefs: Prefs
  /** Die sichtbaren Spalten von links nach rechts */
  columns: readonly ColumnId[]
}) {
  const { doc } = row
  const title = needlesOf(result, 'betreff', ...(doc.art === 'anhang' ? ['anhang'] : []))
  // Gewählte Spalten ohne Platz stehen als Herkunft in der Detailzeile
  const origin = (['konto', 'ordner'] as const)
    .filter((key) => prefs.columns[key] && !columns.includes(key))
    .map((key) => (key === 'konto' ? (doc.konto ?? doc.kalender) : doc.ordner))
    .filter(Boolean)
    .join(' › ')
  const tags = doc.tags.filter((tag) => tag !== 'Stern' && tag !== 'Ungelesen')
  const isUnread = doc.tags.includes('Ungelesen')
  const cells: Record<ColumnId, () => JSX.Element> = {
    titel: () => (
      <div class={`c ti${isUnread ? ' unread' : ''}`} data-col="titel" key="titel">
        <span class="cut">
          <Marked text={doc.titel || '(ohne Betreff)'} needles={title} />
        </span>
        {doc.anh ? <Icon name="anhang" title="mit Anhang" cls="dim" /> : null}
        {doc.tags.includes('Stern') ? <Icon name="star" title="mit Stern" cls="star" /> : null}
        {doc.verschl ? (
          <Icon name="lock" title="verschlüsselt: nur die Kopfzeilen sind durchsuchbar" cls="dim" />
        ) : null}
        {doc.status ? <span class="tag">{doc.status}</span> : null}
        {tags.slice(0, 2).map((tag) => (
          <span class="tag" key={tag}>
            {tag}
          </span>
        ))}
        {row.isApprox ? (
          <span
            class="tag"
            title="Ungefährer Treffer: Die Zeichen stehen der Reihe nach, aber nicht am Stück."
          >
            ungefähr
          </span>
        ) : null}
      </div>
    ),
    wer: () => (
      <div class="c cut" data-col="wer" key="wer">
        <Marked text={doc.wer || doc.vonAdr} needles={needlesOf(result, 'von', 'firma')} />
      </div>
    ),
    datum: () => (
      <div class="c cut num" data-col="datum" key="datum">
        {whenOf(doc)}
      </div>
    ),
    konto: () => (
      <div class="c cut" data-col="konto" key="konto">
        {doc.konto ?? doc.kalender ?? ''}
      </div>
    ),
    ordner: () => (
      <div class="c cut" data-col="ordner" key="ordner">
        {doc.ordner ?? ''}
      </div>
    ),
    size: () => (
      <div class="c cut num" data-col="size" key="size">
        {formatSize(doc.size)}
      </div>
    ),
  }
  return (
    <>
      <div class="c ic">
        <ArtIcon doc={doc} />
      </div>
      {columns.map((id) => cells[id]())}
      {prefs.details ? (
        <div class="more cut">
          {origin ? <span class="dim">{origin} · </span> : null}
          {row.reasons.length ? (
            <>
              <span class="dim">Fund in: </span>
              {row.reasons.map((reason, i) => (
                <span key={i}>
                  {i ? ', ' : ''}
                  {reason.name}
                  {reason.approx ? ' (ungefähr)' : ''}
                  {reason.value ? (
                    <>
                      {' '}
                      <Marked text={reason.value} needles={reason.needles ?? []} />
                    </>
                  ) : null}
                </span>
              ))}
              {row.snippet.length || doc.mailTitel ? <span class="dim"> · </span> : null}
            </>
          ) : null}
          {doc.mailTitel ? <span class="dim">in der Mail «{doc.mailTitel}» </span> : null}
          <span class={row.reasons.length ? '' : 'dim'}>
            {row.snippet.length ? (
              <Pieces parts={row.snippet} />
            ) : (
              [doc.ort, doc.art === 'kontakt' ? doc.an.join(', ') : ''].filter(Boolean).join(' · ')
            )}
          </span>
        </div>
      ) : null}
    </>
  )
}

interface OpenMenu {
  id: ColumnId
  x: number
  y: number
  origin: HTMLElement
}

interface ColumnMove {
  id: ColumnId
  place: DropPlace | null
}

export function Results(props: Props) {
  const { result, rows, prefs, sort, filter, listRef } = props
  const height = prefs.details ? ROW_TALL : ROW_FLAT
  const [top, setTop] = useState(0)
  const [view, setView] = useState(600)
  const [width, setWidth] = useState(900)
  const [bar, setBar] = useState(0)
  const fit = fitting(prefs, width)
  const columns = prefs.order.filter((id) => id === 'titel' || fit.includes(id))
  const titleAt = columns.indexOf('titel')
  const template = `30px ${columns
    .map((id) => (id === 'titel' ? 'minmax(160px, 1fr)' : `${prefs.widths[id]}px`))
    .join(' ')}`
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const headRef = useRef<HTMLDivElement>(null)
  const [move, setMove] = useState<ColumnMove | null>(null)
  const stopMove = useRef<(() => void) | null>(null)
  /** Nach dem Ziehen landet der Klick oft noch auf dem Spaltenkopf: Er sortiert dann nicht */
  const wasMoved = useRef(false)
  /** Die Spalte, deren Kopf nach dem Schieben mit der Tastatur den Fokus behält */
  const refocus = useRef<ColumnId | null>(null)
  /** Ziehen endet mit der Ansicht, die dann gilt, nicht mit der vom Drücken */
  const latest = useRef({ prefs, onPrefs: props.onPrefs })
  latest.current = { prefs, onPrefs: props.onPrefs }
  useEffect(() => () => stopMove.current?.(), [])
  useLayoutEffect(() => {
    if (refocus.current === null) return
    headRef.current?.querySelector<HTMLElement>(`.hc[data-col="${refocus.current}"] .st`)?.focus()
    refocus.current = null
  })

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const observer = new ResizeObserver(() => {
      setView(list.clientHeight)
      setWidth(list.clientWidth)
      // Der Kopf lässt so viel Platz frei, wie der Rollbalken der Liste breit ist
      setBar(list.offsetWidth - list.clientWidth)
    })
    observer.observe(list)
    return () => observer.disconnect()
  }, [listRef])

  const first = Math.max(0, Math.floor(top / height) - OVERSCAN)
  const last = Math.min(rows.length, Math.ceil((top + view) / height) + OVERSCAN)
  useEffect(() => {
    for (let i = first; i < last; i += 1) {
      if (rows[i] === undefined) {
        props.onNeed(first, last)
        return
      }
    }
  })

  /**
   * Der Betreff nimmt den Rest der Breite. Darum sitzt der Griff an der Kante, die sich bewegt:
   * links vom Betreff rechts an der Spalte, rechts vom Betreff links.
   */
  const resize = (id: ColumnKey, isEnd: boolean) => (event: PointerEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    const startX = event.clientX
    const start = prefs.widths[id]
    const onMove = (moved: PointerEvent) => {
      const delta = (moved.clientX - startX) * (isEnd ? 1 : -1)
      const now = latest.current
      now.onPrefs({
        ...now.prefs,
        widths: { ...now.prefs.widths, [id]: Math.max(MIN_WIDTH, Math.round(start + delta)) },
      })
    }
    const stop = () => {
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', stop)
      document.removeEventListener('pointercancel', stop)
    }
    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerup', stop)
    document.addEventListener('pointercancel', stop)
  }
  const resetWidth = (id: ColumnKey) =>
    props.onPrefs({ ...prefs, widths: { ...prefs.widths, [id]: DEFAULT_PREFS.widths[id] } })

  const headBoxes = (): ColumnBox[] =>
    [...(headRef.current?.querySelectorAll<HTMLElement>('.hr .hc[data-col]') ?? [])].map((head) => {
      const box = head.getBoundingClientRect()
      return { id: head.dataset.col as ColumnId, left: box.left, right: box.right }
    })

  const startMove = (id: ColumnId, event: PointerEvent) => {
    stopMove.current?.()
    wasMoved.current = false
    if (event.button !== 0) return
    const fromX = event.clientX
    let place: DropPlace | null = null
    let isCancelled = false
    const onMove = (moved: PointerEvent) => {
      if (isCancelled) return
      if (!wasMoved.current && Math.abs(moved.clientX - fromX) < MOVE_START) return
      const next = dropPlace(headBoxes(), moved.clientX)
      if (wasMoved.current && next?.id === place?.id && next?.side === place?.side) return
      wasMoved.current = true
      place = next
      setMove({ id, place })
    }
    const onEnd = () => {
      stopMove.current?.()
      // Der Klick dieses Loslassens kommt noch vor der Zeitschaltung; ein späterer sortiert wieder
      setTimeout(() => {
        wasMoved.current = false
      }, 0)
      if (!place) return
      const now = latest.current
      const order = moveBeside(now.prefs.order, id, place.id, place.side)
      if (order !== now.prefs.order) now.onPrefs({ ...now.prefs, order })
    }
    const onKey = (pressed: KeyboardEvent) => {
      if (pressed.key !== 'Escape' || !wasMoved.current || isCancelled) return
      pressed.preventDefault()
      pressed.stopPropagation()
      // Bis zum Loslassen bleibt es dabei: Die Spalte fällt nirgends hin
      isCancelled = true
      place = null
      setMove(null)
    }
    stopMove.current = () => {
      stopMove.current = null
      document.removeEventListener('pointermove', onMove)
      document.removeEventListener('pointerup', onEnd)
      document.removeEventListener('pointercancel', onEnd)
      document.removeEventListener('keydown', onKey, true)
      setMove(null)
    }
    document.addEventListener('pointermove', onMove)
    document.addEventListener('pointerup', onEnd)
    document.addEventListener('pointercancel', onEnd)
    document.addEventListener('keydown', onKey, true)
  }

  const stepWithKeys = (id: ColumnId, event: KeyboardEvent) => {
    const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : null
    if (!event.altKey || direction === null) return
    event.preventDefault()
    event.stopPropagation()
    const order = stepColumn(prefs.order, columns, id, direction)
    if (order === prefs.order) return
    refocus.current = id
    props.onPrefs({ ...prefs, order })
  }

  const menuGroups = (id: ColumnId): MenuGroup[] => {
    const step = sort.find((each) => each.key === id)
    const isSingle = sort.length === 1
    const groupBy = GROUP_BY[id]
    return [
      [
        {
          id: 'asc',
          label: 'Aufsteigend sortieren',
          isChecked: isSingle && step?.dir === 1,
          run: () => props.onSort(sortBy(id, 1)),
        },
        {
          id: 'desc',
          label: 'Absteigend sortieren',
          isChecked: isSingle && step?.dir === -1,
          run: () => props.onSort(sortBy(id, -1)),
        },
        ...(step
          ? [
              {
                id: 'unsort',
                label: 'Sortierung aufheben',
                run: () => props.onSort(sort.filter((each) => each.key !== id)),
              },
            ]
          : []),
      ],
      groupBy
        ? [
            prefs.group === groupBy
              ? {
                  id: 'group',
                  label: 'Gruppierung aufheben',
                  run: () => props.onPrefs({ ...prefs, group: '' }),
                }
              : {
                  id: 'group',
                  label: `Nach ${groupLabel(groupBy)} gruppieren`,
                  run: () => {
                    props.onClosed([])
                    props.onPrefs({ ...prefs, group: groupBy })
                  },
                },
          ]
        : [],
      [
        {
          id: 'hide',
          label: 'Spalte ausblenden',
          isDisabled: id === 'titel',
          run: () => {
            if (id !== 'titel') {
              props.onPrefs({ ...prefs, columns: { ...prefs.columns, [id]: false } })
            }
          },
        },
        {
          id: 'width',
          label: 'Standardbreite',
          isDisabled: id === 'titel' || prefs.widths[id] === DEFAULT_PREFS.widths[id],
          run: () => {
            if (id !== 'titel') resetWidth(id)
          },
        },
      ],
      [
        {
          id: 'filter',
          label: 'Filterzeile',
          isChecked: prefs.filterRow,
          run: () => props.onPrefs({ ...prefs, filterRow: !prefs.filterRow }),
        },
        { id: 'columns', label: 'Spalten …', run: props.onColumns },
      ],
    ]
  }

  const head = (id: ColumnId, at: number) => {
    const { label, title } = columnInfo(id)
    const index = sort.findIndex((each) => each.key === id)
    const step = sort[index]
    const classes = [
      'hc',
      NUMBERS.includes(id) ? 'num' : '',
      move?.id === id ? 'drag' : '',
      move?.place?.id === id ? (move.place.side === 'before' ? 'dropb' : 'dropa') : '',
    ]
    const menuTitle = `Spalte «${label}»: sortieren, gruppieren, ausblenden`
    return (
      // biome-ignore lint/a11y/useSemanticElements: Die Liste rollt mit eigenen Zeilen; eine echte Tabelle kann das nicht
      // biome-ignore lint/a11y/useFocusableInteractive: Den Fokus nehmen die Knöpfe im Kopf
      <div
        class={classes.filter(Boolean).join(' ')}
        key={id}
        role="columnheader"
        data-col={id}
        aria-sort={step ? (step.dir === 1 ? 'ascending' : 'descending') : undefined}
      >
        <div class="th">
          <button
            type="button"
            class="st"
            title={`${title}. Klick sortiert, Umschalt+Klick nach einer weiteren Spalte; ziehen oder Alt+Pfeil stellt die Spalte um.`}
            onPointerDown={(event) => startMove(id, event)}
            onKeyDown={(event) => stepWithKeys(id, event)}
            onClick={(event) => {
              if (wasMoved.current) {
                wasMoved.current = false
                return
              }
              props.onSort(toggleSort(sort, id, event.shiftKey))
            }}
          >
            <span class="t">{label}</span>
            {step ? (
              <span class="ar">
                {step.dir === 1 ? '▲' : '▼'}
                {sort.length > 1 ? index + 1 : ''}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            class="cm"
            aria-label={menuTitle}
            title={menuTitle}
            aria-haspopup="menu"
            aria-expanded={menu?.id === id}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect()
              setMenu({ id, x: box.left, y: box.bottom + 2, origin: event.currentTarget })
            }}
          >
            ⋮
          </button>
        </div>
        {id !== 'titel' ? (
          // biome-ignore lint/a11y/noStaticElementInteractions: Griff für die Maus; mit der Tastatur über das Spaltenmenü
          <span
            class={`trz ${at < titleAt ? 'end' : 'start'}`}
            title="Ziehen ändert die Breite, ein Doppelklick stellt sie zurück"
            onPointerDown={resize(id, at < titleAt)}
            onDblClick={() => resetWidth(id)}
          />
        ) : null}
      </div>
    )
  }

  const filterCell = (id: ColumnId) => {
    const { label } = columnInfo(id)
    const value = filter[id] ?? ''
    const set = (text: string) => {
      const next = { ...filter }
      if (text === '') delete next[id]
      else next[id] = text
      props.onFilter(next)
    }
    return (
      <div class={`tfi${value === '' ? '' : ' on'}`} key={id}>
        <input
          type="text"
          data-filter={id}
          value={value}
          placeholder="Filter"
          aria-label={`Spalte «${label}» filtern`}
          onInput={(event) => set(event.currentTarget.value)}
        />
        {value !== '' ? (
          <button
            type="button"
            class="tfx"
            data-clear={id}
            aria-label={`Filter von «${label}» löschen`}
            title={`Filter von «${label}» löschen`}
            // Das Drücken nimmt dem Feld den Fokus nicht
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.currentTarget.parentElement?.querySelector('input')?.focus()
              set('')
            }}
          >
            <Icon name="close" />
          </button>
        ) : null}
      </div>
    )
  }

  const slice: JSX.Element[] = []
  for (let i = first; i < last; i += 1) {
    const row = rows[i]
    const style = { top: `${i * height}px`, height: `${height}px`, gridTemplateColumns: template }
    if (!row) {
      slice.push(<div class="row wait" key={`w${i}`} style={style} />)
    } else if (row.kind === 'group') {
      slice.push(
        <button
          type="button"
          class="row group flat"
          key={`g${row.name}`}
          style={{ ...style, gridTemplateColumns: undefined }}
          aria-expanded={row.isOpen}
          onClick={() => props.onGroup(row.name)}
        >
          <span class="tw" aria-hidden="true">
            {row.isOpen ? '▾' : '▸'}
          </span>
          <span class="k cut">
            {groupLabel(prefs.group)}: {row.name}
          </span>
          <span class="n">{formatCount(row.count)}</span>
        </button>,
      )
    } else if (row.kind === 'divider') {
      slice.push(
        <div
          class="row divider"
          key="divider"
          style={{ ...style, gridTemplateColumns: undefined }}
          title="Bei diesen Treffern stehen die Zeichen der Reihe nach, aber nicht am Stück."
        >
          Ungefähre Treffer ({formatCount(row.count)})
        </div>,
      )
    } else {
      const isSelected = row.doc.key === props.selected
      slice.push(
        // biome-ignore lint/a11y/useKeyWithClickEvents: Die Tasten gelten für die ganze Liste (siehe App)
        <div
          class={`row entry${isSelected ? ' on' : ''}${row.isInGroup ? ' in' : ''}${prefs.details ? ' tall' : ''}`}
          key={row.doc.key}
          style={style}
          role="option"
          tabIndex={-1}
          aria-selected={isSelected}
          title={tooltip(row.doc)}
          data-key={row.doc.key}
          onClick={() => props.onSelect(i)}
          onDblClick={() => props.onOpen(i)}
          onContextMenu={(event) => {
            event.preventDefault()
            props.onMenu(i, event.clientX, event.clientY)
          }}
        >
          <Entry row={row} result={result} prefs={prefs} columns={columns} />
        </div>,
      )
    }
  }

  return (
    <div class="results">
      {prefs.group ? (
        <div class="groupbar">
          <span class="dim">Gruppiert nach</span>
          <span class="chip">
            {groupLabel(prefs.group)}
            <button
              type="button"
              class="flat x"
              title="Gruppierung aufheben"
              aria-label="Gruppierung aufheben"
              onClick={() => props.onPrefs({ ...prefs, group: '' })}
            >
              <Icon name="close" />
            </button>
          </span>
          <button type="button" class="link" onClick={() => props.onClosed([ALL_CLOSED])}>
            Alle zuklappen
          </button>
          <button type="button" class="link" onClick={() => props.onClosed([])}>
            Alle aufklappen
          </button>
        </div>
      ) : null}
      <div
        class={`thead${move ? ' moving' : ''}`}
        ref={headRef}
        style={{ paddingRight: `${bar}px` }}
      >
        <div class="hr" style={{ gridTemplateColumns: template }}>
          <div class="hc c0" />
          {columns.map(head)}
        </div>
        {prefs.filterRow ? (
          <div class="tfl" style={{ gridTemplateColumns: template }}>
            <div class="c0" />
            {columns.map(filterCell)}
          </div>
        ) : null}
      </div>
      <div
        class="list"
        ref={listRef}
        role="listbox"
        aria-label="Treffer"
        tabIndex={0}
        onScroll={(event) => setTop(event.currentTarget.scrollTop)}
      >
        <div class="space" style={{ height: `${rows.length * height}px` }}>
          {slice}
        </div>
        {rows.length === 0 && Object.keys(filter).length ? (
          <p class="tempty">Kein Treffer passt zur Filterzeile.</p>
        ) : null}
      </div>
      {menu ? (
        <TableMenu
          title={`Spalte «${columnInfo(menu.id).label}»`}
          groups={menuGroups(menu.id)}
          x={menu.x}
          y={menu.y}
          onClose={(keepsFocus) => {
            setMenu(null)
            if (keepsFocus && menu.origin.isConnected) menu.origin.focus()
          }}
        />
      ) : null}
    </div>
  )
}
