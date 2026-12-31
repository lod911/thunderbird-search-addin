import { describe, expect, it, vi } from 'vitest'
import {
  changeSiblingSetting,
  loadSiblingAbout,
  loadSiblingCommands,
  loadSiblingSettings,
  runSiblingCommand,
  siblingQuickActionCommands,
  siblingQuickActions,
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
    const ask = asking({ [MAIL]: 'ja', [CALENDAR]: { name: 'X' } })
    expect(await loadSiblingSettings(ask)).toEqual([])
  })

  it('zeigt auch ein Add-in ohne Einstellungen: Es hat «Über»', async () => {
    const ask = asking({ [VIEWER]: { name: 'Linus-Mail-Viewer', sections: [] } })
    expect(await loadSiblingSettings(ask)).toEqual([
      { addonId: VIEWER, name: 'Linus-Mail-Viewer', sections: [] },
    ])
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

describe('Die fragende Seite: «Über» der anderen Linus-Add-ins', () => {
  const about = {
    name: 'Linus-Kalender',
    version: '1.7.0',
    copyright: 'Copyright (C) 2026 Li.O.',
    repository: 'https://github.com/lod911/thunderbird-calendar-addin',
    licenseNote: 'Frei.',
    notice: 'Vermerk',
    license: 'Lizenz',
    changelog: [{ version: '1.7.0', date: '2026-12-26', changes: ['Neu: Eines'] }],
    newer: [],
    libraries: { bundled: [], tools: [] },
  }

  it('fragt das eine Add-in und liest seine Antwort', async () => {
    const ask = asking({ [CALENDAR]: about })
    expect(await loadSiblingAbout(ask, CALENDAR)).toEqual(about)
    expect(ask).toHaveBeenCalledWith(CALENDAR, { type: 'about' })
  })

  it('liefert nichts, wenn das Add-in fehlt oder die Frage noch nicht kennt', async () => {
    expect(await loadSiblingAbout(asking({}), CALENDAR)).toBeNull()
    expect(await loadSiblingAbout(asking({ [CALENDAR]: undefined }), CALENDAR)).toBeNull()
  })

  it('fragt keine fremde Kennung', async () => {
    const ask = asking({})
    expect(await loadSiblingAbout(ask, 'fremd@example.com')).toBeNull()
    expect(ask).not.toHaveBeenCalled()
  })
})

describe('Die fragende Seite: Quick Actions von Linus-Mail', () => {
  const state = { accounts: [], actions: [] }
  const change = { kind: 'remove', id: 'a-1' } as const

  it('fragt immer Linus-Mail', async () => {
    const ask = asking({ [MAIL]: state })
    expect(await siblingQuickActions(ask).load()).toEqual(state)
    expect(ask).toHaveBeenCalledExactlyOnceWith(MAIL, { type: 'quickActions' })

    const changing = asking({ [MAIL]: { state, problem: 'gone' } })
    expect(await siblingQuickActions(changing).change(change)).toEqual({ state, problem: 'gone' })
    expect(changing).toHaveBeenCalledExactlyOnceWith(MAIL, { type: 'changeQuickActions', change })
  })

  it('liefert nichts, wenn Linus-Mail fehlt oder die Frage nicht kennt', async () => {
    expect(await siblingQuickActions(asking({})).load()).toBeNull()
    expect(await siblingQuickActions(asking({ [MAIL]: undefined })).change(change)).toBeNull()
  })
})

describe('Die fragende Seite: Quick Actions im Befehlsmenü', () => {
  const run = { id: 'a-1', windowId: 3, selection: 'abc' }

  it('fragt nur Linus-Mail, für das Fenster des Tabs, und lässt dort ausführen', async () => {
    const menu = { windowId: 3, selection: 'abc', actions: [] }
    const ask = asking({ [MAIL]: menu })
    expect(await siblingQuickActionCommands(ask).load(3)).toEqual(menu)
    expect(ask).toHaveBeenCalledExactlyOnceWith(MAIL, { type: 'quickActionCommands', windowId: 3 })

    const running = asking({ [MAIL]: { ok: false, message: 'Geht nicht.' } })
    expect(await siblingQuickActionCommands(running).run(run)).toEqual({
      ok: false,
      message: 'Geht nicht.',
    })
    expect(running).toHaveBeenCalledExactlyOnceWith(MAIL, { type: 'runQuickAction', ...run })
  })

  it('zeigt keine, wenn Linus-Mail fehlt oder die Frage nicht kennt', async () => {
    expect(await siblingQuickActionCommands(asking({})).load(3)).toBeNull()
    expect(await siblingQuickActionCommands(asking({ [MAIL]: undefined })).load(3)).toBeNull()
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
        commands: [{ id: 'new', title: 'Neuer Termin …' }],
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
