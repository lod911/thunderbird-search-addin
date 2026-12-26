// Tempo mit einer grösseren Menge: 6000 Mails in den lokalen Ordnern. Gemessen wird, was der
// User spürt: wann die Kopfzeilen da sind, wann der Text, und wie lange eine Suche braucht.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { KEY, SearchClient } from './search-client'
import { ARTIFACTS_DIR, type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: SearchClient

const COUNT = 6000
const tempo: Record<string, number> = { mails: COUNT }

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new SearchClient(thunderbird)
  tempo.anlegenMs = await client.addManyMails('Menge', COUNT)
}, 400_000)

afterAll(async () => {
  fs.mkdirSync(ARTIFACTS_DIR, { recursive: true })
  fs.writeFileSync(path.join(ARTIFACTS_DIR, 'tempo.json'), `${JSON.stringify(tempo, null, 2)}\n`)
  await thunderbird?.stop()
})

const searchMs = async (query: string): Promise<{ total: string; ms: number; feltMs: number }> => {
  const started = Date.now()
  await client.fill('input.q', query)
  await client.waitFor('Ergebnis', () =>
    client.page<boolean>(
      `return content.document.querySelector('.tools')?.dataset.q === content.document.querySelector('input.q').value`,
    ),
  )
  const feltMs = Date.now() - started
  const ms = Number.parseInt(
    await client.page<string>(
      `return content.document.querySelector('.tools .dim')?.textContent ?? ''`,
    ),
    10,
  )
  return { total: await client.total(), ms, feltMs }
}

describe(`Tempo mit ${COUNT} Mails`, () => {
  it('zeigt die Kopfzeilen rasch und meldet, was noch aussteht', async () => {
    const started = Date.now()
    await client.showFolder('Menge')
    await client.keys(['f'], [KEY.control, KEY.shift])
    await client.waitForSearchTab()
    await client.waitForText('.status .counts', '6’000 Mails', 120_000)
    tempo.kopfzeilenMs = Date.now() - started
    // Schon jetzt ist nach Betreff und Absender zu finden, auch wenn der Text noch aussteht
    const early = await searchMs('betreff:"nr. 4711"')
    expect(early.total).toBe('1 Treffer')
    await client.screenshot('20-abgleich.png')
    await client.waitForReady(300_000)
    tempo.textMs = Date.now() - started
  }, 400_000)

  it('sucht in unter 100 ms', async () => {
    const runs: [string, string][] = [
      ['wort', 'rechnung'],
      ['zweiWoerter', 'rechnung vertrag'],
      ['imText', 'menge4711'],
      ['kriterium', 'von:baumann anhang:nein'],
      ['kriteriumUndWort', 'firma:seeblick garantie'],
      ['zeitraum', 'datum:letzte woche'],
      ['leer', ''],
    ]
    for (const [name, query] of runs) {
      const found = await searchMs(query)
      tempo[`${name}Ms`] = found.ms
      tempo[`${name}GefuehltMs`] = found.feltMs
      expect(found.ms, `«${query}» im Verzeichnis`).toBeLessThan(100)
    }
    expect((await searchMs('menge4711')).total).toBe('1 Treffer')
    await client.search('rechnung vertrag')
    await client.screenshot('21-menge.png')
  })

  it('tippt flüssig: Jeder weitere Buchstabe sucht nur unter den bisherigen Treffern', async () => {
    let worst = 0
    let typed = ''
    for (const char of 'lieferung garantie') {
      typed += char
      const found = await searchMs(typed)
      worst = Math.max(worst, found.ms)
    }
    tempo.tippenSchlechtesteMs = worst
    expect(worst).toBeLessThan(100)
  })
})
