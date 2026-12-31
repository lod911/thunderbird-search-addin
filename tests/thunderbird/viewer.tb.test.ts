// Linus-Suche und der echte Linus-Mail-Viewer zusammen: Der Doppelklick auf einen Anhang in der
// Vorschau öffnet das Overlay des Viewers. Der Test läuft nur, wo der Viewer gebaut daneben liegt.
import fs from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { bytesAttachment, textAttachment } from '../support/mail-source'
import { makePdf } from '../support/pdf'
import { addAll, daysAgo } from './data'
import { KEY, SearchClient, sleep } from './search-client'
import { type RunningThunderbird, startThunderbird } from './thunderbird'

const VIEWER =
  process.env.LINUS_VIEWER_DIST ??
  path.resolve(import.meta.dirname, '../../../thunderbird-mail-viewer-addin/dist')
const hasViewer = fs.existsSync(path.join(VIEWER, 'manifest.json'))

let thunderbird: RunningThunderbird
let client: SearchClient

/** Adresse der Seite im Overlay des Viewers über dem Hauptfenster, '' ohne Overlay */
const overlayUrl = () =>
  client.chrome<string>(`
    const box = mainWindow().document.getElementById('linus-mail-viewer-overlay');
    return box?.querySelector('browser')?.currentURI?.spec ?? '';`)

describe.skipIf(!hasViewer)('Anhänge zeigt Linus-Mail-Viewer', () => {
  beforeAll(async () => {
    thunderbird = await startThunderbird({ extraAddons: [VIEWER] })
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

  it('der Doppelklick auf einen Anhang in der Vorschau öffnet das Overlay, kein neues Fenster', async () => {
    await client.search('rechnung art:mail')
    await client.waitForTitles(['Rechnung 2025-118'])
    await client.click('.row.entry', 'Rechnung 2025-118')
    await client.waitForText('.preview button.file', 'notiz.txt')
    const tabs = await client.tabCount()

    expect(await client.mouse('.preview button.file', 'dblclick', 'notiz.txt')).toBe(true)

    const url = await client.waitFor(
      'Overlay des Viewers',
      async () => (await overlayUrl()) || null,
    )
    expect(url).toMatch(/viewer\/viewer\.html\?message=\d+&part=[\d.]+$/)
    expect(await client.tabCount()).toBe(tabs)
    await client.screenshot('70-anhang-im-viewer.png')
  })

  it('die Einstellungen zeigen Linus-Mail-Viewer als Gruppe mit seinem «Über»', async () => {
    const version = JSON.parse(fs.readFileSync(path.join(VIEWER, 'manifest.json'), 'utf8')).version
    await client.click('.searchbar button[title="Einstellungen"]')
    await client.waitForText('.setd .setn', 'Linus-Mail-Viewer')
    expect(await client.texts('.setd .setn button.grp')).toEqual([
      'Linus-Suche',
      'Linus-Mail-Viewer',
    ])
    expect(await client.texts('.setd .setn [id^="settings-tab-viewer-"]')).toEqual(['Über'])

    await client.click('.setd #settings-tab-viewer-about')
    await client.waitForText('.setd .abt .apan', 'Based on Linus-Mail-Viewer')
    expect(await client.texts('.setd .abt [role="tab"]')).toEqual([
      'Über',
      'Change-Log',
      '3rd-Party Libraries',
    ])
    await client.click('.setd #about-tab-changelog')
    await client.waitForText('.setd .abt .apan', `Installiert: Version ${version}`)
    await client.click('.setd #about-tab-about')
    await client.waitForText('.setd .abt .apan', 'Based on Linus-Mail-Viewer')
    await client.screenshot('72-ueber-linus-mail-viewer.png')

    // Die eigene Gruppe endet ebenso mit «Über»
    await client.click('.setd #settings-tab-about')
    await client.waitForText('.setd .abt .apan', 'Based on Linus-Suche')
    await client.click('.setd button[aria-label="Schliessen"]')
  })

  describe('Tasten bei offenem Viewer', () => {
    /** Was sich im Hintergrund durch eine Taste ändern könnte */
    const background = () =>
      client.chrome<unknown>(`
        const info = tabmail().currentTabInfo;
        const about = tabmail().currentAboutMessage;
        const findbars = [mainWindow().document, about?.document, tabmail().currentAbout3Pane?.document]
          .flatMap((document) => [...(document?.querySelectorAll('findbar') ?? [])]);
        return {
          tab: info.mode.name + ' ' + (info.browser?.currentURI?.spec ?? ''),
          tabs: tabmail().tabInfo.length,
          quick: Boolean(quickWindow()),
          windows: [...Services.wm.getEnumerator(null)].map((win) => win.location.href),
          findbar: findbars.some((bar) => !bar.hidden),
        };`)

    const closeViewer = async () => {
      await client.waitFor('Viewer geschlossen', async () => {
        if (!(await overlayUrl())) return true
        await client.keys([KEY.escape])
        return !(await overlayUrl())
      })
    }

    /** Doppelklick auf den einzigen Anhang der Mail im Lesebereich */
    const openFromMail = async (folder: string) => {
      await client.readFirstMail(folder)
      await client.waitFor('Anhang in der Leiste', () =>
        client.chrome<boolean>(`
          const about = tabmail().currentAboutMessage;
          return about.document.getElementById('attachmentName')?.value !== '' &&
            !about.document.getElementById('attachmentView').collapsed;`),
      )
      await client.chrome(`
        const about = tabmail().currentAboutMessage;
        // Der Fokus bleibt nicht im Text der Mail: Dort sucht Strg+F ohnehin nicht mit Linus-Suche
        tabmail().currentAbout3Pane.threadTree.table.body.focus();
        about.document.getElementById('attachmentName').dispatchEvent(
          new about.MouseEvent('dblclick', { bubbles: true, cancelable: true, view: about, button: 0, detail: 2 }));`)
      await client.waitFor('Overlay des Viewers', async () => (await overlayUrl()) || null)
    }

    const waitForInViewer = (selector: string) =>
      client.waitFor(`${selector} im Viewer`, () =>
        client.inViewer(async () => (await client.count(selector)) > 0),
      )

    const isTypingInPdfSearch = () =>
      client.inViewer(() =>
        client.page<boolean>(
          `return Boolean(content.document.activeElement?.closest('.pdf-search'))`,
        ),
      )

    beforeAll(async () => {
      const base = { from: 'Mira Keller <mira.keller@reisewerk.example>', body: 'Im Anhang.' }
      await client.addMail('Plan', {
        ...base,
        messageId: 'plan@reisewerk.example',
        subject: 'Der Plan',
        date: daysAgo(1),
        attachments: [
          bytesAttachment(
            'Plan.pdf',
            'application/pdf',
            new TextEncoder().encode(makePdf([['Reiseplan']])),
          ),
        ],
      })
      await client.addMail('Notiz', {
        ...base,
        messageId: 'notiz@reisewerk.example',
        subject: 'Die Notiz',
        date: daysAgo(1),
        attachments: [textAttachment('zettel.txt', 'text/plain', 'Ein Zettel')],
      })
      await closeViewer()
    })

    afterEach(async () => {
      await client.closeQuick()
      await closeViewer()
    })

    it('Strg+F öffnet sofort nach dem Doppelklick die Suchleiste des PDFs, nicht Linus-Suche', async () => {
      await openFromMail('Plan')
      await waitForInViewer('.preview-note, .pdf')
      const before = await background()

      await client.keys(['f'], [KEY.control])

      await client.waitFor('Suchleiste des PDFs mit Fokus', isTypingInPdfSearch)
      expect(await background()).toEqual(before)
    })

    it('Strg+F wirkt auch nach einem Klick auf einen Knopf der Leiste', async () => {
      await openFromMail('Plan')
      await waitForInViewer('.pdf-page canvas')
      const before = await background()
      await client.inViewer(() =>
        client.page(`content.document.querySelector('[data-act="save"]').focus()`),
      )

      await client.keys(['f'], [KEY.control])

      await client.waitFor('Suchleiste des PDFs mit Fokus', isTypingInPdfSearch)
      expect(await background()).toEqual(before)
    })

    it('Strg+F wirkt auch, wenn der Viewer aus Linus-Suche geöffnet ist', async () => {
      await client.chrome(`tabmail().switchToTab(tabmail().tabInfo.find(isSearchTab));`)
      await client.waitForSearchTab()
      await client.search('offerte art:mail')
      await client.click('.row.entry', 'Offerte Albanien-Reise')
      await client.waitForText('.preview button.file', 'Offerte-Albanien.pdf')
      await client.mouse('.preview button.file', 'dblclick', 'Offerte-Albanien.pdf')
      await client.waitFor('Overlay des Viewers', async () => (await overlayUrl()) || null)
      await waitForInViewer('.pdf-page canvas')
      const before = await background()

      await client.keys(['f'], [KEY.control])

      await client.waitFor('Suchleiste des PDFs mit Fokus', isTypingInPdfSearch)
      expect(await background()).toEqual(before)
    })

    it('die übrigen Tasten der Suche tun im Hintergrund nichts, auch nicht bei einer Textdatei', async () => {
      await openFromMail('Notiz')
      await waitForInViewer('.preview-body')
      const before = await background()

      const presses: [name: string, key: string, held: string[]][] = [
        ['Strg+F', 'f', [KEY.control]],
        ['Strg+Umschalt+F', 'F', [KEY.control, KEY.shift]],
        ['Strg+K', 'k', [KEY.control]],
        ['Strg+Umschalt+K', 'K', [KEY.control, KEY.shift]],
        ['Strg+Umschalt+Leertaste', ' ', [KEY.control, KEY.shift]],
      ]
      for (const [name, key, held] of presses) {
        await client.keys([key], held)
        // Fenster kämen erst nach einem Weg über das Hintergrundskript
        await sleep(1000)
        expect(await background(), name).toEqual(before)
      }
      expect(await overlayUrl()).not.toBe('')
    })

    it('nach dem Schliessen öffnen die Tasten wieder Linus-Suche', async () => {
      await openFromMail('Notiz')
      await closeViewer()
      await client.selectFirstMail('Notiz')

      await client.keys([' '], [KEY.control, KEY.shift])
      await client.waitFor('Direkt Suche', () => client.isQuickOpen())
      await client.closeQuick()

      await client.selectFirstMail('Notiz')
      await client.keys(['f'], [KEY.control])
      await client.waitForSearchTab()
    })
  })
})
