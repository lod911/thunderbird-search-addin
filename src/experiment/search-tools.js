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
  showQuickField: true,
  showQuickButton: true,
  showSearchButton: true,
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

// ---------- Die drei Teile in Thunderbirds oberer Leiste ----------

const XHTML = 'http://www.w3.org/1999/xhtml'
const BAR_ID = 'linus-suche-bar'
const SVG = 'http://www.w3.org/2000/svg'

/** Die Lupe, Knoten für Knoten gebaut: In Thunderbirds Fenster wird kein HTML-Text eingesetzt */
function lens(document) {
  const svg = document.createElementNS(SVG, 'svg')
  const set = (element, attributes) => {
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
    return element
  }
  set(svg, {
    width: '14',
    height: '14',
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.6',
    'stroke-linecap': 'round',
    'aria-hidden': 'true',
  })
  svg.append(
    set(document.createElementNS(SVG, 'circle'), { cx: '7', cy: '7', r: '4.5' }),
    set(document.createElementNS(SVG, 'path'), { d: 'm10.5 10.5 3.5 3.5' }),
  )
  return svg
}
const BAR_CSS = `
#${BAR_ID} { display: flex; align-items: center; gap: 4px; margin-inline: 6px; -moz-window-dragging: no-drag; }
#${BAR_ID}:empty { display: none; }
#${BAR_ID} button {
  appearance: none; display: inline-flex; align-items: center; gap: 6px; height: 28px;
  padding: 0 9px; margin: 0; border: 1px solid transparent; border-radius: 4px;
  background: transparent; color: inherit; font: inherit; font-size: 1rem; white-space: nowrap;
}
#${BAR_ID} button:hover { background: color-mix(in srgb, currentColor 12%, transparent); }
#${BAR_ID} button:focus-visible { outline: 2px solid var(--focus-outline-color, AccentColor); outline-offset: 1px; }
#${BAR_ID} button[hidden] { display: none; }
#${BAR_ID} #linus-suche-field {
  width: 230px; justify-content: flex-start; cursor: text;
  border-color: color-mix(in srgb, currentColor 30%, transparent);
  background: var(--toolbar-field-background-color, Field); color: var(--toolbar-field-color, FieldText);
}
#${BAR_ID} #linus-suche-field:hover { border-color: color-mix(in srgb, currentColor 55%, transparent); }
#${BAR_ID} #linus-suche-field span { opacity: 0.7; flex: 1; text-align: start; overflow: hidden; text-overflow: ellipsis; }
@media (max-width: 1100px) { #${BAR_ID} #linus-suche-field { width: 150px; } #${BAR_ID} .label { display: none; } }
`

const BAR_PARTS = [
  {
    id: 'linus-suche-field',
    show: 'showQuickField',
    text: 'Direkt suchen …',
    title: 'Direkt suchen: ein Klick öffnet die Eingabe hier',
  },
  {
    id: 'linus-suche-quick',
    show: 'showQuickButton',
    text: 'Direkt suchen',
    title: 'Direkt suchen: kleines Fenster mit den besten Treffern',
  },
  {
    id: 'linus-suche-search',
    show: 'showSearchButton',
    text: 'Suche',
    title: 'Suche: die grosse Suche als Tab, zuerst dort, wo du stehst',
  },
]

/** Wo ein Teil der Leiste am Bildschirm steht, damit «Direkt suchen» sich darunter öffnet */
function anchorOf(win, element) {
  const rect = element.getBoundingClientRect()
  return {
    left: Math.round(win.mozInnerScreenX + rect.left),
    top: Math.round(win.mozInnerScreenY + rect.bottom + 4),
    width: Math.round(rect.width),
  }
}

/** Der Bereich für «Direkt suchen»; die Tabs von Linus-Kalender zählen wie Thunderbirds eigene */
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
      const uri = info.browser?.currentURI
      if (!uri?.schemeIs('moz-extension')) break
      if (WebExtensionPolicy.getByHostname(uri.host)?.id !== 'calendar-addin@lod911') break
      return uri.filePath.includes('tasks')
        ? { area: 'tasks', label: 'Linus-Aufgaben' }
        : { area: 'calendar', label: 'Linus-Kalender' }
    }
  }
  return { area: 'all', label: '' }
}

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

// biome-ignore lint/correctness/noUnusedVariables: Thunderbird sucht die Klasse unter diesem Namen
var searchTools = class extends ExtensionCommon.ExtensionAPI {
  findListeners = new Set()
  quickListeners = new Set()
  calendarListeners = new Set()
  isWatching = false
  isObservingCalendars = false
  chrome = readChrome()

  fireQuick(win, source, anchor) {
    const details = { source, ...quickPlaceOf(win), ...(anchor && { anchor }) }
    for (const fire of this.quickListeners) fire.async(details)
  }

  onKeyDown = (event) => {
    const win = event.currentTarget
    const { chrome } = this
    const isAccel = AppConstants.platform === 'macosx' ? event.metaKey : event.ctrlKey
    const letter = event.key.toLowerCase()
    // Die Taste für «Direkt suchen» gewinnt auch dort, wo Thunderbird sie selbst nutzt (in der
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
    if (!this.findListeners.size) return
    if (!isAccel || event.altKey || letter !== 'f') return
    if (!chrome.takeCtrlF) return
    // Strg+Umschalt+F sucht von überall aus in allem
    const place = event.shiftKey ? { kind: 'all' } : placeOf(win, this.extension)
    if (!place) return
    event.preventDefault()
    event.stopPropagation()
    for (const fire of this.findListeners) fire.async(place)
  }

  /** Baut die drei Teile in die obere Leiste des Fensters, oder gleicht sie dem Stand an */
  syncBar(win) {
    const { document } = win
    const toolbar = document.getElementById('unifiedToolbar')
    if (!toolbar) return
    let bar = document.getElementById(BAR_ID)
    if (!bar) {
      bar = document.createElementNS(XHTML, 'div')
      bar.id = BAR_ID
      const style = document.createElementNS(XHTML, 'style')
      style.textContent = BAR_CSS
      bar.append(style)
      for (const part of BAR_PARTS) {
        const button = document.createElementNS(XHTML, 'button')
        button.id = part.id
        button.type = 'button'
        button.title = part.title
        const label = document.createElementNS(XHTML, 'span')
        // Im Suchfeld bleibt der Text auch im schmalen Fenster stehen
        if (part.id !== 'linus-suche-field') label.className = 'label'
        label.textContent = part.text
        button.append(lens(document), label)
        button.addEventListener('click', () => this.onBarClick(win, part.id, button))
        bar.append(button)
      }
      const before = document.getElementById('notification-popup-box')
      toolbar.insertBefore(bar, before?.parentNode === toolbar ? before : null)
    }
    for (const part of BAR_PARTS) {
      document.getElementById(part.id)?.toggleAttribute('hidden', this.chrome[part.show] !== true)
    }
  }

  onBarClick(win, id, button) {
    if (id === 'linus-suche-search') {
      const place = placeOf(win, this.extension) ?? { kind: 'all' }
      for (const fire of this.findListeners) fire.async(place)
      return
    }
    const isField = id === 'linus-suche-field'
    this.fireQuick(win, isField ? 'field' : 'button', isField ? anchorOf(win, button) : null)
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
    this.eachMainWindow((win) => this.syncBar(win))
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
    // Beim Start von Thunderbird gibt es das Hauptfenster erst als leere Hülle: Der Wächter
    // meldet es, sobald es fertig geladen ist, und ebenso jedes spätere.
    ExtensionSupport.registerWindowListener(LISTENER_ID, {
      chromeURLs: [MAIN_WINDOW],
      onLoadWindow: (win) => {
        win.addEventListener('keydown', this.onKeyDown, true)
        this.syncBar(win)
      },
    })
  }

  /** Add-in deaktiviert, entfernt oder aktualisiert: nichts zurücklassen */
  onShutdown(isAppShutdown) {
    if (!this.isWatching) return
    this.isWatching = false
    ExtensionSupport.unregisterWindowListener(LISTENER_ID)
    if (isAppShutdown) return
    this.observeCalendars(false)
    for (const parts of Object.values(HIDDEN_PARTS)) setHidden(parts, false)
    for (const win of Services.wm.getEnumerator(null)) {
      win.removeEventListener('keydown', this.onKeyDown, true)
      win.document.getElementById(BAR_ID)?.remove()
    }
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
        setChrome: async (options) => {
          this.applyChrome(options)
        },
        async quickPlace() {
          return quickPlaceOf(mainWindow())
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
