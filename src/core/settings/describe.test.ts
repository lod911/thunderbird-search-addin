import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type Settings } from '../../shared/protocol'
import { describeSettings, readSettings, withSetting } from './describe'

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
      ['folderFind', 'select', 'replace'],
    ])
  })

  it('fragt, was Strg+F über einem Ordner tut, wenn der Such-Tab schon offen ist', () => {
    expect(fieldOf(DEFAULT_SETTINGS, 'folderFind')).toMatchObject({
      kind: 'select',
      label: 'Strg+F bei offenem Such-Tab',
      value: 'replace',
      options: [
        { value: 'replace', label: 'Ersetzen' },
        { value: 'keep', label: 'Text behalten, Ordner tauschen' },
        { value: 'none', label: 'Nichts verändern' },
      ],
    })
    expect(fieldOf({ ...DEFAULT_SETTINGS, folderFind: 'keep' }, 'folderFind')?.value).toBe('keep')
  })

  it('fragt unter «Verzeichnis», wie schnell der Abgleich liest: beim Abholen und in der Ruhe', () => {
    const index = describeSettings(DEFAULT_SETTINGS, context)[2]
    expect(index?.fields.slice(0, 3).map((field) => [field.key, field.kind, field.value])).toEqual([
      ['readAttachments', 'check', true],
      ['indexFetching', 'select', 'wait'],
      ['indexQuiet', 'select', 'throttle'],
    ])
    expect(fieldOf(DEFAULT_SETTINGS, 'indexFetching')).toMatchObject({
      label: 'Während Thunderbird abholt',
      options: [
        { value: 'wait', label: 'Nur warten' },
        { value: 'throttle', label: 'Nur drosseln' },
        { value: 'both', label: 'Warten und drosseln' },
      ],
    })
    expect(fieldOf(DEFAULT_SETTINGS, 'indexQuiet')).toMatchObject({
      label: 'Wenn Thunderbird ruhig ist',
      options: [
        { value: 'throttle', label: 'Nur drosseln' },
        { value: 'wait', label: 'Nur warten' },
        { value: 'both', label: 'Warten und drosseln' },
      ],
    })
  })

  it('erklärt jede Wahl im Tooltip, nicht in einer Zeile unter dem Feld', () => {
    for (const key of ['folderFind', 'indexFetching', 'indexQuiet']) {
      const field = fieldOf(DEFAULT_SETTINGS, key)
      expect(field?.hint, key).toBeUndefined()
      if (field?.kind !== 'select') throw new Error(`${key} ist keine Auswahl`)
      for (const option of field.options) expect(field.tip, key).toContain(`${option.label}:`)
    }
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

  it('nimmt eine Wahl an, die zur Auswahl steht, und nur die', () => {
    expect(withSetting(DEFAULT_SETTINGS, context, 'folderFind', 'none')?.folderFind).toBe('none')
    expect(withSetting(DEFAULT_SETTINGS, context, 'indexFetching', 'both')?.indexFetching).toBe(
      'both',
    )
    expect(withSetting(DEFAULT_SETTINGS, context, 'indexQuiet', 'wait')?.indexQuiet).toBe('wait')
    expect(withSetting(DEFAULT_SETTINGS, context, 'folderFind', 'throttle')).toBeNull()
    expect(withSetting(DEFAULT_SETTINGS, context, 'indexQuiet', 'schnell')).toBeNull()
    expect(withSetting(DEFAULT_SETTINGS, context, 'indexFetching', true)).toBeNull()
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

describe('Linus-Suche liest gespeicherte Einstellungen', () => {
  it('nimmt für alles, was fehlt, die Vorgabe', () => {
    expect(readSettings(undefined)).toEqual(DEFAULT_SETTINGS)
    expect(readSettings('kaputt')).toEqual(DEFAULT_SETTINGS)
    expect(readSettings({ takeCtrlF: false })).toEqual({ ...DEFAULT_SETTINGS, takeCtrlF: false })
  })

  it('gibt für die Vorgaben vor: ersetzen, beim Abholen warten, in der Ruhe drosseln', () => {
    const { folderFind, indexFetching, indexQuiet } = readSettings({})
    expect([folderFind, indexFetching, indexQuiet]).toEqual(['replace', 'wait', 'throttle'])
  })

  it('behält eine gespeicherte Wahl und ersetzt eine, die es nicht gibt, durch die Vorgabe', () => {
    const stored = {
      folderFind: 'keep',
      indexFetching: 'rasch',
      indexQuiet: 7,
      markColor: '#112233',
    }
    expect(readSettings(stored)).toEqual({
      ...DEFAULT_SETTINGS,
      folderFind: 'keep',
      markColor: '#112233',
    })
  })
})
