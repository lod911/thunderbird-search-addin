import { colorVars } from '../core/settings/colors'
import type { Settings } from '../shared/protocol'

/** Setzt die gewählten Farben als CSS-Variablen der Seite */
export function applyColors(settings: Settings): void {
  const { style } = document.documentElement
  for (const [name, value] of Object.entries(colorVars(settings))) {
    if (value === null) style.removeProperty(name)
    else style.setProperty(name, value)
  }
}
