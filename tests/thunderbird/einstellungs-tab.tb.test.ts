// Der Schraubenschlüssel in Thunderbirds Add-on-Verwaltung öffnet einen eigenen Tab, der nur den
// Dialog «Einstellungen» zeigt (`options_ui`), nicht mehr den Such-Tab. Der Test nimmt denselben
// Weg wie Thunderbird: `runtime.openOptionsPage()`, hier aus dem Schnellfeld gerufen.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { SearchClient } from './search-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: SearchClient

const isSettingsTab = async () => (await client.currentTab()).url.endsWith('/search/settings.html')

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new SearchClient(thunderbird)
})

afterAll(async () => {
  await thunderbird?.stop()
})

describe('Tab «Einstellungen» über den Schraubenschlüssel', () => {
  it('die Add-on-Verwaltung kennt die Seite als eigenen Tab', async () => {
    const options = await client.chrome<{ url: string; inTab: boolean }>(`
      const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      const addon = await AddonManager.getAddonByID('search-addin@lod911');
      return { url: addon.optionsURL, inTab: addon.optionsType === AddonManager.OPTIONS_TYPE_TAB };`)
    expect(options.url).toMatch(/\/search\/settings\.html$/)
    expect(options.inTab).toBe(true)
  })

  it('öffnet nur den Dialog, mit Linus-Suche zuoberst, und keinen Such-Tab', async () => {
    await client.waitFor('Knopf «Direkt Suche»', () => client.clickToolbarButton('quick'))
    await client.waitFor('Schnellfeld', () => client.isQuickOpen())
    await client.inQuick(() =>
      client.page('await content.wrappedJSObject.messenger.runtime.openOptionsPage(); return true'),
    )
    await client.waitFor('Tab «Einstellungen»', isSettingsTab)
    await client.waitForText('.lsd.page .setd h2', 'Einstellungen')

    expect(await client.tabCount()).toBe(0)
    expect(await client.texts('.setd .tabs button.grp')).toEqual(['Linus-Suche'])
    expect(await client.texts('.setd .setn [role="tab"][aria-selected="true"]')).toEqual([
      'Bedienung',
    ])
    expect(await client.count('.searchbar')).toBe(0)
    await client.screenshot('80-einstellungs-tab.png')
  })

  it('«Abgleich im Einzelnen» geht im selben Tab auf', async () => {
    await client.click('.setd #settings-tab-index-tools')
    await client.waitForText('.setd [data-section="index-tools"]', 'Alles bleibt auf diesem Gerät')
    await client.click('.setd [data-section="index-tools"] button', 'Abgleich im Einzelnen')
    await client.waitForText('.dialog.sync h2', 'Abgleich im Einzelnen')
    await client.click('.dialog.sync button[aria-label="Schliessen"]')
    await client.waitForText('.setd h2', 'Einstellungen')
  })

  it('schliesst den Tab mit «Schliessen»', async () => {
    await client.click('.setd button[aria-label="Schliessen"]')
    await client.waitFor('Tab zu', async () => !(await isSettingsTab()))
  })
})
