// Die zwei Farben, die der User wählen kann: Fundstellen und ausgeschaltete Kriterien.
import type { Settings } from '../../shared/protocol'
import { HEX_COLOR } from './conversation'

/** Dasselbe Gelb wie «Im Text suchen» in Linus-Mail; die Schrift darauf ist immer dunkel */
export const DEFAULT_MARK = '#ffe066'
export const MARK_INK = '#1f2328'

type Colors = Pick<Settings, 'markColor' | 'offColor'>

export const markColorOf = (settings: Colors): string =>
  HEX_COLOR.test(settings.markColor) ? settings.markColor : DEFAULT_MARK

/** Die CSS-Variablen der Seite; `null`: Die Vorgabe des Stils gilt */
export const colorVars = (settings: Colors): Record<'--mark' | '--off', string | null> => ({
  '--mark': markColorOf(settings),
  '--off': HEX_COLOR.test(settings.offColor) ? settings.offColor : null,
})
