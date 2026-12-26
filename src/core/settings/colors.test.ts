import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../../shared/protocol'
import { colorVars, DEFAULT_MARK, markColorOf } from './colors'

describe('Farben aus den Einstellungen', () => {
  it('ohne eigene Wahl gilt für Fundstellen das Gelb von Linus-Mail', () => {
    expect(DEFAULT_MARK).toBe('#ffe066')
    expect(markColorOf(DEFAULT_SETTINGS)).toBe('#ffe066')
    expect(colorVars(DEFAULT_SETTINGS)).toEqual({
      '--mark': '#ffe066',
      '--off': null,
      '--not': null,
    })
  })

  it('eine gewählte Farbe gewinnt', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      markColor: '#00ff88',
      offColor: '#aa0000',
      notColor: '#112233',
    }
    expect(colorVars(settings)).toEqual({
      '--mark': '#00ff88',
      '--off': '#aa0000',
      '--not': '#112233',
    })
  })

  it('was keine Farbe ist, wird nie zu CSS', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      markColor: 'red; } body { display:none',
      offColor: 'x',
      notColor: 'url(x)',
    }
    expect(colorVars(settings)).toEqual({ '--mark': '#ffe066', '--off': null, '--not': null })
  })
})
