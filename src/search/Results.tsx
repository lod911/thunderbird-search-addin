// Die Trefferliste: nur die sichtbaren Zeilen stehen im Dokument, der Rest wird beim Rollen
// nachgeladen. Jede Zeile sagt, wo die Fundstelle steht.
import type { RefObject } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { ALL_CLOSED, GROUPS, type GroupKey, type Sort, type SortKey } from '../core/engine'
import type { Needle } from '../core/fuzzy'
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
import { COLUMNS, type ColumnKey, type Prefs } from './state'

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
  sort: Sort | null
  selected: string | null
  listRef: RefObject<HTMLDivElement | null>
  onPrefs: (prefs: Prefs) => void
  onSort: (sort: Sort | null) => void
  onNeed: (from: number, to: number) => void
  onSelect: (index: number) => void
  onOpen: (index: number) => void
  onMenu: (index: number, x: number, y: number) => void
  /** Klick auf den Kopf einer Gruppe */
  onGroup: (name: string) => void
  /** Alle Gruppen zu- oder aufklappen */
  onClosed: (closed: string[]) => void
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
  columns: readonly ColumnKey[]
}) {
  const { doc } = row
  const title = needlesOf(result, 'betreff', ...(doc.art === 'anhang' ? ['anhang'] : []))
  const shown = (key: ColumnKey) => columns.includes(key)
  // Gewählte Spalten ohne Platz stehen als Herkunft in der Detailzeile
  const origin = (['konto', 'ordner'] as const)
    .filter((key) => prefs.columns[key] && !shown(key))
    .map((key) => (key === 'konto' ? (doc.konto ?? doc.kalender) : doc.ordner))
    .filter(Boolean)
    .join(' › ')
  const tags = doc.tags.filter((tag) => tag !== 'Stern' && tag !== 'Ungelesen')
  const isUnread = doc.tags.includes('Ungelesen')
  return (
    <>
      <div class="c ic">
        <ArtIcon doc={doc} />
      </div>
      <div class={`c ti${isUnread ? ' unread' : ''}`}>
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
      {shown('wer') ? (
        <div class="c cut">
          <Marked text={doc.wer || doc.vonAdr} needles={needlesOf(result, 'von', 'firma')} />
        </div>
      ) : null}
      {shown('datum') ? <div class="c cut num">{whenOf(doc)}</div> : null}
      {shown('konto') ? <div class="c cut">{doc.konto ?? doc.kalender ?? ''}</div> : null}
      {shown('ordner') ? <div class="c cut">{doc.ordner ?? ''}</div> : null}
      {shown('size') ? <div class="c cut num">{formatSize(doc.size)}</div> : null}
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

export function Results(props: Props) {
  const { result, rows, prefs, sort, listRef } = props
  const height = prefs.details ? ROW_TALL : ROW_FLAT
  const [top, setTop] = useState(0)
  const [view, setView] = useState(600)
  const [width, setWidth] = useState(900)
  const fit = fitting(prefs, width)
  const visible = COLUMNS.filter((column) => fit.includes(column.key))
  const template = `30px minmax(160px, 1fr) ${visible.map((column) => `${prefs.widths[column.key]}px`).join(' ')}`

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const observer = new ResizeObserver(() => {
      setView(list.clientHeight)
      setWidth(list.clientWidth)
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

  const drag = (key: ColumnKey) => (event: PointerEvent) => {
    event.preventDefault()
    event.stopPropagation()
    const startX = event.clientX
    const start = prefs.widths[key]
    const move = (moved: PointerEvent) => {
      // Der Griff sitzt links der Spalte: nach links ziehen macht sie breiter
      const width = Math.max(MIN_WIDTH, Math.round(start - (moved.clientX - startX)))
      props.onPrefs({ ...prefs, widths: { ...prefs.widths, [key]: width } })
    }
    const stop = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
  }

  const head = (key: SortKey, label: string, title: string, grip?: ColumnKey) => {
    const dir = sort?.key === key ? sort.dir : 0
    const groupBy = GROUP_BY[key]
    /** Ein Eintrag des Spaltenmenüs: schliesst das Menü und tut das Seine */
    const item = (text: string, run: () => void) => (
      <button
        type="button"
        class="flat"
        role="menuitem"
        onClick={(event) => {
          event.currentTarget.closest('details')?.removeAttribute('open')
          run()
        }}
      >
        {text}
      </button>
    )
    return (
      <div class="hc" key={key}>
        {grip ? (
          <span class="grip" title="Ziehen ändert die Breite" onPointerDown={drag(grip)} />
        ) : null}
        <button
          type="button"
          class="flat"
          title={`${title}. Klick sortiert danach; ein dritter Klick stellt die eigene Reihenfolge wieder her.`}
          onClick={() =>
            props.onSort(
              dir === 0
                ? { key, dir: key === 'datum' || key === 'size' ? -1 : 1 }
                : dir === (key === 'datum' || key === 'size' ? -1 : 1)
                  ? { key, dir: dir === 1 ? -1 : 1 }
                  : null,
            )
          }
        >
          <span class="cut">{label}</span>
          {dir ? <span class="arrow">{dir === 1 ? '▲' : '▼'}</span> : null}
        </button>
        <details class="drop colmenu">
          <summary title={`Spalte «${label}»: sortieren, gruppieren, ausblenden`}>
            <span aria-hidden="true">⋮</span>
          </summary>
          <div class={`pop${grip ? ' right' : ''}`} role="menu">
            {item('Aufsteigend sortieren', () => props.onSort({ key, dir: 1 }))}
            {item('Absteigend sortieren', () => props.onSort({ key, dir: -1 }))}
            {dir ? item('Sortierung aufheben', () => props.onSort(null)) : null}
            {groupBy && prefs.group !== groupBy
              ? item(`Nach ${groupLabel(groupBy)} gruppieren`, () => {
                  props.onClosed([])
                  props.onPrefs({ ...prefs, group: groupBy })
                })
              : null}
            {groupBy && prefs.group === groupBy
              ? item('Gruppierung aufheben', () => props.onPrefs({ ...prefs, group: '' }))
              : null}
            {grip
              ? item('Spalte ausblenden', () =>
                  props.onPrefs({ ...prefs, columns: { ...prefs.columns, [grip]: false } }),
                )
              : null}
          </div>
        </details>
      </div>
    )
  }

  const slice: preact.JSX.Element[] = []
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
          <Icon name={row.isOpen ? 'down' : 'right'} />
          <b class="cut">
            {groupLabel(prefs.group)}: {row.name}
          </b>
          <span class="dim">{formatCount(row.count)}</span>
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
          <Entry row={row} result={result} prefs={prefs} columns={fit} />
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
      <div class="thead" style={{ gridTemplateColumns: template }}>
        <div class="hc" />
        {head('titel', 'Betreff / Titel', 'Betreff, Titel, Name oder Dateiname')}
        {visible.map((column) => head(column.key, column.label, column.title, column.key))}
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
      </div>
    </div>
  )
}
