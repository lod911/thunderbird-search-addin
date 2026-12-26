// Aussehen: dunkles Design und schmales Fenster. Nichts darf abgeschnitten oder unlesbar sein.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addAll } from './data'
import { KEY, SearchClient, sleep } from './search-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: SearchClient

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new SearchClient(thunderbird)
  await addAll(client)
  await client.showFolder('Archiv')
  await client.keys(['f'], [KEY.control, KEY.shift])
  await client.waitForSearchTab()
  await client.waitForText(
    '.status .counts',
    '5 Mails · 4 Anhänge · 1 Termine · 1 Aufgaben · 1 Kontakte',
  )
  await client.waitForReady()
})

afterAll(async () => {
  await thunderbird?.stop()
})

/** Elemente, deren Text breiter ist als ihr Platz, ohne dass sie ihn sichtbar kürzen dürfen */
const clipped = () =>
  client.page<string[]>(`
    const out = [];
    for (const el of content.document.querySelectorAll('.tools > *, .bar > *, .status > *, .preview .acts button, .thead .hc button')) {
      if (el.scrollWidth > el.clientWidth + 1 && !el.classList.contains('cut') && !el.classList.contains('progress'))
        out.push(el.className + ': ' + el.textContent.slice(0, 40));
    }
    const page = content.document.documentElement;
    if (page.scrollWidth > page.clientWidth) out.push('Seite breiter als das Fenster');
    return out;`)

describe('Aussehen', () => {
  it('schmales Fenster: Spalten weichen in die Detailzeile, nichts wird abgeschnitten', async () => {
    await client.chrome('mainWindow().resizeTo(1100, 720);')
    await sleep(500)
    await client.search('albanien')
    await client.click('.row.entry', 'Mira Keller')
    await client.waitForText('.preview .body', 'Fähre')
    await client.screenshot('40-schmal.png')
    expect(await clipped()).toEqual([])
    // Konto und Ordner stehen noch da, nur eben in der zweiten Zeile
    expect((await client.texts('.row.entry .more')).join(' ')).toContain('Lokale Ordner › Projekte')
  })

  it('breites Fenster: alle Spalten haben Platz', async () => {
    await client.chrome('mainWindow().resizeTo(1700, 900);')
    await sleep(500)
    await client.waitForText('.thead', 'Ordner')
    expect((await client.texts('.thead')).join('')).toContain('Konto')
    expect(await clipped()).toEqual([])
    await client.screenshot('41-breit.png')
  })

  it('dunkles Design: folgt Thunderbird', async () => {
    await client.chrome(`Services.prefs.setIntPref('ui.systemUsesDarkTheme', 1);`)
    await sleep(600)
    const colors = await client.page<{ back: string; text: string }>(`
      const style = content.getComputedStyle(content.document.body);
      return { back: style.backgroundColor, text: style.color };`)
    const light = (color: string) =>
      (color.match(/\d+/g) ?? []).slice(0, 3).reduce((sum, part) => sum + Number(part), 0)
    expect(light(colors.back)).toBeLessThan(200)
    expect(light(colors.text)).toBeGreaterThan(500)
    await client.screenshot('42-dunkel.png')
    await client.chrome(`Services.prefs.clearUserPref('ui.systemUsesDarkTheme');`)
  })
})
