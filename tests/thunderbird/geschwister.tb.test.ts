// Linus-Suche zusammen mit den echten Geschwistern Linus-Kalender und Linus-Mail: Einstellungen
// und Befehle aller Add-ins im Such-Tab, Termine und Aufgaben zeigt Linus-Kalender.
// Der Test läuft nur, wo beide gebaut daneben liegen.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addAll } from './data'
import { KEY, SearchClient } from './search-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const sibling = (name: string) => path.resolve(import.meta.dirname, `../../../${name}/dist`)
const CALENDAR = sibling('thunderbird-calendar-addin')
const MAIL = sibling('thunderbird-mail-addin')
const hasSiblings = [CALENDAR, MAIL].every((dir) => fs.existsSync(path.join(dir, 'manifest.json')))

let thunderbird: RunningThunderbird
let client: SearchClient

/** Zurück zum Such-Tab, nachdem ein anderes Add-in seinen Tab gezeigt hat */
const backToSearch = async () => {
  await client.chrome('tabmail().switchToTab(tabmail().tabInfo.find(isSearchTab)); return true;')
  await client.waitForSearchTab()
}

/** Wartet, bis ein Tab eines anderen Add-ins gezeigt wird, und gibt ihn zurück */
const otherAddonTab = () =>
  client.waitFor('Tab des anderen Add-ins', async () => {
    const tab = await client.currentTab()
    const isOther =
      tab.url.startsWith('moz-extension://') && !tab.url.includes('search/search.html')
    return isOther ? tab : null
  })

/**
 * Strg+F im Tab eines Geschwisters: Die Direkt Suche geht auf, der Bereich ist vorbelegt und
 * findet nur, was dorthin gehört.
 */
const quickHere = async (label: string, word: string, found: string) => {
  await client.keys(['f'], [KEY.control])
  await client.waitFor('Direkt Suche', () => client.isQuickOpen())
  expect(await client.quickTitle()).toBe(`Direkt Suche in ${label}`)
  await client.inQuick(async () => {
    await client.waitFor('Eingabe', async () => (await client.count('input')) > 0)
    expect((await client.texts('.scope')).join(' ')).toContain(label)
    await client.fill('input', word)
    await client.waitForText('.found .it', found)
    expect(await client.count('.found .it')).toBe(1)
  })
  await client.closeQuick()
  await client.waitFor('Direkt Suche zu', async () => !(await client.isQuickOpen()))
}

describe.skipIf(!hasSiblings)('Mit Linus-Kalender und Linus-Mail', () => {
  beforeAll(async () => {
    thunderbird = await startThunderbird({ extraAddons: [CALENDAR, MAIL] })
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

  it('die Einstellungen zeigen je eine Gruppe für Linus-Kalender und Linus-Mail', async () => {
    await client.click('.searchbar button[title="Einstellungen"]')
    await client.waitForText('.setd .tabs', 'Linus-Kalender')
    const tabs = await client.texts('.setd .tabs button.grp')
    expect(tabs[0]).toBe('Linus-Suche')
    expect(tabs).toContain('Linus-Kalender')
    expect(tabs.some((tab) => /Linus-(Mail|Editor)/.test(tab))).toBe(true)
    await client.click('.setd [role="tab"][id^="settings-tab-calendar-"]')
    await client.waitFor(
      'Felder',
      async () => (await client.count('.setd [data-from="calendar"]')) > 0,
    )
    await client.screenshot('71-einstellungen-echte-geschwister.png')
    await client.click('.setd button[aria-label="Schliessen"]')
  })

  it('das Befehlsmenü zeigt die Befehle von Linus-Kalender und Linus-Mail', async () => {
    await client.click('.searchbar button.cmd')
    await client.waitForText('.dialog.commands .it', 'Linus-Kalender')
    const lines = await client.texts('.dialog.commands .it')
    expect(lines.some((line) => line.includes('Direkt Suche'))).toBe(true)
    expect(lines.filter((line) => line.includes('Linus-Kalender')).length).toBeGreaterThan(3)
    expect(lines.some((line) => /Linus-(Mail|Editor)/.test(line))).toBe(true)
    await client.screenshot('72-befehle-echte-geschwister.png')
    await client.focusPage('.dialog.commands input')
    await client.keys([KEY.escape])
    await client.waitFor('zu', async () => (await client.count('.dialog.commands')) === 0)
  })

  it('«Im Kalender» zeigt den Termin in Linus-Kalender', async () => {
    await client.search('abflug art:termin')
    await client.waitForTitles(['Abflug Tirana'])
    await client.click('.row.entry', 'Abflug Tirana')
    await client.waitForText('.preview button', 'Im Kalender')
    await client.click('.preview button', 'Im Kalender')
    const tab = await otherAddonTab()
    expect(tab.title).toMatch(/Kalender/)
    await client.screenshot('73-termin-in-linus-kalender.png')
    await quickHere('Linus-Kalender', 'abflug', 'Abflug Tirana')
    await backToSearch()
  })

  it('«In Aufgaben» zeigt die Aufgabe in Linus-Aufgaben', async () => {
    await client.search('pass art:aufgabe')
    await client.waitForTitles(['Pass verlängern'])
    await client.click('.row.entry', 'Pass verlängern')
    await client.waitForText('.preview button', 'In Aufgaben')
    await client.click('.preview button', 'In Aufgaben')
    const tab = await otherAddonTab()
    expect(tab.title).toMatch(/Aufgaben/)
    await client.screenshot('74-aufgabe-in-linus-aufgaben.png')
  })

  it('Strg+F in Linus-Aufgaben öffnet die Direkt Suche, mit den Aufgaben als Bereich', async () => {
    // Der Tab von Linus-Aufgaben ist noch vorn
    await quickHere('Linus-Aufgaben', 'pass', 'Pass verlängern')
    // Es ist kein Such-Tab dazugekommen und Thunderbirds «Seite durchsuchen» blieb zu
    expect((await client.currentTab()).title).toMatch(/Aufgaben/)
  })
})
