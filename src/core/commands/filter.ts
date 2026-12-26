// Das Befehlsmenü (Strg+Umschalt+P) sucht in den Befehlen aller Linus-Add-ins: über den Titel,
// die Stichwörter und den Namen des Add-ins.
import { byTitle } from '../../linus-common/commands'
import { fold, RANK, rank } from '../fuzzy'
import type { LinusCommand } from './conversation'

export interface CommandSource {
  /** `null`: das eigene Add-in */
  addonId: string | null
  name: string
  commands: readonly LinusCommand[]
}

export interface CommandHit {
  addonId: string | null
  /** Name des Add-ins, dem der Befehl gehört */
  addon: string
  command: LinusCommand
}

/** Der Titel zählt doppelt; ungefähre Treffer gelten nur dort */
function scoreOf(hit: CommandHit, word: string): number {
  const title = rank(fold(hit.command.title), word)
  const keyword = Math.max(0, ...(hit.command.keywords ?? []).map((each) => rank(fold(each), word)))
  const addon = rank(fold(hit.addon), word)
  return Math.max(title * 2, keyword >= RANK.contains ? keyword : 0, addon >= RANK.contains ? 1 : 0)
}

/**
 * Alle Befehle, die zum Getippten passen, der beste zuerst. Ohne Eingabe alle in einer Liste,
 * alphabetisch nach dem Titel: die eigenen und die der anderen Linus-Add-ins gemischt.
 */
export function filterCommands(groups: readonly CommandSource[], typed: string): CommandHit[] {
  const all = byTitle(
    groups.flatMap(({ addonId, name, commands }) =>
      commands.map((command): CommandHit => ({ addonId, addon: name, command })),
    ),
    (hit) => hit.command.title,
  )
  const words = fold(typed).split(/\s+/).filter(Boolean)
  if (!words.length) return all
  return all
    .map((hit, order) => {
      const scores = words.map((word) => scoreOf(hit, word))
      return { hit, order, score: scores.includes(0) ? 0 : scores.reduce((a, b) => a + b, 0) }
    })
    .filter((each) => each.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((each) => each.hit)
}
