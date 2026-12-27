import { render } from 'preact'
import { beforeAll, describe, expect, it } from 'vitest'
import type { AccountStatus, Settings, Status } from '../shared/protocol'
import type { Client } from '../ui/client'
import '../ui/base.css'
import './search.css'

// `ui/client.ts` greift beim Laden auf `messenger.runtime` zu
let Overlays: typeof import('./Overlays')
let Dialogs: typeof import('./Dialogs')

beforeAll(async () => {
  ;(globalThis as unknown as { messenger: unknown }).messenger = {
    runtime: {
      connect: () => ({
        postMessage: () => {},
        onMessage: { addListener: () => {} },
        onDisconnect: { addListener: () => {} },
      }),
      getManifest: () => ({ version: '0.0.0' }),
      getURL: (path: string) => path,
    },
  }
  Overlays = await import('./Overlays')
  Dialogs = await import('./Dialogs')
})

const account = (over: Partial<AccountStatus>): AccountStatus => ({
  id: 'account1',
  name: 'Arbeit',
  phase: 'text',
  done: 120,
  total: 8000,
  mails: 8000,
  note: '',
  current: '',
  since: Date.now(),
  failed: 0,
  failedFolders: [],
  ...over,
})

const status = (accounts: AccountStatus[]): Status => ({
  state: 'abgleich',
  waitsFor: null,
  counts: { mail: 8000, anhang: 12, termin: 3, aufgabe: 2, kontakt: 40 },
  accounts,
  textMissing: 7880,
  filesMissing: 4,
  failed: 0,
  failedFolders: accounts.reduce((sum, each) => sum + each.failedFolders.length, 0),
  version: 1,
})

const client = { call: async () => [], onPush: () => () => {} } as unknown as Client

function mount(): HTMLElement {
  document.body.replaceChildren()
  const host = document.createElement('div')
  document.body.append(host)
  return host
}

describe('Worauf der Abgleich wartet', () => {
  const cases = [
    ['fetching', 'Abgleich wartet: Thunderbird holt Mails ab'],
    ['user', 'Abgleich wartet auf eine Pause von dir'],
  ] as const

  it.each(cases)('steht in der Statuszeile und im Dialog: %s', async (waitsFor, text) => {
    const waiting = { ...status([account({})]), waitsFor }
    const host = mount()
    const shared = { settings: { isPaused: false } as Settings, onPause: () => {} }
    render(
      <>
        <Overlays.StatusBar {...shared} status={waiting} toast={null} onDetail={() => {}} />
        <Dialogs.SyncDialog {...shared} client={client} status={waiting} onClose={() => {}} />
      </>,
      host,
    )
    expect(host.querySelector('.status .state')?.textContent).toContain(text)
    expect(host.querySelector('.status .spin')).toBeNull()
    expect(host.querySelector('.dialog .lead')?.textContent).toContain(text)
  })
})

describe('Statuszeile des Such-Tabs', () => {
  it('zeigt beim Einlesen weder Balken noch laufende Zahlen je Konto', () => {
    const host = mount()
    render(
      <Overlays.StatusBar
        status={status([account({})])}
        settings={{ isPaused: false } as Settings}
        toast={null}
        onPause={() => {}}
        onDetail={() => {}}
      />,
      host,
    )
    expect(host.querySelector('progress')).toBeNull()
    expect(host.textContent).not.toContain('120 von')
    expect(host.textContent).toContain('Abgleich läuft')
  })

  it('nennt weiterhin ein Konto, das nicht erreichbar ist', () => {
    const host = mount()
    render(
      <Overlays.StatusBar
        status={status([account({ phase: 'fehler', note: 'keine Verbindung' })])}
        settings={{ isPaused: false } as Settings}
        toast={null}
        onPause={() => {}}
        onDetail={() => {}}
      />,
      host,
    )
    expect(host.textContent).toContain('Arbeit: nicht erreichbar')
  })
})

describe('Abgleich im Einzelnen', () => {
  const LONG = 'Posteingang › Unterordner › '.repeat(30)
  const show = (host: HTMLElement, accounts: AccountStatus[]) =>
    render(
      <Dialogs.SyncDialog
        client={client}
        status={status(accounts)}
        settings={{ isPaused: false } as Settings}
        onPause={() => {}}
        onClose={() => {}}
      />,
      host,
    )
  const logTop = (host: HTMLElement) =>
    (host.querySelector('ol.log') as HTMLElement).getBoundingClientRect().top

  it('hält das Protokoll an seinem Platz, wenn «Gerade» mehrzeilig wird', () => {
    const host = mount()
    show(host, [account({ current: 'Posteingang › Hallo' })])
    const before = logTop(host)
    show(host, [
      account({ current: LONG, note: 'Zeitgrenze erreicht, das Konto wird später fortgesetzt' }),
      account({ id: 'account2', name: 'Privat', current: LONG }),
    ])
    expect(logTop(host)).toBe(before)
  })

  it('nennt bei einem fertigen Konto die Ordner, die nicht gelesen wurden', () => {
    const host = mount()
    show(host, [
      account({ phase: 'fertig', done: 0, total: 0, failedFolders: ['Posteingang/Ablage', 'Alt'] }),
      account({ id: 'account2', name: 'Privat', phase: 'fertig', done: 0, total: 0 }),
    ])
    const [first, second] = [...host.querySelectorAll('table.accounts tbody tr')]
    expect(first?.children[1]?.textContent).toBe('fertig, mit Lücken')
    expect(first?.classList.contains('warn')).toBe(true)
    expect(first?.children[4]?.textContent).toBe('2 Ordner')
    expect(first?.children[4]?.getAttribute('title')).toContain('Posteingang/Ablage')
    expect(second?.children[1]?.textContent).toBe('fertig')
    expect(host.querySelector('p.lead')?.textContent).toContain('2 Ordner nicht gelesen')
    const retry = [...host.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('erneut versuchen'),
    )
    expect(retry?.disabled).toBe(false)
  })

  it('zeigt die Konten in einem Bereich mit eigenem Scrollbalken', () => {
    const host = mount()
    const many = Array.from({ length: 12 }, (_, i) =>
      account({ id: `account${i}`, name: `Konto ${i}`, current: LONG }),
    )
    show(host, many)
    const box = host.querySelector('.accounts-box') as HTMLElement
    expect(box.querySelector('table.accounts')).not.toBeNull()
    expect(box.scrollHeight).toBeGreaterThan(box.clientHeight)
    expect(getComputedStyle(box).overflowY).toBe('auto')
  })
})
