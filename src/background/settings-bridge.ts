// Einstellungs-Gespräch, Seite Linus-Suche: Die anderen Linus-Add-ins fragen nach den
// Einstellungen und ändern sie, Linus-Suche antwortet und speichert. Eine Änderung von aussen
// wirkt wie eine im eigenen Dialog. Keinem anderen Absender wird geantwortet.
import { isSibling, type SettingsAnswer } from '../core/settings/conversation'
import { type DescribeContext, describeSettings, withSetting } from '../core/settings/describe'
import type { Settings } from '../shared/protocol'

export interface SettingsBridgeApi {
  /** So heisst das Add-in in Thunderbird */
  name(): string
  loadSettings(): Settings
  /** Speichert und wendet an */
  saveSettings(settings: Settings): Promise<void>
  context(): DescribeContext
}

/** @returns `undefined`: keine Antwort; die Frage kam von fremder Seite oder gehört nicht hierher */
export type AnswerSettings = (
  message: unknown,
  senderId: string | undefined,
) => Promise<SettingsAnswer> | undefined

export function createSettingsBridge(api: SettingsBridgeApi): AnswerSettings {
  const describe = async (): Promise<SettingsAnswer> => ({
    name: api.name(),
    sections: describeSettings(api.loadSettings(), api.context()),
  })
  const change = async (key: unknown, value: unknown): Promise<SettingsAnswer> => {
    const changed = withSetting(api.loadSettings(), api.context(), key, value)
    if (changed) await api.saveSettings(changed)
    return {
      name: api.name(),
      changed: changed !== null,
      sections: describeSettings(api.loadSettings(), api.context()),
    }
  }
  // Der Reihe nach: Zwei Änderungen zur selben Zeit läsen sonst beide den alten Stand
  let work: Promise<unknown> = Promise.resolve()
  const inTurn = (run: () => Promise<SettingsAnswer>): Promise<SettingsAnswer> => {
    const done = work.then(run)
    work = done.catch(() => {})
    return done
  }
  return (message, senderId) => {
    if (!isSibling(senderId)) return undefined
    if (typeof message !== 'object' || message === null) return undefined
    const request = message as { type?: unknown; key?: unknown; value?: unknown }
    if (request.type === 'settings') return inTurn(describe)
    if (request.type === 'setSetting') return inTurn(() => change(request.key, request.value))
    return undefined
  }
}
