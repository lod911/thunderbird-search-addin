import { describe, expect, it, vi } from 'vitest'
import source from './search-tools.js?raw'

// Das Experiment läuft nur im Innern von Thunderbird. Für die Tasten braucht es davon wenig:
// Hier stehen dafür Attrappen, der Rest prüft sich im echten Thunderbird.
const nothing = {}
const modules = {
  cal: nothing,
  MailServices: nothing,
  AppConstants: { platform: 'linux' },
  ExtensionSupport: nothing,
  EXTENSION_PREFIX: 'ext-',
}

interface SearchTools {
  onKeyDown(event: unknown): void
  quickListeners: Set<{ async(details: unknown): void }>
  findListeners: Set<{ async(place: unknown): void }>
}

const SearchToolsClass = new Function(
  'ChromeUtils',
  'ExtensionCommon',
  'Services',
  `${source}; return searchTools`,
)(
  { importESModule: () => modules, generateQI: () => nothing },
  { ExtensionAPI: class {} },
  // Ohne gespeicherte Einstellungen gelten die Vorgaben
  { prefs: { getStringPref: (_: string, fallback: string) => fallback } },
) as new () => SearchTools

/** Hauptfenster mit dem Kalender vorn; `hasViewer`: Das Overlay von Linus-Mail-Viewer liegt darüber */
const mainWindow = (hasViewer: boolean) => {
  const elements: Record<string, unknown> = {
    tabmail: { currentTabInfo: { mode: { name: 'calendar' } } },
    ...(hasViewer && { 'linus-mail-viewer-overlay': {} }),
  }
  return { document: { getElementById: (id: string) => elements[id] ?? null } }
}

function press(win: unknown, key: string, code: string, shiftKey = false) {
  const tools = new SearchToolsClass()
  const quick = vi.fn()
  const find = vi.fn()
  tools.quickListeners.add({ async: quick })
  tools.findListeners.add({ async: find })
  const event = {
    currentTarget: win,
    key,
    code,
    shiftKey,
    ctrlKey: true,
    altKey: false,
    metaKey: false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  }
  tools.onKeyDown(event)
  return { quick, find, event }
}

const KEYS: [name: string, key: string, code: string, shiftKey: boolean][] = [
  ['Strg+F', 'f', 'KeyF', false],
  ['Strg+Umschalt+F', 'F', 'KeyF', true],
  ['Strg+Umschalt+Leertaste', ' ', 'Space', true],
]

describe('Tasten im Hauptfenster', () => {
  it.each(KEYS)('%s ruft die Suche', (_, key, code, shiftKey) => {
    const { quick, find, event } = press(mainWindow(false), key, code, shiftKey)
    expect(quick.mock.calls.length + find.mock.calls.length).toBe(1)
    expect(event.preventDefault).toHaveBeenCalledOnce()
  })

  it.each(KEYS)(
    '%s gehört dem Viewer, solange er über dem Fenster liegt',
    (_, key, code, shiftKey) => {
      const { quick, find, event } = press(mainWindow(true), key, code, shiftKey)
      expect(quick).not.toHaveBeenCalled()
      expect(find).not.toHaveBeenCalled()
      // Sonst käme die Taste nie bei der Seite des Viewers an
      expect(event.stopPropagation).not.toHaveBeenCalled()
      expect(event.preventDefault).not.toHaveBeenCalled()
    },
  )

  it('ein zweites Hauptfenster ohne Viewer behält seine Tasten', () => {
    press(mainWindow(true), 'f', 'KeyF')
    expect(press(mainWindow(false), 'f', 'KeyF').find).toHaveBeenCalledWith({ kind: 'calendar' })
  })
})
