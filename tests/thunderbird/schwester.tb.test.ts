// Ein Schwester-Add-in öffnet Linus-Suche, wie es aus seinem Befehlsmenü (Strg+Umschalt+P)
// geschähe: «Direkt suchen …», «Suche …» und «Neuer Such-Tab».
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addAll } from './data'
import { SearchClient, sleep } from './search-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: SearchClient

const SISTER = path.join(import.meta.dirname, 'schwester')

const callFromSister = () =>
  client.chrome<boolean>(`
    const button = mainWindow().document.querySelector('#unifiedToolbarContent button[extension="calendar-addin@lod911"]');
    button?.click();
    return Boolean(button);`)

beforeAll(async () => {
  thunderbird = await startThunderbird({ extraAddons: [SISTER] })
  client = new SearchClient(thunderbird)
  await addAll(client)
})

afterAll(async () => {
  await thunderbird?.stop()
})

describe('Aufruf aus einem Schwester-Add-in', () => {
  it('«Direkt suchen …» öffnet das Schnellfeld', async () => {
    await client.waitFor('Knopf des Schwester-Add-ins', callFromSister)
    await client.waitFor('Schnellfeld', () => client.isQuickOpen())
    await client.inQuick(async () => {
      await client.waitFor('Eingabe', async () => (await client.count('input')) > 0)
      await client.page(`
        content.document.querySelector('input').dispatchEvent(
          new content.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`)
    })
    await client.waitFor('Schnellfeld zu', async () => !(await client.isQuickOpen()))
  })

  it('«Suche …» öffnet den Such-Tab, hier gleich mit einem Suchwort', async () => {
    await callFromSister()
    await client.waitForSearchTab()
    await client.waitFor('Suchwort', async () => (await client.value('input.q')) === 'tirana')
    await client.waitForTitles(['Abflug Tirana', 'Offerte-Albanien.pdf'])
  })

  it('«Neuer Such-Tab» öffnet einen zweiten, leeren Such-Tab', async () => {
    expect(await callFromSister()).toBe(true)
    await client.waitFor('zweiter Such-Tab', async () => (await client.tabCount()) === 2)
    await client.waitForSearchTab()
    expect(await client.value('input.q')).toBe('')
  })

  it('ein unbekannter Aufruf bewirkt nichts', async () => {
    await callFromSister()
    await sleep(800)
    expect(await client.tabCount()).toBe(2)
    expect(await client.isQuickOpen()).toBe(false)
  })
})
