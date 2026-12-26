import { render } from 'preact'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Doc } from '../core/types'
import '../ui/base.css'
import './search.css'

// `ui/client.ts` greift beim Laden auf `messenger.runtime` zu
let Overlays: typeof import('./Overlays')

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
})

const mail: Doc = {
  key: 'm1',
  art: 'mail',
  titel: 'Offerte',
  wer: 'Mira Keller',
  vonAdr: 'mira@reisewerk.example',
  an: [],
  datum: 0,
  tags: [],
  firma: [],
  anh: false,
  size: 0,
  konto: 'Firma',
  ordner: 'Posteingang',
  ref: {},
}

function show(query = '') {
  document.body.replaceChildren()
  const host = document.createElement('div')
  document.body.append(host)
  const refined: string[] = []
  render(
    <Overlays.ContextMenu
      doc={mail}
      x={10}
      y={10}
      query={query}
      onRefine={(piece) => refined.push(piece)}
      onAct={() => {}}
      onClose={() => {}}
    />,
    host,
  )
  const item = (text: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('.menu button')].find((button) =>
      button.textContent?.includes(text),
    )
  return { host, refined, item }
}

const key = (type: 'keydown' | 'keyup', ctrlKey: boolean) =>
  window.dispatchEvent(new KeyboardEvent(type, { key: 'Control', ctrlKey, bubbles: true }))
const settle = () => new Promise((resolve) => setTimeout(resolve, 30))

describe('Rechtsklick auf einen Treffer', () => {
  it('ein Klick verfeinert, Strg+Klick schliesst aus', () => {
    const { refined, item } = show()
    item('mira@reisewerk.example')?.click()
    item('Posteingang')?.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }),
    )
    expect(refined).toEqual(['von:mira@reisewerk.example', 'nicht ordner:Posteingang'])
  })

  it('mit gedrückter Strg-Taste steht «Ausschliessen» da, und die Einträge tragen «nicht»', async () => {
    const { host, item } = show()
    expect(host.querySelector('.menu .cap')?.textContent).toContain('Verfeinern mit')
    expect(host.querySelector('.menu .cap')?.textContent).toContain('Strg')

    // Das Menü hört erst nach dem ersten Zeichnen auf die Tasten
    await settle()
    key('keydown', true)
    await settle()
    expect(host.querySelector('.menu')?.classList.contains('not')).toBe(true)
    expect(host.querySelector('.menu .cap')?.textContent).toContain('Ausschliessen')
    expect(item('Posteingang')?.textContent).toContain('nicht')

    key('keyup', false)
    await settle()
    expect(host.querySelector('.menu')?.classList.contains('not')).toBe(false)
    expect(item('Posteingang')?.textContent).not.toContain('nicht')
  })

  it('bietet nicht an, was schon ausgeschlossen ist', () => {
    const { item } = show('nicht ordner:Posteingang')
    expect(item('Posteingang')).toBeUndefined()
    expect(item('mira@reisewerk.example')).toBeDefined()
  })
})
