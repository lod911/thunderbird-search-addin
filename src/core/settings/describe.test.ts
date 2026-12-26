import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '../../shared/protocol'
import { describeSettings, withSetting } from './describe'

const context = {
  accounts: [
    { id: 'a1', name: 'Firma', type: 'imap' },
    { id: 'a2', name: 'Lokale Ordner', type: 'none' },
  ],
}

const fieldOf = (settings: Settings, key: string) =>
  describeSettings(settings, context)
    .flatMap((section) => section.fields)
    .find((field) => field.key === key)

describe('Linus-Suche beschreibt ihre Einstellungen', () => {
  it('in drei kurzen Abschnitten, jeder Schlüssel nur einmal', () => {
    const sections = describeSettings(DEFAULT_SETTINGS, context)
    expect(sections.map(({ id, title }) => [id, title])).toEqual([
      ['use', 'Bedienung'],
      ['look', 'Aussehen'],
      ['index', 'Verzeichnis'],
    ])
    const keys = sections.flatMap((section) => section.fields.map((field) => field.key))
    expect(new Set(keys).size).toBe(keys.length)
    expect(sections.flatMap((section) => section.fields).every((field) => field.label)).toBe(true)
  })

  it('führt unter «Bedienung» die Tasten und alles, was Thunderbirds eigene Suche ausblendet', () => {
    const [use] = describeSettings(DEFAULT_SETTINGS, context)
    expect(use?.fields.map((field) => [field.key, field.kind, field.value])).toEqual([
      ['takeCtrlF', 'check', true],
      ['forceQuickKey', 'check', true],
      ['hideSearchBar', 'check', false],
      ['hideQuickFilter', 'check', false],
      ['hideSearchMenus', 'check', false],
    ])
  })

  it('führt die Knöpfe der oberen Leiste nicht mehr: sie stehen unter Thunderbirds «Anpassen …»', () => {
    const keys = describeSettings(DEFAULT_SETTINGS, context).flatMap((section) =>
      section.fields.map((field) => field.key),
    )
    expect(keys.filter((key) => key.startsWith('show'))).toEqual([])
    expect(withSetting(DEFAULT_SETTINGS, context, 'showSearchButton', false)).toBeNull()
  })

  it('zeigt je Konto einen Haken; ein ausgenommenes Konto hat keinen', () => {
    const settings = { ...DEFAULT_SETTINGS, excludedAccounts: ['a1'] }
    expect(fieldOf(settings, 'account:a1')).toMatchObject({
      kind: 'check',
      label: 'Konto einlesen: Firma',
      value: false,
    })
    expect(fieldOf(settings, 'account:a2')).toMatchObject({ value: true })
  })

  it('nennt das kleine Fenster überall «Direkt Suche»', () => {
    const texts = describeSettings(DEFAULT_SETTINGS, context)
      .flatMap((section) => section.fields)
      .map((field) => `${field.label} ${field.hint ?? ''}`)
      .join('\n')
    expect(texts).not.toContain('Direkt suchen')
    expect(fieldOf(DEFAULT_SETTINGS, 'forceQuickKey')?.label).toBe(
      'Strg+Umschalt+Leertaste öffnet immer «Direkt Suche»',
    )
    expect(fieldOf(DEFAULT_SETTINGS, 'takeCtrlF')?.hint).toContain(
      'in Linus-Kalender und Linus-Aufgaben «Direkt Suche» mit dem passenden Schalter',
    )
  })

  it('bietet unter «Aussehen» drei Farben an, die dritte für ausschliessende Kriterien', () => {
    const look = describeSettings(DEFAULT_SETTINGS, context)[1]
    expect(look?.fields.map((field) => [field.key, field.kind])).toEqual([
      ['markColor', 'color'],
      ['offColor', 'color'],
      ['notColor', 'color'],
    ])
    expect(fieldOf(DEFAULT_SETTINGS, 'notColor')).toEqual({
      key: 'notColor',
      kind: 'color',
      label: 'Farbe ausschliessender Kriterien',
      hint: 'Strg+Klick auf ein Kriterium unter dem Suchfeld kehrt es um: Treffer damit fallen weg.',
      value: '',
      fallback: '#d1242f',
    })
    expect(withSetting(DEFAULT_SETTINGS, context, 'notColor', '#112233')?.notColor).toBe('#112233')
    expect(withSetting(DEFAULT_SETTINGS, context, 'notColor', 'rot')).toBeNull()
  })

  it('zeigt die Farben leer, solange die Vorgabe gilt', () => {
    expect(fieldOf(DEFAULT_SETTINGS, 'markColor')).toMatchObject({ kind: 'color', value: '' })
    expect(fieldOf({ ...DEFAULT_SETTINGS, offColor: '#aa0000' }, 'offColor')).toMatchObject({
      value: '#aa0000',
    })
  })
})

describe('Linus-Suche nimmt einen Wert an', () => {
  it('setzt und löscht einen Haken', () => {
    expect(withSetting(DEFAULT_SETTINGS, context, 'hideQuickFilter', true)?.hideQuickFilter).toBe(
      true,
    )
    expect(withSetting(DEFAULT_SETTINGS, context, 'takeCtrlF', false)?.takeCtrlF).toBe(false)
  })

  it('lässt alles andere stehen', () => {
    const before = { ...DEFAULT_SETTINGS, excludedAccounts: ['a2'], markColor: '#112233' }
    expect(withSetting(before, context, 'hideSearchBar', true)).toEqual({
      ...before,
      hideSearchBar: true,
    })
  })

  it('nimmt ein Konto aus und wieder auf', () => {
    const without = withSetting(DEFAULT_SETTINGS, context, 'account:a1', false)
    expect(without?.excludedAccounts).toEqual(['a1'])
    expect(withSetting(without as Settings, context, 'account:a1', true)?.excludedAccounts).toEqual(
      [],
    )
  })

  it('nimmt eine Farbe als #rrggbb in Kleinbuchstaben, leer stellt die Vorgabe her', () => {
    expect(withSetting(DEFAULT_SETTINGS, context, 'markColor', '#FFE066')?.markColor).toBe(
      '#ffe066',
    )
    const colored = { ...DEFAULT_SETTINGS, markColor: '#ffe066' }
    expect(withSetting(colored, context, 'markColor', '')?.markColor).toBe('')
  })

  it('weist ab, was nicht passt: falsche Art, keine Farbe, unbekannter Schlüssel, fremdes Konto', () => {
    expect(withSetting(DEFAULT_SETTINGS, context, 'takeCtrlF', 'ja')).toBeNull()
    expect(withSetting(DEFAULT_SETTINGS, context, 'markColor', 'rot')).toBeNull()
    expect(withSetting(DEFAULT_SETTINGS, context, 'markColor', true)).toBeNull()
    expect(withSetting(DEFAULT_SETTINGS, context, 'isPaused', true)).toBeNull()
    expect(withSetting(DEFAULT_SETTINGS, context, 'account:fremd', false)).toBeNull()
    expect(withSetting(DEFAULT_SETTINGS, context, 7, true)).toBeNull()
  })
})
