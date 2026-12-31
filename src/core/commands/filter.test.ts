import { describe, expect, it } from 'vitest'
import { OWN_COMMANDS } from './conversation'
import { filterCommands, groupCommands, hitKey, LOCAL_COMMANDS, quickActionSource } from './filter'

describe('Quick Actions im Befehlsmenü', () => {
  const mail = {
    addonId: 'mail-addin@lod911',
    name: 'Linus-Editor',
    commands: [{ id: 'new-mail', title: 'Neue Mail im Linus-Editor' }],
  }
  const source = quickActionSource([
    { id: 'r', name: 'Rechnungen', color: '#1a7f37', detail: 'Büro', keywords: ['verschieben'] },
    { id: 'o', name: 'Offerten', color: '#6f42c1', detail: 'Keine Mail markiert', blocked: true },
    { id: 'z', name: 'Zahlungen', color: '#cf222e', detail: 'Büro', keywords: ['verschieben'] },
  ])

  it('stehen bei den Befehlen von Linus-Mail, alphabetisch', () => {
    const shown = groupCommands([mail, source], []).map(({ title, hits }) => [
      title,
      hits.map((hit) => hit.command.title),
    ])
    expect(shown).toEqual([
      [
        'Linus-Editor',
        [
          'Neue Mail im Linus-Editor',
          'Quick Action: Offerten',
          'Quick Action: Rechnungen',
          'Quick Action: Zahlungen',
        ],
      ],
    ])
  })

  it('gelten als zuletzt verwendet, unter einer eigenen Kennung', () => {
    const [first] = groupCommands([mail, source], ['mail-addin@lod911:quick-action-z'])
    expect(first?.hits.map((hit) => hit.command.title)).toEqual(['Quick Action: Zahlungen'])
  })

  it('stehen beim Suchen gesperrt zuletzt, auch wenn sie besser passen', () => {
    const titles = (typed: string) =>
      filterCommands([mail, source], typed).map((hit) => hit.command.title)
    expect(titles('linus-editor').at(-1)).toBe('Quick Action: Offerten')
    expect(titles('quick action')).toEqual([
      'Quick Action: Rechnungen',
      'Quick Action: Zahlungen',
      'Quick Action: Offerten',
    ])
    expect(titles('verschieben')).toEqual(['Quick Action: Rechnungen', 'Quick Action: Zahlungen'])
  })
})

const groups = [
  { addonId: null, name: 'Linus-Suche', commands: OWN_COMMANDS },
  {
    addonId: 'calendar-addin@lod911',
    name: 'Linus-Kalender',
    commands: [
      { id: 'new-event', title: 'Neuer Termin', keys: 'Strg+N', keywords: ['event', 'anlegen'] },
      { id: 'tasks', title: 'Linus-Aufgaben öffnen', keywords: ['todo'] },
    ],
  },
]

const titles = (typed: string) => filterCommands(groups, typed).map((each) => each.command.title)

describe('filterCommands: das Befehlsmenü über alle Linus-Add-ins', () => {
  it('nennt ohne Eingabe alle Befehle alphabetisch, je mit dem Namen des Add-ins', () => {
    const all = filterCommands(groups, '')
    expect(all.map((each) => each.command.title)).toEqual([
      'Direkt Suche …',
      'Einstellungen von Linus-Suche …',
      'Linus-Aufgaben öffnen',
      'Neuer Such-Tab',
      'Neuer Termin',
      'Suche …',
    ])
    expect(all[0]).toMatchObject({ addonId: null, addon: 'Linus-Suche' })
    expect(all[2]).toMatchObject({ addonId: 'calendar-addin@lod911', addon: 'Linus-Kalender' })
  })

  it('findet über den Titel, den besten Treffer zuerst', () => {
    expect(titles('neu')).toEqual(['Neuer Such-Tab', 'Neuer Termin'])
    expect(titles('direkt')).toEqual(['Direkt Suche …'])
  })

  it('findet über Stichwörter und über den Namen des Add-ins', () => {
    expect(titles('todo')).toEqual(['Linus-Aufgaben öffnen'])
    expect(titles('spotlight')).toEqual(['Direkt Suche …'])
    expect(titles('kalender')).toEqual(['Linus-Aufgaben öffnen', 'Neuer Termin'])
  })

  it('jedes getippte Wort muss passen', () => {
    expect(titles('neu termin')).toEqual(['Neuer Termin'])
    expect(titles('neu xyz')).toEqual([])
  })
})

describe('groupCommands: das Befehlsmenü ohne Suchwort', () => {
  const local = {
    addonId: LOCAL_COMMANDS,
    name: 'Linus-Suche',
    commands: [
      { id: '0', title: 'Jetzt abgleichen' },
      { id: '1', title: 'Abgleich im Einzelnen …' },
    ],
  }
  const mail = {
    addonId: 'mail-addin@lod911',
    name: 'Linus-Editor',
    commands: [{ id: 'new-mail', title: 'Neue Mail' }],
  }
  const shown = (recent: string[] = []) =>
    groupCommands([...groups, local, mail], recent).map(({ title, hits }) => [
      title,
      hits.map((hit) => hit.command.title),
    ])

  it('zeigt erst Linus-Suche mit den Befehlen dieses Tabs, dann die anderen Add-ins nach dem Namen', () => {
    expect(shown()).toEqual([
      [
        'Linus-Suche',
        [
          'Abgleich im Einzelnen …',
          'Direkt Suche …',
          'Einstellungen von Linus-Suche …',
          'Jetzt abgleichen',
          'Neuer Such-Tab',
          'Suche …',
        ],
      ],
      ['Linus-Editor', ['Neue Mail']],
      ['Linus-Kalender', ['Linus-Aufgaben öffnen', 'Neuer Termin']],
    ])
  })

  it('stellt die zuletzt verwendeten aller Add-ins zuoberst, den jüngsten zuerst, jeden nur einmal', () => {
    const groupsShown = shown([
      'calendar-addin@lod911:new-event',
      'hier:Jetzt abgleichen',
      ':search',
      'weg:weg',
    ])

    expect(groupsShown[0]).toEqual([
      'Zuletzt verwendet',
      ['Neuer Termin', 'Jetzt abgleichen', 'Suche …'],
    ])
    expect(groupsShown[1]?.[1]).not.toContain('Suche …')
    expect(groupsShown.at(-1)).toEqual(['Linus-Kalender', ['Linus-Aufgaben öffnen']])
  })

  it('merkt sich einen Befehl dieses Tabs unter seinem Titel, die anderen unter ihrer Kennung', () => {
    const keys = groupCommands([...groups, local], [])
      .flatMap(({ hits }) => hits)
      .map(hitKey)

    expect(keys).toContain('hier:Jetzt abgleichen')
    expect(keys).toContain(':search')
    expect(keys).toContain('calendar-addin@lod911:new-event')
    expect(new Set(keys).size).toBe(keys.length)
  })
})
