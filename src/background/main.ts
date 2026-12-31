// Hintergrund von Linus-Suche: hält das Suchverzeichnis im Speicher, liest ein, beantwortet die
// Fragen der Suchseiten und öffnet Such-Tab und Schnellfeld. Er läuft dauernd (Manifest V2,
// `persistent`), damit das Verzeichnis beim ersten Tastendruck schon da ist.
import {
  createCommandsBridge,
  OWN_COMMANDS,
  type OwnCommandId,
} from '../core/commands/conversation'
import { criterionText } from '../core/query'
import { describeSettings, readSettings, withSetting } from '../core/settings/describe'
import { withTimeout } from '../core/sync-log'
import { answerAbout } from '../linus-common/about'
import { LINUS_SEARCH_ID } from '../linus-common/addons'
import {
  type CallName,
  type Calls,
  PORT_NAME,
  type Reply,
  type Request,
  type Settings,
  type SettingsGroup,
} from '../shared/protocol'
import { describeAbout } from './about'
import { Actions, type AskAddon } from './actions'
import { Indexer } from './indexer'
import { loadMailView } from './mail-view'
import { loadPublishedChangelog } from './published-changelog'
import { Session } from './session'
import { createSettingsBridge } from './settings-bridge'
import {
  changeSiblingSetting,
  loadSiblingAbout,
  loadSiblingCommands,
  loadSiblingSettings,
  runSiblingCommand,
  siblingQuickActionCommands,
  siblingQuickActions,
} from './siblings'
import { Store } from './store'
import { type Place, type QuickDetails, type QuickPlace, type TbPort, tb } from './tb'

const SEARCH_PAGE = 'search/search.html'
/** Der Tab, der nur den Dialog «Einstellungen» zeigt; ihn öffnet auch der Schraubenschlüssel */
const SETTINGS_PAGE = 'search/settings.html'
const QUICK_PAGE = 'quick/quick.html'
const QUICK_SIZE = { width: 760, height: 520 }
/** So lange darf ein anderes Linus-Add-in für eine Antwort brauchen */
const ASK_MS = 1500

const ownName = (): string => tb.i18n.getMessage('extensionName')
const safely = (name: string, run: () => Promise<void>) =>
  void run().catch((error: unknown) => console.error(`[Linus-Suche] ${name}`, error))

async function loadSettings(): Promise<Settings> {
  return readSettings((await tb.storage.local.get('settings')).settings)
}

let settings = await loadSettings()

/** Richtet am Hauptfenster ein, was die Einstellungen sagen: Tasten, Leiste, Ausgeblendetes */
async function applyChrome(): Promise<void> {
  const all = await tb.commands.getAll().catch(() => [])
  await tb.searchTools.setChrome({
    takeCtrlF: settings.takeCtrlF,
    forceQuickKey: settings.forceQuickKey,
    quickKey: all.find((command) => command.name === 'quick-search')?.shortcut ?? '',
    hideSearchBar: settings.hideSearchBar,
    hideQuickFilter: settings.hideQuickFilter,
    hideSearchMenus: settings.hideSearchMenus,
  })
}
await applyChrome()
tb.commands.onChanged?.addListener(() => safely('Tastenkürzel', applyChrome))

const askAddon: AskAddon = (addonId, message) =>
  withTimeout(tb.runtime.sendMessage(addonId, message), ASK_MS)
// Ohne `ASK_MS`: Für die Quick Actions gilt die längere Frist des Gesprächs selbst
const askAddonPatiently: AskAddon = (addonId, message) => tb.runtime.sendMessage(addonId, message)
const quickActions = siblingQuickActions(askAddonPatiently)
const quickActionCommands = siblingQuickActionCommands(askAddonPatiently)

const store = await Store.open()
const indexer = new Indexer(tb, store, settings)
const actions = new Actions(tb, indexer, askAddon)
const textCache = new Map<string, string>()

interface Client {
  port: TbPort
  session: Session
  version: number
}
const clients = new Set<Client>()
const pushAll = (reply: Reply): void => {
  for (const client of clients) client.port.postMessage(reply)
}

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

/** Speichert und wendet an, gleich ob die Änderung aus dem eigenen Dialog oder von aussen kommt */
async function saveSettings(next: Settings): Promise<void> {
  settings = next
  await tb.storage.local.set({ settings })
  await applyChrome()
  pushAll({ push: 'settings', settings })
  safely('Einstellungen', () => indexer.applySettings(settings))
}

const describeSelf = () =>
  describeAbout(ownName(), tb.runtime.getManifest().version, loadPublishedChangelog)
const describeContext = () => ({ accounts: indexer.accountList() })
const ownSettings = (): SettingsGroup => ({
  addonId: null,
  name: ownName(),
  sections: describeSettings(settings, describeContext()),
})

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

/** Der offene Tab mit dieser Seite, falls es einen gibt */
function pageClient(page: string): Client | null {
  for (const client of clients) {
    const tab = client.port.sender?.tab
    if (tab?.id !== undefined && tab.url?.includes(page)) return client
  }
  return null
}

/** Der offene Such-Tab, falls es einen gibt */
const searchClient = (): Client | null => pageClient(SEARCH_PAGE)

async function showTab(client: Client): Promise<void> {
  const tab = client.port.sender?.tab
  if (tab?.id === undefined) return
  await tb.tabs.update(tab.id, { active: true })
  if (tab.windowId !== undefined) await tb.windows.update(tab.windowId, { focused: true })
  await tb.searchTools.focusTab(tab.id)
}

async function createTab(url: string): Promise<void> {
  const [main] = await tb.windows.getAll({ windowTypes: ['normal'] })
  const last = await tb.windows.getLastFocused().catch(() => null)
  const windowId = last?.type === 'normal' ? last.id : main?.id
  const created = await tb.tabs.create({ url, active: true, ...(windowId ? { windowId } : {}) })
  if (windowId !== undefined) await tb.windows.update(windowId, { focused: true })
  // Damit der Cursor im Suchfeld steht und der User gleich tippen kann
  if (created.id !== undefined) await tb.searchTools.focusTab(created.id)
}

async function openSearch(query: string, isNew: boolean): Promise<void> {
  const open = isNew ? null : searchClient()
  if (!open) return createTab(searchUrl(query))
  await showTab(open)
  open.port.postMessage({ push: 'query', query } satisfies Reply)
}

/** Strg+F und Strg+Umschalt+F: Im offenen Such-Tab entscheidet die Einstellung, was stehen bleibt */
async function findAt(place: Place): Promise<void> {
  const scope = scopeOf(place)
  const open = searchClient()
  if (!open) return createTab(searchUrl(scope))
  await showTab(open)
  open.port.postMessage({ push: 'find', scope, mode: settings.folderFind } satisfies Reply)
}

/**
 * «Einstellungen öffnen» aus dem Befehlsmenü eines anderen Add-ins: im offenen Such-Tab, sonst in
 * einem eigenen Tab, der nur den Dialog zeigt. Einen Such-Tab öffnet das nicht.
 */
async function openSettings(): Promise<void> {
  const search = searchClient()
  if (search) {
    await showTab(search)
    search.port.postMessage({ push: 'open-settings' } satisfies Reply)
    return
  }
  const open = pageClient(SETTINGS_PAGE)
  if (open) return showTab(open)
  return createTab(tb.runtime.getURL(SETTINGS_PAGE))
}

let quick: { id: number; area: QuickPlace['area'] } | null = null
let isQuickOpening = false
tb.windows.onRemoved.addListener((id) => {
  if (id === quick?.id) quick = null
})

/** Taste und Befehl können denselben Druck zweimal melden: Der zweite Ruf fällt weg */
async function openQuick(details?: QuickDetails): Promise<void> {
  if (isQuickOpening) return
  isQuickOpening = true
  try {
    await showQuick(details)
  } finally {
    isQuickOpening = false
  }
}

/**
 * Das Schnellfeld: ein kleines Fenster über Thunderbird, nur eine Eingabe und die besten Treffer.
 * Es sucht zuerst im Bereich, in dem der User steht; kommt der Ruf vom Suchfeld der oberen
 * Leiste, öffnet es sich an dessen Stelle.
 */
async function showQuick(details?: QuickDetails): Promise<void> {
  // Steht das Schnellfeld selbst vorn, gilt weiter der Ort, von dem aus es geöffnet wurde
  const front = await tb.windows.getLastFocused().catch(() => null)
  if (quick && front?.id === quick.id) return
  const place = details ?? (await tb.searchTools.quickPlace())
  if (quick) {
    const { id, area } = quick
    if (area === place.area) {
      const isShown = await tb.windows.update(id, { focused: true }).then(
        () => true,
        () => false,
      )
      if (isShown) return
    } else {
      await tb.windows.remove(id).catch(() => {})
    }
    quick = null
  }
  const parent = front?.type === 'normal' ? front : (await tb.windows.getAll())[0]
  const left = Math.round((parent?.left ?? 0) + ((parent?.width ?? 1200) - QUICK_SIZE.width) / 2)
  const top = Math.round(
    (parent?.top ?? 0) + Math.max(60, ((parent?.height ?? 800) - QUICK_SIZE.height) / 4),
  )
  const params = new URLSearchParams({ in: place.area, label: place.label })
  const created = await tb.windows.create({
    url: `${tb.runtime.getURL(QUICK_PAGE)}?${params}`,
    type: 'popup',
    allowScriptsToClose: true,
    left,
    top,
    ...QUICK_SIZE,
  })
  quick = created.id === undefined ? null : { id: created.id, area: place.area }
}

const openSearchHere = async (): Promise<void> => findAt(await tb.searchTools.currentPlace())

const OWN_RUN: Record<OwnCommandId, () => Promise<void>> = {
  search: openSearchHere,
  quick: () => openQuick(),
  'new-tab': () => openSearch('', true),
  settings: openSettings,
}

tb.searchTools.onFind.addListener((place) => {
  safely('Strg+F', () => findAt(place))
})
tb.searchTools.onQuick.addListener((details) => {
  safely('Schnellfeld', () => openQuick(details))
})
const COMMAND_RUN: Record<string, () => Promise<void>> = {
  'quick-search': () => openQuick(),
  'new-search-tab': OWN_RUN['new-tab'],
  'open-search': openSearchHere,
}
tb.commands.onCommand.addListener((command) => {
  safely('Tastenkürzel', async () => {
    if (await tb.searchTools.isViewerInFront()) return
    await COMMAND_RUN[command]?.()
  })
})

// ---------- Gespräche mit den anderen Linus-Add-ins ----------

const answerSettings = createSettingsBridge({
  name: ownName,
  loadSettings: () => settings,
  saveSettings,
  context: describeContext,
})
const answerCommands = createCommandsBridge({ name: ownName, run: (id) => OWN_RUN[id]() })

/** Die ältere Form: { linusSuche: 'search' | 'quick' | 'new-tab', query? } */
function answerLegacy(message: unknown): Promise<unknown> | undefined {
  const { linusSuche, query } = (message ?? {}) as { linusSuche?: unknown; query?: unknown }
  const text = typeof query === 'string' ? query.slice(0, 500) : null
  const run =
    linusSuche === 'quick'
      ? OWN_RUN.quick
      : linusSuche === 'new-tab'
        ? () => openSearch(text ?? '', true)
        : linusSuche === 'search'
          ? () => (text === null ? openSearchHere() : openSearch(text, false))
          : null
  if (!run) return undefined
  safely('Aufruf eines Schwester-Add-ins', run)
  return Promise.resolve({ ok: true })
}

const SISTERS = new Set(['calendar-addin@lod911', 'mail-addin@lod911', 'mail-viewer-addin@lod911'])
tb.runtime.onMessageExternal.addListener((message, sender) => {
  if (!SISTERS.has(sender.id ?? '')) return undefined
  return (
    answerSettings(message, sender.id) ??
    answerCommands(message, sender.id) ??
    answerAbout(LINUS_SEARCH_ID, describeSelf, message, sender.id) ??
    answerLegacy(message)
  )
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
  mailView: (input) => loadMailView(tb, indexer, input.key),
  status: () => indexer.status(),
  syncLog: () => indexer.log.list(),
  settings: () => settings,
  setSettings: async (input) => {
    await saveSettings({ ...settings, ...input })
    return settings
  },
  allSettings: async () => [ownSettings(), ...(await loadSiblingSettings(askAddon))],
  changeSetting: async ({ addonId, key, value }) => {
    if (addonId !== null) return changeSiblingSetting(askAddon, addonId, key, value)
    const changed = withSetting(settings, describeContext(), key, value)
    if (changed) await saveSettings(changed)
    return ownSettings()
  },
  about: ({ addonId }) => (addonId === null ? describeSelf() : loadSiblingAbout(askAddon, addonId)),
  quickActions: () => quickActions.load(),
  changeQuickActions: (change) => quickActions.change(change),
  allCommands: async () => [
    { addonId: null, name: ownName(), commands: OWN_COMMANDS },
    ...(await loadSiblingCommands(askAddon)),
  ],
  runCommand: async ({ addonId, id }) => {
    if (addonId !== null) return runSiblingCommand(askAddon, addonId, id)
    const run = OWN_COMMANDS.some((command) => command.id === id)
      ? OWN_RUN[id as OwnCommandId]
      : null
    if (run) safely('Befehl', run)
    return run !== null
  },
  quickActionCommands: (_, client) =>
    quickActionCommands.load(client.port.sender?.tab?.windowId ?? null),
  runQuickAction: (run) => quickActionCommands.run(run),
  accounts: () => indexer.accountList(),
  control: (input) => {
    if (input.what === 'retry') safely('Erneut lesen', () => indexer.retryFailed())
    else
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
