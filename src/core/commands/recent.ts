// Was im Befehlsmenü zuletzt verwendet wurde, merkt sich der Such-Tab selbst.
import { parseRecentCommands, withRecentCommand } from '../../linus-common/commands'

const KEY = 'linus-suche-befehle'

type Store = Pick<Storage, 'getItem' | 'setItem'>

/** Die Kennungen der zuletzt verwendeten Befehle, der jüngste zuerst */
export function loadRecentCommands(store: Store): string[] {
  try {
    return parseRecentCommands(JSON.parse(store.getItem(KEY) ?? '[]'))
  } catch {
    return []
  }
}

/** Setzt den eben gewählten Befehl zuoberst; die Antwort ist die Liste danach */
export function rememberCommand(store: Store, key: string): string[] {
  const next = withRecentCommand(loadRecentCommands(store), key)
  try {
    store.setItem(KEY, JSON.stringify(next))
  } catch {
    // Ein voller oder gesperrter Speicher: Die Liste gilt, bis der Tab schliesst
  }
  return next
}
