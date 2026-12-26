// Die drei Farben, die der User wählen kann: Fundstellen, ausgeschaltete und ausschliessende
// Kriterien.
import type { Settings } from '../../shared/protocol'
import { HEX_COLOR } from './conversation'

/** Dasselbe Gelb wie «Im Text suchen» in Linus-Mail; die Schrift darauf ist immer dunkel */
export const DEFAULT_MARK = '#ffe066'
export const MARK_INK = '#1f2328'
/** Das Rot ausschliessender Kriterien, wie es der Stil der Suchseite vorgibt */
export const DEFAULT_NOT = '#d1242f'

type Colors = Pick<Settings, 'markColor' | 'offColor' | 'notColor'>

export const markColorOf = (settings: Pick<Colors, 'markColor'> & Partial<Colors>): string =>
  HEX_COLOR.test(settings.markColor) ? settings.markColor : DEFAULT_MARK

/** Die CSS-Variablen der Seite; `null`: Die Vorgabe des Stils gilt */
export const colorVars = (
  settings: Colors,
): Record<'--mark' | '--off' | '--not', string | null> => ({
  '--mark': markColorOf(settings),
  '--off': HEX_COLOR.test(settings.offColor) ? settings.offColor : null,
  '--not': HEX_COLOR.test(settings.notColor) ? settings.notColor : null,
})
