import { describe, expect, it, vi } from 'vitest'
import {
  changeSiblingSetting,
  loadSiblingCommands,
  loadSiblingSettings,
  runSiblingCommand,
} from './siblings'

const MAIL = 'mail-addin@lod911'
const CALENDAR = 'calendar-addin@lod911'
const VIEWER = 'mail-viewer-addin@lod911'

const check = { key: 'a', label: 'A', kind: 'check', value: true }
const settingsOf = (name: string) => ({
  name,
  sections: [{ id: 's', title: 'S', fields: [check] }],
})

/** Antwortet je Kennung; wer fehlt, ist nicht installiert */
const asking = (answers: Record<string, unknown>) =>
  vi.fn(async (addonId: string, _message: unknown) => {
    if (!(addonId in answers)) throw new Error('Could not establish connection')
    return answers[addonId]
  })

describe('Die fragende Seite: Einstellungen der anderen Linus-Add-ins', () => {
  it('fragt alle drei und zeigt die, die antworten, in fester Reihenfolge', async () => {
    const ask = asking({
      [VIEWER]: settingsOf('Linus-Mail-Viewer'),
      [MAIL]: settingsOf('Linus-Editor'),
    })
    const found = await loadSiblingSettings(ask)
    expect(found.map((each) => each.name)).toEqual(['Linus-Editor', 'Linus-Mail-Viewer'])
    expect(ask.mock.calls.map(([id, message]) => [id, message])).toEqual([
      [MAIL, { type: 'settings' }],
      [CALENDAR, { type: 'settings' }],
      [VIEWER, { type: 'settings' }],
    ])
  })

  it('lässt weg, wer Unsinn antwortet', async () => {
    const ask = asking({ [MAIL]: 'ja', [CALENDAR]: { name: 'X', sections: [] } })
    expect(await loadSiblingSettings(ask)).toEqual([])
  })

  it('ändert einen Wert beim Besitzer und gibt dessen Stand danach zurück', async () => {
    const ask = asking({ [CALENDAR]: { ...settingsOf('Linus-Kalender'), changed: true } })
    const after = await changeSiblingSetting(ask, CALENDAR, 'a', false)
    expect(ask).toHaveBeenCalledWith(CALENDAR, { type: 'setSetting', key: 'a', value: false })
    expect(after?.sections[0]?.fields[0]?.key).toBe('a')
  })

  it('fragt keine fremde Kennung', async () => {
    const ask = asking({})
    expect(await changeSiblingSetting(ask, 'fremd@example.com', 'a', true)).toBeNull()
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('Die fragende Seite: Befehle der anderen Linus-Add-ins', () => {
  it('sammelt die Befehle derer, die antworten', async () => {
    const ask = asking({
      [CALENDAR]: { name: 'Linus-Kalender', commands: [{ id: 'new', title: 'Neuer Termin …' }] },
    })
    expect(await loadSiblingCommands(ask)).toEqual([
      {
        addonId: CALENDAR,
        name: 'Linus-Kalender',
        commands: [{ id: 'new', title: 'Neuer Termin …', keywords: [] }],
      },
    ])
  })

  it('lässt einen Befehl beim Besitzer ausführen und meldet, ob es ging', async () => {
    const ok = asking({ [CALENDAR]: { ok: true } })
    expect(await runSiblingCommand(ok, CALENDAR, 'new')).toBe(true)
    expect(ok).toHaveBeenCalledWith(CALENDAR, { type: 'runCommand', id: 'new' })
    expect(await runSiblingCommand(asking({ [CALENDAR]: { ok: false } }), CALENDAR, 'new')).toBe(
      false,
    )
    expect(await runSiblingCommand(asking({}), CALENDAR, 'new')).toBe(false)
    expect(await runSiblingCommand(ok, 'fremd@example.com', 'new')).toBe(false)
  })
})
