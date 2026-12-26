import { render } from 'preact'
import { describe, expect, it } from 'vitest'
import { suggest } from '../core/suggest'
import type { Doc } from '../core/types'
import {
  DEFAULT_SETTINGS,
  type RowData,
  type SearchParams,
  type SearchResult,
} from '../shared/protocol'
import type { Client } from '../ui/client'
import '../ui/base.css'
import './quick.css'
import { Quick } from './Quick'

const VOCAB = {
  konten: ['Büro'],
  ordner: [],
  tags: [],
  kalender: [],
  orte: [],
  firmen: [],
  typen: [],
  personen: [],
}

const doc = (at: number): Doc => ({
  key: `m${at}`,
  art: 'mail',
  titel: `Treffer ${at}`,
  wer: 'Mira Keller',
  vonAdr: 'mira@reisewerk.example',
  an: [],
  datum: 0,
  tags: [],
  firma: [],
  anh: false,
  size: 0,
  ref: {},
})

function mount(total = 20) {
  document.body.replaceChildren()
  const host = document.createElement('div')
  document.body.append(host)
  const searches: SearchParams[] = []
  const acts: { action: string; key: string }[] = []
  const asked: { query: string; all?: boolean }[] = []
  const client = {
    call: async (name: string, input: unknown) => {
      if (name === 'settings') return DEFAULT_SETTINGS
      if (name === 'search') {
        const params = input as SearchParams
        searches.push(params)
        const rows: RowData[] = Array.from({ length: Math.min(total, params.count) }, (_, i) => ({
          kind: 'entry',
          doc: doc(i + 1),
          reasons: [],
          snippet: [],
          isApprox: false,
          isInGroup: false,
        }))
        return {
          query: params.query,
          total,
          rowCount: total,
          rows,
          words: [],
          criteria: [],
          invalid: [],
          dropped: [],
        } as unknown as SearchResult
      }
      if (name === 'suggest') {
        const params = input as { query: string; caret: number; all?: boolean }
        asked.push({ query: params.query, ...(params.all ? { all: true } : {}) })
        return suggest(params.query, params.caret, VOCAB, [], params.all)
      }
      if (name === 'act') acts.push(input as { action: string; key: string })
      return null
    },
    onPush: () => () => {},
  } as unknown as Client
  render(<Quick client={client} />, host)
  const input = host.querySelector('input') as HTMLInputElement
  const settle = () => new Promise((resolve) => setTimeout(resolve, 40))
  const type = async (text: string) => {
    input.value = text
    input.setSelectionRange(text.length, text.length)
    input.dispatchEvent(new InputEvent('input', { bubbles: true }))
    await settle()
  }
  const press = async (key: string, more: KeyboardEventInit = {}) => {
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }),
    )
    await settle()
  }
  const titles = () =>
    [...host.querySelectorAll('.found .it')].map((row) => row.querySelector('.cut')?.textContent)
  return { host, input, type, press, titles, searches, acts, asked }
}

describe('Direkt Suche: blättern', () => {
  it('Bild ab und Bild auf blättern durch die Treffer', async () => {
    const { host, type, press, titles } = mount(20)
    await type('treffer')
    expect(titles()).toEqual(Array.from({ length: 8 }, (_, i) => `Treffer ${i + 1}`))

    await press('PageDown')
    expect(titles()).toEqual(Array.from({ length: 8 }, (_, i) => `Treffer ${i + 9}`))
    expect(host.querySelector('.found .cap')?.textContent).toBe('Treffer 9 bis 16 von 20')

    await press('PageDown')
    expect(titles()).toEqual(['Treffer 17', 'Treffer 18', 'Treffer 19', 'Treffer 20'])
    await press('PageDown')
    expect(titles()).toEqual(['Treffer 17', 'Treffer 18', 'Treffer 19', 'Treffer 20'])

    await press('PageUp')
    expect(titles()[0]).toBe('Treffer 9')
    await press('PageUp')
    await press('PageUp')
    expect(titles()[0]).toBe('Treffer 1')
    expect(host.querySelector('.found .cap')?.textContent).toBe('Beste Treffer')
  })

  it('Enter zeigt den gewählten Treffer der aufgeblätterten Seite', async () => {
    const { type, press, acts } = mount(20)
    await type('treffer')
    await press('PageDown')
    await press('ArrowDown')
    await press('Enter')
    expect(acts).toEqual([{ action: 'locate', key: 'm10' }])
  })

  it('eine neue Eingabe beginnt wieder bei den besten Treffern', async () => {
    const { type, press, titles } = mount(20)
    await type('treffer')
    await press('PageDown')
    await type('treffer x')
    expect(titles()[0]).toBe('Treffer 1')
  })

  it('nennt die Tasten zum Blättern', async () => {
    const { host } = mount()
    expect(host.querySelector('.keys')?.textContent).toContain('blättern')
  })
})

describe('Direkt Suche: Schalter', () => {
  it('zeigt getippte Kriterien als Schalter unter der Eingabe; das Kreuz nimmt sie aus der Eingabe', async () => {
    const { host, input, type, searches } = mount()
    await type('von:mira nicht an:ben rechnung')
    expect(searches.at(-1)?.query).toBe('von:mira nicht an:ben rechnung')
    const chips = [...host.querySelectorAll('.chips .chip')]
    expect(chips.map((chip) => chip.querySelector('.what')?.textContent)).toEqual([
      'Von: mira',
      'nicht An: ben',
    ])
    expect(chips[1]?.classList.contains('not')).toBe(true)
    chips[0]?.querySelector<HTMLButtonElement>('button.x')?.click()
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(input.value).toBe('nicht an:ben rechnung')
  })

  it('schlägt beim Tippen Kriterien vor; Tab übernimmt den ersten Vorschlag', async () => {
    const { host, input, type, press } = mount()
    await type('rechnung vo')
    const offers = [...host.querySelectorAll('.offers button')].map((each) => each.textContent)
    expect(offers[0]).toContain('von:')
    await press('Tab')
    expect(input.value).toBe('rechnung von:')
  })

  it('Strg+Leertaste zeigt alle Kriterien', async () => {
    const { host, type, press, asked } = mount()
    await type('rechnung ')
    await press(' ', { ctrlKey: true })
    expect(asked.at(-1)).toEqual({ query: 'rechnung ', all: true })
    const offers = [...host.querySelectorAll('.offers button')].map((each) => each.textContent)
    expect(offers.some((text) => text?.includes('an:'))).toBe(true)
    expect(offers.some((text) => text?.includes('nicht'))).toBe(true)
  })

  it('ohne Vorschläge bleibt Tab eine gewöhnliche Taste', async () => {
    const { host, type } = mount()
    await type('rechnung')
    expect(host.querySelector('.offers')).toBeNull()
  })
})
