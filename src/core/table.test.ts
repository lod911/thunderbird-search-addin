import { describe, expect, it } from 'vitest'
import type { Sort } from './engine'
import {
  cleanOrder,
  DEFAULT_ORDER,
  dropPlace,
  moveBeside,
  moveTo,
  sortBy,
  stepColumn,
  toggleSort,
} from './table'

describe('Sortieren am Spaltenkopf', () => {
  it('sortiert beim ersten Klick, kehrt beim zweiten um und hebt beim dritten auf', () => {
    const first = toggleSort([], 'wer', false)
    expect(first).toEqual([{ key: 'wer', dir: 1 }])
    const second = toggleSort(first, 'wer', false)
    expect(second).toEqual([{ key: 'wer', dir: -1 }])
    expect(toggleSort(second, 'wer', false)).toEqual([])
  })

  it('beginnt bei Datum und Grösse mit dem Grössten', () => {
    expect(toggleSort([], 'datum', false)).toEqual([{ key: 'datum', dir: -1 }])
    expect(toggleSort([], 'size', false)).toEqual([{ key: 'size', dir: -1 }])
  })

  it('ersetzt ohne Umschalt die bisherige Sortierung', () => {
    const before: Sort[] = [
      { key: 'konto', dir: 1 },
      { key: 'datum', dir: -1 },
    ]
    expect(toggleSort(before, 'wer', false)).toEqual([{ key: 'wer', dir: 1 }])
    // Aus mehreren Spalten wird wieder eine; ihre Richtung bleibt
    expect(toggleSort(before, 'datum', false)).toEqual([{ key: 'datum', dir: -1 }])
  })

  it('hängt mit Umschalt eine weitere Spalte an', () => {
    const first = toggleSort([{ key: 'konto', dir: 1 }], 'datum', true)
    expect(first).toEqual([
      { key: 'konto', dir: 1 },
      { key: 'datum', dir: -1 },
    ])
    const turned = toggleSort(first, 'datum', true)
    expect(turned).toEqual([
      { key: 'konto', dir: 1 },
      { key: 'datum', dir: 1 },
    ])
    expect(toggleSort(turned, 'datum', true)).toEqual([{ key: 'konto', dir: 1 }])
  })

  it('setzt aus dem Spaltenmenü genau eine Richtung', () => {
    expect(sortBy('ordner', -1)).toEqual([{ key: 'ordner', dir: -1 }])
  })
})

describe('Reihenfolge der Spalten', () => {
  it('stellt eine Spalte vor oder hinter eine andere', () => {
    expect(moveBeside(DEFAULT_ORDER, 'datum', 'titel', 'before')).toEqual([
      'datum',
      'titel',
      'wer',
      'konto',
      'ordner',
      'size',
    ])
    expect(moveBeside(DEFAULT_ORDER, 'titel', 'ordner', 'after')).toEqual([
      'wer',
      'datum',
      'konto',
      'ordner',
      'titel',
      'size',
    ])
  })

  it('gibt dieselbe Liste zurück, wenn sich nichts ändert', () => {
    expect(moveBeside(DEFAULT_ORDER, 'wer', 'titel', 'after')).toBe(DEFAULT_ORDER)
    expect(moveBeside(DEFAULT_ORDER, 'wer', 'wer', 'after')).toBe(DEFAULT_ORDER)
  })

  it('schiebt mit der Tastatur um eine sichtbare Spalte', () => {
    // «Datum» ist ausgeblendet: «Von» springt darüber hinweg
    const shown = ['titel', 'wer', 'konto'] as const
    expect(stepColumn(DEFAULT_ORDER, shown, 'wer', 1)).toEqual([
      'titel',
      'datum',
      'konto',
      'wer',
      'ordner',
      'size',
    ])
    expect(stepColumn(DEFAULT_ORDER, shown, 'titel', -1)).toBe(DEFAULT_ORDER)
    expect(stepColumn(DEFAULT_ORDER, shown, 'konto', 1)).toBe(DEFAULT_ORDER)
  })

  it('rückt im Dialog an eine Stelle', () => {
    expect(moveTo(DEFAULT_ORDER, 'size', 0)[0]).toBe('size')
    expect(moveTo(DEFAULT_ORDER, 'titel', 1).slice(0, 2)).toEqual(['wer', 'titel'])
    expect(moveTo(DEFAULT_ORDER, 'titel', 0)).toBe(DEFAULT_ORDER)
  })

  it('findet beim Ziehen die Stelle unter dem Zeiger', () => {
    const boxes = [
      { id: 'titel' as const, left: 0, right: 100 },
      { id: 'wer' as const, left: 100, right: 200 },
    ]
    expect(dropPlace(boxes, 40)).toEqual({ id: 'titel', side: 'before' })
    expect(dropPlace(boxes, 60)).toEqual({ id: 'wer', side: 'before' })
    expect(dropPlace(boxes, 170)).toEqual({ id: 'wer', side: 'after' })
    expect(dropPlace([], 10)).toBeNull()
  })

  it('bringt eine gespeicherte Reihenfolge in Ordnung', () => {
    expect(cleanOrder(undefined)).toEqual(DEFAULT_ORDER)
    // Unbekanntes fällt weg, Doppeltes steht einmal, Fehlendes kommt hinten dazu
    expect(cleanOrder(['datum', 'gibtsnicht', 'datum', 'titel'])).toEqual([
      'datum',
      'titel',
      'wer',
      'konto',
      'ordner',
      'size',
    ])
  })
})
