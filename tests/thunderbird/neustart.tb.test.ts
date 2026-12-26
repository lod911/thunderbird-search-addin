// Die gepackte .xpi über einen Neustart hinweg: Das Suchverzeichnis liegt auf der Platte,
// Einstellungen und «Zuletzt gesucht» bleiben, Änderungen aus der Zwischenzeit fliessen ein.
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import pkg from '../../package.json' with { type: 'json' }
import { packXpi } from '../../scripts/pack-xpi'
import { addAll, daysAgo } from './data'
import { KEY, SearchClient, sleep } from './search-client'
import { ADDON_DIR, ARTIFACTS_DIR, type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: SearchClient
let profileDir: string

const COUNTS = '5 Mails · 4 Anhänge · 1 Termine · 1 Aufgaben · 1 Kontakte'

async function openSearch(): Promise<void> {
  await client.showFolder('Archiv')
  // Gleich nach dem Start ist das Add-in noch nicht bereit: Dann gehört die Taste noch Thunderbird
  // und öffnet dessen eigenes Suchfenster. Der Such-Tab von vorher kann zudem schon
  // wiederhergestellt im Hintergrund liegen; darum zählt erst, dass er gezeigt wird.
  await client.waitFor(
    'Such-Tab nach Strg+Umschalt+F',
    async () => {
      await client.keys(['f'], [KEY.control, KEY.shift])
      await sleep(700)
      await client.chrome(
        `for (const win of Services.wm.getEnumerator('mailnews:search')) win.close();
        mainWindow().focus();`,
      )
      return (await client.currentTab()).url.includes('search/search.html')
    },
    40_000,
  )
  await client.waitForSearchTab()
}

beforeAll(async () => {
  const xpi = path.join(ARTIFACTS_DIR, `neustart-${process.pid}.xpi`)
  await packXpi(ADDON_DIR, xpi)
  thunderbird = await startThunderbird({ loadDevBuild: false })
  client = new SearchClient(thunderbird)
  profileDir = thunderbird.profileDir
  await thunderbird.marionette.send('Addon:Install', { path: xpi, temporary: false })
  await addAll(client)
})

afterAll(async () => {
  await thunderbird?.stop()
})

describe('Die installierte .xpi über einen Neustart hinweg', () => {
  it('ist installiert und liest alles ein', async () => {
    expect(await client.addon()).toEqual({
      version: pkg.version,
      isActive: true,
      isTemporary: false,
    })
    await openSearch()
    await client.waitForText('.status .counts', COUNTS)
    await client.waitForReady()
    expect(await client.search('mietwagen')).toEqual(['Offerte-Albanien.pdf'])
    await client.click('.row.entry', 'Offerte-Albanien.pdf')
    await sleep(300)

    await client.click('.searchbar button[title="Einstellungen"]')
    await client.waitForText('.dialog h2', 'Einstellungen')
    await client.click('.dialog label', 'Suchfeld in der oberen Leiste ausblenden')
    await client.waitFor('Suchfeld weg', async () => !(await client.isSearchBarVisible()))
    // Das Verzeichnis wird kurz nach der letzten Änderung auf die Platte geschrieben
    await sleep(3000)
  })

  it('hat nach dem Neustart alles sofort wieder, ohne neu einzulesen', async () => {
    await thunderbird.stop()
    thunderbird = await startThunderbird({ loadDevBuild: false, profileDir })
    client = new SearchClient(thunderbird)

    // Die Einstellung gilt, bevor eine Seite von Linus-Suche offen ist
    await client.waitFor('Suchfeld weg', async () => !(await client.isSearchBarVisible()))
    await openSearch()
    await client.waitForText('.status .counts', COUNTS)
    // Der Inhalt des PDF kommt von der Platte: Er ist da, bevor der Abgleich fertig sein muss
    expect(await client.search('mietwagen')).toEqual(['Offerte-Albanien.pdf'])
    await client.waitForReady()
    expect(await client.search('hallenbelegung')).toEqual(['Protokoll.docx'])

    await client.search('')
    await client.click('.bar details.drop summary')
    await client.waitForText('.bar .pop button', 'mietwagen')
  })

  it('nimmt auf, was sich inzwischen geändert hat', async () => {
    await client.addMail('Archiv', {
      messageId: 'nachzuegler@example.com',
      subject: 'Nachzügler Gartenfest',
      from: 'Jonas Frei <jonas.frei@turnverein.example>',
      date: daysAgo(0),
      body: 'Der Grill ist bestellt.',
    })
    await client.search('grill')
    await client.waitForTitles(['Nachzügler Gartenfest'])
  })
})
