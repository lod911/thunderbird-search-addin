import { describe, expect, it } from 'vitest'
import pkg from '../package.json'
import messagesJson from './_locales/de/messages.json'
import manifestJson from './manifest.json'

const manifest: Record<string, unknown> = manifestJson
const messages: Record<string, { message: string } | undefined> = messagesJson

describe('manifest.json', () => {
  it('ist ein Manifest V2 mit dauerhafter Hintergrundseite: Das Suchverzeichnis bleibt im Speicher', () => {
    expect(manifest.manifest_version).toBe(2)
    expect(manifest.background).toEqual({ page: 'background/background.html', persistent: true })
  })

  it('hat die feste Add-in-Kennung search-addin@lod911', () => {
    expect(manifest).toMatchObject({
      browser_specific_settings: { gecko: { id: 'search-addin@lod911' } },
    })
  })

  it('verlangt mindestens Thunderbird 153.0', () => {
    expect(manifest).toMatchObject({
      browser_specific_settings: { gecko: { strict_min_version: '153.0' } },
    })
  })

  it('aktualisiert sich über updates.json im neuesten Release des eigenen Repositories', () => {
    expect(manifest).toMatchObject({
      browser_specific_settings: {
        gecko: {
          update_url:
            'https://github.com/lod911/thunderbird-search-addin/releases/latest/download/updates.json',
        },
      },
    })
  })

  it('nennt den Autor wie im Urhebervermerk und das Repository als Webseite', () => {
    expect(manifest.author).toBe('Li.O.')
    expect(manifest.homepage_url).toBe('https://github.com/lod911/thunderbird-search-addin')
  })

  it('hat dieselbe Version wie package.json', () => {
    expect(manifest.version).toBe(pkg.version)
  })

  it('heisst in Thunderbird «Linus-Suche»', () => {
    expect(messages.extensionName?.message).toBe('Linus-Suche')
  })

  it('verlangt nur die Rechte, die es braucht, und keinen Zugriff auf Webseiten', () => {
    // Jedes Recht steht mit seinem Grund im README
    expect(manifest.permissions).toEqual([
      'accountsRead',
      'messagesRead',
      'addressBooks',
      'compose',
      'storage',
      'tabs',
      'unlimitedStorage',
    ])
    expect(JSON.stringify(manifest.permissions)).not.toMatch(/https?:|<all_urls>|\*/)
  })

  it('hat keinen Knopf von Thunderbirds Gnaden: Die drei Teile der oberen Leiste baut das Experiment, einzeln ausblendbar', () => {
    expect(manifest.browser_action).toBeUndefined()
  })

  it('gibt Strg+Umschalt+P nicht selbst vor: Die Taste gehört dem Befehlsmenü von Linus-Kalender', () => {
    const keys = Object.values(
      manifest.commands as Record<string, { suggested_key?: { default?: string } }>,
    ).map((command) => command.suggested_key?.default)
    expect(keys).not.toContain('Ctrl+Shift+P')
  })

  it('bietet Befehle für das Schnellfeld, die Suche und einen neuen Such-Tab', () => {
    expect(Object.keys(manifest.commands as object)).toEqual([
      'quick-search',
      'open-search',
      'new-search-tab',
    ])
  })

  it('bringt das Experiment mit: Kalender lesen, Strg+F, Suchfeld ausblenden', () => {
    expect((manifest.experiment_apis as Record<string, unknown>).searchTools).toEqual({
      schema: 'experiment/search-tools.json',
      parent: {
        scopes: ['addon_parent'],
        script: 'experiment/search-tools.js',
        // Die Einstellungen gelten ab dem Start, bevor eine Seite offen ist
        events: ['startup'],
        paths: [['searchTools']],
      },
    })
  })

  it('öffnet über den Schraubenschlüssel der Add-on-Verwaltung einen eigenen Tab mit den Einstellungen, nicht den Such-Tab', () => {
    expect(manifest.options_ui).toEqual({ page: 'search/settings.html', open_in_tab: true })
  })

  it('lädt in Add-in-Seiten nichts von aussen; ins Netz geht nur die Frage nach den eigenen Versionen', () => {
    const csp = String(manifest.content_security_policy)
    expect(csp).toContain("script-src 'self'")
    // Der veröffentlichte Change-Log für «Über», siehe background/published-changelog.test.ts
    expect(csp).toContain(
      "connect-src 'self' https://api.github.com/repos/lod911/thunderbird-search-addin/",
    )
    expect(csp.match(/https?:|wss?:|\*/g)).toEqual(['https:'])
  })

  it('findet jeden __MSG_…__-Schlüssel in _locales/de', () => {
    const keys = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map((m) => m[1] ?? '')
    expect(keys.length).toBeGreaterThan(0)
    for (const key of keys) {
      expect(messages[key]?.message, key).toBeTruthy()
    }
  })

  it('nimmt Name und Beschreibung aus _locales/de', () => {
    expect(manifest.default_locale).toBe('de')
    for (const field of ['name', 'description'] as const) {
      const key = String(manifest[field]).match(/^__MSG_(\w+)__$/)?.[1]
      expect(key, field).toBeDefined()
      expect(messages[key ?? '']?.message, field).toBeTruthy()
    }
  })
})
