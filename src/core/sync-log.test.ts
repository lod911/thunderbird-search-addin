import { describe, expect, it } from 'vitest'
import { SyncLog, withTimeout } from './sync-log'

describe('SyncLog', () => {
  it('hält die Einträge in der Reihenfolge, mit Zeit, Konto und Stufe', () => {
    const log = new SyncLog(10, () => 1234)
    log.add('Firma', 'info', '12 Ordner gefunden')
    log.add('Firma', 'fehler', 'Posteingang › Offerte: keine Antwort')
    expect(log.list()).toEqual([
      { at: 1234, account: 'Firma', level: 'info', text: '12 Ordner gefunden' },
      { at: 1234, account: 'Firma', level: 'fehler', text: 'Posteingang › Offerte: keine Antwort' },
    ])
  })

  it('wirft die ältesten Einträge weg, wenn es zu viele werden', () => {
    const log = new SyncLog(3)
    for (const text of ['a', 'b', 'c', 'd', 'e']) log.add('', 'info', text)
    expect(log.list().map((entry) => entry.text)).toEqual(['c', 'd', 'e'])
  })

  it('gibt eine Kopie heraus: Wer sie ändert, ändert das Protokoll nicht', () => {
    const log = new SyncLog(3)
    log.add('', 'info', 'a')
    log.list().pop()
    expect(log.list()).toHaveLength(1)
  })
})

describe('withTimeout', () => {
  it('gibt das Ergebnis weiter, wenn es rechtzeitig kommt', async () => {
    await expect(withTimeout(Promise.resolve(7), 50)).resolves.toBe(7)
  })

  it('gibt den Fehler weiter, wenn die Arbeit scheitert', async () => {
    await expect(withTimeout(Promise.reject(new Error('kaputt')), 50)).rejects.toThrow('kaputt')
  })

  it('bricht ab, wenn nichts kommt, und sagt nach wie vielen Sekunden', async () => {
    const never = new Promise<number>(() => {})
    await expect(withTimeout(never, 20)).rejects.toThrow('keine Antwort nach 0.02 s')
  })
})
