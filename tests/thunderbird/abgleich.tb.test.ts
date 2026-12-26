// Linus-Suche folgt Thunderbird: verschieben, löschen, kennzeichnen. Dazu Mails nur aus HTML,
// die Tastatur in der Liste, mehrere Such-Tabs und Strg+F beim Lesen einer Mail.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { addAll, daysAgo } from './data'
import { KEY, SearchClient, sleep } from './search-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

let thunderbird: RunningThunderbird
let client: SearchClient

const OFFERTE = 'Offerte Albanien-Reise'
const ANTWORT = 'AW: Offerte Albanien-Reise'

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

describe('Der Bestand folgt Thunderbird', () => {
  it('eine verschobene Mail steht im neuen Ordner und behält Text und Anhang', async () => {
    await client.changeMail('Projekte', 'offerte-1@reisewerk.example', { moveTo: 'Archiv' })
    await client.search('ordner:archiv betreff:offerte')
    await client.waitForTitles([OFFERTE, 'Offerte-Albanien.pdf'])
    await client.search('ordner:projekte betreff:offerte')
    await client.waitForTitles([ANTWORT])
    // Text der Mail und Inhalt des Anhangs sind mitgezogen
    await client.search('ordner:archiv fähre')
    await client.waitForTitles([OFFERTE])
    await client.search('ordner:archiv mietwagen')
    await client.waitForTitles(['Offerte-Albanien.pdf'])
    await client.waitForText('.status .counts', '5 Mails · 4 Anhänge')
  })

  it('eine gelöschte Mail liegt im Papierkorb und zählt nur noch auf Wunsch', async () => {
    await client.changeMail('Archiv', 'rechnung-118@stromwerk.example', 'delete')
    await client.search('rechnung art:mail')
    await client.waitForTitles([])
    await client.search('rechnung art:mail spam:ja')
    await client.waitForTitles(['Rechnung 2025-118'])
    expect((await client.texts('.row.entry')).join('')).toContain('Papierkorb')
    await client.search('zählerstand spam:ja')
    await client.waitForTitles(['notiz.txt'])
  })

  it('Kennzeichen folgen: gelesen und mit Stern', async () => {
    await client.search('kennzeichen:ungelesen protokoll')
    await client.waitForTitles(['Protokoll Vorstand'])
    await client.changeMail('Archiv', 'protokoll@turnverein.example', 'read')
    await client.waitForTitles([])
    await client.changeMail('Archiv', 'protokoll@turnverein.example', 'star')
    await client.search('kennzeichen:stern')
    await client.waitForTitles(['Protokoll Vorstand'])
  })

  it('liest Mails, die nur aus HTML bestehen, als Text', async () => {
    await client.addRawMail(
      'Projekte',
      [
        'Message-ID: <html-1@laden.example>',
        `Date: ${daysAgo(0).toUTCString()}`,
        'From: Hofladen <post@laden.example>',
        'To: Ben Muster <ben.muster@example.com>',
        'Subject: Wochenangebot',
        'MIME-Version: 1.0',
        'Content-Type: text/html; charset=UTF-8',
        'Content-Transfer-Encoding: 8bit',
        '',
        '<html><head><style>p { color: red }</style><script>document.title = "x"</script></head><body><p>Diese Woche: <b>Quittenmus</b> &amp; frische Eier.</p><img src="https://laden.example/zaehler.png" onerror="alert(1)"><p>Ihr <a href="https://laden.example/">Hofladen</a></p></body></html>',
        '',
      ].join('\r\n'),
    )
    await client.search('quittenmus')
    await client.waitForTitles(['Wochenangebot'])
    await client.click('.row.entry', 'Wochenangebot')
    // Die Vorschau zeigt die Mail formatiert, mit hinterlegter Fundstelle, und lädt nichts
    const frame = await client.waitFor('formatierte Mail', async () => {
      const now = await client.mailFrame()
      return now?.marks ? now : null
    })
    expect(frame.text).toContain('Diese Woche: Quittenmus & frische Eier.')
    expect(frame.bold).toBe(1)
    expect(frame.color).toBe('rgb(255, 0, 0)')
    expect(frame.marked).toEqual(['Quittenmus'])
    expect(frame.scripts).toBe(0)
    expect(frame.loading).toEqual([])
    expect(frame.height).toBeGreaterThan(40)
    await client.screenshot('62-vorschau-formatiert.png')
    // «Nur Text zeigen» bringt den Text aus dem Verzeichnis, ebenfalls mit hinterlegter Fundstelle
    await client.click('.preview .mode button', 'Nur Text zeigen')
    const body = (await client.waitForText('.preview .body', 'Quittenmus')).join('')
    expect(body).toContain('Diese Woche: Quittenmus & frische Eier.')
    expect(body).not.toContain('<b>')
    expect(await client.texts('.preview .body b.h')).toEqual(['Quittenmus'])
    await client.click('.preview .mode button', 'Formatiert zeigen')
    expect(body).not.toContain('color: red')
  })
})

describe('Abgleich im Einzelnen', () => {
  it('ein Klick auf den Stand unten zeigt je Konto, wo der Abgleich steht, und das Protokoll', async () => {
    await client.waitForReady()
    await client.click('.status .state')
    await client.waitForText('.dialog h2', 'Abgleich im Einzelnen')
    await client.waitForText('.dialog .log', 'Abgleich beginnt')
    const accounts = await client.texts('.dialog table.accounts tbody tr')
    expect(accounts.some((row) => row.includes('Lokale Ordner') && row.includes('fertig'))).toBe(
      true,
    )
    expect((await client.texts('.dialog .lead')).join('')).toContain('Das Verzeichnis ist aktuell.')
    const log = (await client.texts('.dialog .log li')).join('\n')
    expect(log).toContain('Lokale Ordner')
    expect(log).toMatch(/\d+ Mails im Verzeichnis/)
    await client.screenshot('65-abgleich-im-einzelnen.png')
  })

  it('«Jetzt abgleichen» schreibt weiter ins Protokoll; das Fenster schliesst mit Esc', async () => {
    const before = await client.count('.dialog .log li')
    await client.click('.dialog button', 'Jetzt abgleichen')
    await client.waitFor(
      'neue Zeilen',
      async () => (await client.count('.dialog .log li')) > before,
    )
    await client.page(`
      content.document.querySelector('.dialog')
        .dispatchEvent(new content.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));`)
    await client.waitFor('zu', async () => (await client.count('.dialog')) === 0)
    await client.waitForReady()
  })
})

describe('Bedienen mit der Tastatur', () => {
  it('Pfeil nach unten wählt, Enter öffnet', async () => {
    await client.search('betreff:offerte art:mail')
    await client.waitForTitles([OFFERTE, ANTWORT])
    await client.focusPage('input.q')
    await client.keys([KEY.down])
    await client.waitFor(
      'erste Zeile gewählt',
      async () => (await client.count('.row.entry.on')) === 1,
    )
    const chosen = (await client.texts('.row.entry.on .ti > .cut'))[0]
    await client.waitForText('.preview h2', chosen ?? '')
    await client.keys([KEY.down])
    await client.waitFor(
      'zweite Zeile gewählt',
      async () => (await client.texts('.row.entry.on .ti > .cut'))[0] !== chosen,
    )
    await client.keys([KEY.enter])
    await client.waitFor(
      'Mail-Tab',
      async () => (await client.currentTab()).mode === 'mailMessageTab',
    )
    await client.chrome('tabmail().closeTab(tabmail().currentTabInfo);')
  })

  it('Tippen irgendwo landet im Suchfeld', async () => {
    await client.waitForSearchTab()
    await client.search('')
    await client.focusPage('.list')
    await client.keys(['t', 'i', 'r', 'a', 'n', 'a'])
    await client.settled()
    expect(await client.value('input.q')).toBe('tirana')
    await client.waitForTitles(['Abflug Tirana', 'Offerte-Albanien.pdf'])
  })
})

describe('Mehrere Such-Tabs und Strg+F beim Lesen', () => {
  it('«Neuer Such-Tab» öffnet eine zweite, eigene Suche', async () => {
    await client.search('tirana')
    await client.click('.bar button[title="Neuer Such-Tab"]')
    await client.waitFor('zweiter Such-Tab', async () => (await client.tabCount()) === 2)
    await client.waitForSearchTab()
    expect(await client.value('input.q')).toBe('')
    expect(await client.search('quittenmus')).toEqual(['Wochenangebot'])
    // Der erste Tab hat seine Suche behalten
    await client.chrome('tabmail().switchToTab(tabmail().tabInfo.filter(isSearchTab)[0]);')
    await client.waitFor('erster Tab', async () => (await client.value('input.q')) === 'tirana')
    await client.screenshot('30-zwei-tabs.png')
    await client.chrome('tabmail().closeTab(tabmail().tabInfo.filter(isSearchTab)[1]);')
  })

  it('beim Lesen einer Mail gehört Strg+F weiter Thunderbird', async () => {
    await client.chrome(
      'for (const tab of tabmail().tabInfo.filter(isSearchTab)) tabmail().closeTab(tab);',
    )
    await client.readFirstMail('Projekte')
    await client.keys(['f'], [KEY.control])
    await sleep(900)
    expect(await client.tabCount()).toBe(0)
    expect((await client.currentTab()).mode).toBe('mail3PaneTab')
    // In der Liste der Mails öffnet dieselbe Taste wieder Linus-Suche
    await client.showFolder('Projekte')
    await client.keys(['f'], [KEY.control])
    await client.waitForSearchTab()
    expect(await client.value('input.q')).toBe('konto:"Lokale Ordner" ordner:Projekte ')
  })
})
