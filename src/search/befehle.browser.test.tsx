import { render } from 'preact'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { hoverOver, mouseAway } from '../../tests/support/pointer'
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
      if (name === 'quickActionCommands') return null
      ran.push(input)
      return true
    },
    onPush: () => () => {},
  } as unknown as Client
  render(
    <Dialogs.CommandMenu
      client={client}
      local={[{ title: 'Jetzt abgleichen', keywords: [], run: () => void local.push('sync') }]}
      onMessage={() => {}}
      onClose={() => render(null, host)}
    />,
    host,
  )
  // Die Befehle der Add-ins kommen nach, sobald der Hintergrund geantwortet hat
  const hasOthers = () => host.querySelector('.cmdlist')?.textContent?.includes('Neuer Termin')
  for (let tries = 0; tries < 50 && !hasOthers(); tries += 1) await settled()
  /** Die Zeilen des Menüs in ihrer Reihenfolge: Überschriften in eckigen Klammern */
  const lines = () =>
    [...host.querySelectorAll('.cmdlist > *')].map((line) =>
      line.getAttribute('role') === 'option'
        ? line.querySelector('.t')?.textContent
        : `[${line.textContent}]`,
    )
  const active = () => host.querySelector('.cmdlist .it.on .t')?.textContent
  const input = () => host.querySelector('input') as HTMLInputElement
  const key = async (name: string, isComposing = false) => {
    input().dispatchEvent(new KeyboardEvent('keydown', { key: name, isComposing, bubbles: true }))
    await settled()
  }
  const type = async (text: string) => {
    input().value = text
    input().dispatchEvent(new InputEvent('input', { bubbles: true }))
    await settled()
  }
  const row = (title: string) => {
    const found = [...host.querySelectorAll<HTMLElement>('.cmdlist .it')].find(
      (each) => each.querySelector('.t')?.textContent === title,
    )
    if (!found) throw new Error(`Kein Befehl «${title}»`)
    return found
  }
  const run = async (title: string) => {
    row(title).click()
    await settled()
  }
  return { host, ran, local, lines, active, row, key, type, run }
}

/** Bis die kurze Sperre vorbei ist, die auf nachkommende Zeilen folgt */
const afterArrival = () => new Promise((resolve) => setTimeout(resolve, 600))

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
    // Keine Vorauswahl
    expect(menu.active()).toBeUndefined()
  })

  it('tut mit Enter nichts, solange keine Zeile gewählt ist', async () => {
    const first = await show()
    await first.run('Neuer Termin')

    const menu = await show()
    expect(menu.lines().slice(0, 2)).toEqual(['[Zuletzt verwendet]', 'Neuer Termin'])
    await menu.key('Enter')
    for (const blank of ['', '  ']) {
      await menu.type('neu')
      await menu.type(blank)
      expect(menu.active()).toBeUndefined()
      await menu.key('Enter')
    }
    await menu.type('zzz')
    await menu.key('Enter')

    expect(menu.ran).toEqual([])
    expect(menu.active()).toBeUndefined()
    expect(menu.host.querySelector('.cmdlist')).not.toBeNull()
  })

  it('wählt mit dem Pfeil nach oben zuerst die letzte Zeile, nach dem Tippen die oberste, nach dem Leeren keine', async () => {
    const menu = await show()

    await menu.key('ArrowUp')
    expect(menu.active()).toBe('Neuer Termin')

    await menu.type('such')
    expect(menu.lines().length).toBeGreaterThan(1)
    expect(menu.active()).toBe(menu.lines()[0])
    await menu.key('ArrowDown')
    expect(menu.active()).toBe(menu.lines()[1])
    await menu.type('suche')
    expect(menu.active()).toBe(menu.lines()[0])

    await menu.type('')
    expect(menu.active()).toBeUndefined()
  })

  it('führt nach dem Tippen mit Enter die oberste Zeile aus', async () => {
    const menu = await show()
    await menu.type('termin')
    expect(menu.active()).toBe('Neuer Termin')

    await menu.key('Enter')

    expect(menu.ran).toEqual([{ addonId: CALENDAR, id: 'new-event' }])
    expect(menu.host.querySelector('.cmdlist')).toBeNull()
  })

  it('führt mit Enter unmittelbar nach dem letzten Buchstaben aus, was dazu zuoberst steht', async () => {
    const menu = await show()
    await menu.type('abgleichen')
    expect(menu.active()).toBe('Jetzt abgleichen')

    // Vor dem nächsten Bild: Zwischen zwei Eingaben des Users liegt nur das Ende der ersten
    const typed = menu.type('termin')
    await Promise.resolve()
    await menu.key('Enter')
    await typed

    expect(menu.local).toEqual([])
    expect(menu.ran).toEqual([{ addonId: CALENDAR, id: 'new-event' }])
  })

  it('lässt Enter und Pfeiltasten der Eingabe, solange ein Zeichen entsteht', async () => {
    const menu = await show()
    await menu.type('neu')
    const first = menu.active()

    await menu.key('ArrowDown', true)
    await menu.key('Enter', true)

    expect(menu.active()).toBe(first)
    expect(menu.ran).toEqual([])
    expect(menu.host.querySelector('.cmdlist')).not.toBeNull()
  })

  it('tut mit Enter auch dann nichts, wenn die Maus über einer Zeile steht', async () => {
    const menu = await show()
    await afterArrival()

    await hoverOver(menu.row('Neuer Termin'))
    await settled()

    expect(menu.active()).toBeUndefined()
    await menu.key('Enter')
    expect(menu.ran).toEqual([])
    expect(menu.host.querySelector('.cmdlist')).not.toBeNull()
    await mouseAway()
  })

  it('behält die mit den Pfeiltasten gewählte Zeile, wenn die Maus sich bewegt', async () => {
    const menu = await show()
    await afterArrival()
    await menu.key('ArrowDown')
    expect(menu.active()).toBe('Jetzt abgleichen')

    await hoverOver(menu.row('Neuer Termin'))
    await settled()

    expect(menu.active()).toBe('Jetzt abgleichen')
    // Die Zeile unter der Maus ist hervorgehoben, aber schwächer als die gewählte
    const backgrounds = ['Jetzt abgleichen', 'Neuer Termin', 'Suche …'].map(
      (title) => getComputedStyle(menu.row(title)).backgroundColor,
    )
    expect(new Set(backgrounds).size).toBe(3)
    await menu.key('Enter')
    expect(menu.local).toEqual(['sync'])
    expect(menu.ran).toEqual([])
    await mouseAway()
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
    expect(menu.active()).toBeUndefined()
    await menu.key('ArrowDown')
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
