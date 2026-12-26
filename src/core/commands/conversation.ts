// Das Befehls-Gespräch zwischen den Linus-Add-ins: Jedes nennt die Befehle, die ohne den Kontext
// des fragenden Fensters gehen, und jedes zeigt die Befehle der anderen in seinem Befehlsmenü
// (Strg+Umschalt+P). Ausgeführt wird immer beim Add-in, dem der Befehl gehört.
//
//   Frage:   { type: 'commands' }            Antwort: { name, commands: [{ id, title, hint?, keys?, keywords? }] }
//   Frage:   { type: 'runCommand', id }      Antwort: { ok: true | false }
//
// Was von einem anderen Add-in kommt, wird geprüft: Unbekanntes fällt weg.
//
// Fragen, Antworten und ihre Prüfung liegen im gemeinsamen Baustein (`src/linus-common`). Hier
// steht, was Linus-Suche den anderen anbietet: `OWN_COMMANDS` ist die eine Stelle, an der ein
// Befehl angemeldet wird.
import {
  type LinusCommand,
  parseSiblingCommands as parseCommands,
  type SiblingCommands,
} from '../../linus-common/commands'
import { isSibling } from '../settings/conversation'

export type { LinusCommand, SiblingCommands } from '../../linus-common/commands'

/** Wie im Baustein, aber nur für die anderen: Die eigene Kennung ist kein Geschwister */
export const parseSiblingCommands = (addonId: string, answer: unknown): SiblingCommands | null =>
  isSibling(addonId) ? parseCommands(addonId, answer) : null

export type OwnCommandId = 'search' | 'quick' | 'new-tab' | 'settings'

export const OWN_COMMANDS: (LinusCommand & { id: OwnCommandId })[] = [
  {
    id: 'search',
    title: 'Suche …',
    hint: 'Sucht zuerst dort, wo du stehst',
    keywords: ['suchen', 'finden', 'search', 'find', 'linus-suche'],
  },
  {
    id: 'quick',
    title: 'Direkt Suche …',
    hint: 'Kleines Fenster mit den besten Treffern',
    keys: 'Strg+Umschalt+Leertaste',
    keywords: ['direkt suchen', 'schnellsuche', 'schnellfeld', 'quick', 'spotlight'],
  },
  {
    id: 'new-tab',
    title: 'Neuer Such-Tab',
    hint: 'Eine zweite Suche daneben',
    keywords: ['suche', 'tab', 'neu', 'new', 'search'],
  },
  {
    id: 'settings',
    title: 'Einstellungen von Linus-Suche …',
    keywords: ['optionen', 'settings', 'preferences', 'suche'],
  },
]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export interface CommandsBridgeApi {
  /** So heisst das Add-in in Thunderbird */
  name(): string
  run(id: OwnCommandId): Promise<void>
}

export type CommandsAnswer = { name: string; commands: LinusCommand[] } | { ok: boolean }

/** @returns `undefined`: keine Antwort; die Frage kam von fremder Seite oder gehört nicht hierher */
export type AnswerCommands = (
  message: unknown,
  senderId: string | undefined,
) => Promise<CommandsAnswer> | undefined

export function createCommandsBridge(api: CommandsBridgeApi): AnswerCommands {
  return (message, senderId) => {
    if (!isSibling(senderId) || !isRecord(message)) return undefined
    if (message.type === 'commands') {
      return Promise.resolve({ name: api.name(), commands: OWN_COMMANDS })
    }
    if (message.type !== 'runCommand') return undefined
    const command = OWN_COMMANDS.find(({ id }) => id === message.id)
    if (!command) return Promise.resolve({ ok: false })
    return api.run(command.id).then(
      () => ({ ok: true }),
      () => ({ ok: false }),
    )
  }
}
