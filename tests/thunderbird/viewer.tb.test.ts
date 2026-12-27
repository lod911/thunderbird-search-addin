// Linus-Suche und der echte Linus-Mail-Viewer zusammen: Der Doppelklick auf einen Anhang in der
// Vorschau öffnet das Overlay des Viewers. Der Test läuft nur, wo der Viewer gebaut daneben liegt.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addAll } from './data'
import { KEY, SearchClient } from './search-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const VIEWER = path.resolve(import.meta.dirname, '../../../thunderbird-mail-viewer-addin/dist')
const hasViewer = fs.existsSync(path.join(VIEWER, 'manifest.json'))

let thunderbird: RunningThunderbird
let client: SearchClient

/** Adresse der Seite im Overlay des Viewers über dem Hauptfenster, '' ohne Overlay */
const overlayUrl = () =>
  client.chrome<string>(`
    const box = mainWindow().document.getElementById('linus-mail-viewer-overlay');
    return box?.querySelector('browser')?.currentURI?.spec ?? '';`)

describe.skipIf(!hasViewer)('Anhänge zeigt Linus-Mail-Viewer', () => {
  beforeAll(async () => {
    thunderbird = await startThunderbird({ extraAddons: [VIEWER] })
    client = new SearchClient(thunderbird)
    await addAll(client)
    await client.showFolder('Archiv')
    await client.keys(['f'], [KEY.control, KEY.shift])
    await client.waitForSearchTab()
    await client.waitForReady()
  })

  afterAll(async () => {
    await thunderbird?.stop()
  })

  it('der Doppelklick auf einen Anhang in der Vorschau öffnet das Overlay, kein neues Fenster', async () => {
    await client.search('rechnung art:mail')
    await client.waitForTitles(['Rechnung 2025-118'])
    await client.click('.row.entry', 'Rechnung 2025-118')
    await client.waitForText('.preview button.file', 'notiz.txt')
    const tabs = await client.tabCount()

    expect(await client.mouse('.preview button.file', 'dblclick', 'notiz.txt')).toBe(true)

    const url = await client.waitFor(
      'Overlay des Viewers',
      async () => (await overlayUrl()) || null,
    )
    expect(url).toMatch(/viewer\/viewer\.html\?message=\d+&part=[\d.]+$/)
    expect(await client.tabCount()).toBe(tabs)
    await client.screenshot('70-anhang-im-viewer.png')
  })

  it('die Einstellungen zeigen Linus-Mail-Viewer als Gruppe mit seinem «Über»', async () => {
    const version = JSON.parse(fs.readFileSync(path.join(VIEWER, 'manifest.json'), 'utf8')).version
    await client.click('.searchbar button[title="Einstellungen"]')
    await client.waitForText('.setd .setn', 'Linus-Mail-Viewer')
    expect(await client.texts('.setd .setn button.grp')).toEqual([
      'Linus-Suche',
      'Linus-Mail-Viewer',
    ])
    expect(await client.texts('.setd .setn [id^="settings-tab-viewer-"]')).toEqual(['Über'])

    await client.click('.setd #settings-tab-viewer-about')
    await client.waitForText('.setd .abt .apan', 'Based on Linus-Mail-Viewer')
    expect(await client.texts('.setd .abt [role="tab"]')).toEqual([
      'Über',
      'Change-Log',
      '3rd-Party Libraries',
    ])
    await client.click('.setd #about-tab-changelog')
    await client.waitForText('.setd .abt .apan', `Installiert: Version ${version}`)
    await client.click('.setd #about-tab-about')
    await client.waitForText('.setd .abt .apan', 'Based on Linus-Mail-Viewer')
    await client.screenshot('72-ueber-linus-mail-viewer.png')

    // Die eigene Gruppe endet ebenso mit «Über»
    await client.click('.setd #settings-tab-about')
    await client.waitForText('.setd .abt .apan', 'Based on Linus-Suche')
    await client.click('.setd button[aria-label="Schliessen"]')
  })
})
