// Wie schnell der Abgleich lesen darf, damit er Thunderbird nicht bremst: abhängig davon, ob
// Thunderbird gerade Mails abholt und ob der User an der Arbeit ist.
import type { Settings } from '../shared/protocol'

export interface Activity {
  /** Kennungen der Konten, bei denen Thunderbird gerade abholt */
  busy: readonly string[]
  /** Zeit seit der letzten Eingabe; `null`: Das System meldet sie nicht */
  idleMs: number | null
}

/** `fetching`: warten, bis Thunderbird fertig ist · `user`: warten, bis der User kurz ruht */
export type Pace = 'fetching' | 'user' | 'slow' | 'fast'

export const WAIT_TEXT = {
  fetching: 'Abgleich wartet: Thunderbird holt Mails ab',
  user: 'Abgleich wartet auf eine Pause von dir',
} as const

/** So lange ruhen Maus und Tastatur, bis der User als untätig gilt */
export const IDLE_MS = 10_000

const REST_FACTOR = 3
const MIN_REST_MS = 50
const MAX_REST_MS = 1500

/** `isRemote`: Der Text liegt nur auf dem Server. Solche Mails kommen zuletzt und immer langsam. */
export function paceOf(
  settings: Pick<Settings, 'indexFetching' | 'indexQuiet'>,
  activity: Activity,
  accountId: string,
  isRemote = false,
): Pace {
  const { indexFetching, indexQuiet } = settings
  if (activity.busy.length > 0) {
    if (isRemote || indexFetching === 'wait') return 'fetching'
    if (indexFetching === 'both' && activity.busy.includes(accountId)) return 'fetching'
    return 'slow'
  }
  if (indexQuiet === 'throttle') return 'slow'
  if (activity.idleMs !== null && activity.idleMs < IDLE_MS) return 'user'
  return indexQuiet === 'both' || isRemote ? 'slow' : 'fast'
}

/** Die Pause nach einem Schritt, der so lange dauerte: Drei Viertel der Zeit gehören Thunderbird */
export const restAfter = (elapsedMs: number): number =>
  Math.min(MAX_REST_MS, Math.max(MIN_REST_MS, elapsedMs * REST_FACTOR))
