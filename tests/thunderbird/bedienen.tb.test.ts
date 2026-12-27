// Linus-Suche im echten Thunderbird: Wege zur Suche, Aktionen an Treffern, Einstellungen.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addAll } from './data'
import { KEY, SearchClient, sleep } from './search-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: SearchClient
let calendarId: string

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new SearchClient(thunderbird)
  calendarId = await addAll(client)
})

afterAll(async () => {
  await thunderbird?.stop()
})

describe('Wege zur Suche', () => {
  it('Strg+Umschalt+F sucht von überall', async () => {
    await client.showFolder('Archiv')
    await client.keys(['f'], [KEY.control, KEY.shift])
    await client.waitForSearchTab()
    await client.waitForReady()
    expect(await client.value('input.q')).toBe('')
    await client.waitForText('.status .counts', '5 Mails · 4 Anhänge')
    // Der Cursor steht im Suchfeld: Was der User jetzt tippt, sucht
    await client.keys(['a', 'b'])
    expect(await client.value('input.q')).toBe('ab')
  })

  it('Strg+Umschalt+F lässt im offenen Such-Tab die Eingabe stehen, mit dem Cursor am Ende', async () => {
    await client.search('ab')
    for (const [leave, expected] of [
      [() => client.showFolder('Archiv'), 'abc'],
      [() => client.chrome(`tabmail().openTab('calendar'); mainWindow().focus();`), 'abcc'],
    ] as const) {
      await leave()
      await sleep(600)
      await client.keys(['f'], [KEY.control, KEY.shift])
      await client.waitForSearchTab()
      await sleep(300)
      await client.keys(['c'])
      expect(await client.value('input.q')).toBe(expected)
    }
    // Auch wenn im Such-Tab zuletzt etwas anderes den Fokus hatte, etwa die Tabelle
    await client.focusPage('.status')
    await client.showFolder('Archiv')
    await client.keys(['f'], [KEY.control, KEY.shift])
    await client.waitForSearchTab()
    await sleep(300)
    await client.keys(['e'])
    expect(await client.value('input.q')).toBe('abcce')
    expect(await client.tabCount()).toBe(1)
  })

  it('Strg+F über einem Ordner ersetzt die Eingabe durch den Ordner (Vorgabe)', async () => {
    await client.search('albanien')
    await client.showFolder('Archiv')
    await client.keys(['f'], [KEY.control])
    await client.waitForSearchTab()
    await client.waitFor('Ordner als Suchraum', async () => {
      const value = await client.value('input.q')
      return value.includes('ordner:Archiv') && !value.includes('albanien')
    })
  })

  it('Strg+F im Kalender sucht Termine, in den Aufgaben Aufgaben, im Adressbuch Kontakte', async () => {
    for (const [mode, open, scope] of [
      ['calendar', `tabmail().openTab('calendar')`, 'art:termin '],
      ['tasks', `tabmail().openTab('tasks')`, 'art:aufgabe '],
      ['addressBookTab', `mainWindow().toAddressBook()`, 'art:kontakt '],
    ] as const) {
      await client.chrome(`${open}; mainWindow().focus();`)
      await client.waitFor(`Tab ${mode}`, async () => (await client.currentTab()).mode === mode)
      await sleep(600)
      await client.keys(['f'], [KEY.control])
      await client.waitForSearchTab()
      await client.waitFor(
        `Suchraum ${scope}`,
        async () => (await client.value('input.q')) === scope,
      )
    }
    // Es bleibt bei einem Such-Tab: Er wird wiederverwendet
    expect(await client.tabCount()).toBe(1)
  })

  it('der Knopf «Suchen» öffnet das Schnellfeld mit den besten Treffern', async () => {
    expect(await client.clickToolbarButton()).toBe(true)
    await client.waitFor('Schnellfeld', () => client.isQuickOpen())
    await client.inQuick(async () => {
      await client.waitFor('Eingabe', async () => (await client.count('input')) > 0)
      await client.fill('input', 'mietwagen')
      await client.waitForText('.found .it', 'Offerte-Albanien.pdf')
      await client.fill('input', 'albanien')
      await client.waitForText('.found .all', 'Alle 5 Treffer')
      await client.screenshotQuick('10-schnellfeld.png')
    })
  })

  it('«Alle Treffer» zeigt die Suche im Such-Tab und schliesst das Schnellfeld', async () => {
    await client.inQuick(() => client.click('.found .all'))
    await client.waitFor('Schnellfeld zu', async () => !(await client.isQuickOpen()))
    await client.waitForSearchTab()
    await client.waitFor(
      'Suche übernommen',
      async () => (await client.value('input.q')) === 'albanien',
    )
    expect(await client.tabCount()).toBe(1)
  })

  it('Umschalt+Enter im Schnellfeld öffnet den besten Treffer', async () => {
    await client.clickToolbarButton()
    await client.waitFor('Schnellfeld', () => client.isQuickOpen())
    await client.inQuick(async () => {
      await client.waitFor('Eingabe', async () => (await client.count('input')) > 0)
      await client.fill('input', 'rechnung 2025')
      await client.waitForText('.found .it.on', 'Rechnung 2025-118')
      await client.page(`
        const input = content.document.querySelector('input');
        input.dispatchEvent(new content.KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }));`)
    })
    await client.waitFor(
      'Mail-Tab',
      async () => (await client.currentTab()).mode === 'mailMessageTab',
    )
    await client.waitFor('Schnellfeld zu', async () => !(await client.isQuickOpen()))
    expect((await client.currentTab()).title).toContain('Rechnung 2025-118')
    await client.chrome('tabmail().closeTab(tabmail().currentTabInfo);')
  })
})

describe('Aktionen an Treffern', () => {
  const pick = async (query: string, title: string) => {
    await client.chrome(`
      const tab = tabmail().tabInfo.find(isSearchTab);
      tabmail().switchToTab(tab);`)
    await client.waitForSearchTab()
    await client.search(query)
    await client.click('.row.entry', title)
    await client.waitForText('.preview h2', title)
  }

  it('Doppelklick öffnet die Mail in einem Tab', async () => {
    await pick('protokoll art:mail', 'Protokoll Vorstand')
    await client.mouse('.row.entry', 'dblclick', 'Protokoll Vorstand')
    await client.waitFor(
      'Mail-Tab',
      async () => (await client.currentTab()).mode === 'mailMessageTab',
    )
    expect((await client.currentTab()).title).toContain('Protokoll Vorstand')
    await client.chrome('tabmail().closeTab(tabmail().currentTabInfo);')
  })

  it('«Antworten» und «Weiterleiten» öffnen das Fenster zum Schreiben', async () => {
    await pick('betreff:offerte von:mira art:mail', 'Offerte Albanien-Reise')
    await client.click('.preview .acts button', 'Antworten')
    await client.waitForCompose('mira.keller@reisewerk.example')
    expect(await client.waitForCompose('Offerte Albanien-Reise')).toContain('Re: Offerte')
    await client.closeComposeWindows()

    await client.click('.preview .acts button', 'Weiterleiten')
    expect(await client.waitForCompose('Offerte Albanien-Reise')).toContain('Fwd: Offerte')
    await client.closeComposeWindows()
  })

  it('«Im Ordner» zeigt die Mail in ihrem Ordner', async () => {
    await pick('rechnung art:mail', 'Rechnung 2025-118')
    await client.click('.preview .acts button', 'Im Ordner')
    await client.waitFor(
      'Mail-Tab',
      async () => (await client.currentTab()).mode === 'mail3PaneTab',
    )
    const shown = await client.waitFor('Mail gewählt', () =>
      client.chrome<string | null>(`
        const pane = tabmail().currentAbout3Pane;
        const header = pane.gDBView?.hdrForFirstSelectedMessage;
        return header ? pane.gFolder.name + ': ' + header.mime2DecodedSubject : null;`),
    )
    expect(shown).toBe('Archiv: Rechnung 2025-118')
  })

  it('eine Aufgabe lässt sich abhaken und wieder öffnen', async () => {
    await pick('art:aufgabe', 'Pass verlängern')
    await client.click('.preview .acts button', 'Abhaken')
    await client.waitForText('.toast', '«Pass verlängern» abgehakt.')
    await client.waitFor('in Thunderbird erledigt', async () =>
      (await client.calendarItems(calendarId)).some((item) => item.isDone),
    )
    await client.waitForText('.row.entry', 'erledigt')
    await client.screenshot('11-abgehakt.png')
    await client.click('.toast button', 'Rückgängig')
    await client.waitFor('in Thunderbird wieder offen', async () =>
      (await client.calendarItems(calendarId)).every((item) => !item.isDone),
    )
    await client.waitForText('.row.entry', 'offen')
  })

  it('ein Termin lässt sich löschen und zurückholen', async () => {
    await pick('art:termin', 'Abflug Tirana')
    await client.click('.preview .acts button', 'Löschen')
    await client.waitForText('.toast', 'gelöscht')
    await client.waitFor('in Thunderbird gelöscht', async () =>
      (await client.calendarItems(calendarId)).every((item) => item.title !== 'Abflug Tirana'),
    )
    await client.waitForTitles([])
    await client.click('.toast button', 'Rückgängig')
    await client.waitFor('in Thunderbird zurück', async () =>
      (await client.calendarItems(calendarId)).some((item) => item.title === 'Abflug Tirana'),
    )
    await client.waitForTitles(['Abflug Tirana'])
  })

  it('«Im Kalender» springt zum Tag des Termins', async () => {
    await pick('art:termin', 'Abflug Tirana')
    await client.click('.preview .acts button', 'Im Kalender')
    await client.waitFor(
      'Kalender-Tab',
      async () => (await client.currentTab()).mode === 'calendar',
    )
  })

  it('einem Kontakt lässt sich schreiben', async () => {
    await pick('art:kontakt', 'Mira Keller')
    await client.screenshot('12-kontakt.png')
    await client.click('.preview .acts button', 'Mail schreiben')
    await client.waitForCompose('mira.keller@reisewerk.example')
    await client.closeComposeWindows()
  })
})

describe('Einstellungen', () => {
  const openSettings = async () => {
    await client.chrome(`tabmail().switchToTab(tabmail().tabInfo.find(isSearchTab));`)
    await client.waitForSearchTab()
    await client.click('.searchbar button[title="Einstellungen"]')
    await client.waitForText('.setd h2', 'Einstellungen')
  }

  it('blendet Thunderbirds Suchfeld auf Wunsch aus', async () => {
    expect(await client.isSearchBarVisible()).toBe(true)
    await openSettings()
    await client.screenshot('13-einstellungen.png')
    await client.click('.setd label', 'Suchfeld in der oberen Leiste ausblenden')
    await client.waitFor('Suchfeld weg', async () => !(await client.isSearchBarVisible()))
    await client.click('.setd label', 'Suchfeld in der oberen Leiste ausblenden')
    await client.waitFor('Suchfeld da', () => client.isSearchBarVisible())
  })

  it('ohne «Strg+F öffnet Linus-Suche» gehört die Taste wieder Thunderbird', async () => {
    await client.click('.setd label', 'Strg+F öffnet Linus-Suche')
    await sleep(400)
    await client.chrome(
      `for (const tab of tabmail().tabInfo.filter(isSearchTab)) tabmail().closeTab(tab);`,
    )
    await client.showFolder('Archiv')
    await client.keys(['f'], [KEY.control])
    await sleep(800)
    expect(await client.tabCount()).toBe(0)
    // Strg+Umschalt+F gehört dann ebenfalls Thunderbird; die Suche öffnet der Knopf
    await client.clickToolbarButton()
    await client.waitFor('Schnellfeld', () => client.isQuickOpen())
    await client.inQuick(async () => {
      await client.waitFor('Eingabe', async () => (await client.count('input')) > 0)
      await client.fill('input', 'albanien')
      await client.click('.found .all')
    })
    await client.waitForSearchTab()
    await client.click('.searchbar button[title="Einstellungen"]')
    await client.waitForText('.setd h2', 'Einstellungen')
    await client.click('.setd label', 'Strg+F öffnet Linus-Suche')
    await sleep(400)
  })

  it('ein ausgenommenes Konto wird nicht durchsucht', async () => {
    await client.click('.setd [role="tab"]', 'Verzeichnis')
    await client.waitForText('.setd label', 'Konto einlesen: Lokale Ordner')
    await client.click('.setd label', 'Konto einlesen: Lokale Ordner')
    await client.waitForText('.status .counts', '0 Mails · 0 Anhänge · 1 Termine')
    await client.click('.setd label', 'Konto einlesen: Lokale Ordner')
    await client.waitForText('.status .counts', '5 Mails · 4 Anhänge · 1 Termine', 60_000)
  })

  it('ohne «Inhalt von Anhängen» sind Anhänge nur über den Namen zu finden', async () => {
    await client.click('.setd label', 'Inhalt von Anhängen')
    await client.click('.setd [role="tab"]', 'Abgleich')
    await client.waitForText('.setd button', 'Neu aufbauen')
    await client.click('.setd button', 'Neu aufbauen')
    await client.click('.setd button', 'Wirklich neu aufbauen')
    await client.waitForText('.status .counts', '5 Mails · 4 Anhänge', 60_000)
    await client.waitForReady()
    await client.click('.setd button[aria-label="Schliessen"]')
    expect(await client.search('mietwagen')).toEqual([])
    expect(await client.search('offerte-albanien')).toContain('Offerte-Albanien.pdf')
    await client.click('.searchbar button[title="Einstellungen"]')
    await client.waitForText('.setd h2', 'Einstellungen')
    await client.click('.setd [role="tab"]', 'Verzeichnis')
    await client.waitForText('.setd label', 'Inhalt von Anhängen')
    await client.click('.setd label', 'Inhalt von Anhängen')
    await client.click('.setd button[aria-label="Schliessen"]')
    await client.search('mietwagen')
    await client.waitForTitles(['Offerte-Albanien.pdf'], 60_000)
  })
})
