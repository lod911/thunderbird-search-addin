// Der Teil von Thunderbirds Schnittstellen, den Linus-Suche braucht, mit eigenen schmalen Typen:
// So steht an einem Ort, worauf sich das Add-in verlässt.

export interface TbFolder {
  id?: string
  accountId: string
  path: string
  name?: string
  /** Manifest V2 */
  type?: string
  specialUse?: string[]
  /** Gespeicherte Suche, auch «Gruppierte Ordner» und Schlagwort-Ordner */
  isVirtual?: boolean
  subFolders?: TbFolder[]
}

export interface TbAccount {
  id: string
  name: string
  type: string
  folders?: TbFolder[]
  rootFolder?: TbFolder
  identities: { id?: string; email: string }[]
}

export interface TbHeader {
  id: number
  date: Date
  author: string
  recipients: string[]
  ccList: string[]
  bccList: string[]
  subject: string
  read: boolean
  flagged: boolean
  junk: boolean
  tags: string[]
  folder?: TbFolder
  headerMessageId: string
  size: number
}

export interface TbPart {
  contentType?: string
  body?: string
  name?: string
  partName?: string
  size?: number
  headers?: Record<string, string[]>
  parts?: TbPart[]
}

export interface TbList {
  id: string | null
  messages: TbHeader[]
}

export interface TbContact {
  id: string
  type: string
  properties: Record<string, string | undefined>
}

export interface TbBook {
  id: string
  name: string
  contacts?: TbContact[]
}

export interface TbItem {
  id: string
  calendarId: string
  calendarName: string
  isTask: boolean
  title: string
  startMs: number
  endMs: number
  isAllDay: boolean
  location: string
  description: string
  categories: string[]
  organizer: { name: string; email: string } | null
  attendees: { name: string; email: string }[]
  isCompleted: boolean
  isSeries: boolean
  files: string[]
  isReadOnly: boolean
}

/** Wo der User steht, wenn er Strg+F drückt */
export type Place =
  | { kind: 'all' }
  | { kind: 'folder'; folder: TbFolder }
  | { kind: 'calendar' }
  | { kind: 'tasks' }
  | { kind: 'addressbook' }

/** Der Bereich für «Direkt Suche»; `label` leer: überall */
export interface QuickPlace {
  area: 'mail' | 'calendar' | 'tasks' | 'addressbook' | 'all'
  label: string
}

export interface QuickDetails extends QuickPlace {
  source: 'key' | 'button'
}

/** Was das Experiment am Hauptfenster einrichtet */
export interface ChromeOptions {
  takeCtrlF: boolean
  forceQuickKey: boolean
  /** Das Kürzel für «Direkt Suche», wie Thunderbird es führt, etwa «Ctrl+Shift+Space» */
  quickKey: string
  hideSearchBar: boolean
  hideQuickFilter: boolean
  hideSearchMenus: boolean
}

interface TbEvent<Listener> {
  addListener(listener: Listener, ...extra: unknown[]): void
}

export interface TbTab {
  id?: number
  windowId?: number
  url?: string
  active?: boolean
  type?: string
  mailTab?: boolean
}

export interface TbWindow {
  id?: number
  left?: number
  top?: number
  width?: number
  height?: number
  type?: string
}

export interface TbPort {
  name: string
  sender?: { tab?: TbTab }
  postMessage(message: unknown): void
  disconnect(): void
  onMessage: TbEvent<(message: unknown) => void>
  onDisconnect: TbEvent<() => void>
}

export interface Tb {
  accounts: {
    list(includeFolders: boolean): Promise<TbAccount[]>
    getDefault(includeFolders: boolean): Promise<TbAccount | null>
  }
  folders: {
    onCreated: TbEvent<() => void>
    onRenamed: TbEvent<() => void>
    onMoved: TbEvent<() => void>
    onDeleted: TbEvent<() => void>
    /** `info` nennt nur, was sich geändert hat */
    onFolderInfoChanged: TbEvent<(folder: TbFolder, info?: { totalMessageCount?: number }) => void>
  }
  messages: {
    query(info: Record<string, unknown>): Promise<TbList>
    continueList(id: string): Promise<TbList>
    get(id: number): Promise<TbHeader>
    getFull(id: number, options?: { decrypt?: boolean }): Promise<TbPart>
    getAttachmentFile(id: number, partName: string): Promise<File>
    openAttachment(id: number, partName: string, tabId: number): Promise<void>
    tags?: { list?(): Promise<{ key: string; tag: string }[]> }
    listTags?: () => Promise<{ key: string; tag: string }[]>
    onNewMailReceived: TbEvent<(folder: TbFolder, list: TbList) => void>
    onUpdated: TbEvent<(header: TbHeader) => void>
    onMoved: TbEvent<(original: TbList, moved: TbList) => void>
    onCopied: TbEvent<(original: TbList, copied: TbList) => void>
    onDeleted: TbEvent<(list: TbList) => void>
  }
  addressBooks: { list(complete: boolean): Promise<TbBook[]> }
  contacts: {
    onCreated: TbEvent<() => void>
    onUpdated: TbEvent<() => void>
    onDeleted: TbEvent<() => void>
  }
  messageDisplay: { open(info: Record<string, unknown>): Promise<TbTab> }
  compose: {
    beginReply(id: number, type: string): Promise<unknown>
    beginForward(id: number, type: null, details: { identityId?: string }): Promise<unknown>
    beginNew(details: { to: string[] }): Promise<unknown>
  }
  mailTabs: {
    query(info: Record<string, unknown>): Promise<TbTab[]>
    setSelectedMessages(tabId: number, ids: number[]): Promise<void>
  }
  tabs: {
    create(info: { url: string; active?: boolean; windowId?: number }): Promise<TbTab>
    query(info: Record<string, unknown>): Promise<TbTab[]>
    update(id: number, info: { active?: boolean }): Promise<TbTab>
  }
  windows: {
    create(info: Record<string, unknown>): Promise<TbWindow>
    getLastFocused(info?: Record<string, unknown>): Promise<TbWindow>
    getAll(info?: Record<string, unknown>): Promise<TbWindow[]>
    update(id: number, info: Record<string, unknown>): Promise<TbWindow>
    remove(id: number): Promise<void>
    onRemoved: TbEvent<(id: number) => void>
  }
  runtime: {
    getURL(path: string): string
    connect(info: { name: string }): TbPort
    /** An ein anderes Add-in; scheitert, wenn es fehlt oder nicht zuhört */
    sendMessage(extensionId: string, message: unknown): Promise<unknown>
    onConnect: TbEvent<(port: TbPort) => void>
    onMessageExternal: TbEvent<
      (message: unknown, sender: { id?: string }) => Promise<unknown> | undefined
    >
    getManifest(): { version: string }
  }
  storage: {
    local: {
      get(key: string): Promise<Record<string, unknown>>
      set(items: Record<string, unknown>): Promise<void>
    }
  }
  commands: {
    onCommand: TbEvent<(command: string) => void>
    getAll(): Promise<{ name?: string; shortcut?: string }[]>
    onChanged?: TbEvent<() => void>
  }
  i18n: { getMessage(name: string): string }
  searchTools: {
    listItems(): Promise<TbItem[]>
    setTaskCompleted(calendarId: string, itemId: string, isCompleted: boolean): Promise<void>
    deleteItem(calendarId: string, itemId: string): Promise<string>
    restoreItem(calendarId: string, ics: string, isTask: boolean): Promise<void>
    openItem(calendarId: string, itemId: string): Promise<void>
    showItem(calendarId: string, itemId: string): Promise<void>
    openContact(contactId: string): Promise<void>
    currentPlace(): Promise<Place>
    hideAddressBar(): Promise<boolean>
    /** Bei welchen Konten Thunderbird gerade abholt, und wie lange der User nichts bedient */
    mailActivity(): Promise<{ busy: string[]; idleMs: number | null }>
    /** Welche dieser Mails Thunderbird ganz auf dem Gerät hat */
    localMessages(ids: number[]): Promise<number[]>
    /** Fokus der Tastatur auf die Seite des Tabs; `false`: Den Tab gibt es nicht */
    focusTab(tabId: number): Promise<boolean>
    setChrome(options: ChromeOptions): Promise<void>
    quickPlace(): Promise<QuickPlace>
    /** Liegt Linus-Mail-Viewer über dem vordersten Fenster? Dann gehören ihm die Tasten */
    isViewerInFront(): Promise<boolean>
    onQuick: TbEvent<(details: QuickDetails) => void>
    onFind: TbEvent<(place: Place) => void>
    onCalendarChanged: TbEvent<() => void>
  }
}

export const tb = (globalThis as unknown as { messenger: Tb }).messenger
