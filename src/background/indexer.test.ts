import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeStore, fakeTb } from '../../tests/support/fake-tb'
import { DEFAULT_SETTINGS, type Settings } from '../shared/protocol'
import { Indexer, READ_TIMEOUT_MS, RETRY_MS, SETTLE_MS, START_GRACE_MS } from './indexer'

const mails = (count: number, prefix = 'Mail') =>
  Array.from({ length: count }, (_, at) => ({ subject: `${prefix} ${at + 1}` }))

const withText = (indexer: Indexer): string[] =>
  indexer.index.entries
    .filter((entry) => entry.live && entry.doc.art === 'mail' && entry.doc.textDa)
    .map((entry) => entry.doc.titel)
    .sort()

/** Ohne die Schonfrist nach dem Start, damit die Tests gleich lesen */
const create = (fake: ReturnType<typeof fakeTb>, settings: Partial<Settings> = {}): Indexer =>
  new Indexer(fake.tb, fakeStore(), { ...DEFAULT_SETTINGS, ...settings }, { graceMs: 0 })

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
    const indexer = create(fake)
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
    const indexer = create(fake)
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
    const indexer = create(fake)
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
    const indexer = create(fake)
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
    const indexer = create(fake)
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
    const indexer = create(fake)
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
    const indexer = create(fake)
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
    const indexer = create(fake)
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
    const indexer = create(fake)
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
    const indexer = create(fake)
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
    const indexer = create(fake)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(3000)

    expect(withText(indexer)).toEqual(['Schnell 1', 'Schnell 2', 'Schnell 3'])
    const [silent, quick] = indexer.status().accounts
    expect(silent?.phase).toBe('text')
    expect(quick?.phase).toBe('fertig')
  })
})

describe('Rücksicht auf Thunderbird', () => {
  const inbox = (id: string, name: string, count = 2) => ({
    id,
    name,
    folders: [{ name: `Eingang ${name}`, mails: mails(count, name) }],
  })

  it('liest weder Ordner noch Texte, solange Thunderbird abholt, und danach alles (R4)', async () => {
    const fake = fakeTb([inbox('a1', 'Firma'), inbox('a2', 'Privat')])
    fake.state.busy = ['a1']
    const indexer = create(fake)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fake.asked).toEqual([])
    expect(fake.read).toEqual([])
    expect(indexer.status()).toMatchObject({ state: 'abgleich', waitsFor: 'fetching' })

    fake.state.busy = []
    await vi.advanceTimersByTimeAsync(10_000)
    expect(withText(indexer)).toEqual(['Firma 1', 'Firma 2', 'Privat 1', 'Privat 2'])
    expect(indexer.status()).toMatchObject({ state: 'bereit', waitsFor: null })
  })

  it('«Warten und drosseln» liest die Konten, die Thunderbird schon abgeholt hat', async () => {
    const fake = fakeTb([inbox('a1', 'Firma'), inbox('a2', 'Privat')])
    fake.state.busy = ['a1']
    const indexer = create(fake, { indexFetching: 'both' })
    void indexer.start()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(withText(indexer)).toEqual(['Privat 1', 'Privat 2'])
  })

  it('wartet nach dem Start eine Schonfrist, bis Thunderbird mit dem Abholen begonnen hat', async () => {
    const fake = fakeTb([inbox('a1', 'Firma')])
    const indexer = new Indexer(fake.tb, fakeStore(), DEFAULT_SETTINGS)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(START_GRACE_MS - 1000)
    expect(fake.asked).toEqual([])
    await vi.advanceTimersByTimeAsync(10_000)
    expect(withText(indexer)).toEqual(['Firma 1', 'Firma 2'])
  })

  it('kommen gerade Mails an, gilt das Konto noch eine Weile als beschäftigt', async () => {
    const fake = fakeTb([inbox('a1', 'Firma', 40)])
    fake.state.readMs = 40
    const indexer = create(fake)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(1000)
    fake.changeFolder('a1://Eingang Firma', { totalMessageCount: 41 })
    await vi.advanceTimersByTimeAsync(1500)
    const before = fake.read.length
    await vi.advanceTimersByTimeAsync(SETTLE_MS - 4000)
    expect(fake.read.length).toBe(before)
    await vi.advanceTimersByTimeAsync(30_000)
    expect(withText(indexer)).toHaveLength(40)
  })

  it('«Nur warten» im ruhigen Thunderbird liest erst, wenn der User kurz ruht (R5)', async () => {
    const fake = fakeTb([inbox('a1', 'Firma')])
    const indexer = create(fake, { indexQuiet: 'wait' })
    void indexer.start()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(fake.read).toEqual([])
    expect(indexer.status().waitsFor).toBe('user')

    fake.state.idleMs = 60_000
    await vi.advanceTimersByTimeAsync(5000)
    expect(withText(indexer)).toEqual(['Firma 1', 'Firma 2'])
  })

  it.each([
    ['kurze', 5],
    ['lange', 200],
  ])(
    'drosselt: %s Mails lesen alle Konten zusammen in einem Viertel der Zeit',
    async (_, readMs) => {
      const fake = fakeTb([inbox('a1', 'Firma', 1000), inbox('a2', 'Privat', 1000)])
      fake.state.readMs = readMs
      void create(fake).start()
      await vi.advanceTimersByTimeAsync(1000)
      const before = fake.read.length
      await vi.advanceTimersByTimeAsync(20_000)
      const share = ((fake.read.length - before) * readMs) / 20_000
      expect(share).toBeGreaterThan(0.2)
      expect(share).toBeLessThan(0.3)
    },
  )

  it('was der User sucht, unterbricht auch eine Reihe kurzer Mails', async () => {
    const fake = fakeTb([inbox('a1', 'Firma', 100)])
    const indexer = create(fake)
    void indexer.start()
    await vi.waitFor(() => expect(fake.read.length).toBeGreaterThan(1), { interval: 1 })
    const wanted = indexer.index.entries.find((entry) => entry.doc.titel === 'Firma 1')
    const before = fake.read.length
    indexer.prioritize([wanted?.doc.key ?? ''])
    await vi.advanceTimersByTimeAsync(300)
    // Höchstens die Mail, die gerade gelesen wird, kommt noch davor
    expect(fake.read.indexOf('Firma 1')).toBeGreaterThanOrEqual(before)
    expect(fake.read.indexOf('Firma 1')).toBeLessThanOrEqual(before + 1)
  })

  it('was der User gerade sucht, kommt sofort, auch wenn der Abgleich wartet', async () => {
    const fake = fakeTb([inbox('a1', 'Firma', 5)])
    const indexer = create(fake, { indexQuiet: 'wait' })
    fake.state.idleMs = 60_000
    fake.silent.add('Firma 5')
    void indexer.start()
    await vi.advanceTimersByTimeAsync(2000)
    // Der User ist zurück: Der Abgleich wartet, seine Suche nicht
    fake.state.idleMs = 0
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS + 2000)
    const missing = indexer.index.entries.find((entry) => entry.doc.titel === 'Firma 1')
    expect(missing?.doc.textDa).toBeFalsy()
    indexer.prioritize([missing?.doc.key ?? ''])
    await vi.advanceTimersByTimeAsync(2000)
    expect(withText(indexer)).toEqual(['Firma 1'])
  })
})

describe('Lokal vor Server (R6)', () => {
  it('liest zuerst alle Mails, die Thunderbird schon hat, dann die vom Server', async () => {
    const fake = fakeTb([
      { id: 'a1', name: 'Firma', folders: [{ name: 'Posteingang', mails: mails(6) }] },
    ])
    fake.remote.add('Mail 6')
    fake.remote.add('Mail 3')
    const indexer = create(fake)
    void indexer.start()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fake.read).toEqual(['Mail 5', 'Mail 4', 'Mail 2', 'Mail 1', 'Mail 6', 'Mail 3'])
    expect(indexer.status().state).toBe('bereit')
  })

  it('holt nichts vom Server, solange Thunderbird abholt, auch wenn es sonst mitliest', async () => {
    const fake = fakeTb([
      { id: 'a1', name: 'Firma', folders: [{ name: 'Posteingang', mails: mails(3) }] },
    ])
    fake.remote.add('Mail 2')
    fake.state.busy = ['a1']
    const indexer = create(fake, { indexFetching: 'throttle' })
    void indexer.start()
    await vi.advanceTimersByTimeAsync(20_000)
    expect(fake.read).toEqual(['Mail 3', 'Mail 1'])

    fake.state.busy = []
    await vi.advanceTimersByTimeAsync(5000)
    expect(fake.read).toEqual(['Mail 3', 'Mail 1', 'Mail 2'])
  })
})

describe('Änderungen an Ordnern', () => {
  const three = () =>
    fakeTb([
      {
        id: 'a1',
        name: 'Firma',
        folders: ['A', 'B', 'C'].map((name) => ({ name, mails: mails(1, name) })),
      },
    ])

  it('während des Abgleichs lesen nur den geänderten Ordner erneut, nicht alles von vorn (R7)', async () => {
    const fake = three()
    // Bei B stockt der Abgleich; inzwischen ändert sich der schon gelesene Ordner A
    fake.silentFolders.add('B')
    const indexer = create(fake, { indexFetching: 'throttle' })
    void indexer.start()
    await vi.advanceTimersByTimeAsync(1000)
    expect(fake.asked).toEqual(['A', 'B'])
    fake.changeFolder('a1://A', { totalMessageCount: 2 })
    await vi.advanceTimersByTimeAsync(3 * READ_TIMEOUT_MS)
    expect(fake.asked).toEqual(['A', 'B', 'C', 'A'])
    expect(indexer.status().state).toBe('bereit')
  })

  it('lesen den Ordner nicht erneut, wenn nur eine Mail gelesen wurde', async () => {
    const fake = three()
    void create(fake).start()
    await vi.advanceTimersByTimeAsync(5000)
    fake.changeFolder('a1://B', { unreadMessageCount: 0 })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(fake.asked).toEqual(['A', 'B', 'C'])
  })
})
