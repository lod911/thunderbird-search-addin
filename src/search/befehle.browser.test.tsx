import { render } from 'preact'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { CommandGroup } from '../shared/protocol'
import type { Client } from '../ui/client'
import '../ui/base.css'
import './search.css'

// `ui/client.ts` greift beim Laden auf `messenger.runtime` zu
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
  Dialogs = await import('./Dialogs')
})

beforeEach(() => localStorage.clear())

const CALENDAR = 'calendar-addin@lod911'
const GROUPS: CommandGroup[] = [
  {
    addonId: null,
    name: 'Linus-Suche',
    commands: [
      { id: 'search', title: 'Suche …' },
      { id: 'new-tab', title: 'Neuer Such-Tab' },
    ],
  },
  {
    addonId: CALENDAR,
    name: 'Linus-Kalender',
    commands: [{ id: 'new-event', title: 'Neuer Termin' }],
  },
]

/** Preact zeichnet nach dem nächsten Bild; Effekte laufen danach */
const settled = () =>
  new Promise((done) => requestAnimationFrame(() => setTimeout(() => setTimeout(done, 0), 0)))

async function show() {
  document.body.replaceChildren()
  const host = document.createElement('div')
  document.body.append(host)
  const ran: unknown[] = []
  const local: string[] = []
  const client = {
    call: async (name: string, input: unknown) => {
      if (name === 'allCommands') return GROUPS
      ran.push(input)
      return true
    },
    onPush: () => () => {},
  } as unknown as Client
  render(
    <Dialogs.CommandMenu
      client={client}
      local={[{ title: 'Jetzt abgleichen', keywords: [], run: () => void local.push('sync') }]}
      onClose={() => render(null, host)}
    />,
    host,
  )
  // Die Befehle der Add-ins kommen nach, sobald der Hintergrund geantwortet hat
  for (let tries = 0; tries < 50 && host.querySelectorAll('.cmdlist .it').length < 4; tries += 1) {
    await settled()
  }
  /** Die Zeilen des Menüs in ihrer Reihenfolge: Überschriften in eckigen Klammern */
  const lines = () =>
    [...host.querySelectorAll('.cmdlist > *')].map((line) =>
      line.getAttribute('role') === 'option'
        ? line.querySelector('.t')?.textContent
        : `[${line.textContent}]`,
    )
  const active = () => host.querySelector('.cmdlist .it.on .t')?.textContent
  const input = () => host.querySelector('input') as HTMLInputElement
  const key = async (name: string) => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
    await settled()
  }
  const type = async (text: string) => {
    input().value = text
    input().dispatchEvent(new InputEvent('input', { bubbles: true }))
    await settled()
  }
  const run = async (title: string) => {
    const line = [...host.querySelectorAll<HTMLElement>('.cmdlist .it')].find(
      (each) => each.querySelector('.t')?.textContent === title,
    )
    if (!line) throw new Error(`Kein Befehl «${title}»`)
    line.click()
    await settled()
  }
  return { host, ran, local, lines, active, key, type, run }
}

describe('Befehlsmenü von Linus-Suche ohne Suchwort', () => {
  it('zeigt erst Linus-Suche mit den Befehlen des Tabs, dann die anderen Add-ins, je alphabetisch', async () => {
    const menu = await show()

    expect(menu.lines()).toEqual([
      '[Linus-Suche]',
      'Jetzt abgleichen',
      'Neuer Such-Tab',
      'Suche …',
      '[Linus-Kalender]',
      'Neuer Termin',
    ])
    expect(menu.active()).toBe('Jetzt abgleichen')
  })

  it('merkt sich, was ausgeführt wurde, und zeigt es beim nächsten Öffnen zuoberst', async () => {
    const first = await show()
    await first.run('Neuer Termin')
    expect(first.ran).toEqual([{ addonId: CALENDAR, id: 'new-event' }])
    expect(first.host.querySelector('.cmdlist')).toBeNull()

    const second = await show()
    await second.run('Jetzt abgleichen')
    expect(second.local).toEqual(['sync'])

    const third = await show()
    expect(third.lines()).toEqual([
      '[Zuletzt verwendet]',
      'Jetzt abgleichen',
      'Neuer Termin',
      '[Linus-Suche]',
      'Neuer Such-Tab',
      'Suche …',
    ])
  })

  it('wandert mit den Pfeiltasten über die Gruppen hinweg und führt mit Enter aus', async () => {
    const first = await show()
    await first.run('Suche …')

    const menu = await show()
    expect(menu.active()).toBe('Suche …')
    await menu.key('ArrowDown')
    expect(menu.active()).toBe('Jetzt abgleichen')
    await menu.key('ArrowDown')
    await menu.key('ArrowDown')
    expect(menu.active()).toBe('Neuer Termin')
    await menu.key('Enter')

    expect(menu.ran).toEqual([{ addonId: CALENDAR, id: 'new-event' }])
  })

  it('zeigt mit Suchwort keine Gruppen: der beste Treffer zuerst', async () => {
    const first = await show()
    await first.run('Suche …')

    const menu = await show()
    await menu.type('neu')

    expect(menu.lines()).toEqual(['Neuer Such-Tab', 'Neuer Termin'])
  })
})
