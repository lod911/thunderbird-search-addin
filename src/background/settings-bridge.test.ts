import { describe, expect, it } from 'vitest'
import type { SettingsAnswer } from '../core/settings/conversation'
import { DEFAULT_SETTINGS, type Settings } from '../shared/protocol'
import { createSettingsBridge } from './settings-bridge'

const MAIL = 'mail-addin@lod911'

function setup(start: Settings = DEFAULT_SETTINGS) {
  const state = { settings: start, saved: [] as Settings[] }
  const answer = createSettingsBridge({
    name: () => 'Linus-Suche',
    loadSettings: () => state.settings,
    saveSettings: async (settings) => {
      state.settings = settings
      state.saved.push(settings)
    },
    context: () => ({ accounts: [{ id: 'a1', name: 'Firma', type: 'imap' }] }),
  })
  return { state, answer }
}

const fieldValue = (reply: SettingsAnswer | undefined, key: string) =>
  reply?.sections.flatMap((section) => section.fields).find((field) => field.key === key)?.value

describe('Einstellungs-Gespräch, Seite Linus-Suche', () => {
  it('beschreibt einem Linus-Add-in ihre Einstellungen samt Namen', async () => {
    const reply = await setup().answer({ type: 'settings' }, MAIL)
    expect(reply?.name).toBe('Linus-Suche')
    expect(reply?.sections.map((section) => section.title)).toEqual([
      'Bedienung',
      'Obere Leiste',
      'Aussehen',
      'Verzeichnis',
    ])
    expect(reply?.changed).toBeUndefined()
  })

  it('nimmt einen Wert an, speichert ihn und antwortet mit dem Stand danach', async () => {
    const { answer, state } = setup()
    const reply = await answer({ type: 'setSetting', key: 'hideSearchBar', value: true }, MAIL)
    expect(reply?.changed).toBe(true)
    expect(fieldValue(reply, 'hideSearchBar')).toBe(true)
    expect(state.saved).toHaveLength(1)
    expect(state.settings.hideSearchBar).toBe(true)
  })

  it('weist einen falschen Wert ab und speichert nichts', async () => {
    const { answer, state } = setup()
    const reply = await answer({ type: 'setSetting', key: 'hideSearchBar', value: 'ja' }, MAIL)
    expect(reply?.changed).toBe(false)
    expect(fieldValue(reply, 'hideSearchBar')).toBe(false)
    expect(state.saved).toHaveLength(0)
  })

  it('zwei Änderungen zur selben Zeit überschreiben einander nicht', async () => {
    const { answer, state } = setup()
    await Promise.all([
      answer({ type: 'setSetting', key: 'hideSearchBar', value: true }, MAIL),
      answer({ type: 'setSetting', key: 'hideQuickFilter', value: true }, MAIL),
    ])
    expect(state.settings).toMatchObject({ hideSearchBar: true, hideQuickFilter: true })
  })

  it('antwortet niemandem sonst und auf keine andere Frage', () => {
    const { answer } = setup()
    expect(answer({ type: 'settings' }, 'fremd@example.com')).toBeUndefined()
    expect(answer({ type: 'settings' }, undefined)).toBeUndefined()
    expect(answer({ type: 'commands' }, MAIL)).toBeUndefined()
    expect(answer(null, MAIL)).toBeUndefined()
  })
})
