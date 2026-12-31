// Die fragende Seite der Gespräche zwischen den Linus-Add-ins: Einstellungen, Befehle und «Über»
// der anderen, gelesen und ausgelöst über `runtime.sendMessage`. Gespeichert und ausgeführt wird
// dort; hier liegt nichts davon. Wer fehlt oder nicht antwortet, fehlt still.
import { parseSiblingCommands, type SiblingCommands } from '../core/commands/conversation'
import {
  isSibling,
  LINUS_MAIL_ID,
  parseSiblingSettings,
  SIBLINGS,
  type SiblingSettings,
} from '../core/settings/conversation'
import { type LinusAbout, parseSiblingAbout } from '../linus-common/about'
import {
  type QuickActionCommandsAccess,
  quickActionCommandsOver,
} from '../linus-common/quick-action-commands'
import type { QuickActionsAccess } from '../linus-common/quick-actions'
import { quickActionsOver } from '../linus-common/quick-actions-conversation'
import type { AskAddon } from './actions'

const quietly = (ask: AskAddon, addonId: string, message: unknown): Promise<unknown> =>
  ask(addonId, message).catch(() => undefined)

export async function loadSiblingSettings(ask: AskAddon): Promise<SiblingSettings[]> {
  const answers = await Promise.all(
    SIBLINGS.map(({ id }) =>
      quietly(ask, id, { type: 'settings' }).then((answer) => parseSiblingSettings(id, answer)),
    ),
  )
  return answers.filter((each) => each !== null)
}

/** @returns Der Stand danach: Ein Feld kann andere erscheinen oder verschwinden lassen */
export async function changeSiblingSetting(
  ask: AskAddon,
  addonId: string,
  key: string,
  value: string | boolean,
): Promise<SiblingSettings | null> {
  if (!isSibling(addonId)) return null
  return parseSiblingSettings(
    addonId,
    await quietly(ask, addonId, { type: 'setSetting', key, value }),
  )
}

/** `null`: Das Add-in fehlt oder kennt die Frage noch nicht (ältere Version) */
export async function loadSiblingAbout(ask: AskAddon, addonId: string): Promise<LinusAbout | null> {
  if (!isSibling(addonId)) return null
  return parseSiblingAbout(addonId, await quietly(ask, addonId, { type: 'about' }))
}

/** Die Quick Actions gehören Linus-Mail; es speichert sie und prüft jede Änderung */
export const siblingQuickActions = (ask: AskAddon): QuickActionsAccess =>
  quickActionsOver((request) => quietly(ask, LINUS_MAIL_ID, request))

/** Im Befehlsmenü; verschoben wird in Linus-Mail, nachdem es Fenster und Markierung geprüft hat */
export const siblingQuickActionCommands = (ask: AskAddon): QuickActionCommandsAccess =>
  quickActionCommandsOver((request) => ask(LINUS_MAIL_ID, request))

export async function loadSiblingCommands(ask: AskAddon): Promise<SiblingCommands[]> {
  const answers = await Promise.all(
    SIBLINGS.map(({ id }) =>
      quietly(ask, id, { type: 'commands' }).then((answer) => parseSiblingCommands(id, answer)),
    ),
  )
  return answers.filter((each) => each !== null)
}

export async function runSiblingCommand(
  ask: AskAddon,
  addonId: string,
  id: string,
): Promise<boolean> {
  if (!isSibling(addonId)) return false
  const answer = (await quietly(ask, addonId, { type: 'runCommand', id })) as
    | { ok?: unknown }
    | undefined
  return answer?.ok === true
}
