// Das Befehls-Gespräch zwischen den Linus-Add-ins: Jedes nennt die Befehle, die ohne den Kontext
// des fragenden Fensters gehen, und jedes zeigt die Befehle der anderen in seinem Befehlsmenü
// (Strg+Umschalt+P). Ausgeführt wird immer beim Add-in, dem der Befehl gehört.
//
//   Frage:   { type: 'commands' }            Antwort: { name, commands: [{ id, title, hint?, keys?, keywords? }] }
//   Frage:   { type: 'runCommand', id }      Antwort: { ok: true | false }
//
// Was von einem anderen Add-in kommt, wird geprüft: Unbekanntes fällt weg.
import { isSibling, SIBLINGS } from '../settings/conversation'

export interface LinusCommand {
  id: string
  title: string
  /** Steht klein neben dem Titel */
  hint?: string
  /** Tastenkürzel als Text, etwa «Strg+Umschalt+F» */
  keys?: string
  /** Weitere Wörter, unter denen der Befehl zu finden ist */
  keywords: string[]
}

export interface SiblingCommands {
  addonId: string
  name: string
  commands: LinusCommand[]
}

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
    title: 'Direkt suchen …',
    hint: 'Kleines Fenster mit den besten Treffern',
    keys: 'Strg+Umschalt+Leertaste',
    keywords: ['schnellsuche', 'schnellfeld', 'quick', 'spotlight', 'suchen'],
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
const isText = (value: unknown): value is string => typeof value === 'string' && value !== ''

function parseCommand(value: unknown): LinusCommand | null {
  if (!isRecord(value) || !isText(value.id) || !isText(value.title)) return null
  return {
    id: value.id,
    title: value.title,
    ...(isText(value.hint) && { hint: value.hint }),
    ...(isText(value.keys) && { keys: value.keys }),
    keywords: Array.isArray(value.keywords) ? value.keywords.filter(isText) : [],
  }
}

/**
 * `null`: Das Add-in ist nicht installiert, abgeschaltet, kennt die Frage nicht, oder es hat
 * nichts genannt, was sich zeigen lässt. Dann fehlen seine Zeilen im Menü.
 */
export function parseSiblingCommands(addonId: string, answer: unknown): SiblingCommands | null {
  const sibling = SIBLINGS.find(({ id }) => id === addonId)
  if (!sibling || !isRecord(answer) || !Array.isArray(answer.commands)) return null
  const seen = new Set<string>()
  const commands = answer.commands.flatMap((value): LinusCommand[] => {
    const command = parseCommand(value)
    if (!command || seen.has(command.id)) return []
    seen.add(command.id)
    return [command]
  })
  if (commands.length === 0) return null
  const named = typeof answer.name === 'string' ? answer.name.trim() : ''
  return { addonId, name: named || sibling.name, commands }
}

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
