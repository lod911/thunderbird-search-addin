import { render } from 'preact'
import { useRef, useState } from 'preact/hooks'
import { describe, expect, it } from 'vitest'
import type { ColumnFilter, Sort } from '../core/engine'
import type { Doc } from '../core/types'
import type { RowData, SearchResult } from '../shared/protocol'
import '../ui/base.css'
import './search.css'
import { ColumnsDialog } from './Columns'
import { Results } from './Results'
import { DEFAULT_PREFS, type Prefs } from './state'

const doc = (key: string, titel: string, more: Partial<Doc> = {}): Doc => ({
  key,
  art: 'mail',
  titel,
  wer: 'Mira Keller',
  vonAdr: 'mira@reisewerk.example',
  an: [],
  datum: new Date(2026, 11, 20, 9, 30).getTime(),
  tags: [],
  firma: [],
  anh: false,
  size: 2048,
  konto: 'Firma',
  ordner: 'Posteingang',
  ref: {},
  ...more,
})

const entry = (each: Doc): RowData => ({
  kind: 'entry',
  doc: each,
  reasons: [],
  snippet: [],
  isApprox: false,
  isInGroup: false,
})

const ROWS: RowData[] = [
  { kind: 'group', name: 'Reisen', count: 2, isOpen: true },
  entry(doc('m1', 'Offerte')),
  entry(doc('m2', 'Reise Albanien', { ordner: 'Reisen' })),
]

const RESULT: SearchResult = {
  query: '',
  total: 2,
  counts: { mail: 2 },
  rowCount: ROWS.length,
  rows: ROWS,
  facets: [],
  words: [],
  criteria: [],
  invalid: [],
  dropped: [],
  almost: [],
  fallback: null,
  withoutText: 0,
  ms: 1,
}

interface Seen {
  prefs: Prefs
  sort: Sort[]
  filter: ColumnFilter
  groups: string[]
  columns: number
}

function show(start: Partial<Prefs> = {}) {
  document.body.replaceChildren()
  const host = document.createElement('div')
  host.style.cssText = 'width:1100px;height:400px;display:flex;flex-direction:column'
  document.body.append(host)
  const seen: Seen = {
    prefs: { ...DEFAULT_PREFS, ...start },
    sort: [],
    filter: {},
    groups: [],
    columns: 0,
  }
  function Harness() {
    const [prefs, setPrefs] = useState(seen.prefs)
    const [sort, setSort] = useState<Sort[]>([])
    const [filter, setFilter] = useState<ColumnFilter>({})
    const list = useRef<HTMLDivElement>(null)
    Object.assign(seen, { prefs, sort, filter })
    return (
      <Results
        result={RESULT}
        rows={ROWS}
        prefs={prefs}
        sort={sort}
        filter={filter}
        selected={null}
        listRef={list}
        onPrefs={setPrefs}
        onSort={setSort}
        onFilter={setFilter}
        onNeed={() => {}}
        onSelect={() => {}}
        onOpen={() => {}}
        onMenu={() => {}}
        onGroup={(name) => seen.groups.push(name)}
        onClosed={() => {}}
        onColumns={() => {
          seen.columns += 1
        }}
      />
    )
  }
  render(<Harness />, host)
  const head = (id: string) => host.querySelector<HTMLElement>(`.thead .hc[data-col="${id}"]`)
  const heads = () =>
    [...host.querySelectorAll<HTMLElement>('.thead .hr .hc[data-col]')].map(
      (each) => each.dataset.col,
    )
  const menuLine = (text: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('.tmenu [role^="menuitem"]')].find((line) =>
      line.textContent?.includes(text),
    )
  const openMenu = async (id: string) => {
    head(id)?.querySelector<HTMLElement>('.cm')?.click()
    await settle()
  }
  return { host, seen, head, heads, menuLine, openMenu }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 30))
const pointer = (target: EventTarget, type: string, clientX: number) =>
  target.dispatchEvent(
    new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, pointerId: 1 }),
  )

describe('Die Tabelle der Treffer', () => {
  it('sortiert mit einem Klick auf den Kopf, mit Umschalt nach einer weiteren Spalte', async () => {
    const { seen, head, heads } = show()
    expect(heads()).toEqual(['titel', 'wer', 'datum', 'konto', 'ordner'])

    head('wer')?.querySelector<HTMLElement>('.st')?.click()
    await settle()
    expect(seen.sort).toEqual([{ key: 'wer', dir: 1 }])
    expect(head('wer')?.getAttribute('aria-sort')).toBe('ascending')
    expect(head('wer')?.querySelector('.ar')?.textContent).toBe('▲')

    head('datum')
      ?.querySelector('.st')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
    await settle()
    expect(seen.sort).toEqual([
      { key: 'wer', dir: 1 },
      { key: 'datum', dir: -1 },
    ])
    expect(head('wer')?.querySelector('.ar')?.textContent).toBe('▲1')
    expect(head('datum')?.querySelector('.ar')?.textContent).toBe('▼2')
  })

  it('hat an jeder Spalte ein Menü mit Häkchen', async () => {
    const { seen, head, heads, menuLine, openMenu } = show()
    await openMenu('konto')
    expect(document.querySelector('.tmenu')?.getAttribute('role')).toBe('menu')
    expect(head('konto')?.querySelector('.cm')?.getAttribute('aria-expanded')).toBe('true')
    expect(menuLine('Absteigend sortieren')?.getAttribute('aria-checked')).toBe('false')
    // Was nichts ändert, ist gesperrt
    expect(menuLine('Standardbreite')?.disabled).toBe(true)

    menuLine('Absteigend sortieren')?.click()
    await settle()
    expect(seen.sort).toEqual([{ key: 'konto', dir: -1 }])
    expect(document.querySelector('.tmenu')).toBeNull()

    await openMenu('konto')
    expect(menuLine('Absteigend sortieren')?.getAttribute('aria-checked')).toBe('true')
    expect(menuLine('Aufsteigend sortieren')?.getAttribute('aria-checked')).toBe('false')
    menuLine('Nach Konto gruppieren')?.click()
    await settle()
    expect(seen.prefs.group).toBe('konto')

    await openMenu('konto')
    menuLine('Gruppierung aufheben')?.click()
    await settle()
    expect(seen.prefs.group).toBe('')

    await openMenu('konto')
    menuLine('Spalte ausblenden')?.click()
    await settle()
    expect(seen.prefs.columns.konto).toBe(false)
    expect(heads()).toEqual(['titel', 'wer', 'datum', 'ordner'])
  })

  it('lässt den Betreff nicht ausblenden und öffnet «Spalten …»', async () => {
    const { seen, menuLine, openMenu } = show()
    await openMenu('titel')
    expect(menuLine('Spalte ausblenden')?.disabled).toBe(true)
    menuLine('Spalten …')?.click()
    await settle()
    expect(seen.columns).toBe(1)
  })

  it('schliesst das Menü mit Esc und gibt dem Knopf den Fokus zurück', async () => {
    const { head, openMenu } = show()
    await openMenu('ordner')
    const first = document.querySelector<HTMLElement>('.tmenu [role^="menuitem"]')
    expect(document.activeElement).toBe(first)
    first?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await settle()
    expect(document.querySelector('.tmenu')).toBeNull()
    expect(document.activeElement).toBe(head('ordner')?.querySelector('.cm'))
  })

  it('ändert die Breite am Rand der Spalte, ein Doppelklick stellt sie zurück', async () => {
    const { seen, head, menuLine, openMenu } = show()
    const before = seen.prefs.widths.wer
    const grip = head('wer')?.querySelector<HTMLElement>('.trz')
    expect(grip).not.toBeNull()
    // «Von» steht rechts vom Betreff: Der Griff sitzt an der linken Kante, nach links wird sie breiter
    pointer(grip as HTMLElement, 'pointerdown', 500)
    pointer(document, 'pointermove', 470)
    pointer(document, 'pointerup', 470)
    await settle()
    expect(seen.prefs.widths.wer).toBe(before + 30)

    await openMenu('wer')
    expect(menuLine('Standardbreite')?.disabled).toBe(false)
    menuLine('Standardbreite')?.click()
    await settle()
    expect(seen.prefs.widths.wer).toBe(before)

    pointer(grip as HTMLElement, 'pointerdown', 500)
    pointer(document, 'pointermove', 460)
    pointer(document, 'pointerup', 460)
    await settle()
    expect(seen.prefs.widths.wer).toBe(before + 40)
    head('wer')
      ?.querySelector('.trz')
      ?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await settle()
    expect(seen.prefs.widths.wer).toBe(before)
  })

  it('links vom Betreff sitzt der Griff rechts', async () => {
    const { seen, head } = show({ order: ['datum', 'titel', 'wer', 'konto', 'ordner', 'size'] })
    const before = seen.prefs.widths.datum
    const grip = head('datum')?.querySelector<HTMLElement>('.trz')
    expect(grip?.classList.contains('end')).toBe(true)
    pointer(grip as HTMLElement, 'pointerdown', 150)
    pointer(document, 'pointermove', 175)
    pointer(document, 'pointerup', 175)
    await settle()
    expect(seen.prefs.widths.datum).toBe(before + 25)
  })

  it('schiebt eine Spalte mit Alt und den Pfeiltasten', async () => {
    const { seen, head, heads } = show()
    const button = head('wer')?.querySelector<HTMLElement>('.st')
    button?.focus()
    button?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true }),
    )
    await settle()
    expect(heads()).toEqual(['titel', 'datum', 'wer', 'konto', 'ordner'])
    expect(seen.prefs.order.slice(0, 3)).toEqual(['titel', 'datum', 'wer'])
    // Der Kopf behält den Fokus: Man kann gleich weiterschieben
    expect(document.activeElement).toBe(head('wer')?.querySelector('.st'))
  })

  it('zieht eine Spalte am Kopf an eine andere Stelle, ohne dabei zu sortieren', async () => {
    const { seen, head, heads } = show()
    const button = head('ordner')?.querySelector<HTMLElement>('.st') as HTMLElement
    const from = button.getBoundingClientRect()
    const title = (head('titel') as HTMLElement).getBoundingClientRect()
    pointer(button, 'pointerdown', from.left + 10)
    pointer(document, 'pointermove', title.left + 20)
    await settle()
    expect(head('ordner')?.classList.contains('drag')).toBe(true)
    expect(head('titel')?.classList.contains('dropb')).toBe(true)
    pointer(document, 'pointerup', title.left + 20)
    button.click()
    await settle()
    expect(heads()).toEqual(['ordner', 'titel', 'wer', 'datum', 'konto'])
    expect(seen.sort).toEqual([])
    expect(document.querySelector('.thead .dropb')).toBeNull()
  })

  it('hat unter dem Kopf eine Filterzeile', async () => {
    const { host, seen } = show()
    const input = host.querySelector<HTMLInputElement>('.tfl input[data-filter="wer"]')
    expect(input?.getAttribute('aria-label')).toContain('Von / Wer')
    expect(host.querySelector('.tfl [data-clear="wer"]')).toBeNull()
    ;(input as HTMLInputElement).value = 'ben'
    input?.dispatchEvent(new InputEvent('input', { bubbles: true }))
    await settle()
    expect(seen.filter).toEqual({ wer: 'ben' })

    host.querySelector<HTMLElement>('.tfl [data-clear="wer"]')?.click()
    await settle()
    expect(seen.filter).toEqual({})
    expect(host.querySelectorAll('.tfl input').length).toBe(5)
  })

  it('zeigt die Filterzeile nur, wenn sie gewünscht ist', () => {
    const { host } = show({ filterRow: false })
    expect(host.querySelector('.tfl')).toBeNull()
  })

  it('stellt die Zellen in die Reihenfolge der Spalten', async () => {
    const { host } = show({ order: ['datum', 'titel', 'wer', 'konto', 'ordner', 'size'] })
    await settle()
    const cells = [...(host.querySelector('.row.entry')?.querySelectorAll('.c') ?? [])].map(
      (cell) => (cell as HTMLElement).dataset.col,
    )
    expect(cells).toEqual([undefined, 'datum', 'titel', 'wer', 'konto', 'ordner'])
  })

  it('stellt Kopf, Filterzeile und Zeilen in dieselben Spalten', async () => {
    const { host, head } = show()
    await settle()
    const left = (element: Element | null | undefined) =>
      Math.round(element?.getBoundingClientRect().left ?? -1)
    const row = host.querySelector('.row.entry')
    for (const id of ['titel', 'wer', 'datum', 'konto', 'ordner']) {
      expect(left(row?.querySelector(`.c[data-col="${id}"]`)), id).toBe(left(head(id)))
      const input = host.querySelector(`.tfl input[data-filter="${id}"]`)
      expect(left(input?.parentElement), id).toBe(left(head(id)))
    }
    // Kopf und Filterzeile stehen untereinander, die Zeilen darunter
    const bottom = (selector: string) =>
      host.querySelector(selector)?.getBoundingClientRect().bottom ?? 0
    expect(bottom('.thead .hr')).toBeLessThanOrEqual(bottom('.thead .tfl'))
    expect(bottom('.thead')).toBeLessThanOrEqual(
      host.querySelector('.list')?.getBoundingClientRect().top ?? 0,
    )
  })

  it('zeigt eine Gruppe mit Pfeil, Namen und Zahl', async () => {
    const { host, seen } = show({ group: 'ordner' })
    await settle()
    const group = host.querySelector<HTMLElement>('.row.group')
    expect(group?.getAttribute('aria-expanded')).toBe('true')
    expect(group?.querySelector('.tw')?.textContent).toBe('▾')
    expect(group?.querySelector('.k')?.textContent).toBe('Ordner: Reisen')
    expect(group?.querySelector('.n')?.textContent).toBe('2')
    group?.click()
    expect(seen.groups).toEqual(['Reisen'])
  })
})

describe('Der Dialog «Spalten»', () => {
  function open() {
    document.body.replaceChildren()
    const host = document.createElement('div')
    document.body.append(host)
    const seen = { prefs: DEFAULT_PREFS, closed: 0 }
    function Harness() {
      const [prefs, setPrefs] = useState(DEFAULT_PREFS)
      seen.prefs = prefs
      return (
        <ColumnsDialog
          prefs={prefs}
          onPrefs={setPrefs}
          onClose={() => {
            seen.closed += 1
          }}
        />
      )
    }
    render(<Harness />, host)
    const line = (id: string) => host.querySelector<HTMLElement>(`.tcols li[data-col="${id}"]`)
    return { host, seen, line }
  }

  it('blendet Spalten ein und aus und stellt sie um', async () => {
    const { host, seen, line } = open()
    expect(
      [...host.querySelectorAll<HTMLElement>('.tcols li')].map((each) => each.dataset.col),
    ).toEqual(['titel', 'wer', 'datum', 'konto', 'ordner', 'size'])
    // Der Betreff bleibt immer stehen
    expect(line('titel')?.querySelector('input')?.disabled).toBe(true)
    expect(line('size')?.querySelector('input')?.checked).toBe(false)

    line('size')?.querySelector('input')?.click()
    await settle()
    expect(seen.prefs.columns.size).toBe(true)

    expect(line('titel')?.querySelector<HTMLButtonElement>('[data-move="up"]')?.disabled).toBe(true)
    line('titel')?.querySelector<HTMLElement>('[data-move="down"]')?.click()
    await settle()
    expect(seen.prefs.order.slice(0, 2)).toEqual(['wer', 'titel'])

    host.querySelector<HTMLElement>('[data-act="close"]')?.click()
    expect(seen.closed).toBe(1)
  })
})
