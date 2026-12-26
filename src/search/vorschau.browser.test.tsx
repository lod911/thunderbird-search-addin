import { render } from 'preact'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Doc } from '../core/types'
import type { Detail } from '../shared/protocol'
import type { Client } from '../ui/client'
import '../ui/base.css'
import './search.css'

// `ui/client.ts` greift beim Laden auf `messenger.runtime` zu
let Preview: typeof import('./Preview')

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
  Preview = await import('./Preview')
})

const mail = (dateien: Doc['dateien']): Doc => ({
  key: 'm1',
  art: 'mail',
  titel: 'Reise nach Tirana',
  wer: 'Mira Keller',
  vonAdr: 'mira@reisewerk.example',
  an: ['ben@example.com'],
  datum: Date.UTC(2026, 2, 5),
  tags: [],
  firma: [],
  anh: Boolean(dateien?.length),
  size: 0,
  konto: 'Firma',
  ordner: 'Posteingang',
  ref: {},
  ...(dateien ? { dateien } : {}),
})

const FILES = [
  { n: 'Reiseprogramm.pdf', size: 20_480, part: '1.2', type: 'application/pdf' },
  { n: 'Karte.png', size: 8_192, part: '1.3', type: 'image/png' },
]

function show(doc: Doc) {
  document.body.replaceChildren()
  const host = document.createElement('div')
  host.style.cssText = 'height:500px;display:flex'
  document.body.append(host)
  const acts: [string, string][] = []
  const client = { call: async () => null, onPush: () => () => {} } as unknown as Client
  const detail = { doc, text: 'Der Text der Mail. '.repeat(400), isFetching: false, threadCount: 1 }
  render(
    <Preview.Preview
      client={client}
      detail={detail as Detail}
      result={null}
      query=""
      markColor="#ffe066"
      onRefine={() => {}}
      onAct={(action, key) => acts.push([action, key])}
    />,
    host,
  )
  return { host, acts }
}

describe('Anhänge in der Vorschau', () => {
  it('stehen unten, unter dem Text, wie im Nachrichtenfenster', () => {
    const { host } = show(mail(FILES))
    const bar = host.querySelector('.preview > footer.files') as HTMLElement
    const body = host.querySelector('.preview > .body') as HTMLElement
    expect(bar).not.toBeNull()
    expect(body.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(bar.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      body.getBoundingClientRect().bottom - 1,
    )
    // Der lange Text rollt für sich; die Anhänge bleiben im Bild
    const pane = (host.querySelector('.preview') as HTMLElement).getBoundingClientRect()
    expect(bar.getBoundingClientRect().bottom).toBeLessThanOrEqual(pane.bottom + 1)
    expect(host.querySelector('.preview header button.file')).toBeNull()
  })

  it('nennen Zahl und Grösse, darunter jede Datei mit Namen und Grösse', () => {
    const { host } = show(mail(FILES))
    expect(host.querySelector('footer.files .sum')?.textContent).toBe('2 Anhänge · 28 KB')
    const names = [...host.querySelectorAll('footer.files button.file')].map(
      (file) => file.textContent,
    )
    expect(names).toEqual(['Reiseprogramm.pdf20 KB', 'Karte.png8 KB'])
    const one = show(mail([FILES[0] as (typeof FILES)[0]]))
    expect(one.host.querySelector('footer.files .sum')?.textContent).toBe('1 Anhang · 20 KB')
  })

  it('Doppelklick und Enter öffnen den Anhang', () => {
    const { host, acts } = show(mail(FILES))
    const [first, second] = [...host.querySelectorAll('footer.files button.file')]
    first?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    second?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(acts.map(([action]) => action)).toEqual(['open', 'open'])
    expect(acts[0]?.[1]).toContain('1.2')
    expect(acts[1]?.[1]).toContain('1.3')
  })

  it('ohne Anhänge gibt es die Leiste nicht', () => {
    const { host } = show(mail(undefined))
    expect(host.querySelector('footer.files')).toBeNull()
  })
})
