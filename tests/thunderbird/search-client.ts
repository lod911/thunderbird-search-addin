// Bedient Linus-Suche im echten Thunderbird: legt Mails, Termine und Kontakte an, drückt Tasten
// und liest die Suchseite, wie ein Mensch sie sieht.
import fs from 'node:fs'
import path from 'node:path'
import { mailSource, type TestMail } from '../support/mail-source'
import { ADDON_ID, ARTIFACTS_DIR, type RunningThunderbird } from './thunderbird'

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

const SEARCH_PAGE = '/search/search.html'
const QUICK_PAGE = '/quick/quick.html'

const PRELUDE = `
  const { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs');
  const { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs');
  const mainWindow = () => Services.wm.getMostRecentWindow('mail:3pane');
  const tabmail = () => mainWindow().document.getElementById('tabmail');
  const isSearchTab = (tab) => Boolean(tab.browser?.currentURI?.spec.includes(${JSON.stringify(SEARCH_PAGE)}));
  const quickWindow = () => [...Services.wm.getEnumerator('mail:extensionPopup')].find((win) =>
    win.document.querySelector('browser')?.currentURI?.spec.includes(${JSON.stringify(QUICK_PAGE)}));
`

/** WebDriver-Werte der Tasten */
export const KEY = {
  control: '\uE009',
  shift: '\uE008',
  enter: '\uE007',
  escape: '\uE00C',
  tab: '\uE004',
  down: '\uE015',
  up: '\uE013',
  backspace: '\uE003',
} as const

export class SearchClient {
  private target: 'tab' | 'quick' | 'viewer' = 'tab'

  constructor(private readonly thunderbird: RunningThunderbird) {}

  /** Skript im Innern von Thunderbird; `body` ist der Körper einer async-Funktion */
  chrome<T>(body: string, args: unknown[] = [], timeoutMs = 30_000): Promise<T> {
    return this.thunderbird.marionette.execute<T>(`${PRELUDE}\n${body}`, args, timeoutMs)
  }

  /** Skript in der Seite des gezeigten Tabs oder des Schnellfelds; `content` ist ihr Fenster */
  page<T>(body: string, timeoutMs = 30_000): Promise<T> {
    // Frame-Skripte aus data:-URLs werden nicht als UTF-8 gelesen
    const ascii = body.replace(
      /[\u0080-\uffff]/g,
      (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`,
    )
    return this.chrome<T>(
      `
      const [body, timeoutMs, target] = arguments;
      const win = mainWindow();
      const browser = target === 'tab'
        ? tabmail().currentTabInfo.browser
        : target === 'viewer'
          ? win.document.querySelector('#linus-mail-viewer-overlay browser')
          : quickWindow()?.document.querySelector('browser');
      if (!browser) throw new Error('Keine Seite: ' + target);
      const mm = browser.messageManager;
      const topic = 'test:' + Math.random().toString(36).slice(2);
      const result = await new Promise((resolve) => {
        const timer = win.setTimeout(() => resolve({ ok: false, error: 'keine Antwort' }), timeoutMs);
        mm.addMessageListener(topic, function listener(message) {
          mm.removeMessageListener(topic, listener);
          win.clearTimeout(timer);
          resolve(message.data);
        });
        const code = 'const { setTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");'
          + '(async () => {' + body + '})().then('
          + '(value) => sendAsyncMessage(' + JSON.stringify(topic) + ', { ok: true, value: JSON.stringify(value ?? null) }),'
          + '(error) => sendAsyncMessage(' + JSON.stringify(topic) + ', { ok: false, error: String(error && error.message || error) }))';
        mm.loadFrameScript('data:,' + encodeURIComponent(code), false);
      });
      if (!result.ok) throw new Error('Fehler in der Seite: ' + result.error);
      return JSON.parse(result.value);
      `,
      [ascii, timeoutMs - 2000, this.target],
      timeoutMs,
    )
  }

  /** Alles, was sonst den Such-Tab meint, meint in `run` das Schnellfeld */
  inQuick<T>(run: () => Promise<T>): Promise<T> {
    return this.within('quick', run)
  }

  /** Dasselbe für das Overlay von Linus-Mail-Viewer über dem Hauptfenster */
  inViewer<T>(run: () => Promise<T>): Promise<T> {
    return this.within('viewer', run)
  }

  private async within<T>(target: 'quick' | 'viewer', run: () => Promise<T>): Promise<T> {
    this.target = target
    try {
      return await run()
    } finally {
      this.target = 'tab'
    }
  }

  async waitFor<T>(
    what: string,
    check: () => Promise<T>,
    timeoutMs = 20_000,
  ): Promise<NonNullable<T>> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const value = await check().catch(() => null)
      if (value) return value
      if (Date.now() > deadline) {
        throw new Error(`Zeit abgelaufen: ${what}. Log: ${this.thunderbird.logFile}`)
      }
      await sleep(150)
    }
  }

  async screenshot(name: string): Promise<string> {
    const shot = await this.thunderbird.marionette.send<{ value: string }>(
      'WebDriver:TakeScreenshot',
      { full: true },
    )
    const file = path.join(ARTIFACTS_DIR, 'bilder', name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, Buffer.from(shot.value, 'base64'))
    return file
  }

  /** Bild des Schnellfelds oder eines anderen Fensters, das nicht das Hauptfenster ist */
  async screenshotQuick(name: string): Promise<string> {
    const data = await this.chrome<string>(`
      const win = quickWindow();
      const canvas = win.document.createElementNS('http://www.w3.org/1999/xhtml', 'canvas');
      const browser = win.document.querySelector('browser');
      const image = await browser.browsingContext.currentWindowGlobal.drawSnapshot(null, 1, 'white');
      canvas.width = image.width; canvas.height = image.height;
      canvas.getContext('2d').drawImage(image, 0, 0);
      return canvas.toDataURL('image/png').split(',')[1];
    `)
    const file = path.join(ARTIFACTS_DIR, 'bilder', name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, Buffer.from(data, 'base64'))
    return file
  }

  texts(selector: string): Promise<string[]> {
    return this.page(
      `return [...content.document.querySelectorAll(${JSON.stringify(selector)})].map((e) => e.textContent)`,
    )
  }

  count(selector: string): Promise<number> {
    return this.page(`return content.document.querySelectorAll(${JSON.stringify(selector)}).length`)
  }

  async waitForText(selector: string, part: string, timeoutMs = 20_000): Promise<string[]> {
    return this.waitFor(
      `«${part}» in ${selector}`,
      async () => {
        const found = await this.texts(selector)
        return found.some((text) => text.includes(part)) ? found : null
      },
      timeoutMs,
    )
  }

  click(selector: string, containing = ''): Promise<boolean> {
    return this.page(`
      const [selector, part] = ${JSON.stringify([selector, containing])};
      const el = [...content.document.querySelectorAll(selector)].find((each) => each.textContent.includes(part));
      el?.click();
      return Boolean(el)`)
  }

  /** Doppelklick oder Rechtsklick auf das erste passende Element */
  mouse(
    selector: string,
    type: 'dblclick' | 'contextmenu' | 'mousedown',
    containing = '',
  ): Promise<boolean> {
    return this.page(`
      const [selector, part, type] = ${JSON.stringify([selector, containing, type])};
      const el = [...content.document.querySelectorAll(selector)].find((each) => each.textContent.includes(part));
      if (!el) return false;
      const box = el.getBoundingClientRect();
      el.dispatchEvent(new content.MouseEvent(type, { bubbles: true, cancelable: true, clientX: box.left + 20, clientY: box.top + 8, button: type === 'contextmenu' ? 2 : 0 }));
      return true`)
  }

  /** Setzt die Eingabe des Suchfelds, wie getippt */
  fill(selector: string, value: string): Promise<void> {
    return this.page(`
      const [selector, value] = ${JSON.stringify([selector, value])};
      const el = content.document.querySelector(selector);
      if (!el) throw new Error('Nicht gefunden: ' + selector);
      el.focus();
      el.value = value;
      el.setSelectionRange(value.length, value.length);
      el.dispatchEvent(new content.Event('input', { bubbles: true }));
    `)
  }

  value(selector: string): Promise<string> {
    return this.page(
      `return content.document.querySelector(${JSON.stringify(selector)})?.value ?? ''`,
    )
  }

  /** Echte Tastendrücke dorthin, wo der Fokus gerade ist; `held` bleibt dabei gedrückt */
  async keys(keys: string[], held: string[] = []): Promise<void> {
    const presses = keys.flatMap((value) => [
      { type: 'keyDown', value },
      { type: 'keyUp', value },
    ])
    const actions = [
      ...held.map((value) => ({ type: 'keyDown', value })),
      ...presses,
      ...held.toReversed().map((value) => ({ type: 'keyUp', value })),
    ]
    await this.thunderbird.marionette.send('WebDriver:PerformActions', {
      actions: [{ type: 'key', id: 'tastatur', actions }],
    })
    await this.thunderbird.marionette.send('WebDriver:ReleaseActions')
    await sleep(250)
  }

  /** Fokus in die Seite des gezeigten Tabs, auf das Element */
  async focusPage(selector: string): Promise<void> {
    await this.chrome(`
      const win = mainWindow();
      win.focus();
      tabmail().currentTabInfo.browser.focus();
    `)
    await this.page(`content.document.querySelector(${JSON.stringify(selector)})?.focus()`)
  }

  // ---------- Thunderbird ----------

  /** Legt die Mail in einen Ordner der lokalen Ordner; nichts wird gesendet oder empfangen */
  addMail(folder: string, mail: TestMail): Promise<void> {
    return this.chrome(
      `
      const [name, text] = arguments;
      const root = MailServices.accounts.localFoldersServer.rootFolder;
      if (!root.containsChildNamed(name)) root.createSubfolder(name, null);
      const folder = root.getChildNamed(name).QueryInterface(Ci.nsIMsgLocalMailFolder);
      // Der Ordner speichert Bytes: Umlaute als UTF-8
      const bytes = new TextEncoder().encode(text);
      let binary = '';
      for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
      folder.addMessage(binary);
      `,
      [folder, mailSource(mail)],
    )
  }

  /** Wie `addMail`, aber mit fertigem Quelltext, etwa für eine Mail nur aus HTML */
  addRawMail(folder: string, source: string): Promise<void> {
    return this.chrome(
      `
      const [name, text] = arguments;
      const root = MailServices.accounts.localFoldersServer.rootFolder;
      if (!root.containsChildNamed(name)) root.createSubfolder(name, null);
      const folder = root.getChildNamed(name).QueryInterface(Ci.nsIMsgLocalMailFolder);
      const bytes = new TextEncoder().encode(text);
      let binary = '';
      for (let at = 0; at < bytes.length; at += 8192) binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
      folder.addMessage(binary);
      `,
      [folder, source],
    )
  }

  /** Tut mit einer Mail der lokalen Ordner, was der User in Thunderbird täte */
  changeMail(
    folder: string,
    messageId: string,
    change: 'read' | 'star' | 'delete' | { moveTo: string },
  ): Promise<void> {
    return this.chrome(
      `
      const [name, messageId, change] = arguments;
      const root = MailServices.accounts.localFoldersServer.rootFolder;
      const folder = root.getChildNamed(name);
      const header = folder.msgDatabase.getMsgHdrForMessageID(messageId);
      if (!header) throw new Error('Mail nicht gefunden: ' + messageId);
      if (change === 'read') folder.markMessagesRead([header], true);
      else if (change === 'star') folder.markMessagesFlagged([header], true);
      else if (change === 'delete') folder.deleteMessages([header], null, false, false, null, true);
      else {
        if (!root.containsChildNamed(change.moveTo)) root.createSubfolder(change.moveTo, null);
        await new Promise((resolve, reject) => {
          MailServices.copy.copyMessages(folder, [header], root.getChildNamed(change.moveTo), true, {
            QueryInterface: ChromeUtils.generateQI(['nsIMsgCopyServiceListener']),
            onStartCopy() {}, onProgress() {}, setMessageKey() {}, getMessageId() { return null; },
            onStopCopy(status) { Components.isSuccessCode(status) ? resolve() : reject(new Error('Verschieben: ' + status)); },
          }, null, false);
        });
      }`,
      [folder, messageId, change],
    )
  }

  /** Zeigt die erste Mail des Ordners im Lesebereich und setzt den Fokus in ihren Text */
  async readFirstMail(folder: string): Promise<void> {
    await this.showFolder(folder)
    await this.chrome(`
      const pane = tabmail().currentAbout3Pane;
      pane.threadTree.selectedIndex = 0;`)
    await this.waitFor('Mail im Lesebereich', () =>
      this.chrome<boolean>(`
        const pane = tabmail().currentAbout3Pane;
        return Boolean(pane.messageBrowser?.contentWindow?.gMessage) && !pane.messageBrowser.hidden;`),
    )
    await this.chrome(`
      const pane = tabmail().currentAbout3Pane;
      mainWindow().focus();
      pane.messageBrowser.focus();`)
    await sleep(300)
  }

  addContact(vCard: string): Promise<void> {
    return this.chrome(
      `const { VCardUtils } = ChromeUtils.importESModule('resource:///modules/VCardUtils.sys.mjs');
      const book = MailServices.ab.getDirectory('jsaddrbook://abook.sqlite');
      book.addCard(VCardUtils.vCardToAbCard(arguments[0]));`,
      [vCard],
    )
  }

  createCalendar(name: string): Promise<string> {
    return this.chrome(
      `const calendar = cal.manager.createCalendar('storage', Services.io.newURI('moz-storage-calendar://'));
      calendar.name = arguments[0];
      cal.manager.registerCalendar(calendar);
      return calendar.id;`,
      [name],
    )
  }

  addIcs(calendarId: string, ics: string): Promise<number> {
    return this.chrome(
      `const [calendarId, ics] = arguments;
      const calendar = cal.manager.getCalendarById(calendarId);
      const parser = Cc['@mozilla.org/calendar/ics-parser;1'].createInstance(Ci.calIIcsParser);
      parser.parseString(ics);
      const items = parser.getItems();
      for (const item of items) await calendar.addItem(item);
      return items.length;`,
      [calendarId, ics],
    )
  }

  /** Titel der Einträge eines Kalenders mit «erledigt», wie Thunderbird sie gespeichert hat */
  calendarItems(calendarId: string): Promise<{ title: string; isDone: boolean }[]> {
    return this.chrome(
      `const calendar = cal.manager.getCalendarById(arguments[0]);
      const filter = Ci.calICalendar.ITEM_FILTER_TYPE_ALL | Ci.calICalendar.ITEM_FILTER_COMPLETED_ALL;
      const out = [];
      for await (const chunk of cal.iterate.streamValues(calendar.getItems(filter, 0, null, null))) {
        for (const item of chunk) out.push({ title: item.title, isDone: item.isTodo() && item.isCompleted });
      }
      return out;`,
      [calendarId],
    )
  }

  /** Wählt einen Ordner der lokalen Ordner im Mail-Tab und setzt den Fokus in die Liste der Mails */
  async showFolder(name: string): Promise<void> {
    await this.chrome(
      `const win = mainWindow();
      tabmail().switchToTab(0);
      const folder = MailServices.accounts.localFoldersServer.rootFolder.getChildNamed(arguments[0]);
      const pane = tabmail().currentAbout3Pane;
      pane.displayFolder(folder.URI);
      win.focus();
      pane.threadTree?.focus();`,
      [name],
    )
    await sleep(400)
  }

  /** Art und Adresse des gezeigten Tabs */
  currentTab(): Promise<{ mode: string; url: string; title: string }> {
    return this.chrome(`
      const info = tabmail().currentTabInfo;
      return { mode: info.mode.name, url: info.browser?.currentURI?.spec ?? '', title: info.title ?? '' };`)
  }

  tabCount(): Promise<number> {
    return this.chrome('return tabmail().tabInfo.filter(isSearchTab).length;')
  }

  isQuickOpen(): Promise<boolean> {
    return this.chrome('return Boolean(quickWindow());')
  }

  /** Fenster zum Schreiben einer Mail: Betreff und Empfänger */
  composeWindows(): Promise<string[]> {
    return this.chrome(`
      return [...Services.wm.getEnumerator('msgcompose')].map((win) =>
        (win.document.getElementById('msgSubject')?.value ?? '') + ' | ' +
        [...win.document.querySelectorAll('mail-address-pill')].map((pill) => pill.emailAddress).join(','));`)
  }

  /** Wartet auf ein Fenster zum Schreiben, das diesen Text in Betreff oder Empfängern trägt */
  waitForCompose(part: string): Promise<string> {
    return this.waitFor(`Fenster zum Schreiben mit «${part}»`, async () =>
      (await this.composeWindows()).find((text) => text.includes(part)),
    )
  }

  /** Schliesst die Fenster zum Schreiben ohne Rückfrage und wartet, bis sie weg sind */
  async closeComposeWindows(): Promise<void> {
    await this.chrome(`
      for (const win of Services.wm.getEnumerator('msgcompose')) {
        win.gContentChanged = false;
        win.gMsgCompose && (win.gMsgCompose.bodyModified = false);
        win.MsgComposeCloseWindow ? win.MsgComposeCloseWindow() : win.close();
      }`)
    await this.waitFor('Fenster zu', async () => (await this.composeWindows()).length === 0)
  }

  /** Klickt einen Knopf von Linus-Suche in Thunderbirds oberer Leiste */
  clickToolbarButton(which: 'quick' | 'search' = 'quick'): Promise<boolean> {
    return this.chrome(
      `const button = [...mainWindow().document.querySelectorAll(
        '#unifiedToolbarContent li:not([hidden]) button[data-linus-suche="' + arguments[0] + '"]')][0];
      button?.click();
      return Boolean(button);`,
      [which],
    )
  }

  /** Die sichtbaren Knöpfe von Linus-Suche in Thunderbirds oberer Leiste, von links nach rechts */
  toolbarParts(): Promise<string[]> {
    return this.chrome(`
      return [...mainWindow().document.querySelectorAll(
        '#unifiedToolbarContent li:not([hidden]) button[data-linus-suche]')]
        .filter((button) => button.getBoundingClientRect().width > 0)
        .map((button) => button.dataset.linusSuche);`)
  }

  /** Beschriftungen der Knöpfe von Linus-Suche in der oberen Leiste */
  toolbarLabels(): Promise<string[]> {
    return this.chrome(`
      return [...mainWindow().document.querySelectorAll(
        '#unifiedToolbarContent li:not([hidden]) button[data-linus-suche]')]
        .map((button) => button.querySelector('.button-label')?.textContent ?? '');`)
  }

  /** Elemente der Leiste, die Thunderbird in einem Bereich zur Wahl stellt («Anpassen …») */
  toolbarChoices(space: string): Promise<string[]> {
    return this.chrome(
      `const { getAvailableItemIdsForSpace } = ChromeUtils.importESModule(
        'resource:///modules/CustomizableItems.sys.mjs');
      return getAvailableItemIdsForSpace(arguments[0], true);`,
      [space],
    )
  }

  /** Setzt, was die Leiste in einem Bereich zeigt, wie «Anpassen …» es speichert */
  setToolbarItems(space: string, items: string[] | null): Promise<void> {
    return this.chrome(
      `const { getState, storeState } = ChromeUtils.importESModule(
        'resource:///modules/CustomizationState.mjs');
      const state = getState();
      if (arguments[1]) state[arguments[0]] = arguments[1];
      else delete state[arguments[0]];
      storeState(state);`,
      [space, items],
    )
  }

  /**
   * Öffnet «Anpassen …» und liest, wie die Elemente von Linus-Suche dort heissen: in der Leiste
   * des Bereichs und unter den wählbaren Elementen.
   */
  customizeLabels(): Promise<{ placed: string[]; hasButtons: boolean }> {
    return this.chrome(`
      const doc = mainWindow().document;
      doc.querySelector('unified-toolbar').showCustomization();
      return new Promise((done) => mainWindow().setTimeout(() => {
        const panes = [...doc.querySelectorAll('unified-toolbar-customization-pane')];
        const items = panes.flatMap((pane) =>
          [...(pane.shadowRoot?.querySelectorAll('li[item-id*="search-addin@lod911"]') ?? [])]);
        const out = {
          placed: [...new Set(items.map((item) => item.querySelector('.preview-label')?.textContent ?? ''))],
          hasButtons: items.length > 0 && items.every((item) => item.querySelector('.live-content button')),
        };
        doc.querySelector('unified-toolbar-customization').toggle(false);
        done(out);
      }, 800));`)
  }

  /** Ob ein Teil von Thunderbird zu sehen wäre: im Hauptfenster oder in der Ansicht mit Ordnern */
  isVisible(selector: string, where: 'main' | 'pane' = 'main'): Promise<boolean> {
    return this.chrome(
      `const [selector, where] = arguments;
      const win = where === 'pane' ? tabmail().currentAbout3Pane : mainWindow();
      const part = win.document.querySelector(selector);
      if (!part) return false;
      const display = win.getComputedStyle(part).display;
      if (display) return display !== 'none';
      // In einem geschlossenen Menü hat nichts einen berechneten Stil: Ein Doppel mit derselben
      // Kennung, kurz ins Fenster gehängt, zeigt, ob eine Regel es ausblendet
      const twin = part.cloneNode(false);
      win.document.documentElement.append(twin);
      const shown = win.getComputedStyle(twin).display !== 'none';
      twin.remove();
      return shown;`,
      [selector, where],
    )
  }

  /** Wählt die oberste Mail des Ordners, mit Fokus in der Liste; gibt ihren Betreff zurück */
  async selectFirstMail(folder: string): Promise<string> {
    await this.showFolder(folder)
    return this.chrome(`
      const pane = tabmail().currentAbout3Pane;
      pane.threadTree.selectedIndex = 0;
      pane.threadTree.table.body.focus();
      return pane.gDBView.hdrForFirstSelectedMessage.mime2DecodedSubject;`)
  }

  /** «Ordner: Betreff» der gewählten Mail, wenn der gezeigte Tab Ordner zeigt und eine gewählt ist */
  selectedMail(): Promise<string | null> {
    return this.chrome(`
      const pane = tabmail().currentAbout3Pane;
      const header = pane?.gDBView?.hdrForFirstSelectedMessage;
      return header && pane.gDBView.selection.count === 1
        ? pane.gFolder.name + ': ' + header.mime2DecodedSubject : null;`)
  }

  /** Titel des Fensters «Direkt Suche» */
  quickTitle(): Promise<string> {
    // Thunderbird hängt seinen eigenen Namen an
    return this.chrome(
      `return (quickWindow()?.document.title ?? '').replace(/ [–-] Mozilla Thunderbird.*$/, '');`,
    )
  }

  closeQuick(): Promise<void> {
    return this.chrome(`quickWindow()?.close();`)
  }

  isSearchBarVisible(): Promise<boolean> {
    return this.chrome(`
      const bar = mainWindow().document.querySelector('#unifiedToolbarContent > [item-id="search-bar"]');
      return Boolean(bar) && mainWindow().getComputedStyle(bar).display !== 'none';`)
  }

  /** Das installierte Add-in, wie Thunderbird es führt */
  addon(): Promise<{ version: string; isActive: boolean; isTemporary: boolean } | null> {
    return this.chrome(
      `const { AddonManager } = ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
      const addon = await AddonManager.getAddonByID(arguments[0]);
      return addon && { version: addon.version, isActive: addon.isActive, isTemporary: addon.temporarilyInstalled };`,
      [ADDON_ID],
    )
  }

  /** Legt viele gleichartige Mails in einem Zug an; gibt die Dauer in ms zurück */
  addManyMails(folder: string, count: number): Promise<number> {
    return this.chrome(
      `
      const [name, count] = arguments;
      const started = Date.now();
      const root = MailServices.accounts.localFoldersServer.rootFolder;
      if (!root.containsChildNamed(name)) root.createSubfolder(name, null);
      const folder = root.getChildNamed(name).QueryInterface(Ci.nsIMsgLocalMailFolder);
      const WORDS = ['Angebot', 'Rechnung', 'Termin', 'Protokoll', 'Lieferung', 'Vertrag', 'Mahnung', 'Reise', 'Budget', 'Sitzung', 'Bestellung', 'Garantie'];
      const PEOPLE = ['Anna Baumann', 'Luca Meier', 'Nora Huber', 'Elias Graf', 'Lea Vogel', 'Jan Roth', 'Mia Frei', 'Noah Suter'];
      const FIRMS = ['werkhof', 'bergbahn', 'seeblick', 'stadtwerk', 'druckerei', 'gartenbau'];
      const pick = (list, n) => list[n % list.length];
      for (let i = 0; i < count; i += 1) {
        const person = pick(PEOPLE, i * 7 + 3);
        const firm = pick(FIRMS, i * 5 + 1);
        const date = new Date(Date.now() - i * 3600_000 * 5).toUTCString();
        const subject = pick(WORDS, i) + ' ' + pick(WORDS, i * 3 + 5) + ' Nr. ' + i;
        const body = 'Guten Tag\\r\\n\\r\\nBetrifft ' + subject + '. ' + pick(WORDS, i * 11) + ' und ' + pick(WORDS, i * 13 + 2)
          + ' folgen. Kennwort menge' + i + '.\\r\\n\\r\\nFreundliche Gruesse\\r\\n' + person;
        folder.addMessage('Message-ID: <menge-' + i + '@' + firm + '.example>\\r\\nDate: ' + date
          + '\\r\\nFrom: ' + person + ' <' + person.toLowerCase().replace(' ', '.') + '@' + firm + '.example>'
          + '\\r\\nTo: Ben Muster <ben.muster@example.com>\\r\\nSubject: ' + subject
          + '\\r\\nMIME-Version: 1.0\\r\\nContent-Type: text/plain; charset=UTF-8\\r\\n\\r\\n' + body + '\\r\\n');
        if (i % 500 === 499) await new Promise((resolve) => mainWindow().setTimeout(resolve, 0));
      }
      return Date.now() - started;`,
      [folder, count],
      300_000,
    )
  }

  /** Wartet, bis der Such-Tab gezeigt wird und seine Seite steht */
  async waitForSearchTab(): Promise<void> {
    await this.waitFor('Such-Tab', async () => (await this.currentTab()).url.includes(SEARCH_PAGE))
    await this.waitFor('Suchseite', async () => (await this.count('input.q')) > 0)
  }

  /** Wartet, bis das Verzeichnis eingelesen und abgeglichen ist */
  async waitForReady(timeoutMs = 90_000): Promise<void> {
    await this.waitForText('.status .state', 'Verzeichnis aktuell', timeoutMs)
  }

  /** Tippt eine Suche und wartet auf ihr Ergebnis; gibt die Titel der Treffer zurück */
  async search(query: string): Promise<string[]> {
    await this.fill('input.q', query)
    await this.settled()
    return this.titles()
  }

  /** Wartet, bis die Liste zur Eingabe im Suchfeld gehört */
  async settled(): Promise<void> {
    await this.waitFor('Ergebnis zur Eingabe', () =>
      this.page<boolean>(
        `return content.document.querySelector('.tools')?.dataset.q === content.document.querySelector('input.q').value`,
      ),
    )
    await sleep(60)
  }

  /** Was der Rahmen mit der formatierten Mail zeigt; `null`: Es gibt (noch) keinen */
  mailFrame(): Promise<{
    text: string
    /** Zahl der hinterlegten Fundstellen und ihr Wortlaut */
    marks: number
    marked: string[]
    bold: number
    /** Schriftfarbe des ersten Absatzes: Die Gestaltung des Absenders gilt */
    color: string
    scripts: number
    /** Alles, was noch eine Adresse laden oder ansteuern könnte */
    loading: string[]
    height: number
  } | null> {
    return this.page(`
      const frame = content.document.querySelector('.mailframe');
      const doc = frame?.contentDocument;
      if (!doc?.body || !doc.body.childNodes.length) return null;
      const win = frame.contentWindow;
      const found = win.CSS.highlights.get('ls-find');
      const first = doc.querySelector('p');
      return {
        text: doc.body.textContent,
        marks: found?.size ?? 0,
        marked: found ? [...found].map((range) => range.toString()) : [],
        bold: doc.querySelectorAll('b').length,
        color: first ? win.getComputedStyle(first).color : '',
        scripts: doc.querySelectorAll('script').length,
        loading: [...doc.querySelectorAll('[src], [href], [onerror], [srcset]')]
          .filter((el) => !(el.getAttribute('src') ?? '').startsWith('data:'))
          .map((el) => el.outerHTML.slice(0, 80)),
        height: frame.clientHeight,
      };`)
  }

  titles(): Promise<string[]> {
    return this.texts('.row.entry .ti > .cut')
  }

  /** Wartet, bis die Liste genau diese Titel zeigt (Reihenfolge egal) */
  async waitForTitles(expected: string[], timeoutMs = 20_000): Promise<void> {
    const wanted = expected.toSorted().join(' | ')
    let last = ''
    await this.waitFor(
      `Titel «${wanted}»`,
      async () => {
        last = (await this.titles()).toSorted().join(' | ')
        return last === wanted
      },
      timeoutMs,
    ).catch((error: Error) => {
      throw new Error(`${error.message}\nzuletzt: ${last}`)
    })
  }

  total(): Promise<string> {
    return this.page(`return content.document.querySelector('.tools b')?.textContent ?? ''`)
  }
}
