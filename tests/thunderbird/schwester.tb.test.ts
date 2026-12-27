// Ein Schwester-Add-in öffnet Linus-Suche, wie es aus seinem Befehlsmenü (Strg+Umschalt+P)
// geschähe: «Direkt Suche …», «Suche …» und «Neuer Such-Tab».
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addAll } from './data'
import { KEY, SearchClient, sleep } from './search-client'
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
  it('«Direkt Suche …» öffnet das Schnellfeld', async () => {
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

/** Der Titel des Knopfs der Attrappe: die letzte Antwort von Linus-Suche oder das zuletzt Empfangene */
const sisterTitle = () =>
  client.chrome<string>(`
    const button = mainWindow().document.querySelector('#unifiedToolbarContent button[extension="calendar-addin@lod911"]');
    return button?.title || button?.getAttribute('label') || '';`)

/** Schickt den nächsten Aufruf der Attrappe und wartet auf die Antwort mit dieser Nummer */
const answerOf = async (number: number): Promise<string> => {
  await callFromSister()
  const title = await client.waitFor(`Antwort ${number}`, async () => {
    const now = await sisterTitle()
    return now.startsWith(`Antwort ${number}:`) ? now : null
  })
  return title.replace(/^Antwort \d+: /, '')
}

describe('Befehls-Gespräch: Linus-Suche antwortet', () => {
  it('nennt ihre Befehle, damit sie im Befehlsmenü der anderen stehen', async () => {
    const reply = JSON.parse(await answerOf(5)) as { name: string; commands: { id: string }[] }
    expect(reply.name).toBe('Linus-Suche')
    expect(reply.commands.map((command) => command.id)).toEqual([
      'search',
      'quick',
      'new-tab',
      'settings',
    ])
  })

  it('führt einen Befehl aus und sagt, ob es ihn gibt', async () => {
    expect(JSON.parse(await answerOf(6))).toEqual({ ok: true })
    await client.waitFor('dritter Such-Tab', async () => (await client.tabCount()) === 3)
    expect(JSON.parse(await answerOf(7))).toEqual({ ok: false })
    expect(await client.tabCount()).toBe(3)
  })
})

describe('Einstellungs-Gespräch: Linus-Suche antwortet', () => {
  it('beschreibt ihre Einstellungen in Abschnitten', async () => {
    const reply = JSON.parse(await answerOf(8)) as { name: string; sections: { title: string }[] }
    expect(reply.name).toBe('Linus-Suche')
    expect(reply.sections.map((section) => section.title)).toEqual([
      'Bedienung',
      'Aussehen',
      'Verzeichnis',
    ])
  })

  it('eine Änderung von aussen wirkt sofort, ein falscher Wert nicht', async () => {
    expect(await client.isSearchBarVisible()).toBe(true)
    expect(JSON.parse(await answerOf(9))).toMatchObject({ changed: true })
    await client.waitFor('Suchfeld weg', async () => !(await client.isSearchBarVisible()))
    expect(JSON.parse(await answerOf(10))).toMatchObject({ changed: false })
    expect(await client.isSearchBarVisible()).toBe(false)
    expect(JSON.parse(await answerOf(11))).toMatchObject({ changed: true })
    await client.waitFor('Suchfeld da', () => client.isSearchBarVisible())
  })
})

describe('Linus-Suche fragt: Einstellungen und Befehle der anderen im Such-Tab', () => {
  it('die Einstellungen des anderen Add-ins stehen als eigene Gruppe in der Seitenleiste und lassen sich ändern', async () => {
    await client.waitForSearchTab()
    await client.click('.searchbar button[title="Einstellungen"]')
    await client.waitForText('.setd .tabs', 'Linus-Kalender')
    expect(await client.texts('.setd .tabs button.grp')).toEqual(['Linus-Suche', 'Linus-Kalender'])
    await client.click('.setd [role="tab"]', 'Ansicht')
    await client.waitForText('.setd label', 'Wochennummern zeigen')
    await client.screenshot('60-einstellungen-geschwister.png')
    await client.click('.setd label', 'Wochennummern zeigen')
    await client.waitFor('angekommen', async () =>
      (await sisterTitle()).includes('"key":"weekNumbers","value":true'),
    )
    // Der Stand kommt vom anderen Add-in zurück: Nach dem Wiederöffnen steht der Haken noch
    await client.click('.setd button[aria-label="Schliessen"]')
    await client.click('.searchbar button[title="Einstellungen"]')
    await client.waitForText('.setd .tabs', 'Linus-Kalender')
    await client.click('.setd [role="tab"]', 'Ansicht')
    await client.waitFor('Haken steht', () =>
      client.page<boolean>(
        `return [...content.document.querySelectorAll('.setd label')].some((label) => label.textContent.includes('Wochennummern') && label.querySelector('input').checked)`,
      ),
    )
    await client.click('.setd button[aria-label="Schliessen"]')
  })

  it('das Befehlsmenü zeigt die Befehle aller Add-ins und führt den gewählten dort aus', async () => {
    await client.click('.searchbar button.cmd')
    await client.waitForText('.dialog.commands .it', 'Neuer Termin')
    const lines = await client.texts('.dialog.commands .it')
    // Ohne Suchwort in Gruppen: erst Linus-Suche, dann die anderen Add-ins
    expect(await client.texts('.dialog.commands .cmdlist .grp')).toEqual([
      'Linus-Suche',
      'Linus-Kalender',
    ])
    expect(
      lines.some((line) => line.includes('Direkt Suche') && line.includes('Linus-Suche')),
    ).toBe(true)
    expect(
      lines.some((line) => line.includes('Neuer Termin') && line.includes('Linus-Kalender')),
    ).toBe(true)
    await client.screenshot('61-befehle.png')
    await client.fill('.dialog.commands input', 'aufgaben')
    await client.waitFor(
      'gefiltert',
      async () => (await client.count('.dialog.commands .it')) === 1,
    )
    await client.click('.dialog.commands .it', 'Linus-Aufgaben öffnen')
    await client.waitFor('ausgeführt', async () =>
      (await sisterTitle()).includes('"type":"runCommand","id":"open-tasks"'),
    )
    expect(await client.count('.dialog.commands')).toBe(0)
  })

  it('Strg+Umschalt+P öffnet das Befehlsmenü im Such-Tab', async () => {
    await client.focusPage('input.q')
    await client.keys(['p'], [KEY.control, KEY.shift])
    await client.waitFor('Befehle', async () => (await client.count('.dialog.commands')) === 1)
    // Was eben ausgeführt wurde, steht jetzt zuoberst
    await client.waitForText('.dialog.commands .cmdlist .grp', 'Zuletzt verwendet')
    expect((await client.texts('.dialog.commands .cmdlist > *')).slice(0, 2)).toEqual([
      'Zuletzt verwendet',
      expect.stringContaining('Linus-Aufgaben öffnen'),
    ])
    await client.screenshot('62-befehle-zuletzt.png')
    await client.page(`
      content.document.querySelector('.dialog.commands input').dispatchEvent(
        new content.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`)
    await client.waitFor('zu', async () => (await client.count('.dialog.commands')) === 0)
  })

  it('ein Termin wird am Ort gezeigt: Linus-Suche bittet das Kalender-Add-in darum', async () => {
    await client.search('abflug')
    await client.waitForTitles(['Abflug Tirana'])
    await client.click('.row.entry', 'Abflug Tirana')
    await client.waitForText('.preview .acts', 'Im Kalender')
    await client.click('.preview .acts button', 'Im Kalender')
    await client.waitFor('gezeigt', async () => (await sisterTitle()).includes('"type":"showItem"'))
    expect(await sisterTitle()).toContain('"target":"calendar"')
  })
})

describe('Befehl «Einstellungen» aus einem anderen Add-in, ohne offenen Such-Tab', () => {
  it('öffnet einen Tab nur mit dem Dialog, keinen Such-Tab', async () => {
    await client.chrome(
      'for (const tab of tabmail().tabInfo.filter(isSearchTab)) tabmail().closeTab(tab);',
    )
    await client.waitFor('Such-Tabs zu', async () => (await client.tabCount()) === 0)

    expect(JSON.parse(await answerOf(12))).toEqual({ ok: true })
    await client.waitFor('Tab «Einstellungen»', async () =>
      (await client.currentTab()).url.endsWith('/search/settings.html'),
    )
    await client.waitForText('.lsd.page .setd h2', 'Einstellungen')
    expect(await client.tabCount()).toBe(0)
    expect(await client.texts('.setd .tabs button.grp')).toEqual(['Linus-Suche', 'Linus-Kalender'])
    await client.click('.setd button[aria-label="Schliessen"]')
    await client.waitFor(
      'Tab zu',
      async () => !(await client.currentTab()).url.endsWith('/search/settings.html'),
    )
  })
})
