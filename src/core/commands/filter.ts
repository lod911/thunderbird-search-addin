// Das Befehlsmenü (Strg+Umschalt+P) zeigt die Befehle aller Linus-Add-ins: ohne Eingabe in
// Gruppen, mit Eingabe gesucht über den Titel, die Stichwörter und den Namen des Add-ins.
import { addonOf, LINUS_MAIL_ID } from '../../linus-common/addons'
import {
  blockedLast,
  byTitle,
  MENU_RECENT_TITLE,
  type MenuGroupKind,
  menuGroups,
} from '../../linus-common/commands'
import { type QuickActionCommand, quickActionTitle } from '../../linus-common/quick-action-commands'
import { fold, RANK, rank } from '../fuzzy'
import type { LinusCommand } from './conversation'

/** Unter dieser Kennung stehen die Befehle, die nur im Such-Tab gelten; sie zählen zu Linus-Suche */
export const LOCAL_COMMANDS = 'hier'

export interface CommandSource {
  /** `null`: das eigene Add-in; `LOCAL_COMMANDS`: dessen Befehle nur für diesen Tab */
  addonId: string | null
  name: string
  commands: readonly MenuCommand[]
}

export interface MenuCommand extends LinusCommand {
  /** Eine Quick Action von Linus-Mail; sie bringt Farbe, Konto und Sperrgrund mit */
  quickAction?: QuickActionCommand
}

/** Die Quick Actions stehen in der Gruppe von Linus-Mail, neben dessen übrigen Befehlen */
export const quickActionSource = (actions: readonly QuickActionCommand[]): CommandSource => ({
  addonId: LINUS_MAIL_ID,
  name: addonOf(LINUS_MAIL_ID)?.name ?? '',
  commands: actions.map((quickAction) => ({
    id: `quick-action-${quickAction.id}`,
    title: quickActionTitle(quickAction),
    ...(quickAction.keywords && { keywords: quickAction.keywords }),
    quickAction,
  })),
})

export interface CommandHit {
  addonId: string | null
  /** Name des Add-ins, dem der Befehl gehört */
  addon: string
  command: MenuCommand
}

/** Lässt sich nicht ausführen */
export const isBlocked = ({ command }: CommandHit): boolean => command.quickAction?.blocked === true

/** Der Titel zählt doppelt; ungefähre Treffer gelten nur dort */
function scoreOf(hit: CommandHit, word: string): number {
  const title = rank(fold(hit.command.title), word)
  const keyword = Math.max(0, ...(hit.command.keywords ?? []).map((each) => rank(fold(each), word)))
  const addon = rank(fold(hit.addon), word)
  return Math.max(title * 2, keyword >= RANK.contains ? keyword : 0, addon >= RANK.contains ? 1 : 0)
}

const hitsOf = (groups: readonly CommandSource[]): CommandHit[] =>
  groups.flatMap(({ addonId, name, commands }) =>
    commands.map((command): CommandHit => ({ addonId, addon: name, command })),
  )

const isOwn = (hit: CommandHit): boolean => hit.addonId === null || hit.addonId === LOCAL_COMMANDS

/**
 * Unter dieser Kennung merkt sich das Befehlsmenü den Befehl als zuletzt verwendet. Die Befehle
 * des Tabs haben keine feste Kennung: Für sie zählt der Titel.
 */
export const hitKey = (hit: CommandHit): string =>
  `${hit.addonId ?? ''}:${hit.addonId === LOCAL_COMMANDS ? hit.command.title : hit.command.id}`

/** Eine Gruppe des Befehlsmenüs, wie es ohne Eingabe steht */
export interface HitGroup {
  kind: MenuGroupKind
  title: string
  hits: CommandHit[]
}

/**
 * Das Befehlsmenü ohne Eingabe, in jedem Linus-Add-in gleich: zuerst «Zuletzt verwendet», dann
 * Linus-Suche, dann die anderen Linus-Add-ins nach ihrem Namen. In jeder Gruppe alphabetisch.
 *
 * @param recent die Kennungen der zuletzt verwendeten Befehle (`hitKey`), der jüngste zuerst
 */
export function groupCommands(
  groups: readonly CommandSource[],
  recent: readonly string[],
): HitGroup[] {
  const ownName = groups.find(({ addonId }) => addonId === null)?.name ?? 'Linus-Suche'
  return menuGroups(hitsOf(groups), {
    keyOf: hitKey,
    titleOf: (hit) => hit.command.title,
    addonOf: (hit) => (isOwn(hit) ? null : hit.addon),
    recent,
  }).map(({ kind, name, entries }) => ({
    kind,
    title: kind === 'recent' ? MENU_RECENT_TITLE : kind === 'sibling' ? name : ownName,
    hits: entries,
  }))
}

/**
 * Alle Befehle, die zum Getippten passen, der beste zuerst; gleich gute alphabetisch, gesperrte
 * zuletzt.
 */
export function filterCommands(groups: readonly CommandSource[], typed: string): CommandHit[] {
  const all = byTitle(hitsOf(groups), (hit) => hit.command.title)
  const words = fold(typed).split(/\s+/).filter(Boolean)
  if (!words.length) return all
  const hits = all
    .map((hit, order) => {
      const scores = words.map((word) => scoreOf(hit, word))
      return { hit, order, score: scores.includes(0) ? 0 : scores.reduce((a, b) => a + b, 0) }
    })
    .filter((each) => each.score > 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((each) => each.hit)
  return blockedLast(hits, isBlocked)
}
