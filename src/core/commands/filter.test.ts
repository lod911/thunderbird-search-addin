import { describe, expect, it } from 'vitest'
import { OWN_COMMANDS } from './conversation'
import { filterCommands } from './filter'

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
  it('zeigt ohne Eingabe alle Befehle in einer Liste, alphabetisch, je mit dem Namen des Add-ins', () => {
    const all = filterCommands(groups, '')
    expect(all.map((each) => each.command.title)).toEqual([
      'Direkt suchen …',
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
    expect(titles('direkt')).toEqual(['Direkt suchen …'])
  })

  it('findet über Stichwörter und über den Namen des Add-ins', () => {
    expect(titles('todo')).toEqual(['Linus-Aufgaben öffnen'])
    expect(titles('spotlight')).toEqual(['Direkt suchen …'])
    expect(titles('kalender')).toEqual(['Linus-Aufgaben öffnen', 'Neuer Termin'])
  })

  it('jedes getippte Wort muss passen', () => {
    expect(titles('neu termin')).toEqual(['Neuer Termin'])
    expect(titles('neu xyz')).toEqual([])
  })
})
