// Linus-Suche im echten Thunderbird: die Knöpfe in der oberen Leiste, das Ausblenden von
// Thunderbirds eigener Suche, die Taste für «Direkt Suche» und was ein Treffer dort tut.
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
})

afterAll(async () => {
  await thunderbird?.stop()
})

const closeSearchTabs = () =>
  client.chrome(`for (const tab of tabmail().tabInfo.filter(isSearchTab)) tabmail().closeTab(tab);`)

const openSettings = async () => {
  await client.showFolder('Archiv')
  await client.clickToolbarButton('search')
  await client.waitForSearchTab()
  await client.click('.searchbar button[title="Einstellungen"]')
  await client.waitForText('.setd h2', 'Einstellungen')
}

const toggle = async (label: string, section = 'Bedienung') => {
  await client.click('.setd [role="tab"]', section)
  await client.waitForText('.setd label', label)
  await client.click('.setd label', label)
  await sleep(300)
}

const QUICK_ITEM = 'ext-direkt-suche.search-addin@lod911'
const SEARCH_ITEM = 'ext-suche.search-addin@lod911'

describe('Linus-Suche in Thunderbirds oberer Leiste', () => {
  it('zeigt «Direkt Suche» und «Suche» als Elemente der Leiste, kein Suchfeld', async () => {
    await client.waitFor('Leiste', async () => (await client.toolbarParts()).length === 2)
    await client.screenshot('50-leiste.png')
    expect(await client.toolbarParts()).toEqual(['quick', 'search'])
    expect(await client.toolbarLabels()).toEqual(['Direkt Suche', 'Suche'])
    expect(await client.isVisible('#linus-suche-bar')).toBe(false)
    // Ohne Bildschirm zeichnet Thunderbird die Leiste weiss auf weiss, auch den eigenen
    // Menüknopf. Darum zählt hier: dieselbe Schriftfarbe und Grösse wie Thunderbirds Knöpfe.
    const look = await client.chrome<{ own: string[]; theirs: string; heights: number[] }>(`
      const doc = mainWindow().document;
      const style = (element) => mainWindow().getComputedStyle(element);
      const buttons = [...doc.querySelectorAll('#unifiedToolbarContent button[data-linus-suche]')];
      return {
        own: buttons.map((button) => style(button).color),
        theirs: style(doc.querySelector('#unifiedToolbar .button-appmenu, #button-appmenu')).color,
        heights: buttons.map((button) => Math.round(button.getBoundingClientRect().height)),
      };`)
    expect(look.own).toEqual([look.theirs, look.theirs])
    expect(Math.min(...look.heights)).toBeGreaterThan(20)
  })

  it('der Knopf «Suche» öffnet die grosse Suche als Tab, dort, wo man steht', async () => {
    await client.showFolder('Projekte')
    expect(await client.clickToolbarButton('search')).toBe(true)
    await client.waitForSearchTab()
    await client.waitFor('Suchraum', async () =>
      (await client.value('input.q')).includes('ordner:Projekte'),
    )
    await closeSearchTabs()
  })

  it('der Knopf «Direkt Suche» öffnet das kleine Fenster', async () => {
    await client.showFolder('Archiv')
    await client.clickToolbarButton('quick')
    await client.waitFor('Direkt Suche', () => client.isQuickOpen())
    await client.closeQuick()
    await client.waitFor('zu', async () => !(await client.isQuickOpen()))
  })

  it('beide stehen unter «Anpassen …» in jedem Bereich zur Wahl', async () => {
    for (const space of ['mail', 'calendar', 'tasks', 'addressbook']) {
      const choices = await client.toolbarChoices(space)
      expect(choices).toContain(QUICK_ITEM)
      expect(choices).toContain(SEARCH_ITEM)
    }
    const shown = await client.customizeLabels()
    expect(shown.placed.sort()).toEqual(['Direkt Suche', 'Suche'])
    expect(shown.hasButtons).toBe(true)
  })

  it('lassen sich je Bereich einzeln entfernen und umstellen', async () => {
    await client.showFolder('Archiv')
    await client.setToolbarItems('mail', ['spacer', SEARCH_ITEM, 'search-bar', 'spacer'])
    await client.waitFor('nur Suche', async () => (await client.toolbarParts()).length === 1)
    expect(await client.toolbarParts()).toEqual(['search'])

    await client.setToolbarItems('mail', [SEARCH_ITEM, 'spacer', 'search-bar', QUICK_ITEM])
    await client.waitFor('umgestellt', async () => (await client.toolbarParts()).length === 2)
    expect(await client.toolbarParts()).toEqual(['search', 'quick'])
    expect(await client.clickToolbarButton('quick')).toBe(true)
    await client.waitFor('Direkt Suche', () => client.isQuickOpen())
    await client.closeQuick()
    await client.waitFor('zu', async () => !(await client.isQuickOpen()))

    await client.setToolbarItems('mail', null)
    await client.waitFor('wie zu Beginn', async () => (await client.toolbarParts()).length === 2)
    expect(await client.toolbarParts()).toEqual(['quick', 'search'])
  })
})

describe('Thunderbirds eigene Suche ausblenden', () => {
  it('der Schnellfilter über der Nachrichtenliste verschwindet samt seinem Knopf', async () => {
    await client.showFolder('Archiv')
    expect(await client.isVisible('#threadPaneQuickFilterButton', 'pane')).toBe(true)
    await openSettings()
    await toggle('Thunderbirds Schnellfilter über der Nachrichtenliste ausblenden')
    await client.showFolder('Archiv')
    await client.waitFor(
      'Knopf weg',
      async () => !(await client.isVisible('#threadPaneQuickFilterButton', 'pane')),
    )
    expect(await client.isVisible('#quick-filter-bar', 'pane')).toBe(false)
    await openSettings()
    await toggle('Thunderbirds Schnellfilter über der Nachrichtenliste ausblenden')
    await client.showFolder('Archiv')
    await client.waitFor('Knopf da', () => client.isVisible('#threadPaneQuickFilterButton', 'pane'))
  })

  it('die Menüeinträge «Nachrichten suchen …» und «Adressen suchen …» verschwinden', async () => {
    expect(await client.isVisible('#searchMailCmd')).toBe(true)
    await openSettings()
    await toggle('Thunderbirds Menüeinträge')
    await client.waitFor('Menü weg', async () => !(await client.isVisible('#searchMailCmd')))
    expect(await client.isVisible('#searchAddressesCmd')).toBe(false)
    await toggle('Thunderbirds Menüeinträge')
    await client.waitFor('Menü da', () => client.isVisible('#searchMailCmd'))
  })
})

describe('Strg+Umschalt+Leertaste', () => {
  it('öffnet «Direkt Suche» auch, wenn eine Mail gewählt ist, und lässt die Auswahl stehen', async () => {
    const subject = await client.selectFirstMail('Archiv')
    await client.keys([' '], [KEY.control, KEY.shift])
    await client.waitFor('Direkt Suche', () => client.isQuickOpen())
    expect(await client.selectedMail()).toBe(`Archiv: ${subject}`)
  })

  it('nennt den Bereich, in dem gesucht wird: bei den Mails «in Mail»', async () => {
    expect(await client.quickTitle()).toBe('Direkt Suche in Mail')
    await client.inQuick(async () => {
      await client.waitFor('Eingabe', async () => (await client.count('input')) > 0)
      expect((await client.texts('.scope')).join('')).toContain('in Mail')
      // Der Termin «Pass verlängern» nennt Albanien auch; hier zählen nur Mails und Anhänge
      await client.fill('input', 'albanien')
      await client.waitForText('.found .all', 'Alle 4 Treffer')
    })
  })

  it('der Bereich lässt sich wegnehmen: dann sucht es überall', async () => {
    await client.inQuick(async () => {
      await client.click('.scope button')
      await client.waitForText('.found .all', 'Alle 5 Treffer')
    })
    expect(await client.quickTitle()).toBe('Direkt Suche überall')
    await client.closeQuick()
    await client.waitFor('zu', async () => !(await client.isQuickOpen()))
  })

  it('im Adressbuch heisst es «in Adressbuch» und findet Kontakte', async () => {
    await client.chrome(`mainWindow().toAddressBook();`)
    await client.waitFor(
      'Adressbuch',
      async () => (await client.currentTab()).mode === 'addressBookTab',
    )
    await client.keys([' '], [KEY.control, KEY.shift])
    await client.waitFor('Direkt Suche', () => client.isQuickOpen())
    expect(await client.quickTitle()).toBe('Direkt Suche in Adressbuch')
    await client.closeQuick()
    await client.waitFor('zu', async () => !(await client.isQuickOpen()))
    await client.chrome(`tabmail().closeTab(tabmail().currentTabInfo);`)
  })
})

describe('Treffer von «Direkt Suche»', () => {
  it('Enter wählt die Mail in ihrem Ordner und öffnet sie nicht', async () => {
    await client.showFolder('Projekte')
    const tabsBefore = await client.chrome<number>(`return tabmail().tabInfo.length;`)
    await client.clickToolbarButton('quick')
    await client.waitFor('Direkt Suche', () => client.isQuickOpen())
    await client.inQuick(async () => {
      await client.waitFor('Eingabe', async () => (await client.count('input')) > 0)
      await client.fill('input', 'rechnung 2025')
      await client.waitForText('.found .it.on', 'Rechnung 2025-118')
      await client.page(`
        const input = content.document.querySelector('input');
        input.dispatchEvent(new content.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));`)
    })
    await client.waitFor('zu', async () => !(await client.isQuickOpen()))
    const shown = await client.waitFor('Mail gewählt', () => client.selectedMail())
    expect(shown).toBe('Archiv: Rechnung 2025-118')
    expect((await client.currentTab()).mode).toBe('mail3PaneTab')
    expect(await client.chrome<number>(`return tabmail().tabInfo.length;`)).toBe(tabsBefore)
  })
})
