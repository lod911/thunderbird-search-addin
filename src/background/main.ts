// Hintergrund von Linus-Suche: hält das Suchverzeichnis im Speicher, liest ein, beantwortet die
// Fragen der Suchseiten und öffnet Such-Tab und Schnellfeld. Er läuft dauernd (Manifest V2,
// `persistent`), damit das Verzeichnis beim ersten Tastendruck schon da ist.
import { criterionText } from '../core/query'
import {
  type CallName,
  type Calls,
  DEFAULT_SETTINGS,
  PORT_NAME,
  type Reply,
  type Request,
  type Settings,
} from '../shared/protocol'
import { Actions } from './actions'
import { Indexer } from './indexer'
import { Session } from './session'
import { Store } from './store'
import { type Place, type TbPort, tb } from './tb'

const SEARCH_PAGE = 'search/search.html'
const QUICK_PAGE = 'quick/quick.html'
const QUICK_SIZE = { width: 760, height: 520 }

async function loadSettings(): Promise<Settings> {
  const stored = (await tb.storage.local.get('settings')).settings
  return { ...DEFAULT_SETTINGS, ...(typeof stored === 'object' && stored ? stored : {}) }
}

let settings = await loadSettings()
await tb.searchTools.setTakeover(settings.takeCtrlF)
await tb.searchTools.setSearchBarHidden(settings.hideSearchBar)

const store = await Store.open()
const indexer = new Indexer(tb, store, settings)
const actions = new Actions(tb, indexer)
const textCache = new Map<string, string>()

interface Client {
  port: TbPort
  session: Session
  version: number
}
const clients = new Set<Client>()

indexer.onChange = () => {
  const status = indexer.status()
  for (const client of clients) {
    client.port.postMessage({ push: 'status', status } satisfies Reply)
    if (client.version !== status.version) {
      client.version = status.version
      client.port.postMessage({ push: 'changed', version: status.version } satisfies Reply)
    }
  }
}

// ---------- Such-Tab und Schnellfeld ----------

const searchUrl = (query: string): string =>
  tb.runtime.getURL(SEARCH_PAGE) + (query ? `?q=${encodeURIComponent(query)}` : '')

/** Die Kriterien zum Ort: Strg+F sucht zuerst dort, wo der User steht */
function scopeOf(place: Place): string {
  switch (place.kind) {
    case 'folder': {
      const { folder } = place
      const known = indexer.placeById(folder.id ?? `${folder.accountId}:/${folder.path}`)
      // Ein eben erst angelegter Ordner ist dem Verzeichnis noch unbekannt
      const account =
        known?.account ?? indexer.accountList().find((each) => each.id === folder.accountId)?.name
      const name = known?.folder ?? decodeURIComponent(folder.path.replace(/^\//, ''))
      if (!account || !name) return ''
      return `${criterionText('konto', account)} ${criterionText('ordner', name)} `
    }
    case 'calendar':
      return 'art:termin '
    case 'tasks':
      return 'art:aufgabe '
    case 'addressbook':
      return 'art:kontakt '
    default:
      return ''
  }
}

async function openSearch(query: string, isNew: boolean): Promise<void> {
  if (!isNew) {
    for (const client of clients) {
      const tab = client.port.sender?.tab
      if (tab?.id === undefined || !tab.url?.includes(SEARCH_PAGE)) continue
      await tb.tabs.update(tab.id, { active: true })
      if (tab.windowId !== undefined) await tb.windows.update(tab.windowId, { focused: true })
      client.port.postMessage({ push: 'query', query } satisfies Reply)
      return
    }
  }
  const [main] = await tb.windows.getAll({ windowTypes: ['normal'] })
  const last = await tb.windows.getLastFocused().catch(() => null)
  const windowId = last?.type === 'normal' ? last.id : main?.id
  await tb.tabs.create({ url: searchUrl(query), active: true, ...(windowId ? { windowId } : {}) })
  if (windowId !== undefined) await tb.windows.update(windowId, { focused: true })
}

let quickWindow: number | null = null
tb.windows.onRemoved.addListener((id) => {
  if (id === quickWindow) quickWindow = null
})

/** Das Schnellfeld: ein kleines Fenster über Thunderbird, nur eine Eingabe und die besten Treffer */
async function openQuick(): Promise<void> {
  if (quickWindow !== null) {
    try {
      await tb.windows.update(quickWindow, { focused: true })
      return
    } catch {
      quickWindow = null
    }
  }
  const parent = await tb.windows.getLastFocused().catch(() => null)
  const left = Math.round((parent?.left ?? 0) + ((parent?.width ?? 1200) - QUICK_SIZE.width) / 2)
  const top = Math.round(
    (parent?.top ?? 0) + Math.max(60, ((parent?.height ?? 800) - QUICK_SIZE.height) / 4),
  )
  const created = await tb.windows.create({
    url: tb.runtime.getURL(QUICK_PAGE),
    type: 'popup',
    allowScriptsToClose: true,
    left,
    top,
    ...QUICK_SIZE,
  })
  quickWindow = created.id ?? null
}

const safely = (name: string, run: () => Promise<void>) =>
  void run().catch((error: unknown) => console.error(`[Linus-Suche] ${name}`, error))

tb.searchTools.onFind.addListener((place) => {
  safely('Strg+F', () => openSearch(scopeOf(place), false))
})
tb.browserAction.onClicked.addListener(() => safely('Schnellfeld', openQuick))
tb.commands.onCommand.addListener((command) => {
  if (command === 'quick-search') safely('Schnellfeld', openQuick)
  if (command === 'new-search-tab') safely('Such-Tab', () => openSearch('', true))
  if (command === 'open-search') {
    safely('Such-Tab', async () => openSearch(scopeOf(await tb.searchTools.currentPlace()), false))
  }
})

// Die Schwester-Add-ins können die Suche öffnen, etwa aus ihrem Befehlsmenü (Strg+Umschalt+P):
// runtime.sendMessage('search-addin@lod911', { linusSuche: 'search' | 'quick' | 'new-tab', query? })
const SISTERS = new Set(['calendar-addin@lod911', 'mail-addin@lod911', 'mail-viewer-addin@lod911'])
tb.runtime.onMessageExternal.addListener((message, sender) => {
  if (!SISTERS.has(sender.id ?? '')) return undefined
  const { linusSuche, query } = (message ?? {}) as { linusSuche?: unknown; query?: unknown }
  const text = typeof query === 'string' ? query.slice(0, 500) : null
  const run =
    linusSuche === 'quick'
      ? openQuick
      : linusSuche === 'new-tab'
        ? () => openSearch(text ?? '', true)
        : linusSuche === 'search'
          ? async () => openSearch(text ?? scopeOf(await tb.searchTools.currentPlace()), false)
          : null
  if (!run) return undefined
  safely('Aufruf eines Schwester-Add-ins', run)
  return Promise.resolve({ ok: true })
})

await tb.menus.removeAll()
const MENU: [string, () => Promise<void>][] = [
  ['menuSearch', async () => openSearch(scopeOf(await tb.searchTools.currentPlace()), false)],
  ['menuQuick', openQuick],
  ['menuNewTab', () => openSearch('', true)],
  [
    'menuSettings',
    async () =>
      void (await tb.tabs.create({ url: `${tb.runtime.getURL(SEARCH_PAGE)}?einstellungen=1` })),
  ],
]
for (const [id] of MENU) {
  tb.menus.create({ id, title: tb.i18n.getMessage(id), contexts: ['browser_action'] })
}
tb.menus.onClicked.addListener((info) => {
  const run = MENU.find(([id]) => id === info.menuItemId)?.[1]
  if (run) safely('Menü', run)
})

// ---------- Fragen der Seiten ----------

type Handlers = {
  [Name in CallName]: (
    input: Calls[Name][0],
    client: Client,
  ) => Promise<Calls[Name][1]> | Calls[Name][1]
}

const handlers: Handlers = {
  search: (input, client) => client.session.search(input),
  rows: (input, client) => client.session.window(input.from, input.count),
  detail: (input, client) => client.session.detail(input.key),
  suggest: (input, client) => client.session.suggest(input),
  count: (input) =>
    indexer.index.search(input.query, { fz: input.fz, now: Date.now() }).hits.length,
  act: (input, client) => actions.run(input.action, input.key, client.port.sender?.tab?.id),
  undo: (input) => actions.undo(input.token),
  messageId: (input) => indexer.messageId(input.key),
  status: () => indexer.status(),
  settings: () => settings,
  setSettings: async (input) => {
    settings = { ...settings, ...input }
    await tb.storage.local.set({ settings })
    await tb.searchTools.setTakeover(settings.takeCtrlF)
    await tb.searchTools.setSearchBarHidden(settings.hideSearchBar)
    safely('Einstellungen', () => indexer.applySettings(settings))
    return settings
  },
  accounts: () => indexer.accountList(),
  control: (input) => {
    safely('Verzeichnis', () => (input.what === 'rebuild' ? indexer.rebuild() : indexer.sync()))
    return null
  },
  openTab: async (input) => {
    await openSearch(input.query, input.isNew)
    return null
  },
}

tb.runtime.onConnect.addListener((port) => {
  if (port.name !== PORT_NAME) return
  const client: Client = {
    port,
    session: new Session(indexer, store, textCache),
    version: indexer.index.version,
  }
  clients.add(client)
  port.onDisconnect.addListener(() => clients.delete(client))
  port.onMessage.addListener((message) => {
    const request = message as Request
    const handler = handlers[request.call] as (input: unknown, client: Client) => unknown
    Promise.resolve()
      .then(() => handler(request.input, client))
      .then(
        (value) => port.postMessage({ id: request.id, value } satisfies Reply),
        (error: unknown) => {
          console.error(`[Linus-Suche] ${request.call}`, error)
          const text = error instanceof Error ? error.message : String(error)
          port.postMessage({ id: request.id, error: text } satisfies Reply)
        },
      )
  })
  port.postMessage({ push: 'status', status: indexer.status() } satisfies Reply)
})

indexer.start().catch((error: unknown) => console.error('[Linus-Suche] Start', error))
