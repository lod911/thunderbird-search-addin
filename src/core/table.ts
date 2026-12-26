// Die Tabelle der Treffer: sortieren über mehrere Spalten und die Reihenfolge der Spalten ändern,
// mit der Maus am Spaltenkopf, mit der Tastatur oder im Dialog «Spalten».
import type { Sort, SortKey } from './engine'

/** Jede Spalte der Tabelle; «titel» lässt sich nicht ausblenden */
export type ColumnId = SortKey

export const DEFAULT_ORDER: readonly ColumnId[] = [
  'titel',
  'wer',
  'datum',
  'konto',
  'ordner',
  'size',
]

/** Datum und Grösse beginnen mit dem Grössten, alles andere mit A */
const firstDir = (key: SortKey): 1 | -1 => (key === 'datum' || key === 'size' ? -1 : 1)

/**
 * Ein Klick auf den Spaltenkopf: sortieren, umkehren, aufheben.
 * @param isAdded mit Umschalt: Die Spalte kommt zu den bisherigen dazu
 */
export function toggleSort(sort: readonly Sort[], key: SortKey, isAdded: boolean): Sort[] {
  const old = sort.find((each) => each.key === key)
  const isSingle = sort.length === 1
  if (!isAdded) {
    if (!old) return [{ key, dir: firstDir(key) }]
    if (!isSingle) return [old]
    return old.dir === firstDir(key) ? [{ key, dir: old.dir === 1 ? -1 : 1 }] : []
  }
  if (!old) return [...sort, { key, dir: firstDir(key) }]
  return old.dir === firstDir(key)
    ? sort.map((each) => (each === old ? { key, dir: old.dir === 1 ? -1 : 1 } : each))
    : sort.filter((each) => each !== old)
}

export const sortBy = (key: SortKey, dir: 1 | -1): Sort[] => [{ key, dir }]

export type DropSide = 'before' | 'after'

export interface DropPlace {
  id: ColumnId
  side: DropSide
}

/** Linke und rechte Kante eines Spaltenkopfs */
export interface ColumnBox {
  id: ColumnId
  left: number
  right: number
}

const same = (a: readonly ColumnId[], b: readonly ColumnId[]): boolean =>
  a.every((id, index) => id === b[index])

/** Stellt die Spalte direkt vor oder hinter die Zielspalte; ändert sich nichts, bleibt es dieselbe Liste */
export function moveBeside(
  order: readonly ColumnId[],
  id: ColumnId,
  targetId: ColumnId,
  side: DropSide,
): readonly ColumnId[] {
  const next = order.filter((each) => each !== id)
  const at = next.indexOf(targetId)
  if (!order.includes(id) || at < 0) return order
  next.splice(side === 'before' ? at : at + 1, 0, id)
  return same(next, order) ? order : next
}

/** Schiebt die Spalte um eine sichtbare Stelle nach links (-1) oder rechts (1) */
export function stepColumn(
  order: readonly ColumnId[],
  shown: readonly ColumnId[],
  id: ColumnId,
  direction: 1 | -1,
): readonly ColumnId[] {
  const neighbour = shown[shown.indexOf(id) + direction]
  if (!shown.includes(id) || !neighbour) return order
  return moveBeside(order, id, neighbour, direction < 0 ? 'before' : 'after')
}

/** Rückt die Spalte an diese Stelle der Liste */
export function moveTo(
  order: readonly ColumnId[],
  id: ColumnId,
  index: number,
): readonly ColumnId[] {
  const next = order.filter((each) => each !== id)
  if (!order.includes(id)) return order
  next.splice(Math.max(0, Math.min(index, next.length)), 0, id)
  return same(next, order) ? order : next
}

/**
 * @param boxes die sichtbaren Spaltenköpfe von links nach rechts
 * @param x wo der Zeiger steht
 * @returns vor die erste Spalte, deren Mitte rechts vom Zeiger liegt; sonst hinter die letzte
 */
export function dropPlace(boxes: readonly ColumnBox[], x: number): DropPlace | null {
  const last = boxes.at(-1)
  if (!last) return null
  const next = boxes.find((box) => x < (box.left + box.right) / 2)
  return next ? { id: next.id, side: 'before' } : { id: last.id, side: 'after' }
}

/** Eine gespeicherte Reihenfolge: jede Spalte genau einmal, Fehlendes hinten */
export function cleanOrder(stored: unknown): ColumnId[] {
  const known = Array.isArray(stored)
    ? stored.filter((id): id is ColumnId => DEFAULT_ORDER.includes(id as ColumnId))
    : []
  return [...new Set([...known, ...DEFAULT_ORDER])]
}
