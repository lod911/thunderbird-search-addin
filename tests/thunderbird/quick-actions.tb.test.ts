// Die Quick Actions von Linus-Mail in den Einstellungen von Linus-Suche, mit dem echten Add-in.
// Läuft nur, wenn LINUS_MAIL_DIST auf einen Build von Linus-Mail zeigt (dessen Ordner `dist`):
//   LINUS_MAIL_DIST=/pfad/zu/thunderbird-mail-addin/dist npx vitest run --project thunderbird quick-actions
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { KEY, SearchClient } from './search-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const MAIL_DIST = process.env.LINUS_MAIL_DIST ?? ''
const hasLinusMail = MAIL_DIST !== '' && fs.existsSync(path.join(MAIL_DIST, 'manifest.json'))
const POLL = { timeout: 20_000 }

let thunderbird: RunningThunderbird
let client: SearchClient

/** Die Knöpfe, die Thunderbird in «Symbolleiste anpassen» anbietet */
const offered = () =>
  client.chrome<string[]>(`
    const { default: items } =
      ChromeUtils.importESModule('resource:///modules/CustomizableItemsDetails.mjs');
    return items.map(({ id }) => id).filter((id) => id.startsWith('mail-addin-action-'));`)

describe.skipIf(!hasLinusMail)('Quick Actions von Linus-Mail in Linus-Suche', () => {
  beforeAll(async () => {
    thunderbird = await startThunderbird({ extraAddons: [MAIL_DIST] })
    client = new SearchClient(thunderbird)
    await client.waitFor('Knopf «Direkt Suche»', () => client.clickToolbarButton('quick'))
    await client.waitFor('Schnellfeld', () => client.isQuickOpen())
    await client.inQuick(() =>
      client.page('await content.wrappedJSObject.messenger.runtime.openOptionsPage(); return true'),
    )
    await client.waitFor('Tab «Einstellungen»', async () =>
      (await client.currentTab()).url.endsWith('/search/settings.html'),
    )
    await client.waitForText('.setd .setn .grp', 'Linus-Mail')
  })
  afterAll(async () => {
    await thunderbird?.stop()
  })

  it('stehen neben «Linus-Editor»; angelegt und gelöscht wird bei Linus-Mail', async () => {
    expect(await client.texts('.setd .setn .subgrp')).toEqual(['Linus-Editor'])
    await client.click('#settings-tab-editor-quick-actions')
    // Zuunterst steht «Lokale Ordner»; den Papierkorb hat es immer
    const account = '.qas .qacc:last-of-type'
    await client.waitForText(`${account} .none`, 'Noch keine Quick Action')
    await client.click(`${account} [data-add]`)
    await client.waitForText('.qad h2', 'Neue Quick Action')
    await client.fill('.qad .qname', 'Weg damit')
    await client.click('.qad [role="treeitem"][data-path="/Trash"]')
    await client.click('.qad [data-act="save"]')

    await expect.poll(async () => (await offered()).length, POLL).toBe(1)
    await client.waitForText(`${account} .qa .t`, 'Weg damit')
    await client.screenshot('81-quick-actions.png')

    await client.click(`${account} [data-remove]`)
    await expect.poll(offered, POLL).toEqual([])
    await client.waitForText('.qas .qflash', '«Weg damit» gelöscht')
  })

  it('stehen im Befehlsmenü des Such-Tabs grau: Dort ist keine Mail markiert', async () => {
    await client.click('.qas [data-act="undo"]')
    await expect.poll(async () => (await offered()).length, POLL).toBe(1)
    await client.waitFor('Knopf «Linus-Suche»', () => client.clickToolbarButton('search'))
    await client.waitForSearchTab()
    await client.focusPage('input.q')
    await client.keys(['p'], [KEY.control, KEY.shift])

    await client.waitForText('.cmdlist .it.qa .t', 'Quick Action: Weg damit')
    expect(await client.texts('.cmdlist .it.qa .from')).toEqual(['Keine Mail markiert'])
    expect(await client.count('.cmdlist .it.qa[aria-disabled="true"]')).toBe(1)
    await client.fill('.cmdfield input', 'e')
    await client.screenshot('82-quick-actions-befehle.png')

    // Gesperrt: Ein Klick tut nichts, das Menü bleibt offen
    await client.click('.cmdlist .it.qa')
    expect(await client.count('.cmdlist .it.qa')).toBe(1)
  })

  it('beim Tippen im Befehlsmenü ist die oberste ausführbare Zeile gewählt, und Enter führt sie aus', async () => {
    const chosen = () => client.texts('.cmdlist .it.on .t')
    // Nur die gesperrte passt: Nichts ist gewählt, das Menü bleibt offen
    await client.fill('.cmdfield input', 'weg damit')
    await client.waitFor('ein Treffer', async () => (await client.count('.cmdlist .it')) === 1)
    expect(await chosen()).toEqual([])
    await client.focusPage('.cmdfield input')
    await client.keys([KEY.enter])
    expect(await client.count('.cmdlist .it.qa')).toBe(1)

    await client.fill('.cmdfield input', '')
    await client.waitForText('.cmdlist .grp', 'Linus-Suche')
    expect(await chosen()).toEqual([])
    await client.keys([KEY.enter])
    expect(await client.count('.cmdlist')).toBe(1)

    // Getippt mit echten Tasten, Enter unmittelbar nach dem letzten Buchstaben
    await client.keys([...'abgleich im einzelnen', KEY.enter])

    await client.waitForText('.dialog h3', 'Protokoll')
    expect(await client.count('.cmdlist')).toBe(0)
  })
})
