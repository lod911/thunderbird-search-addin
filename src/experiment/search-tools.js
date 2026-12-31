// Läuft im Innern von Thunderbird, mit vollen Rechten. Drei Aufgaben: Termine und Aufgaben lesen
// und ändern (dafür gibt es keine Schnittstelle für Add-ins), Strg+F über den Sammlungen
// abfangen (Thunderbirds eigene Tasten gewinnen sonst) und Thunderbirds Suchfeld ausblenden.

/* global ExtensionCommon, ChromeUtils, Services, Cc, Ci */

var { cal } = ChromeUtils.importESModule('resource:///modules/calendar/calUtils.sys.mjs')
var { MailServices } = ChromeUtils.importESModule('resource:///modules/MailServices.sys.mjs')
var { CalEvent } = ChromeUtils.importESModule('resource:///modules/CalEvent.sys.mjs')
var { CalTodo } = ChromeUtils.importESModule('resource:///modules/CalTodo.sys.mjs')
var { AppConstants } = ChromeUtils.importESModule('resource://gre/modules/AppConstants.sys.mjs')
var { ExtensionSupport } = ChromeUtils.importESModule(
  'resource:///modules/ExtensionSupport.sys.mjs',
)
var { registerExtension, unregisterExtension, EXTENSION_PREFIX } = ChromeUtils.importESModule(
  'resource:///modules/CustomizableItems.sys.mjs',
)
var { getState, storeState } = ChromeUtils.importESModule(
  'resource:///modules/CustomizationState.mjs',
)

const MAIN_WINDOW = 'chrome://messenger/content/messenger.xhtml'
const LISTENER_ID = 'search-addin@lod911/find'

/**
 * Was am Hauptfenster eingerichtet ist, als JSON. Vor dem Hintergrundskript bekannt, damit beim
 * Start nichts aufblitzt.
 */
const CHROME_PREF = 'extensions.search-addin.chrome'
const OLD_PREFS = ['extensions.search-addin.hideSearchBar', 'extensions.search-addin.takeCtrlF']

const DEFAULT_CHROME = {
  takeCtrlF: true,
  forceQuickKey: true,
  quickKey: 'Ctrl+Shift+Space',
  hideSearchBar: false,
  hideQuickFilter: false,
  hideSearchMenus: false,
}

function readChrome() {
  try {
    return { ...DEFAULT_CHROME, ...JSON.parse(Services.prefs.getStringPref(CHROME_PREF, '{}')) }
  } catch {
    return { ...DEFAULT_CHROME }
  }
}

// Thunderbirds eigene Suche, je Einstellung: im Hauptfenster und in der Ansicht mit den Ordnern.
// Ändert Thunderbird einen dieser Namen, bleibt der Teil sichtbar; das stört niemanden.
const HIDDEN_PARTS = {
  hideSearchBar: { main: ['#unifiedToolbarContent > [item-id="search-bar"]'], pane: [] },
  hideQuickFilter: {
    main: [
      '#unifiedToolbarContent > [item-id="quick-filter-bar"]',
      '#appmenu_quickFilterBar',
      '#view_toolbars_popup_quickFilterBar',
    ],
    pane: ['#quick-filter-bar', '#threadPaneQuickFilterButton'],
  },
  hideSearchMenus: {
    main: ['#searchMailCmd', '#glodaSearchCmd', '#searchAddressesCmd', '#appmenu_searchCmd'],
    pane: ['#folderPaneContext-searchMessages'],
  },
}

const sheetFor = ({ main, pane }) => {
  const rule = (prefix, selectors) =>
    selectors.length
      ? `@-moz-document url-prefix("${prefix}") { ${selectors.join(',')} { display: none !important; } }`
      : ''
  const css = rule('chrome://messenger/', main) + rule('about:3pane', pane)
  return Services.io.newURI(`data:text/css,${encodeURIComponent(css)}`)
}

/** Wirkt sofort in allen offenen Fenstern, in beide Richtungen. */
function setHidden(parts, isHidden) {
  const sheets = Cc['@mozilla.org/content/style-sheet-service;1'].getService(
    Ci.nsIStyleSheetService,
  )
  const uri = sheetFor(parts)
  if (sheets.sheetRegistered(uri, sheets.USER_SHEET) === isHidden) return
  if (isHidden) sheets.loadAndRegisterSheet(uri, sheets.USER_SHEET)
  else sheets.unregisterSheet(uri, sheets.USER_SHEET)
}

function applyHidden(chrome) {
  for (const [name, parts] of Object.entries(HIDDEN_PARTS)) setHidden(parts, chrome[name] === true)
}

// ---------- Die Knöpfe in Thunderbirds oberer Leiste ----------
//
// «Direkt Suche» und «Suche» sind Elemente der Leiste wie Thunderbirds eigene: Sie stehen unter
// «Anpassen …» zur Wahl, je Bereich (Mail, Kalender, Adressbuch …) einzeln, und lassen sich dort
// verschieben und entfernen. Thunderbird kennt dafür nur einen Knopf je Add-in (`browser_action`).
// Darum meldet das Experiment zwei Elemente über dieselbe Stelle an, über die Thunderbird die
// Knöpfe von Add-ins führt, und füllt sie selbst.

const SVG = 'http://www.w3.org/2000/svg'

const TOOL_ITEMS = [
  {
    id: 'direkt-suche.search-addin@lod911',
    what: 'quick',
    label: 'Direkt Suche',
    title: 'Direkt Suche: kleines Fenster mit den besten Treffern',
  },
  {
    id: 'suche.search-addin@lod911',
    what: 'search',
    label: 'Suche',
    title: 'Suche: die grosse Suche als Tab, zuerst dort, wo du stehst',
  },
]
const itemIdOf = (item) => `${EXTENSION_PREFIX}${item.id}`
/** Elemente, die schon einmal in die angepassten Bereiche gesetzt wurden, als JSON-Liste */
const PLACED_PREF = 'extensions.search-addin.toolbarItems'
/** Merkmal am Fenster: Die Elemente der Leiste werden schon gefüllt */
const PATCHED = 'linusSucheFills'

/** Die Lupe, Knoten für Knoten gebaut: In Thunderbirds Fenster wird kein HTML-Text eingesetzt */
function lens(document, className) {
  const svg = document.createElementNS(SVG, 'svg')
  const set = (element, attributes) => {
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
    return element
  }
  set(svg, {
    class: className,
    width: '16',
    height: '16',
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.5',
    'stroke-linecap': 'round',
    'aria-hidden': 'true',
  })
  svg.append(
    set(document.createElementNS(SVG, 'circle'), { cx: '7', cy: '7', r: '4.5' }),
    set(document.createElementNS(SVG, 'path'), { d: 'm10.5 10.5 3.5 3.5' }),
  )
  return svg
}

/** Der Bereich für «Direkt Suche»; die Tabs von Linus-Kalender zählen wie Thunderbirds eigene */
function quickPlaceOf(win) {
  const info = win?.document.getElementById('tabmail')?.currentTabInfo
  switch (info?.mode?.name) {
    case 'mail3PaneTab':
    case 'mailMessageTab':
      return { area: 'mail', label: 'Mail' }
    case 'calendar':
      return { area: 'calendar', label: 'Kalender' }
    case 'tasks':
      return { area: 'tasks', label: 'Aufgaben' }
    case 'addressBookTab':
      return { area: 'addressbook', label: 'Adressbuch' }
    case 'contentTab': {
      const place = linusPlaceOf(info)
      if (place) return place
    }
  }
  return { area: 'all', label: '' }
}

/** Der Bereich, wenn der Tab Linus-Kalender oder Linus-Aufgaben zeigt; sonst null */
function linusPlaceOf(info) {
  if (info?.mode?.name !== 'contentTab') return null
  const uri = info.browser?.currentURI
  if (!uri?.schemeIs('moz-extension')) return null
  if (WebExtensionPolicy.getByHostname(uri.host)?.id !== 'calendar-addin@lod911') return null
  return uri.filePath.includes('tasks')
    ? { area: 'tasks', label: 'Linus-Aufgaben' }
    : { area: 'calendar', label: 'Linus-Kalender' }
}

/**
 * Liegt das Overlay von Linus-Mail-Viewer über dem Fenster? Dann gehören die Tasten ihm: Strg+F
 * sucht im gezeigten PDF, und dahinter geht nichts auf.
 */
const isUnderViewer = (win) => Boolean(win?.document.getElementById('linus-mail-viewer-overlay'))

/** «Ctrl+Shift+Space», wie Thunderbird das Kürzel eines Befehls nennt, gegen einen Tastendruck */
function matchesKey(event, shortcut) {
  if (!shortcut) return false
  const parts = shortcut.split('+')
  const key = parts.pop()
  const isMac = AppConstants.platform === 'macosx'
  const want = {
    ctrl: parts.includes(isMac ? 'MacCtrl' : 'Ctrl'),
    meta: parts.includes('Command') || (isMac && parts.includes('Ctrl')),
    alt: parts.includes('Alt'),
    shift: parts.includes('Shift'),
  }
  if (event.ctrlKey !== want.ctrl || event.metaKey !== want.meta) return false
  if (event.altKey !== want.alt || event.shiftKey !== want.shift) return false
  const CODES = { Space: 'Space', Comma: 'Comma', Period: 'Period', Home: 'Home', End: 'End' }
  if (CODES[key]) return event.code === CODES[key]
  return event.key.length === 1 ? event.key.toUpperCase() === key : event.key === key
}

const toMs = (date) => (date ? cal.dtz.dateTimeToJsDate(date).getTime() : 0)

const person = (who) =>
  who ? { name: who.commonName ?? '', email: (who.id ?? '').replace(/^mailto:/i, '') } : null

/** Bei einer Serie das nächste Vorkommen, sonst das letzte: Danach richtet sich das Datum */
function shownOccurrence(item) {
  const info = item.recurrenceInfo
  if (!info) return item
  try {
    const now = cal.dtz.now()
    return info.getNextOccurrence(now) ?? info.getPreviousOccurrence(now) ?? item
  } catch {
    return item
  }
}

const fileName = (attachment) => {
  try {
    const spec = attachment.uri?.spec ?? ''
    return decodeURIComponent(spec.split('/').pop() ?? '')
  } catch {
    return ''
  }
}

function describeItem(parent) {
  const isTask = parent.isTodo()
  const item = shownOccurrence(parent)
  const start = isTask ? (item.dueDate ?? item.entryDate) : item.startDate
  const end = isTask ? (item.dueDate ?? item.entryDate) : item.endDate
  return {
    id: parent.id,
    calendarId: parent.calendar.id,
    calendarName: parent.calendar.name,
    isTask,
    title: parent.title ?? '',
    startMs: toMs(start),
    endMs: toMs(end ?? start),
    isAllDay: Boolean(start?.isDate),
    location: parent.getProperty('LOCATION') ?? '',
    description: parent.descriptionText ?? '',
    categories: parent.getCategories(),
    organizer: person(parent.organizer),
    attendees: parent.getAttendees().map(person).filter(Boolean),
    isCompleted: isTask && parent.isCompleted,
    isSeries: Boolean(parent.recurrenceInfo),
    files: parent.getAttachments().map(fileName).filter(Boolean),
    isReadOnly: !cal.acl.isCalendarWritable(parent.calendar),
  }
}

async function listItems() {
  const out = []
  const filter = Ci.calICalendar.ITEM_FILTER_TYPE_ALL | Ci.calICalendar.ITEM_FILTER_COMPLETED_ALL
  for (const calendar of cal.manager.getCalendars()) {
    if (calendar.getProperty('disabled')) continue
    try {
      for await (const chunk of cal.iterate.streamValues(
        calendar.getItems(filter, 0, null, null),
      )) {
        for (const item of chunk) out.push(describeItem(item))
      }
    } catch (error) {
      console.error('[Linus-Suche] Kalender nicht gelesen', calendar.name, error)
    }
  }
  return out
}

async function findItem(calendarId, itemId) {
  const calendar = cal.manager.getCalendarById(calendarId)
  const item = calendar ? await calendar.getItem(itemId) : null
  if (!item) throw new ExtensionCommon.ExtensionError('Der Eintrag ist nicht mehr da.')
  return { calendar, item }
}

const mainWindow = () => Services.wm.getMostRecentWindow('mail:3pane')

const openTab = (win, mode) =>
  new Promise((resolve) => {
    win.document.getElementById('tabmail').openTab(mode, {})
    win.focus()
    // Die Ansicht ist nach dem Wechsel erst im nächsten Bild bereit
    win.requestAnimationFrame(() => win.setTimeout(resolve, 0))
  })

function findCard(contactId) {
  for (const directory of MailServices.ab.directories) {
    const card = directory.childCards.find((each) => each.UID === contactId)
    if (card) return card
  }
  return null
}

const READING = new Set(['messageBrowser', 'webBrowser', 'multiMessageBrowser'])

/**
 * Wo der User steht. null heisst: Hier gehört Strg+F Thunderbird, etwa beim Lesen einer Mail
 * oder in einem Tab, der selbst sucht.
 */
function placeOf(win, extension) {
  const tabmail = win.document.getElementById('tabmail')
  const mode = tabmail?.currentTabInfo?.mode?.name
  switch (mode) {
    case 'mail3PaneTab': {
      const pane = tabmail.currentAbout3Pane
      if (READING.has(pane?.document.activeElement?.id)) return null
      const folder = pane?.gFolder
      if (!folder || folder.isServer || folder.getFlag(Ci.nsMsgFolderFlags.Virtual)) {
        return { kind: 'all' }
      }
      return { kind: 'folder', folder: extension.folderManager.convert(folder) }
    }
    case 'calendar':
      return { kind: 'calendar' }
    case 'tasks':
      return { kind: 'tasks' }
    case 'addressBookTab':
      return { kind: 'addressbook' }
    default:
      return null
  }
}

/** Bleibt das Ende eines Downloads aus (abgebrochen, Verbindung weg), zählt er danach nicht mehr */
const DOWNLOAD_LIMIT_MS = 120_000

/** Merkt, in welchen Ordnern Thunderbird gerade von selbst Mails herunterlädt */
class Downloads {
  running = new Map()
  isWatching = false
  // Thunderbird ruft alle Funktionen dieser Schnittstelle auf; gebraucht werden nur drei
  listener = {
    QueryInterface: ChromeUtils.generateQI(['nsIAutoSyncMgrListener']),
    onStateChanged() {},
    onFolderAddedIntoQ() {},
    onFolderRemovedFromQ() {},
    onDownloadStarted: (folder) => {
      this.running.set(folder.URI, { server: folder.server, at: Date.now() })
    },
    onDownloadCompleted: (folder) => this.running.delete(folder.URI),
    onDownloadError: (folder) => this.running.delete(folder.URI),
    onDiscoveryQProcessed() {},
    onAutoSyncInitiated() {},
  }

  get manager() {
    return Cc['@mozilla.org/imap/autosyncmgr;1'].getService(Ci.nsIAutoSyncManager)
  }

  watch() {
    if (this.isWatching) return
    this.manager.addListener(this.listener)
    this.isWatching = true
  }

  unwatch() {
    if (!this.isWatching) return
    this.manager.removeListener(this.listener)
    this.isWatching = false
    this.running.clear()
  }

  busyAccounts() {
    const servers = new Set()
    for (const [uri, { server, at }] of this.running) {
      if (Date.now() - at > DOWNLOAD_LIMIT_MS) this.running.delete(uri)
      else servers.add(server.key)
    }
    return MailServices.accounts.accounts
      .filter(({ incomingServer: server }) => {
        if (!server) return false
        return (
          servers.has(server.key) ||
          server.serverBusy ||
          server.rootFolder.descendants.some((folder) => folder.gettingNewMessages)
        )
      })
      .map((account) => account.key)
  }
}

/** Zeit seit der letzten Eingabe; `null`, wo das System sie nicht nennt */
function idleMs() {
  try {
    return Cc['@mozilla.org/widget/useridleservice;1'].getService(Ci.nsIUserIdleService).idleTime
  } catch {
    return null
  }
}

/** Lokale Ordner und POP3 haben jede Mail ganz, IMAP nur die heruntergeladenen */
const isOnDevice = ({ folder, messageKey }) =>
  Boolean(folder) && (folder.server.type !== 'imap' || folder.hasMsgOffline(messageKey))

// biome-ignore lint/correctness/noUnusedVariables: Thunderbird sucht die Klasse unter diesem Namen
var searchTools = class extends ExtensionCommon.ExtensionAPI {
  findListeners = new Set()
  quickListeners = new Set()
  calendarListeners = new Set()
  isWatching = false
  isObservingCalendars = false
  chrome = readChrome()
  downloads = new Downloads()

  fireQuick(win, source) {
    const details = { source, ...quickPlaceOf(win) }
    for (const fire of this.quickListeners) fire.async(details)
  }

  onKeyDown = (event) => {
    const win = event.currentTarget
    if (isUnderViewer(win)) return
    const { chrome } = this
    const isAccel = AppConstants.platform === 'macosx' ? event.metaKey : event.ctrlKey
    const letter = event.key.toLowerCase()
    // Die Taste für «Direkt Suche» gewinnt auch dort, wo Thunderbird sie selbst nutzt (in der
    // Nachrichtenliste hebt Strg+Umschalt+Leertaste sonst die Auswahl auf). Thunderbirds Tasten
    // zu einem ausgeblendeten Suchfeld führen ebenfalls hierher, statt ins Leere.
    const isQuick =
      (chrome.forceQuickKey && matchesKey(event, chrome.quickKey)) ||
      (isAccel && !event.altKey && letter === 'k' && !event.shiftKey && chrome.hideSearchBar) ||
      (isAccel && !event.altKey && letter === 'k' && event.shiftKey && chrome.hideQuickFilter)
    if (isQuick && this.quickListeners.size) {
      event.preventDefault()
      event.stopPropagation()
      this.fireQuick(win, 'key')
      return
    }
    if (!isAccel || event.altKey || letter !== 'f') return
    if (!chrome.takeCtrlF) return
    // In Linus-Kalender und Linus-Aufgaben öffnet Strg+F die Direkt Suche, mit dem Bereich
    // vorbelegt; sonst käme dort Thunderbirds «Seite durchsuchen»
    const tab = win.document.getElementById('tabmail')?.currentTabInfo
    if (!event.shiftKey && this.quickListeners.size && linusPlaceOf(tab)) {
      event.preventDefault()
      event.stopPropagation()
      this.fireQuick(win, 'key')
      return
    }
    if (!this.findListeners.size) return
    // Strg+Umschalt+F sucht von überall aus in allem
    const place = event.shiftKey ? { kind: 'all' } : placeOf(win, this.extension)
    if (!place) return
    event.preventDefault()
    event.stopPropagation()
    for (const fire of this.findListeners) fire.async(place)
  }

  /** Füllt ein Element der Leiste, wenn es eines von Linus-Suche ist */
  fillItem(element) {
    const item = TOOL_ITEMS.find((each) => itemIdOf(each) === element.getAttribute('item-id'))
    const live = element.querySelector(':scope > .live-content')
    if (!item || !live || live.firstElementChild) return
    const document = element.ownerDocument
    const win = document.defaultView
    element.details = { allowMultiple: false, spaces: [] }
    element.classList.add('linus-suche')
    // Ein gewöhnlicher Knopf mit Thunderbirds Klassen: Er sieht aus wie die anderen der Leiste,
    // braucht aber Thunderbirds eigenes Knopf-Element nicht, das erst mit dem ersten solchen
    // Knopf geladen wird. Die Lupe ist eine Zeichnung in der Schriftfarbe: Ein Bild aus dem
    // Add-in bliebe im dunklen Thema schwarz.
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'unified-toolbar-button button'
    button.title = item.title
    button.dataset.linusSuche = item.what
    const text = document.createElement('span')
    text.className = 'button-label'
    text.textContent = item.label
    button.append(lens(document, 'button-icon'), text)
    // Wie Thunderbirds Knöpfe: Ein Klick nimmt dem Fenster nicht den Fokus
    button.addEventListener('mousedown', (event) => event.preventDefault())
    button.addEventListener('click', () => this.onItemClick(win, item.what))
    live.append(button)
    if (element.disabled) element.attributeChangedCallback('disabled')
    if (element.hasAttribute('tabindex')) element.attributeChangedCallback('tabindex')
    const label = element.querySelector(':scope > .preview .preview-label')
    if (label) {
      label.textContent = item.label
      label.title = item.label
    }
    element
      .querySelector(':scope > .preview .preview-icon')
      ?.replaceWith(lens(document, 'preview-icon'))
  }

  /**
   * Lässt das Fenster die Elemente von Linus-Suche füllen, sobald Thunderbird eines anlegt.
   * Thunderbird setzt in jedes neue Element zuerst dessen Gerüst ein (`append`); gleich danach
   * kommt der Knopf hinein. Die Funktion, die ein Element beim Einhängen aufruft, lässt sich
   * dafür nicht nehmen: Das Fenster merkt sie sich, wenn es die Art des Elements kennenlernt.
   */
  watchItems(win) {
    void win.customElements.whenDefined('customizable-element').then(() => {
      if (!this.isWatching) return
      const proto = win.customElements.get('customizable-element').prototype
      if (!Object.hasOwn(proto, PATCHED)) {
        const fill = (element) => {
          try {
            this.fillItem(element)
          } catch (error) {
            console.error('[Linus-Suche] Element der Leiste', error)
          }
        }
        const { append } = win.Element.prototype
        proto[PATCHED] = true
        proto.append = function appendAndFill(...nodes) {
          append.apply(this, nodes)
          fill(this)
        }
      }
      for (const element of win.document.querySelectorAll('li[is="customizable-element"]')) {
        this.fillItem(element)
      }
    })
  }

  unwatchItems(win) {
    const proto = win.customElements?.get('customizable-element')?.prototype
    if (!proto || !Object.hasOwn(proto, PATCHED)) return
    delete proto.append
    delete proto[PATCHED]
  }

  /**
   * Meldet die beiden Elemente bei Thunderbird an. In Bereichen, die der User nie angepasst hat,
   * stehen sie damit am Ende der Leiste; in angepasste setzt sie das Experiment ein einziges Mal,
   * danach gilt, was der User unter «Anpassen …» wählt.
   */
  async registerItems() {
    for (const item of TOOL_ITEMS) await registerExtension(item.id, [])
    this.hasItems = true
    if (!this.isWatching) {
      this.unregisterItems()
      return
    }
    let placed = []
    try {
      placed = JSON.parse(Services.prefs.getStringPref(PLACED_PREF, '[]'))
    } catch {
      placed = []
    }
    const state = getState()
    let isChanged = false
    for (const item of TOOL_ITEMS) {
      if (placed.includes(item.id)) continue
      placed.push(item.id)
      for (const [space, items] of Object.entries(state)) {
        if (space === 'default' || !Array.isArray(items) || items.includes(itemIdOf(item))) continue
        items.push(itemIdOf(item))
        isChanged = true
      }
    }
    Services.prefs.setStringPref(PLACED_PREF, JSON.stringify(placed))
    if (isChanged) storeState(state)
    else Services.obs.notifyObservers(null, 'unified-toolbar-state-change')
  }

  unregisterItems() {
    if (!this.hasItems) return
    this.hasItems = false
    for (const item of TOOL_ITEMS) unregisterExtension(item.id)
    Services.obs.notifyObservers(null, 'unified-toolbar-state-change')
  }

  onItemClick(win, what) {
    if (what === 'quick') {
      this.fireQuick(win, 'button')
      return
    }
    const place = placeOf(win, this.extension) ?? { kind: 'all' }
    for (const fire of this.findListeners) fire.async(place)
  }

  eachMainWindow(run) {
    for (const win of Services.wm.getEnumerator('mail:3pane')) {
      if (win.document.readyState === 'complete') run(win)
    }
  }

  applyChrome(options) {
    const known = Object.fromEntries(
      Object.keys(DEFAULT_CHROME)
        .filter((key) => typeof options?.[key] === typeof DEFAULT_CHROME[key])
        .map((key) => [key, options[key]]),
    )
    this.chrome = { ...this.chrome, ...known }
    Services.prefs.setStringPref(CHROME_PREF, JSON.stringify(this.chrome))
    for (const old of OLD_PREFS) Services.prefs.clearUserPref(old)
    applyHidden(this.chrome)
  }

  calendarChanged = () => {
    for (const fire of this.calendarListeners) fire.async()
  }

  calendarObserver = {
    QueryInterface: ChromeUtils.generateQI(['calIObserver']),
    onStartBatch() {},
    onEndBatch() {},
    onLoad: () => this.calendarChanged(),
    onAddItem: () => this.calendarChanged(),
    onModifyItem: () => this.calendarChanged(),
    onDeleteItem: () => this.calendarChanged(),
    onError() {},
    onPropertyChanged: () => this.calendarChanged(),
    onPropertyDeleting() {},
  }

  managerObserver = {
    QueryInterface: ChromeUtils.generateQI(['calICalendarManagerObserver']),
    onCalendarRegistered: () => this.calendarChanged(),
    onCalendarUnregistering: () => this.calendarChanged(),
    onCalendarDeleting() {},
  }

  observeCalendars(isWanted) {
    if (isWanted === this.isObservingCalendars) return
    this.isObservingCalendars = isWanted
    if (isWanted) {
      cal.manager.addCalendarObserver(this.calendarObserver)
      cal.manager.addObserver(this.managerObserver)
    } else {
      cal.manager.removeCalendarObserver(this.calendarObserver)
      cal.manager.removeObserver(this.managerObserver)
    }
  }

  /** Mit dem Add-in (`events` im Manifest), noch vor dem Hintergrundskript */
  onStartup() {
    if (this.isWatching) return
    this.isWatching = true
    applyHidden(this.chrome)
    this.downloads.watch()
    // Beim Start von Thunderbird gibt es das Hauptfenster erst als leere Hülle: Der Wächter
    // meldet es, sobald es fertig geladen ist, und ebenso jedes spätere.
    ExtensionSupport.registerWindowListener(LISTENER_ID, {
      chromeURLs: [MAIN_WINDOW],
      onLoadWindow: (win) => {
        win.addEventListener('keydown', this.onKeyDown, true)
        this.watchItems(win)
      },
    })
    void this.registerItems().catch((error) =>
      console.error('[Linus-Suche] Knöpfe der Leiste nicht angemeldet', error),
    )
  }

  /** Add-in deaktiviert, entfernt oder aktualisiert: nichts zurücklassen */
  onShutdown(isAppShutdown) {
    if (!this.isWatching) return
    this.isWatching = false
    ExtensionSupport.unregisterWindowListener(LISTENER_ID)
    this.downloads.unwatch()
    if (isAppShutdown) return
    this.observeCalendars(false)
    for (const parts of Object.values(HIDDEN_PARTS)) setHidden(parts, false)
    for (const win of Services.wm.getEnumerator(null)) {
      win.removeEventListener('keydown', this.onKeyDown, true)
      this.unwatchItems(win)
    }
    this.unregisterItems()
  }

  getAPI(context) {
    this.onStartup()
    const { extension } = context
    return {
      searchTools: {
        listItems,
        async setTaskCompleted(calendarId, itemId, isCompleted) {
          const { calendar, item } = await findItem(calendarId, itemId)
          const changed = item.clone()
          changed.isCompleted = isCompleted
          if (!isCompleted) changed.percentComplete = 0
          await calendar.modifyItem(changed, item)
        },
        async deleteItem(calendarId, itemId) {
          const { calendar, item } = await findItem(calendarId, itemId)
          const ics = item.icalString
          await calendar.deleteItem(item)
          return ics
        },
        async restoreItem(calendarId, ics, isTask) {
          const calendar = cal.manager.getCalendarById(calendarId)
          if (!calendar) throw new ExtensionCommon.ExtensionError('Der Kalender ist nicht mehr da.')
          await calendar.addItem(isTask ? new CalTodo(ics) : new CalEvent(ics))
        },
        async openItem(calendarId, itemId) {
          const { item } = await findItem(calendarId, itemId)
          const win = mainWindow()
          win.focus()
          win.modifyEventWithDialog(item, true)
        },
        async showItem(calendarId, itemId) {
          const { item } = await findItem(calendarId, itemId)
          const win = mainWindow()
          if (item.isTodo()) {
            await openTab(win, 'tasks')
            return
          }
          await openTab(win, 'calendar')
          const shown = shownOccurrence(item)
          win.goToDate(shown.startDate)
          try {
            win.currentView().setSelectedItems([shown], true)
          } catch {
            // Der Tag ist gewählt; die Markierung des Termins ist nur eine Zugabe
          }
        },
        async openContact(contactId) {
          const card = findCard(contactId)
          if (!card) throw new ExtensionCommon.ExtensionError('Der Kontakt ist nicht mehr da.')
          await mainWindow().toAddressBook(['cmd_displayContact', card])
        },
        async currentPlace() {
          const win = mainWindow()
          return (win && placeOf(win, extension)) ?? { kind: 'all' }
        },
        // Die Zeile mit der Adresse `moz-extension://…` über dem Such-Tab: Thunderbirds eigener
        // Schalter am Tab, andere Tabs bleiben unberührt
        async hideAddressBar() {
          const root = context.xulBrowser?.closest('.contentTabInstance')
          if (!root?.querySelector('.contentTabToolbox')) return false
          root.setAttribute('tabtoolbar', 'false')
          return true
        },
        mailActivity: async () => ({ busy: this.downloads.busyAccounts(), idleMs: idleMs() }),
        async localMessages(ids) {
          return ids.filter((id) => {
            const header = extension.messageManager.get(id)
            return header ? isOnDevice(header) : false
          })
        },
        // Ein Wechsel des Tabs lässt den Fokus in Thunderbirds Fenster, etwa in der Liste der
        // Mails. Erst mit dem Fokus auf der Seite landet, was der User tippt, im Suchfeld.
        async focusTab(tabId) {
          const browser = extension.tabManager.get(tabId)?.browser
          if (!browser) return false
          browser.ownerDocument.defaultView.focus()
          browser.focus()
          return true
        },
        setChrome: async (options) => {
          this.applyChrome(options)
        },
        async quickPlace() {
          return quickPlaceOf(mainWindow())
        },
        // Tastenkürzel von Add-ins löst Thunderbird selbst aus, an `onKeyDown` vorbei
        async isViewerInFront() {
          return isUnderViewer(Services.wm.getMostRecentWindow(null))
        },
        onQuick: new ExtensionCommon.EventManager({
          context,
          name: 'searchTools.onQuick',
          register: (fire) => {
            this.quickListeners.add(fire)
            return () => this.quickListeners.delete(fire)
          },
        }).api(),
        onFind: new ExtensionCommon.EventManager({
          context,
          name: 'searchTools.onFind',
          register: (fire) => {
            this.findListeners.add(fire)
            return () => this.findListeners.delete(fire)
          },
        }).api(),
        onCalendarChanged: new ExtensionCommon.EventManager({
          context,
          name: 'searchTools.onCalendarChanged',
          register: (fire) => {
            this.calendarListeners.add(fire)
            this.observeCalendars(true)
            return () => {
              this.calendarListeners.delete(fire)
              this.observeCalendars(this.calendarListeners.size > 0)
            }
          },
        }).api(),
      },
    }
  }
}
