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

/** Vor dem Hintergrundskript bekannt, damit beim Start nichts aufblitzt */
const HIDE_PREF = 'extensions.search-addin.hideSearchBar'
const TAKE_PREF = 'extensions.search-addin.takeCtrlF'

// Ändert Thunderbird diesen Namen, bleibt das Suchfeld sichtbar; das stört niemanden
const SEARCH_BAR = '#unifiedToolbarContent > [item-id="search-bar"]'

const sheetFor = (selectors) => {
  const css = `@-moz-document url-prefix("chrome://messenger/") {
    ${selectors} { display: none !important; }
  }`
  return Services.io.newURI(`data:text/css,${encodeURIComponent(css)}`)
}

/** Wirkt sofort in allen offenen Fenstern, in beide Richtungen. */
function setHidden(selectors, isHidden) {
  const sheets = Cc['@mozilla.org/content/style-sheet-service;1'].getService(
    Ci.nsIStyleSheetService,
  )
  const uri = sheetFor(selectors)
  if (sheets.sheetRegistered(uri, sheets.USER_SHEET) === isHidden) return
  if (isHidden) sheets.loadAndRegisterSheet(uri, sheets.USER_SHEET)
  else sheets.unregisterSheet(uri, sheets.USER_SHEET)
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
  calendarListeners = new Set()
  isWatching = false
  isObservingCalendars = false

  onKeyDown = (event) => {
    if (!this.findListeners.size) return
    const isAccel = AppConstants.platform === 'macosx' ? event.metaKey : event.ctrlKey
    if (!isAccel || event.altKey || event.key.toLowerCase() !== 'f') return
    if (!Services.prefs.getBoolPref(TAKE_PREF, true)) return
    const win = event.currentTarget
    // Strg+Umschalt+F sucht von überall aus in allem
    const place = event.shiftKey ? { kind: 'all' } : placeOf(win, this.extension)
    if (!place) return
    event.preventDefault()
    event.stopPropagation()
    for (const fire of this.findListeners) fire.async(place)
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
    setHidden(SEARCH_BAR, Services.prefs.getBoolPref(HIDE_PREF, false))
    // Beim Start von Thunderbird gibt es das Hauptfenster erst als leere Hülle: Der Wächter
    // meldet es, sobald es fertig geladen ist, und ebenso jedes spätere.
    ExtensionSupport.registerWindowListener(LISTENER_ID, {
      chromeURLs: [MAIN_WINDOW],
      onLoadWindow: (win) => win.addEventListener('keydown', this.onKeyDown, true),
    })
  }

  /** Add-in deaktiviert, entfernt oder aktualisiert: nichts zurücklassen */
  onShutdown(isAppShutdown) {
    if (!this.isWatching) return
    this.isWatching = false
    ExtensionSupport.unregisterWindowListener(LISTENER_ID)
    if (isAppShutdown) return
    this.observeCalendars(false)
    setHidden(SEARCH_BAR, false)
    for (const win of Services.wm.getEnumerator(null)) {
      win.removeEventListener('keydown', this.onKeyDown, true)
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
        async setTakeover(isOn) {
          Services.prefs.setBoolPref(TAKE_PREF, isOn)
        },
        async setSearchBarHidden(isHidden) {
          Services.prefs.setBoolPref(HIDE_PREF, isHidden)
          setHidden(SEARCH_BAR, isHidden)
        },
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
