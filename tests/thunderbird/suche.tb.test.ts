// Linus-Suche im echten Thunderbird: Einlesen, Suchen, Kriterien, Vorschau, Eingrenzen.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addAll, daysAgo } from './data'
import { KEY, SearchClient, sleep } from './search-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: SearchClient

const OFFERTE = 'Offerte Albanien-Reise'
const ANTWORT = 'AW: Offerte Albanien-Reise'
const PDF = 'Offerte-Albanien.pdf'

beforeAll(async () => {
  thunderbird = await startThunderbird()
  client = new SearchClient(thunderbird)
  await addAll(client)
})

afterAll(async () => {
  await thunderbird?.stop()
})

describe('Suchen', () => {
  it('Strg+F öffnet die Suche im gezeigten Ordner und liest alles ein', async () => {
    await client.showFolder('Projekte')
    await client.keys(['f'], [KEY.control])
    await client.waitForSearchTab()
    expect(await client.value('input.q')).toBe('konto:"Lokale Ordner" ordner:Projekte ')
    await client.waitForText(
      '.status .counts',
      '5 Mails · 4 Anhänge · 1 Termine · 1 Aufgaben · 1 Kontakte',
    )
    await client.waitForReady()
    await client.waitForTitles([OFFERTE, ANTWORT, PDF])
    expect(await client.texts('.chip')).toEqual(['Konto: Lokale Ordner', 'Ordner: Projekte'])
    expect(await client.total()).toBe('3 Treffer')
    // Die Zeile mit der Adresse der Seite ist weg
    expect(
      await client.chrome(
        `return tabmail().currentTabInfo.browser.closest('.contentTabInstance').getAttribute('tabtoolbar')`,
      ),
    ).toBe('false')
    await client.screenshot('01-strg-f-im-ordner.png')
  })

  it('ein zweites Strg+F weitet auf alles aus', async () => {
    await client.waitForText('.tools button', 'Überall suchen (+8)')
    await client.focusPage('input.q')
    await client.keys(['f'], [KEY.control])
    await client.settled()
    expect(await client.value('input.q')).toBe('')
    expect(await client.total()).toBe('11 Einträge')
    expect(await client.texts('.foot')).toEqual(['+ 1 in Spam und Papierkorb'])
  })

  it('findet Wörter im Inhalt von PDF, Word, Excel und Text', async () => {
    for (const [word, file] of [
      ['mietwagen', PDF],
      ['hallenbelegung', 'Protokoll.docx'],
      ['trikotsatz', 'Budget.xlsx'],
      ['zählerstand', 'notiz.txt'],
    ] as const) {
      expect(await client.search(word)).toEqual([file])
      expect((await client.texts('.row.entry .more')).join('')).toContain('Fund in: Inhalt')
    }
  })

  it('sagt zu jedem Treffer, wo er gefunden wurde, und lässt Spam und Papierkorb weg', async () => {
    expect(await client.search('albanien')).toEqual([
      ANTWORT,
      OFFERTE,
      PDF,
      'Pass verlängern',
      'Protokoll Vorstand',
    ])
    const more = await client.texts('.row.entry .more')
    expect(more[0]).toContain('Fund in: Betreff')
    expect(more[1]).toContain(`Fund in: Betreff, Anhang ${PDF}`)
    expect(more[2]).toContain('Fund in: Dateiname')
    expect(more[3]).toContain('Fund in: Beschreibung · Vor der Reise nach Albanien')
    expect(more[4]).toContain('Fund in: Text')
    await client.screenshot('02-treffer.png')
    // Umlaute und Akzente zählen nicht: «durres» findet «Durrës»
    expect(await client.search('durres')).toEqual([OFFERTE])

    await client.search('albanien')
    await client.click('.foot button', 'in Spam und Papierkorb')
    await client.settled()
    expect(await client.value('input.q')).toContain('spam:ja')
    expect(await client.titles()).toContain('Gewinnspiel Albanien')
  })

  it.each([
    ['von:mira', [OFFERTE, PDF]],
    ['an:mira', [ANTWORT, 'Abflug Tirana', 'Mira Keller']],
    ['an:mira.keller@reisewerk.example art:mail', [ANTWORT]],
    ['anhang:ja art:mail', [OFFERTE, 'Protokoll Vorstand', 'Rechnung 2025-118']],
    ['art:termin', ['Abflug Tirana']],
    ['art:aufgabe', ['Pass verlängern']],
    ['art:kontakt', ['Mira Keller']],
    ['art:termin,aufgabe', ['Abflug Tirana', 'Pass verlängern']],
    ['typ:pdf', [OFFERTE, PDF]],
    ['typ:xlsx art:anhang', ['Budget.xlsx']],
    ['datum:2025', ['Rechnung 2025-118', 'notiz.txt']],
    ['datum:14.3.2025 art:mail', ['Rechnung 2025-118']],
    ['datum:märz 2025 art:mail', ['Rechnung 2025-118']],
    ['vor:2026 art:mail', ['Rechnung 2025-118']],
    ['seit:letzte woche art:mail', [OFFERTE, ANTWORT]],
    ['ort:zürich', ['Abflug Tirana']],
    ['firma:reisewerk art:mail', [OFFERTE, ANTWORT]],
    ['konversation:"offerte albanien-reise"', [OFFERTE, ANTWORT]],
    ['ordner:archiv art:mail', ['Protokoll Vorstand', 'Rechnung 2025-118']],
    ['status:offen', ['Pass verlängern']],
    ['kennzeichen:ungelesen betreff:rechnung', ['Rechnung 2025-118']],
    ['betreff:offerte franken', [OFFERTE, PDF]],
    ['"das passt so"', [ANTWORT]],
    ['verschlüsselt:ja', []],
  ])('Kriterium «%s»', async (query, expected) => {
    await client.search(query)
    await client.waitForTitles(expected, 5000)
  })

  it('meldet einen ungültigen Wert, statt nichts zu finden', async () => {
    await client.search('datum:99.99.')
    expect(await client.count('.chip.bad')).toBe(1)
    expect(await client.total()).toBe('11 Treffer')
  })

  it('zeigt bei null Treffern, was ohne je einen Schritt zu finden wäre', async () => {
    expect(await client.search('albanien zählerstand')).toEqual([])
    const exits = await client.waitForText('.none button', 'Ohne «zählerstand» · 5 Treffer')
    expect(exits.join(' | ')).toContain('Ohne «albanien» · 1 Treffer')
    await client.click('.none button', 'Ohne «zählerstand»')
    await client.settled()
    expect((await client.value('input.q')).trim()).toBe('albanien')
    expect(await client.total()).toBe('5 Treffer')

    expect(await client.search('von:mira datum:2025')).toEqual([])
    const steps = await client.waitForText('.none button', 'Ohne «Datum: 2025» · 2 Treffer')
    expect(steps.join(' | ')).toContain('Ohne «Von: mira» · 2 Treffer')
  })

  it('findet ungefähr im Text nur auf Wunsch', async () => {
    expect(await client.search('sitzpltze')).toEqual([])
    expect((await client.texts('.none')).join('')).toContain('Nichts gefunden')
    await client.screenshot('03-nichts-gefunden.png')
    await client.click('.none button', 'ungefähr im Text')
    await client.settled()
    await client.waitForTitles([ANTWORT])
    expect((await client.texts('.row.entry')).join('')).toContain('ungefähr')
    await client.click('.bar .opt input')
    await client.settled()
    expect(await client.titles()).toEqual([])
  })
})

describe('Eingrenzen', () => {
  it('ein Haken links setzt das Kriterium ins Suchfeld, der Schalter nimmt es wieder weg', async () => {
    await client.search('albanien')
    await client.click('.facets label', 'Mails')
    await client.settled()
    expect(await client.value('input.q')).toBe('albanien art:mail ')
    expect(await client.texts('.chip')).toEqual(['Art: mail'])
    await client.waitForTitles([ANTWORT, OFFERTE, 'Protokoll Vorstand'])
    await client.click('.chip .x')
    await client.settled()
    expect(await client.value('input.q')).toBe('albanien ')
    expect(await client.total()).toBe('5 Treffer')
  })

  it('schlägt Kriterien und ihre Werte vor', async () => {
    await client.focusPage('input.q')
    await client.fill('input.q', 'ar')
    await client.waitForText('.sug .it', 'art:')
    await client.fill('input.q', 'art:')
    const values = await client.waitForText('.sug .it', 'termin')
    expect(values.join(' ')).toContain('aufgabe')
    await client.screenshot('04-vorschlag.png')
    await client.mouse('.sug .it', 'mousedown', 'termin')
    await client.settled()
    expect(await client.value('input.q')).toBe('art:termin ')
    await client.waitForTitles(['Abflug Tirana'])
  })

  it('zeigt die Vorschau und sucht mit einem Klick auf einen Wert weiter', async () => {
    await client.search('albanien')
    await client.click('.row.entry', 'Mira Keller')
    await client.waitForText('.preview .body', 'Die Fähre nach Durrës ist reserviert')
    const head = (await client.texts('.preview dl')).join('')
    expect(head).toContain('Mira Keller <mira.keller@reisewerk.example>')
    expect(head).toContain('Reisewerk AG')
    // Die Anhänge stehen unten, wie in Thunderbirds eigenem Fenster
    expect(head).not.toContain(PDF)
    expect((await client.texts('.preview .files .file')).join(' ')).toContain(PDF)
    await client.screenshot('05-vorschau.png')
    await client.click('.preview .val', 'Reisewerk AG')
    await client.settled()
    expect(await client.value('input.q')).toBe('albanien firma:"Reisewerk AG" ')
    await client.waitForTitles([OFFERTE, ANTWORT, PDF])
  })

  it('Rechtsklick bietet an, womit sich verfeinern lässt', async () => {
    await client.search('albanien')
    await client.mouse('.row.entry', 'contextmenu', 'Mira Keller')
    const entries = await client.waitForText('.menu button', 'Von: mira.keller@reisewerk.example')
    expect(entries.join(' | ')).toContain('Firma: Reisewerk AG')
    expect(entries.join(' | ')).toContain('Dateityp: pdf')
    await client.screenshot('06-rechtsklick.png')
    await client.click('.menu button', 'Von: mira.keller@reisewerk.example')
    await client.settled()
    expect(await client.value('input.q')).toBe('albanien von:mira.keller@reisewerk.example ')
    await client.waitForTitles([OFFERTE, PDF])
  })

  it('Esc beginnt von vorn, und «Rückgängig» holt die Suche zurück', async () => {
    await client.focusPage('input.q')
    await client.keys([KEY.escape])
    await client.settled()
    expect(await client.value('input.q')).toBe('')
    await client.waitForText('.toast', 'Suche geleert')
    await client.click('.toast button', 'Rückgängig')
    await client.settled()
    expect(await client.value('input.q')).toBe('albanien von:mira.keller@reisewerk.example ')
  })

  it('Umschalt+Klick schaltet einen Schalter aus, ohne ihn zu löschen, und wieder ein', async () => {
    await client.search('albanien art:mail')
    await client.waitForTitles([ANTWORT, OFFERTE, 'Protokoll Vorstand'])
    const shiftClick = () =>
      client.page(`
        content.document.querySelector('.chip')
          .dispatchEvent(new content.MouseEvent('click', { bubbles: true, shiftKey: true }));`)
    await shiftClick()
    await client.settled()
    // Der Schalter bleibt lesbar stehen, durchgestrichen; die Suche gilt ohne ihn
    expect(await client.value('input.q')).toBe('albanien #art:mail')
    expect(await client.texts('.chip.off')).toEqual(['Art: mail'])
    expect(
      await client.page<string>(
        `return content.getComputedStyle(content.document.querySelector('.chip.off .what')).textDecorationLine`,
      ),
    ).toBe('line-through')
    expect(await client.total()).toBe('5 Treffer')
    await client.screenshot('63-schalter-aus.png')
    await shiftClick()
    await client.settled()
    expect(await client.value('input.q')).toBe('albanien art:mail')
    expect(await client.count('.chip.off')).toBe(0)
    await client.waitForTitles([ANTWORT, OFFERTE, 'Protokoll Vorstand'])
  })

  it('Strg+Leertaste listet alle Kriterien und «Enger suchen», ohne dass getippt wird', async () => {
    await client.search('reisewerk ')
    // Hinter dem Wort steht ein Leerzeichen: Beim Tippen käme hier kein Vorschlag
    expect(await client.count('.sug .it')).toBe(0)
    await client.focusPage('input.q')
    await client.keys([' '], [KEY.control])
    await client.waitForText('.sug .it .k', 'anhang:')
    const narrow = (await client.texts('.sug .it .k')).filter((text) => text.startsWith('firma:'))
    expect(narrow.join(' ').toLowerCase()).toContain('reisewerk')
    const groups = await client.texts('.sug .cap')
    expect(groups).toEqual(['Enger suchen', 'Verknüpfen', 'Kriterien'])
    const criteria = await client.texts('.sug .it .k')
    expect(criteria).toContain('von:')
    expect(criteria).toContain('anhang:')
    expect(criteria.length).toBeGreaterThan(15)
    // Die Taste hat kein Leerzeichen getippt
    expect(await client.value('input.q')).toBe('reisewerk ')
    await client.screenshot('64-alle-kriterien.png')
    await client.keys([KEY.escape])
  })

  it('gruppiert und sortiert', async () => {
    await client.search('albanien')
    await client.page(`
      const select = content.document.querySelector('.tools select');
      select.value = 'art';
      select.dispatchEvent(new content.Event('change', { bubbles: true }));`)
    await client.waitForText('.row.group', 'Mails')
    expect(await client.texts('.row.group .k')).toEqual([
      'Art: Mails',
      'Art: Anhänge',
      'Art: Aufgaben',
    ])
    expect((await client.texts('.groupbar')).join('')).toContain('Gruppiert nach')
    await client.screenshot('07-gruppiert.png')
    // Wie in Linus-Aufgaben: alle Gruppen zu, eine wieder auf, alle auf
    await client.click('.groupbar button', 'Alle zuklappen')
    await client.waitFor('alle zu', async () => (await client.count('.row.entry')) === 0)
    expect(await client.count('.row.group')).toBe(3)
    await client.click('.row.group', 'Art: Aufgaben')
    await client.waitFor('eine auf', async () => (await client.count('.row.entry')) === 1)
    expect(await client.titles()).toEqual(['Pass verlängern'])
    await client.click('.groupbar button', 'Alle aufklappen')
    await client.waitFor('alle auf', async () => (await client.count('.row.entry')) === 5)
    // Das Kreuz am Schalter hebt die Gruppierung auf
    await client.click('.groupbar .chip button')
    await client.waitFor('ohne Gruppen', async () => (await client.count('.row.group')) === 0)
    // Aus dem Menü einer Spalte lässt sich nach ihr gruppieren
    await client.click('.thead .hc[data-col="datum"] .cm')
    await client.waitForText('.tmenu button', 'Nach Zeitraum gruppieren')
    await client.click('.tmenu button', 'Nach Zeitraum gruppieren')
    await client.waitForText('.row.group', 'Zeitraum: ')
    await client.click('.thead .hc[data-col="datum"] .cm')
    await client.waitForText('.tmenu button', 'Gruppierung aufheben')
    await client.click('.tmenu button', 'Gruppierung aufheben')
    await client.waitFor('ohne Gruppen', async () => (await client.count('.row.group')) === 0)
    // Die Filterzeile lässt nur, was in der Spalte steht
    const all = await client.count('.row.entry')
    await client.fill('.tfl input[data-filter="titel"]', 'pass')
    await client.waitFor('gefiltert', async () => (await client.count('.row.entry')) === 1)
    expect(await client.titles()).toEqual(['Pass verlängern'])
    expect((await client.texts('.tools .filtered')).join('')).toContain('davon 1')
    await client.click('.tools .filtered button', 'Filter löschen')
    await client.waitFor('ohne Filter', async () => (await client.count('.row.entry')) === all)
    await client.click('.thead button', 'Datum')
    await sleep(400)
    const first = await client.titles()
    await client.click('.thead button', 'Datum')
    await sleep(400)
    const second = await client.titles()
    // Der erste Klick zeigt das Neueste zuoberst, der zweite das Älteste
    expect(first.at(0)).toBe('Pass verlängern')
    expect(first.at(-1)).toBe('Protokoll Vorstand')
    expect(second.at(0)).toBe('Protokoll Vorstand')
    expect(second.at(-1)).toBe('Pass verlängern')
  })

  it('merkt sich die letzten Suchen', async () => {
    await client.search('trikotsatz')
    await sleep(2500)
    await client.search('')
    await client.click('.bar details.drop summary')
    const recent = await client.waitForText('.bar .pop button', 'trikotsatz')
    // Auch die Suche, in der ein Treffer angesehen wurde, steht in der Liste
    expect(recent.join(' | ')).toContain('albanien')
    expect(recent.at(-1)).toBe('Liste leeren')
    await client.click('.bar .pop button', 'trikotsatz')
    await client.settled()
    expect(await client.titles()).toEqual(['Budget.xlsx'])
  })
})

describe('Bestand folgt Thunderbird', () => {
  it('eine neue Mail ist ohne Zutun zu finden', async () => {
    await client.search('lieferschein')
    expect(await client.titles()).toEqual([])
    await client.addMail('Projekte', {
      messageId: 'lieferschein@spedition.example',
      subject: 'Lieferschein 4711',
      from: 'Spedition Nord <versand@spedition.example>',
      date: daysAgo(0),
      body: 'Die Palette kommt am Freitag.',
    })
    await client.waitForTitles(['Lieferschein 4711'])
    await client.search('palette')
    await client.waitForTitles(['Lieferschein 4711'])
    await client.waitForText('.status .counts', '6 Mails')
  })

  it('ein neuer Kontakt und ein neuer Termin erscheinen', async () => {
    await client.addContact(
      [
        'BEGIN:VCARD',
        'VERSION:4.0',
        'FN:Selma Brunner',
        'N:Brunner;Selma;;;',
        'ORG:Spedition Nord',
        'EMAIL:selma.brunner@spedition.example',
        'END:VCARD',
      ].join('\r\n'),
    )
    await client.search('brunner')
    await client.waitForTitles(['Selma Brunner'])
  })
})
