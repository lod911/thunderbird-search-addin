import type { FolderFind } from '../shared/protocol'
import { SCOPE_KEYS, withoutKey } from './query'

/**
 * Was im Suchfeld steht, wenn Strg+F oder Strg+Umschalt+F einen offenen Such-Tab nach vorn holt.
 * `scope` sind die Kriterien zum Ort des Users; leer bei Strg+Umschalt+F, das überall sucht.
 */
export function nextQuery(current: string, scope: string, mode: FolderFind): string {
  if (!scope || mode === 'none') return current
  if (mode === 'replace') return scope
  return scope + SCOPE_KEYS.reduce(withoutKey, current)
}
