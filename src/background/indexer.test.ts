import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeStore, fakeTb } from '../../tests/support/fake-tb'
import { DEFAULT_SETTINGS } from '../shared/protocol'
import { Indexer, READ_TIMEOUT_MS, RETRY_MS } from './indexer'

const mails = (count: number, prefix = 'Mail') =>
  Array.from({ length: count }, (_, at) => ({ subject: `${prefix} ${at + 1}` }))

const withText = (indexer: Indexer): string[] =>
  indexer.index.entries
    .filter((entry) => entry.live && entry.doc.art === 'mail' && entry.doc.textDa)
    .map((entry) => entry.doc.titel)
    .sort()

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Einlesen, wenn Thunderbird nicht antwortet', () => {
  it('eine Mail, die nie antwortet, hält das Einlesen nicht auf', async () => {
    const fake = fakeTb([
      { id: 'a1', name: 'Firma', folders: [{ name: 'Posteingang', mails: mails(3) }] },
    ])
    fake.silent.add('Mail 2')
    const indexer = new Indexer(fake.tb, fakeStore(), DEFAULT_SETTINGS)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS + 2000)

    expect(withText(indexer)).toEqual(['Mail 1', 'Mail 3'])
    const status = indexer.status()
    expect(status.accounts[0]?.phase).toBe('fertig')
    expect(status.state).toBe('bereit')
    expect(status.textMissing).toBe(0)
    expect(status.failed).toBe(1)
  })

  it('schreibt ins Protokoll, welche Mail in welchem Ordner nicht zu lesen war', async () => {
    const fake = fakeTb([
      { id: 'a1', name: 'Firma', folders: [{ name: 'Posteingang', mails: mails(2) }] },
    ])
    fake.silent.add('Mail 1')
    const indexer = new Indexer(fake.tb, fakeStore(), DEFAULT_SETTINGS)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS + 2000)

    const problems = indexer.log.list().filter((entry) => entry.level === 'fehler')
    expect(problems.map((entry) => entry.text).at(-1)).toBe('Fertig; nicht lesbar: 1')
    expect(problems).toHaveLength(2)
    expect(problems[0]?.account).toBe('Firma')
    expect(problems[0]?.text).toContain('Posteingang')
    expect(problems[0]?.text).toContain('Mail 1')
    expect(problems[0]?.text).toContain('keine Antwort')
  })

  it('nennt im Stand, woran gerade gelesen wird und seit wann', async () => {
    const fake = fakeTb([
      { id: 'a1', name: 'Firma', folders: [{ name: 'Posteingang', mails: mails(1, 'Hängt') }] },
    ])
    fake.silent.add('Hängt 1')
    const indexer = new Indexer(fake.tb, fakeStore(), DEFAULT_SETTINGS)
    vi.setSystemTime(new Date('2026-12-26T10:00:00Z'))
    void indexer.start()
    await vi.advanceTimersByTimeAsync(5000)

    const account = indexer.status().accounts[0]
    expect(account?.phase).toBe('text')
    expect(account?.current).toBe('Posteingang › Hängt 1')
    expect(Date.now() - (account?.since ?? 0)).toBeGreaterThanOrEqual(4000)
  })

  it('ein Ordner, dessen Liste nie kommt, hält die anderen Ordner nicht auf', async () => {
    const fake = fakeTb([
      {
        id: 'a1',
        name: 'Firma',
        folders: [
          { name: 'Stumm', mails: mails(2, 'Verloren') },
          { name: 'Archiv', mails: mails(2, 'Alt') },
        ],
      },
    ])
    fake.silentFolders.add('Stumm')
    const indexer = new Indexer(fake.tb, fakeStore(), DEFAULT_SETTINGS)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS + 4000)

    expect(withText(indexer)).toEqual(['Alt 1', 'Alt 2'])
    expect(indexer.status().state).toBe('bereit')
    const texts = indexer.log.list().map((entry) => entry.text)
    expect(texts.some((text) => text.includes('Stumm') && text.includes('keine Antwort'))).toBe(
      true,
    )
  })

  it('ein Ordner, der nicht antwortete, steht im Stand und im Schlusswort', async () => {
    const fake = fakeTb([
      {
        id: 'a1',
        name: 'Firma',
        folders: [
          { name: 'Stumm', mails: mails(2, 'Verloren') },
          { name: 'Archiv', mails: mails(1, 'Alt') },
        ],
      },
    ])
    fake.silentFolders.add('Stumm')
    const indexer = new Indexer(fake.tb, fakeStore(), DEFAULT_SETTINGS)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS + 4000)

    const status = indexer.status()
    expect(status.accounts[0]?.failedFolders).toEqual(['Stumm'])
    expect(status.failedFolders).toBe(1)
    const texts = indexer.log.list().map((entry) => entry.text)
    expect(texts).not.toContain('Fertig: alles gelesen')
    expect(texts).toContain('Fertig; nicht gelesen: Ordner Stumm')
  })

  it('«Nicht Lesbares erneut versuchen» liest auch den Ordner noch einmal', async () => {
    const fake = fakeTb([
      { id: 'a1', name: 'Firma', folders: [{ name: 'Stumm', mails: mails(2, 'Spät') }] },
    ])
    fake.silentFolders.add('Stumm')
    const indexer = new Indexer(fake.tb, fakeStore(), DEFAULT_SETTINGS)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS + 4000)
    expect(indexer.status().accounts[0]?.failedFolders).toEqual(['Stumm'])

    fake.silentFolders.clear()
    indexer.retryFailed()
    await vi.advanceTimersByTimeAsync(4000)

    expect(withText(indexer)).toEqual(['Spät 1', 'Spät 2'])
    expect(indexer.status().accounts[0]?.failedFolders).toEqual([])
    expect(indexer.log.list().at(-1)?.text).toBe('Fertig: alles gelesen')
  })

  it('liest einen Ordner, ohne Thunderbird je Mail nach Anhängen zu fragen', async () => {
    const fake = fakeTb([
      { id: 'a1', name: 'Firma', folders: [{ name: 'Ablage', mails: mails(3, 'Viel') }] },
    ])
    const indexer = new Indexer(fake.tb, fakeStore(), DEFAULT_SETTINGS)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(4000)

    expect(withText(indexer)).toEqual(['Viel 1', 'Viel 2', 'Viel 3'])
    expect(indexer.log.list().filter((entry) => entry.level === 'fehler')).toEqual([])
    expect(fake.asked).toEqual(['Ablage'])
  })

  it('überspringt gespeicherte Suchordner: Ihre Mails liegen schon in den echten Ordnern', async () => {
    const fake = fakeTb([
      {
        id: 'a1',
        name: 'Firma',
        folders: [
          { name: 'Gespeicherte Suche', mails: mails(1, 'Doppelt'), isVirtual: true },
          { name: 'Posteingang', mails: mails(1, 'Echt') },
        ],
      },
    ])
    const indexer = new Indexer(fake.tb, fakeStore(), DEFAULT_SETTINGS)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(4000)

    expect(fake.asked).toEqual(['Posteingang'])
    expect(withText(indexer)).toEqual(['Echt 1'])
    expect(indexer.log.list().map((entry) => entry.text)).toContain('Abgleich beginnt: 1 Ordner')
  })

  it('antwortet der Server gar nicht, liest es später von selbst weiter', async () => {
    const fake = fakeTb([
      { id: 'a1', name: 'Firma', folders: [{ name: 'Posteingang', mails: mails(20) }] },
    ])
    fake.state.isDown = true
    const indexer = new Indexer(fake.tb, fakeStore(), DEFAULT_SETTINGS)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(2000)

    const stopped = indexer.status()
    expect(stopped.accounts[0]?.phase).toBe('fehler')
    expect(stopped.accounts[0]?.note).toContain('neuer Versuch')
    // Der Server war schuld, nicht die Mails: Sie gelten weiter als ausstehend
    expect(stopped.textMissing).toBe(20)
    expect(stopped.failed).toBe(0)
    // Nach wenigen Versuchen war Schluss, statt alle 20 zu verbrennen
    expect(fake.state.fullCalls).toBeLessThan(20)

    fake.state.isDown = false
    await vi.advanceTimersByTimeAsync(RETRY_MS + 2000)
    expect(withText(indexer)).toHaveLength(20)
    expect(indexer.status().accounts[0]?.phase).toBe('fertig')
  })

  it('«Erneut versuchen» liest, was beim ersten Mal nicht zu lesen war', async () => {
    const fake = fakeTb([
      { id: 'a1', name: 'Firma', folders: [{ name: 'Posteingang', mails: mails(2) }] },
    ])
    fake.silent.add('Mail 2')
    const indexer = new Indexer(fake.tb, fakeStore(), DEFAULT_SETTINGS)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS + 2000)
    expect(indexer.status().failed).toBe(1)

    fake.silent.clear()
    indexer.retryFailed()
    await vi.advanceTimersByTimeAsync(2000)
    expect(indexer.status().failed).toBe(0)
    expect(withText(indexer)).toEqual(['Mail 1', 'Mail 2'])
  })

  it('zwei Konten lesen nebeneinander: Ein stummes bremst das andere nicht', async () => {
    const fake = fakeTb([
      { id: 'a1', name: 'Stumm', folders: [{ name: 'Posteingang', mails: mails(1, 'Hängt') }] },
      { id: 'a2', name: 'Flink', folders: [{ name: 'Posteingang', mails: mails(3, 'Schnell') }] },
    ])
    fake.silent.add('Hängt 1')
    const indexer = new Indexer(fake.tb, fakeStore(), DEFAULT_SETTINGS)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(3000)

    expect(withText(indexer)).toEqual(['Schnell 1', 'Schnell 2', 'Schnell 3'])
    const [silent, quick] = indexer.status().accounts
    expect(silent?.phase).toBe('text')
    expect(quick?.phase).toBe('fertig')
  })
})
