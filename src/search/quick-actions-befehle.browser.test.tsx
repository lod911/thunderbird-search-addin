// Die Quick Actions von Linus-Mail im Befehlsmenü des Such-Tabs. Verschoben wird in Linus-Mail;
// hier zählt, was das Menü zeigt und was es verlangt.
import { render } from 'preact'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { hoverOver, mouseAway } from '../../tests/support/pointer'
import type { QuickActionMenu, QuickActionRunAnswer } from '../linus-common/quick-action-commands'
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

const GROUPS: CommandGroup[] = [
  { addonId: null, name: 'Linus-Suche', commands: [{ id: 'search', title: 'Suche …' }] },
  {
    addonId: 'mail-addin@lod911',
    name: 'Linus-Editor',
    commands: [{ id: 'new-mail', title: 'Neue Mail im Linus-Editor' }],
  },
]
const MENU: QuickActionMenu = {
  windowId: 7,
  selection: 'abc123',
  actions: [
    { id: 'a', name: 'Rechnungen', color: '#1a7f37', detail: 'Büro' },
    { id: 'b', name: 'Offerten', color: '#6f42c1', detail: 'Büro' },
    {
      id: 'c',
      name: 'Belege',
      color: '#cf222e',
      detail: 'Zielordner fehlt',
      hint: '«Belege» geht nicht: Den Zielordner gibt es nicht mehr.',
      blocked: true,
    },
  ],
}

/** Preact zeichnet nach dem nächsten Bild; Effekte laufen danach */
const settled = () =>
  new Promise((done) => requestAnimationFrame(() => setTimeout(() => setTimeout(done, 0), 0)))

async function show({
  load = async (): Promise<QuickActionMenu | null> => MENU,
  answer = { ok: true } as QuickActionRunAnswer,
} = {}) {
  document.body.replaceChildren()
  const host = document.createElement('div')
  host.style.width = '900px'
  document.body.append(host)
  const runs: unknown[] = []
  const messages: string[] = []
  const client = {
    call: async (name: string, input: unknown) => {
      if (name === 'allCommands') return GROUPS
      if (name === 'quickActionCommands') return load()
      if (name === 'runCommand') return true
      if (name === 'runQuickAction') {
        runs.push(input)
        return answer
      }
      throw new Error(`Unerwarteter Aufruf ${name}`)
    },
    onPush: () => () => {},
  } as unknown as Client
  render(
    <Dialogs.CommandMenu
      client={client}
      local={[]}
      onMessage={(text) => void messages.push(text)}
      onClose={() => render(null, host)}
    />,
    host,
  )
  for (let tries = 0; tries < 5; tries += 1) await settled()
  const rows = () => [...host.querySelectorAll<HTMLElement>('.cmdlist .it')]
  const titleOf = (row: Element | null | undefined) => row?.querySelector('.t')?.textContent
  const titles = () => rows().map(titleOf)
  const row = (title: string) => {
    const found = rows().find((each) => titleOf(each) === title)
    if (!found) throw new Error(`Keine Zeile «${title}»: ${titles().join(', ')}`)
    return found
  }
  const chosen = () => titleOf(host.querySelector('.cmdlist .it.on'))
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
  return { host, runs, messages, titles, row, chosen, key, type }
}

/** Das Menü, bevor Linus-Mail antwortet; «Offerten» lief zuletzt */
async function showBefore() {
  const last = await show()
  last.row('Quick Action: Offerten').click()
  await settled()
  let answer: (menu: QuickActionMenu) => void = () => {}
  const menu = await show({
    load: () =>
      new Promise((resolve) => {
        answer = resolve
      }),
  })
  const arrive = async (next = MENU) => {
    answer(next)
    await settled()
  }
  return { ...menu, arrive }
}

describe('Quick Actions im Befehlsmenü von Linus-Suche', () => {
  it('stehen bei Linus-Mail, mit Ordnersymbol und Konto', async () => {
    const menu = await show()

    expect(menu.titles()).toEqual([
      'Suche …',
      'Neue Mail im Linus-Editor',
      'Quick Action: Belege',
      'Quick Action: Offerten',
      'Quick Action: Rechnungen',
    ])
    expect(
      [...menu.host.querySelectorAll('.cmdlist .grp')].map((each) => each.textContent),
    ).toEqual(['Linus-Suche', 'Linus-Editor'])
    const free = menu.row('Quick Action: Offerten')
    expect(free.querySelector('.from')?.textContent).toBe('Büro')
    expect(free.getAttribute('aria-disabled')).toBeNull()
    const icon = free.querySelector('svg.qicon')
    expect(icon && getComputedStyle(icon).color).toBe('rgb(111, 66, 193)')
  })

  it('verlangen genau das, was beim Öffnen markiert war, und gelten danach als verwendet', async () => {
    const menu = await show()
    menu.row('Quick Action: Offerten').click()
    await settled()

    expect(menu.runs).toEqual([{ id: 'b', windowId: 7, selection: 'abc123' }])
    expect(menu.host.querySelector('.cmdlist')).toBeNull()
    expect(menu.messages).toEqual([])
    expect((await show()).titles()[0]).toBe('Quick Action: Offerten')
    // Gelöscht: Sie verschwindet auch aus «Zuletzt verwendet»
    expect((await show({ load: async () => ({ ...MENU, actions: [] }) })).titles()).toEqual([
      'Suche …',
      'Neue Mail im Linus-Editor',
    ])
  })

  it('sagen, warum nichts verschoben wurde', async () => {
    const message = '«Offerten» geht nicht: Inzwischen ist etwas anderes markiert.'
    const menu = await show({ answer: { ok: false, message } })
    menu.row('Quick Action: Offerten').click()
    await settled()
    expect(menu.messages).toEqual([message])
  })

  it('sind gesperrt grau, nennen den Grund und lassen sich nicht ausführen', async () => {
    const menu = await show()
    const blocked = menu.row('Quick Action: Belege')
    expect(blocked.getAttribute('aria-disabled')).toBe('true')
    expect(blocked.querySelector('.from')?.textContent).toBe('Zielordner fehlt')
    expect(blocked.title).toBe('«Belege» geht nicht: Den Zielordner gibt es nicht mehr.')
    const colorOf = (title: string) => {
      const name = menu.row(title).querySelector('.t')
      return name && getComputedStyle(name).color
    }
    expect(colorOf('Quick Action: Belege')).not.toBe(colorOf('Quick Action: Offerten'))

    blocked.click()
    await menu.type('belege')
    expect(menu.titles()).toEqual(['Quick Action: Belege'])
    expect(menu.chosen()).toBeUndefined()
    await menu.key('ArrowDown')
    expect(menu.chosen()).toBe('Quick Action: Belege')
    await menu.key('Enter')

    expect(menu.runs).toEqual([])
    expect(menu.host.querySelector('.cmdlist')).not.toBeNull()
    expect((await show()).host.querySelector('.cmdlist .grp')?.textContent).toBe('Linus-Suche')
  })

  it('stehen beim Suchen gesperrt zuletzt', async () => {
    const menu = await show()
    await menu.type('quick')
    expect(menu.titles()).toEqual([
      'Quick Action: Offerten',
      'Quick Action: Rechnungen',
      'Quick Action: Belege',
    ])
    expect(menu.chosen()).toBe('Quick Action: Offerten')
    await menu.key('ArrowDown')
    expect(menu.chosen()).toBe('Quick Action: Rechnungen')
    await menu.key('ArrowUp')
    expect(menu.chosen()).toBe('Quick Action: Offerten')
    await menu.key('Enter')
    expect(menu.runs).toEqual([{ id: 'b', windowId: 7, selection: 'abc123' }])
  })

  it('überspringen gesperrt den ersten Pfeil nach unten', async () => {
    const menu = await show()
    menu.row('Quick Action: Offerten').click()
    await settled()
    const blockedFirst = await show({
      load: async () => ({
        ...MENU,
        actions: MENU.actions.map((each) => (each.id === 'b' ? { ...each, blocked: true } : each)),
      }),
    })
    expect(blockedFirst.titles()[0]).toBe('Quick Action: Offerten')

    await blockedFirst.key('ArrowDown')

    expect(blockedFirst.chosen()).toBe('Suche …')
  })

  it('laufen mit Enter nicht, wenn nur die Maus über ihnen steht', async () => {
    const menu = await show()
    // Bis die kurze Sperre vorbei ist, die auf nachkommende Zeilen folgt
    await new Promise((resolve) => setTimeout(resolve, 600))

    await hoverOver(menu.row('Quick Action: Offerten'))
    await settled()

    expect(menu.chosen()).toBeUndefined()
    await menu.key('Enter')
    expect(menu.runs).toEqual([])
    expect(menu.host.querySelector('.cmdlist')).not.toBeNull()
    await mouseAway()
  })

  it('kommen sie spät, ist das Menü schon da und weiterhin keine Zeile gewählt', async () => {
    const menu = await showBefore()
    expect(menu.titles()).toEqual(['Suche …', 'Neue Mail im Linus-Editor'])
    expect(menu.chosen()).toBeUndefined()

    await menu.arrive()

    expect(menu.titles()[0]).toBe('Quick Action: Offerten')
    expect(menu.chosen()).toBeUndefined()
    await menu.key('Enter')
    expect(menu.runs).toEqual([])
    expect(menu.host.querySelector('.cmdlist')).not.toBeNull()
  })

  it('kommen sie spät, bleibt die mit den Pfeiltasten gewählte Zeile gewählt', async () => {
    const menu = await showBefore()
    await menu.key('ArrowDown')
    expect(menu.chosen()).toBe('Suche …')

    await menu.arrive()

    // Gemerkt ist der Befehl, nicht die Stelle: Sonst verschöbe Enter jetzt Mails
    expect(menu.titles()[0]).toBe('Quick Action: Offerten')
    expect(menu.chosen()).toBe('Suche …')
    await menu.key('Enter')
    expect(menu.runs).toEqual([])
  })

  it('kommen sie erst nach dem Tippen, bleibt der eben noch oberste Treffer gewählt', async () => {
    const menu = await showBefore()
    await menu.type('uch')
    expect(menu.chosen()).toBe('Suche …')

    await menu.arrive({
      ...MENU,
      actions: [{ id: 'd', name: 'Buchhaltung', color: '#1a7f37', detail: 'Büro' }],
    })

    expect(menu.titles()).toEqual(['Quick Action: Buchhaltung', 'Suche …'])
    expect(menu.chosen()).toBe('Suche …')
    await menu.key('Enter')
    expect(menu.runs).toEqual([])
    expect(menu.host.querySelector('.cmdlist')).toBeNull()
  })

  it('kommen sie erst nach dem Tippen und gab es bis dahin keinen Treffer, ist die oberste gewählt', async () => {
    const menu = await showBefore()
    await menu.type('offerten')
    expect(menu.titles()).toEqual([])
    await menu.key('Enter')

    await menu.arrive()

    expect(menu.chosen()).toBe('Quick Action: Offerten')
    await menu.key('Enter')
    expect(menu.runs).toEqual([{ id: 'b', windowId: 7, selection: 'abc123' }])
  })

  it('schieben sie sich unter die Maus, gilt ein Klick erst einen Augenblick später', async () => {
    const menu = await showBefore()
    const { left, top, height } = menu.row('Suche …').getBoundingClientRect()
    const underMouse = () => {
      const found = document.elementFromPoint(left + 20, top + height / 2)?.closest('.it')
      if (!found) throw new Error('Keine Zeile unter der Maus')
      return found
    }
    const click = async () => {
      for (const type of ['pointermove', 'mousemove', 'pointerdown', 'pointerup', 'click']) {
        underMouse().dispatchEvent(new PointerEvent(type, { bubbles: true, detail: 1 }))
      }
      await settled()
    }

    await menu.arrive()
    expect(underMouse()).toBe(menu.row('Quick Action: Offerten'))
    await click()

    expect(menu.runs).toEqual([])
    expect(menu.chosen()).toBeUndefined()

    await new Promise((resolve) => setTimeout(resolve, 600))
    await click()
    expect(menu.runs).toHaveLength(1)
  })

  it('fehlen, wenn Linus-Mail keine nennt', async () => {
    const menu = await show({ load: async () => null })
    expect(menu.titles()).toEqual(['Suche …', 'Neue Mail im Linus-Editor'])
  })

  it('lange Gründe bleiben in ihrer Zeile', async () => {
    const [first] = MENU.actions
    if (!first) throw new Error('Keine Quick Action')
    const name = 'Sehr langer Name mit 30 Zeichen'.slice(0, 30)
    const detail = `Nur für Mails aus ${'einem Konto mit langem Namen '.repeat(5)}`
    const menu = await show({
      load: async () => ({ ...MENU, actions: [{ ...first, name, detail, blocked: true }] }),
    })
    const row = menu.row(`Quick Action: ${name}`)
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth)
    const other = menu.row('Neue Mail im Linus-Editor')
    expect(Math.abs(row.offsetHeight - other.offsetHeight)).toBeLessThanOrEqual(2)
    const title = row.querySelector<HTMLElement>('.t')
    expect(title?.scrollWidth).toBeLessThanOrEqual(title?.clientWidth ?? 0)
  })
})
