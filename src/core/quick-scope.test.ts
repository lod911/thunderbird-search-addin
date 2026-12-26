import { describe, expect, it } from 'vitest'
import { quickQuery, quickScope, quickTitle } from './quick-scope'

const params = (text: string) => new URLSearchParams(text)

describe('quickScope: der Bereich, in dem «Direkt suchen» beginnt', () => {
  it('liest Bereich und Namen aus der Adresse des Fensters', () => {
    expect(quickScope(params('in=calendar&label=Linus-Kalender'))).toEqual({
      area: 'calendar',
      label: 'Linus-Kalender',
    })
  })

  it('nennt den Bereich selbst, wenn der Name fehlt', () => {
    expect(quickScope(params('in=mail'))?.label).toBe('Mail')
    expect(quickScope(params('in=tasks'))?.label).toBe('Aufgaben')
    expect(quickScope(params('in=addressbook'))?.label).toBe('Adressbuch')
  })

  it('kennt keinen Bereich für «überall» und für Unbekanntes', () => {
    expect(quickScope(params('in=all&label=Egal'))).toBeNull()
    expect(quickScope(params('in=keller'))).toBeNull()
    expect(quickScope(params(''))).toBeNull()
  })
})

describe('quickTitle und quickQuery', () => {
  it('der Titel nennt den Bereich oder «überall»', () => {
    expect(quickTitle({ area: 'mail', label: 'Mail' })).toBe('Direkt suchen in Mail')
    expect(quickTitle(null)).toBe('Direkt suchen überall')
  })

  it('die Suche bekommt den Bereich als Kriterium vorangestellt', () => {
    expect(quickQuery({ area: 'mail', label: 'Mail' }, 'albanien')).toBe('art:mail,anhang albanien')
    expect(quickQuery({ area: 'calendar', label: 'Kalender' }, 'zahnarzt')).toBe(
      'art:termin zahnarzt',
    )
    expect(quickQuery({ area: 'tasks', label: 'Aufgaben' }, 'pass')).toBe('art:aufgabe pass')
    expect(quickQuery({ area: 'addressbook', label: 'Adressbuch' }, 'ana')).toBe('art:kontakt ana')
  })

  it('ohne Bereich bleibt die Eingabe, wie sie ist; wer selbst eine Art nennt, gewinnt', () => {
    expect(quickQuery(null, 'albanien')).toBe('albanien')
    expect(quickQuery({ area: 'mail', label: 'Mail' }, 'art:termin pass')).toBe('art:termin pass')
    expect(quickQuery({ area: 'mail', label: 'Mail' }, '  ')).toBe('  ')
  })
})
